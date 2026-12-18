// The stream path, entirely off the main thread: WebSocket -> WebCodecs -> OffscreenCanvas.
// React never sees a frame; it gets a stats message twice a second.
import { decodeVideoFrame, parseControl } from "@localsim/protocol";
import { codecString } from "@localsim/stream/codec";
import type {
  InputMessage,
  ResyncRequest,
  ShotRequest,
  StartMessage,
  StreamStatus,
  WorkerOut,
} from "./messages.ts";

const scope = self as unknown as {
  postMessage(m: WorkerOut): void;
  onmessage:
    | ((e: MessageEvent<StartMessage | InputMessage | ShotRequest | ResyncRequest>) => void)
    | null;
};

/** Frames waiting in the decoder past this means we are behind: skip to the next key frame. */
const MAX_DECODE_QUEUE = 3;

let canvas: OffscreenCanvas;
let ctx: OffscreenCanvasRenderingContext2D;
let decoder: VideoDecoder | null = null;
let codec: string | null = null;
let needKey = true;
let status: StreamStatus = "connecting";
let error: string | null = null;
/** Why the last connection closed, e.g. "rig unreachable"; cleared once the rig answers. */
let reason: string | null = null;
let drawn = 0;
let dropped = 0;
let decodeTotal = 0;
let decodeCount = 0;
let rttMs: number | null = null;
const submitted = new Map<number, number>();
/** The device on the stream, and since when it has had no picture (null once drawn). */
let shownAvd: string | null = null;
let waitingSince: number | null = null;
/** When frames started arriving undecodable (no key frame yet), or null. */
let starvedSince: number | null = null;
let resyncs = 0;
let lastResync = 0;
let resyncing = false;
const pings = new Map<number, number>();

function draw(frame: VideoFrame): void {
  if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
    canvas.width = frame.displayWidth;
    canvas.height = frame.displayHeight;
  }
  ctx.drawImage(frame, 0, 0);
  const sent = submitted.get(frame.timestamp);
  if (sent !== undefined) {
    decodeTotal += performance.now() - sent;
    decodeCount++;
    submitted.delete(frame.timestamp);
  }
  frame.close();
  drawn++;
  waitingSince = null;
  starvedSince = null;
  status = "streaming";
}

function clearScreen(): void {
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height); // opaque canvas: clears to black
}

async function configure(annexb: Uint8Array): Promise<boolean> {
  const c = codecString(annexb);
  if (!c) return false;
  const config: VideoDecoderConfig = {
    codec: c,
    optimizeForLatency: true,
    hardwareAcceleration: "prefer-hardware",
  };
  const support = await VideoDecoder.isConfigSupported(config);
  if (!support.supported) {
    status = "unsupported";
    error = `this browser cannot decode ${c}`;
    return false;
  }
  decoder?.close();
  decoder = new VideoDecoder({
    output: draw,
    error: (e) => {
      error = e.message;
      needKey = true;
      decoder = null;
    },
  });
  decoder.configure(config);
  codec = c;
  return true;
}

async function onFrame(buf: ArrayBuffer): Promise<void> {
  const parsed = decodeVideoFrame(buf);
  if (!parsed.ok) return;
  const { key, captureUs, data } = parsed.value;

  if (decoder && decoder.decodeQueueSize > MAX_DECODE_QUEUE) needKey = true;
  if (needKey && !key) {
    dropped++;
    starvedSince ??= performance.now();
    return;
  }
  if (key && decoder?.state !== "configured") {
    const gen = streamGen;
    if (!(await configure(data))) return;
    if (gen !== streamGen) return; // the stream moved on while the decoder was checked
  }
  if (!decoder) return;

  needKey = false;
  submitted.set(captureUs, performance.now());
  if (submitted.size > 120) submitted.clear(); // never grow if outputs go missing
  decoder.decode(
    new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: captureUs, data }),
  );
}

// Frames decode one at a time: a key frame waits on an async decoder check, and the
// frames behind it must not race past it and be dropped (a still screen sends no more).
let frameQueue: Promise<void> = Promise.resolve();
let streamGen = 0;

/**
 * A still emulator screen sends nothing new, so a lost key frame would freeze the picture
 * for good. Reconnecting makes the rig replay its latest key frame, as a page reload did.
 */
const NO_PICTURE_MS = 4000;
const STARVED_MS = 1500;
const RESYNC_GAP_MS = 6000;
const MAX_AUTO_RESYNCS = 3;

function resync(manual: boolean): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (manual) resyncs = 0;
  else resyncs++;
  lastResync = performance.now();
  resyncing = true;
  needKey = true;
  decoder?.close();
  decoder = null;
  socket.close(1000, "resync");
}

function watchdog(now: number): void {
  if (status === "lost" || status === "unsupported" || resyncing) return;
  if (resyncs >= MAX_AUTO_RESYNCS || now - lastResync < RESYNC_GAP_MS) return;
  const noPicture =
    shownAvd !== null && waitingSince !== null && now - waitingSince > NO_PICTURE_MS;
  const starved = starvedSince !== null && now - starvedSince > STARVED_MS;
  if (noPicture || starved) resync(false);
}

/** No word from the rig for this long, and it counts as not linked. */
const SILENT_MS = 5000;

