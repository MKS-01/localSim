// The stream path, entirely off the main thread: WebSocket -> WebCodecs -> OffscreenCanvas.
// React never sees a frame; it gets a stats message twice a second.
import { decodeVideoFrame } from "@localsim/protocol";
import { codecString } from "@localsim/stream/codec";
import type { StartMessage, StatsMessage, StreamStatus } from "./messages.ts";

const scope = self as unknown as {
  postMessage(m: StatsMessage): void;
  onmessage: ((e: MessageEvent<StartMessage>) => void) | null;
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

function connect(url: string): void {
  status = "connecting";
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let nextPing = 0;

  ws.onopen = () => {
    status = "waiting";
    needKey = true;
    pingTimer = setInterval(() => {
      const id = nextPing++;
      pings.set(id, performance.now());
      ws.send(JSON.stringify({ type: "ping", id }));
    }, 1000);
  };
  ws.onmessage = (e) => {
    if (typeof e.data === "string") {
      const m = JSON.parse(e.data) as { type: string; id: number };
      const sent = pings.get(m.id);
      if (m.type === "pong" && sent !== undefined) {
        rttMs = performance.now() - sent;
        pings.delete(m.id);
      }
      return;
    }
    void onFrame(e.data as ArrayBuffer);
  };
  ws.onclose = () => {
    clearInterval(pingTimer);
    if (status !== "unsupported") status = "lost";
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
  });
  drawn = 0;
  decodeTotal = 0;
  decodeCount = 0;
  last = now;
}, 500);

scope.onmessage = (e) => {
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
