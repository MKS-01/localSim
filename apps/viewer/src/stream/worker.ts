// The stream path, entirely off the main thread: WebSocket -> WebCodecs -> OffscreenCanvas.
// React never sees a frame; it gets a stats message twice a second.
import { decodeVideoFrame, parseControl } from "@localsim/protocol";
import { codecString } from "@localsim/stream/codec";
import type {
  InputMessage,
  ShotRequest,
  StartMessage,
  StreamStatus,
  WorkerOut,
} from "./messages.ts";

const scope = self as unknown as {
  postMessage(m: WorkerOut): void;
  onmessage: ((e: MessageEvent<StartMessage | InputMessage | ShotRequest>) => void) | null;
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
  status = "streaming";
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
    return;
  }
  if (key && decoder?.state !== "configured") {
    if (!(await configure(data))) return;
  }
  if (!decoder) return;

  needKey = false;
  submitted.set(captureUs, performance.now());
  if (submitted.size > 120) submitted.clear(); // never grow if outputs go missing
  decoder.decode(
    new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: captureUs, data }),
  );
}

// The open socket, for input. Input is never queued: a tap sent late is worse than lost.
let socket: WebSocket | null = null;

function connect(url: string): void {
  // Status stays "lost" across retries, so the empty state does not flicker every second.
  const ws = new WebSocket(url);
  socket = ws;
  ws.binaryType = "arraybuffer";
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let nextPing = 0;

  // The proxy accepts the socket before it reaches the rig, so "linked" waits for the
  // rig's first answer; the first ping goes at once to get one quickly.
  const ping = () => {
    const id = nextPing++;
    pings.set(id, performance.now());
    ws.send(JSON.stringify({ type: "ping", id }));
  };
  ws.onopen = () => {
    needKey = true;
    ping();
    pingTimer = setInterval(ping, 1000);
  };
  ws.onmessage = (e) => {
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
      }
      return;
    }
    void onFrame(e.data as ArrayBuffer);
  };
  ws.onclose = (e) => {
    clearInterval(pingTimer);
    if (status !== "unsupported") status = "lost";
    reason = e.reason || null;
    setTimeout(() => connect(url), 1000);
  };
}

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  scope.postMessage({
    type: "stats",
    status,
    fps: Math.round((drawn * 1000) / (now - last)),
    decodeMs: decodeCount ? decodeTotal / decodeCount : null,
    rttMs,
    width: canvas?.width ?? 0,
    height: canvas?.height ?? 0,
    codec,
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
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(e.data.message));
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