// The open socket, for input. Input is never queued: a tap sent late is worse than lost.
let socket: WebSocket | null = null;
// The device this Mac chose. The rig keeps a choice per connection, so a new connection
// starts on the rig's last one and is moved back to this.
let wantAvd: string | null = null;
let reselect: string | null = null;

function connect(url: string): void {
  // Status stays "lost" across retries, so the empty state does not flicker every second.
  const ws = new WebSocket(url);
  socket = ws;
  ws.binaryType = "arraybuffer";
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let nextPing = 0;

  // The proxy accepts the socket before it reaches the rig, so "linked" waits for the
  // rig's first answer; the first ping goes at once to get one quickly.
  // A pulled Thunderbolt cable closes nothing for minutes: silence is what says the rig is gone.
  let lastHeard = performance.now();
  const ping = () => {
    if (performance.now() - lastHeard > SILENT_MS && status !== "unsupported") {
      status = "lost";
      reason = "rig not answering";
    }
    const id = nextPing++;
    pings.set(id, performance.now());
    ws.send(JSON.stringify({ type: "ping", id }));
  };
  ws.onopen = () => {
    reselect = wantAvd;
    needKey = true;
    lastHeard = performance.now();
    ping();
    pingTimer = setInterval(ping, 1000);
  };
  ws.onmessage = (e) => {
    lastHeard = performance.now();
    if (status === "connecting" || status === "lost") {
      status = "waiting";
      reason = null;
    }
    if (typeof e.data === "string") {
      // The proxy already schema-checked this; parse again rather than trust a cast.
      const m = parseControl(e.data);
      if (!m.ok) return;
      if (m.value.type === "pong") {
        const sent = pings.get(m.value.id);
        if (sent !== undefined) {
          rttMs = performance.now() - sent;
          pings.delete(m.value.id);
        }
      } else if (m.value.type === "log") {
        scope.postMessage({ type: "logs", lines: m.value.lines });
      } else if (m.value.type === "notice") {
        scope.postMessage({ type: "notice", level: m.value.level, text: m.value.text });
      } else if (m.value.type === "drive") {
        scope.postMessage({ type: "drive", allowed: m.value.allowed });
      } else if (m.value.type === "device") {
        if (reselect !== null) {
          // A new connection: the rig started it on its own pick; move it back to ours.
          const want = reselect;
          reselect = null;
          if (m.value.avd !== want) ws.send(JSON.stringify({ type: "select", avd: want }));
        } else wantAvd = m.value.avd;
        // Sent on every connect too; frames queued before it belong to the old stream.
        streamGen++;
        needKey = true;
        decoder?.close();
        decoder = null;
        submitted.clear();
        if (m.value.avd !== shownAvd) {
          // Another device (or none): wait for its first key frame, never show the old picture.
          shownAvd = m.value.avd;
          waitingSince = shownAvd ? performance.now() : null;
          resyncs = 0;
          if (status === "streaming") status = "waiting";
          clearScreen();
        }
        scope.postMessage({ type: "device", avd: m.value.avd });
      }
      return;
    }
    const buf = e.data as ArrayBuffer;
    const gen = streamGen;
    frameQueue = frameQueue
      .then(() => (gen === streamGen ? onFrame(buf) : undefined))
      .catch(() => {});
  };
  ws.onclose = (e) => {
    clearInterval(pingTimer);
    if (resyncing) {
      // Our own reconnect: the rig resends the device, its latest frames and its logs.
      resyncing = false;
      starvedSince = null;
      scope.postMessage({ type: "resynced" });
      connect(url);
      return;
    }
    if (status !== "unsupported") status = "lost";
    reason = e.reason || null;
    setTimeout(() => connect(url), 1000);
  };
}

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  watchdog(now);
  scope.postMessage({
    type: "stats",
    status,
    fps: Math.round((drawn * 1000) / (now - last)),
    decodeMs: decodeCount ? decodeTotal / decodeCount : null,
    rttMs,
    width: canvas?.width ?? 0,
    height: canvas?.height ?? 0,
    codec,
    waitingMs: waitingSince === null ? 0 : Math.round(now - waitingSince),
    resyncs,
    dropped,
    error,
    reason,
  });
  drawn = 0;
  decodeTotal = 0;
  decodeCount = 0;
  last = now;
}, 500);

scope.onmessage = (e) => {
  if (e.data.type === "input") {
    if (e.data.message.type === "select") wantAvd = e.data.message.avd;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(e.data.message));
    return;
  }
  if (e.data.type === "resync") {
    resync(true);
    return;
  }
  if (e.data.type === "shot") {
    const drawn = canvas && canvas.width > 0 && status === "streaming";
    (drawn ? canvas.convertToBlob({ type: "image/png" }) : Promise.resolve(null))
      .catch(() => null)
      .then((png) => scope.postMessage({ type: "shot", png }));
    return;
  }
  if (e.data.type !== "start") return;
  canvas = e.data.canvas;
  const c = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!c) throw new Error("no 2d context");
  ctx = c;
  if (typeof VideoDecoder === "undefined") {
    status = "unsupported";
    error = "this browser has no WebCodecs";
    return;
  }
  connect(e.data.url);
};
