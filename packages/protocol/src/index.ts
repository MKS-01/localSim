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
  /** Largest build upload (POST /v1/devices/:avd/install), streamed, never buffered. */
  installBytes: 512 * 1024 * 1024,
} as const;

/** GET /v1/hello: who the daemon is. Machines are named by callsign, never hostname. */
export const Hello = z.strictObject({
  protocol: z.literal(PROTOCOL_VERSION),
  daemon: z.literal("mmld"),
  version: z.string().max(32),
  rig: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
});
export type Hello = z.infer<typeof Hello>;

/**
 * A device's id: an AVD name (what `emulator -avd` takes), "usb-<8 hex>" for a phone, or
 * "ios-<name>-<version>" for a simulator.
 */
export const AvdName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

/** One device the rig can run. Nothing boots on its own: every device starts off. */
/** A foldable's physical shape, as the emulator's posture sensor names them. */
export const Posture = z.enum(["closed", "half", "open"]);
export type Posture = z.infer<typeof Posture>;

export const Device = z.strictObject({
  avd: AvdName,
  /** Display name, e.g. "Pixel 8". */
  name: z.string().max(64),
  platform: z.enum(["android", "ios"]),
  /** API level from the system image, when known. */
  api: z.number().int().positive().nullable(),
  abi: z.string().max(32).nullable(),
  state: z.enum(["off", "booting", "running", "stopping"]),
  /** Absent means an emulator. A "usb" device is a real phone; a "simulator" is iOS. */
  kind: z.enum(["emulator", "usb", "simulator"]).optional(),
  /** The system a simulator runs, e.g. "iOS 27.0". */
  os: z.string().max(32).optional(),
  /** Why a device is not usable, in words for the user (a phone still to be authorized). */
  detail: z.string().max(160).optional(),
  /** The postures a foldable supports; absent on a device that does not fold. */
  postures: z.array(Posture).max(3).optional(),
});
export type Device = z.infer<typeof Device>;

/** GET /v1/devices: the rig's devices, and which one the stream shows. */
export const DeviceList = z.strictObject({
  devices: z.array(Device).max(64),
  /** The device on /v1/stream, or null when nothing is shown. */
  active: AvdName.nullable(),
});
export type DeviceList = z.infer<typeof DeviceList>;

/** The answer to boot, stop, select and install. */
export const ActionReply = z.strictObject({
  ok: z.boolean(),
  text: z.string().max(500),
  /** On a refused boot: true means "ask the user, then repeat the request with ?confirm=1". */
  confirm: z.boolean().optional(),
});
export type ActionReply = z.infer<typeof ActionReply>;

