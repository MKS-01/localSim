import type { ControlMessage, LogLine } from "@localsim/protocol";

/** Messages between the main thread and the stream worker. */

export type StreamStatus = "connecting" | "waiting" | "streaming" | "lost" | "unsupported";

export interface StartMessage {
  type: "start";
  canvas: OffscreenCanvas;
  url: string;
}

/** Device log lines, worker -> page. */
export interface LogsMessage {
  type: "logs";
  lines: LogLine[];
}

/** Input from the page, forwarded by the worker as a control message. */
export interface InputMessage {
  type: "input";
  message: Extract<
    ControlMessage,
    { type: "touch" | "key" | "rotate" | "posture" | "openUrl" | "app" | "select" }
  >;
}

/** Page -> worker: reconnect the stream now, as a page reload would. */
export interface ResyncRequest {
  type: "resync";
}

/** Worker -> page: the stream reconnected; the rig resends its log history. */
export interface ResyncedMessage {
  type: "resynced";
}

/** Page -> worker: capture the current picture as a PNG. */
export interface ShotRequest {
  type: "shot";
}

/** Worker -> page: the PNG, or null when nothing has been drawn yet. */
export interface ShotMessage {
  type: "shot";
  png: Blob | null;
}

/** Worker -> page: the rig's answer to a device action. */
export interface NoticeMessage {
  type: "notice";
  level: "info" | "error";
  text: string;
}

/** Worker -> page: which device the stream now shows (null: none). */
export interface DeviceMessage {
  type: "device";
  avd: string | null;
}

/** Worker -> page: whether this Mac may drive the device it shows (a Thunderbolt Mac drives first). */
export interface DriveMessage {
  type: "drive";
  allowed: boolean;
}

export type WorkerOut =
  | StatsMessage
  | LogsMessage
  | ShotMessage
  | NoticeMessage
  | DeviceMessage
  | DriveMessage
  | ResyncedMessage;

export interface StatsMessage {
  type: "stats";
  status: StreamStatus;
  fps: number;
  /** Mean time from handing a frame to the decoder to drawing it, in ms. */
  decodeMs: number | null;
  /** Round trip browser -> proxy -> rig and back, in ms. */
  rttMs: number | null;
  width: number;
  height: number;
  /** How long the shown device has gone without a first picture, in ms (0 once one is drawn). */
  waitingMs: number;
  /** Automatic reconnects since the device was shown. */
  resyncs: number;
  codec: string | null;
  dropped: number;
  error: string | null;
  /** Why the last connection closed, when the rig is not linked. */
  reason: string | null;
}
