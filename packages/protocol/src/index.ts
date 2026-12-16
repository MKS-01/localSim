import { z } from "zod";

/** Bumped only for a breaking change; within a version the contract is additive-only. */
export const PROTOCOL_VERSION = 1;

export const LIMITS = {
  /** Largest JSON control message, in bytes, either direction. */
  controlMessageBytes: 64 * 1024,
  /** Largest HTTP request body the proxy forwards to the rig. */
  requestBodyBytes: 64 * 1024,
  /** Largest binary video frame (header + one H.264 access unit). */
  videoFrameBytes: 2 * 1024 * 1024,
  /** Log lines: longer tags and messages are cut by the sender, never rejected late. */
  logTagChars: 64,
  logMessageChars: 1000,
  logLinesPerMessage: 200,
  urlChars: 2000,
} as const;

/** GET /v1/hello: who the daemon is. Machines are named by callsign, never hostname. */
export const Hello = z.strictObject({
  protocol: z.literal(PROTOCOL_VERSION),
  daemon: z.literal("lsimd"),
  version: z.string().max(32),
  rig: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
});
export type Hello = z.infer<typeof Hello>;

const Ping = z.strictObject({ type: z.literal("ping"), id: z.number().int().nonnegative() });
const Pong = z.strictObject({ type: z.literal("pong"), id: z.number().int().nonnegative() });

/** One finger: x and y are fractions of the screen (0..1), so the viewer needs no device size. */
const Touch = z.strictObject({
  type: z.literal("touch"),
  id: z.number().int().min(0).max(9),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  down: z.boolean(),
});
/** One key press, by its web key name ("a", "Enter", "GoBack"). Printable ASCII only. */
const Key = z.strictObject({
  type: z.literal("key"),
  key: z.string().regex(/^[\x20-\x7e]{1,24}$/),
});
/** One logcat line. Levels are Android's: Verbose, Debug, Info, Warn, Error, Fatal. */
export const LogLine = z.strictObject({
  t: z.number().int().nonnegative(), // ms since the Unix epoch, device clock
  level: z.enum(["V", "D", "I", "W", "E", "F"]),
  tag: z.string().max(LIMITS.logTagChars),
  pid: z.number().int().nonnegative(),
  msg: z.string().max(LIMITS.logMessageChars),
});
export type LogLine = z.infer<typeof LogLine>;
/** A batch of device log lines, rig -> primary. */
const Log = z.strictObject({
  type: z.literal("log"),
  lines: z.array(LogLine).max(LIMITS.logLinesPerMessage),
});
/** Turn the device to an orientation. */
const Rotate = z.strictObject({
  type: z.literal("rotate"),
  to: z.enum(["portrait", "landscape"]),
});
/**
 * Open a link on the device (a VIEW intent). It reaches a device shell, so: a scheme,
 * then no whitespace, quotes, backslashes or backticks.
 */
const OpenUrl = z.strictObject({
  type: z.literal("openUrl"),
  url: z
    .string()
    .max(LIMITS.urlChars)
    .regex(/^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s'"`\\]+$/),
});
/** Android application id: dot-separated Java identifiers. */
const PackageName = z
  .string()
  .max(128)
  .regex(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/);
/** Act on one installed app. */
const AppAction = z.strictObject({
  type: z.literal("app"),
  action: z.enum(["launch", "stop", "clear", "uninstall"]),
  package: PackageName,
});
/** Something the user should see, rig -> primary: an action's result or a failure. */
const Notice = z.strictObject({
  type: z.literal("notice"),
  level: z.enum(["info", "error"]),
  text: z.string().max(500),
});
export type TouchInput = z.infer<typeof Touch>;
export type KeyInput = z.infer<typeof Key>;

/** JSON messages on the /v1/stream WebSocket. Video frames travel as binary messages. */
export const ControlMessage = z.discriminatedUnion("type", [
  Ping,
  Pong,
  Touch,
  Key,
  Log,
  Rotate,
  OpenUrl,
  AppAction,
  Notice,
]);
export type ControlMessage = z.infer<typeof ControlMessage>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Size-check, then JSON-parse, then schema-check. Unknown types and extra keys are refused. */
export function parseControl(raw: string | ArrayBuffer | Uint8Array): ParseResult<ControlMessage> {
  if (typeof raw !== "string") return { ok: false, reason: "control messages are text" };
  if (new TextEncoder().encode(raw).byteLength > LIMITS.controlMessageBytes) {
    return { ok: false, reason: "message too large" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "not JSON" };
  }
  const r = ControlMessage.safeParse(json);
  return r.success ? { ok: true, value: r.data } : { ok: false, reason: "unknown or malformed" };
}

/**
 * Binary video frame on /v1/stream, rig -> primary:
 *   byte 0     kind (1 = video)
 *   byte 1     flags (bit 0 = key frame: decodable on its own, carries SPS/PPS)
 *   bytes 2-9  capture time on the rig, microseconds since the Unix epoch, big-endian u64
 *   bytes 10-  one H.264 access unit, Annex-B (start-code delimited)
 */
export const VIDEO_FRAME = { kind: 1, headerBytes: 10, flagKey: 0b1 } as const;

export interface VideoFrame {
  key: boolean;
  captureUs: number;
  data: Uint8Array;
}

export function encodeVideoFrame(f: VideoFrame): Uint8Array {
  const out = new Uint8Array(VIDEO_FRAME.headerBytes + f.data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint8(0, VIDEO_FRAME.kind);
  view.setUint8(1, f.key ? VIDEO_FRAME.flagKey : 0);
  view.setBigUint64(2, BigInt(Math.trunc(f.captureUs)));
  out.set(f.data, VIDEO_FRAME.headerBytes);
  return out;
}

export function decodeVideoFrame(buf: ArrayBuffer | Uint8Array): ParseResult<VideoFrame> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength > LIMITS.videoFrameBytes) return { ok: false, reason: "frame too large" };
  if (bytes.byteLength <= VIDEO_FRAME.headerBytes) return { ok: false, reason: "frame too short" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== VIDEO_FRAME.kind) return { ok: false, reason: "unknown frame kind" };
  const flags = view.getUint8(1);
  if (flags & ~VIDEO_FRAME.flagKey) return { ok: false, reason: "unknown frame flags" };
  return {
    ok: true,
    value: {
      key: (flags & VIDEO_FRAME.flagKey) !== 0,
      captureUs: Number(view.getBigUint64(2)),
      data: bytes.subarray(VIDEO_FRAME.headerBytes),
    },
  };
}