/** A machine, by callsign and key fingerprint only. */
const Fingerprint = z.string().regex(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
const Callsign = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

/** One audit-log entry as the rig reports it: no users, hosts or paths. */
export const AuditRecord = z.strictObject({
  t: z.string().max(32),
  action: z.string().max(32),
  target: z.string().max(200),
  ok: z.boolean(),
  /** Which pinned Mac asked, by callsign; absent for older entries. */
  by: z.string().max(32).optional(),
});
export type AuditRecord = z.infer<typeof AuditRecord>;

const Bytes = z.number().int().nonnegative();

/**
 * A Mac's memory as Activity Monitor splits it. Used = app + wired + compressed; cached
 * files are freed on demand. Pressure is the kernel's own level, not a threshold of ours.
 */
export const HostMemory = z.strictObject({
  totalBytes: Bytes,
  appBytes: Bytes,
  wiredBytes: Bytes,
  compressedBytes: Bytes,
  cachedBytes: Bytes,
  swapUsedBytes: Bytes,
  pressure: z.enum(["normal", "warn", "critical"]),
});
export type HostMemory = z.infer<typeof HostMemory>;
export type MemoryPressure = HostMemory["pressure"];

/** One AVD's memory: what it was given, and what its emulator holds now (null when off). */
export const DeviceMemory = z.strictObject({
  avd: z.string().max(64),
  name: z.string().max(64),
  running: z.boolean(),
  usedBytes: Bytes.nullable(),
  configuredBytes: Bytes.nullable(),
  /** What it is expected to take, for a device with no configured size (a simulator). */
  expectedBytes: Bytes.optional(),
});
export type DeviceMemory = z.infer<typeof DeviceMemory>;

const Percent = z.number().min(0).max(6400);

/** One thing on the rig that mac-mobile-lab runs. Nothing else on the Mac is ever named. */
export const Workload = z.strictObject({
  /** An AVD name, "usb-<8 hex>", "build" or "system". Never a serial or a process name. */
  id: z.string().max(64),
  name: z.string().max(64),
  kind: z.enum(["emulator", "simulator", "usb", "build", "system"]),
  state: z.enum(["running", "connected", "working"]),
  memBytes: Bytes,
  /** Percent of one core, so a busy emulator can pass 100. Null when it has no process here. */
  cpuPct: Percent.nullable(),
  /** Null when the rig cannot attribute GPU use to it. */
  gpuPct: Percent.nullable(),
  /** Set only for the device the stream shows. */
  stream: z
    .strictObject({ fps: z.number().min(0).max(1000), mbps: z.number().min(0).max(1000) })
    .nullable(),
  upS: Bytes.nullable(),
});
export type Workload = z.infer<typeof Workload>;

const Cluster = z.strictObject({
  pct: Percent,
  mhz: z.number().int().nonnegative(),
  cores: z.number().int().nonnegative(),
});

/** CPU, GPU, power and heat from macmon. Absent on a rig that does not have it. */
export const Hardware = z.strictObject({
  chip: z.string().max(64),
  gpuCores: z.number().int().nonnegative().nullable(),
  p: Cluster,
  e: Cluster,
  gpu: z.strictObject({ pct: Percent, mhz: z.number().int().nonnegative() }),
  power: z.strictObject({
    cpuW: z.number().nonnegative(),
    gpuW: z.number().nonnegative(),
    /** The video encoder block; null where the chip does not report it. */
    mediaW: z.number().nonnegative().nullable(),
    totalW: z.number().nonnegative(),
  }),
  tempC: z.strictObject({ cpu: z.number().nullable(), gpu: z.number().nullable() }),
  fansRpm: z.number().int().nonnegative().nullable(),
});
export type Hardware = z.infer<typeof Hardware>;

/** How many emulators the rig's memory holds. See docs/PLAN.md for the sum. */
export const Capacity = z.strictObject({
  /** Running or booting emulators. USB phones never count. */
  running: z.number().int().nonnegative(),
  /** How many can run with a build running beside them. */
  comfortable: z.number().int().nonnegative(),
  /** How many fit before memory pressure. */
  max: z.number().int().nonnegative(),
  /** What the next emulator is expected to take. */
  footprintBytes: Bytes,
  baselineBytes: Bytes,
  reserveBytes: Bytes,
  devicesBytes: Bytes,
  totalBytes: Bytes,
});
export type Capacity = z.infer<typeof Capacity>;

/** GET /v1/activity: what the rig is doing now. Polled about once a second by an open page. */
export const Activity = z.strictObject({
  rig: Callsign,
  hardware: Hardware.nullable(),
  memory: HostMemory.nullable(),
  capacity: Capacity.nullable(),
  workloads: z.array(Workload).max(32),
});
export type Activity = z.infer<typeof Activity>;

/** GET /v1/rig: the rig's identity, health and recent activity. */
export const RigStatus = z.strictObject({
  rig: Callsign,
  version: z.string().max(32),
  key: Fingerprint,
  uptimeS: z.number().int().nonnegative(),
  source: z.string().max(32),
  /** CPU busy as a fraction (0..1) of all cores, from the 1-minute load average. */
  cpu: z.number().min(0).max(1),
  memUsedBytes: z.number().int().nonnegative(),
  memTotalBytes: z.number().int().nonnegative(),
  /** Added in M0 step 5; absent from an older mmld. */
  memory: HostMemory.optional(),
  emulators: z.array(DeviceMemory).max(64).optional(),
  peers: z.array(z.strictObject({ name: Callsign, key: Fingerprint })).max(32),
  /** Newest first. */
  activity: z.array(AuditRecord).max(50),
});
export type RigStatus = z.infer<typeof RigStatus>;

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
/** A batch of device log lines, rig -> Mac. */
const Log = z.strictObject({
  type: z.literal("log"),
  lines: z.array(LogLine).max(LIMITS.logLinesPerMessage),
});
/** Turn the device to an orientation. */
const Rotate = z.strictObject({
  type: z.literal("rotate"),
  to: z.enum(["portrait", "landscape"]),
});
/** Fold or unfold a foldable device. */
const SetPosture = z.strictObject({
  type: z.literal("posture"),
  to: Posture,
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
/**
 * An Android application id or an iOS bundle id. The device's adapter checks it again
 * against its own platform's rule.
 */
const PackageName = z
  .string()
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_-]+)+$/);
/** Act on one installed app. */
const AppAction = z.strictObject({
  type: z.literal("app"),
  action: z.enum(["launch", "stop", "clear", "uninstall"]),
  package: PackageName,
});
/** Something the user should see, rig -> Mac: an action's result or a failure. */
const Notice = z.strictObject({
  type: z.literal("notice"),
  level: z.enum(["info", "error"]),
  text: z.string().max(500),
});
/** Which device the stream now shows, rig -> Mac; null when it shows none. */
const ActiveDevice = z.strictObject({
  type: z.literal("device"),
  avd: AvdName.nullable(),
});

/** Show this device on this connection (null: none). Each viewer chooses for itself. */
const SelectDevice = z.strictObject({
  type: z.literal("select"),
  avd: AvdName.nullable(),
});
/**
 * Whether this connection may drive the device it shows, rig -> Mac. A Mac on Thunderbolt
 * drives a device before a Mac on the network does; the others watch. Sent when it changes.
 */
const Drive = z.strictObject({
  type: z.literal("drive"),
  allowed: z.boolean(),
});

/** JSON messages on the /v1/stream WebSocket. Video frames travel as binary messages. */
export const ControlMessage = z.discriminatedUnion("type", [
  Ping,
  Pong,
  Touch,
  Key,
  Log,
  Rotate,
  SetPosture,
  OpenUrl,
  AppAction,
  Notice,
  ActiveDevice,
  SelectDevice,
  Drive,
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
 * Binary video frame on /v1/stream, rig -> Mac:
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

export * from "./pairing.ts";
