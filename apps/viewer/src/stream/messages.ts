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
  message: Extract<ControlMessage, { type: "touch" | "key" | "rotate" | "openUrl" | "app" }>;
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

export type WorkerOut = StatsMessage | LogsMessage | ShotMessage | NoticeMessage;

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
  codec: string | null;
  dropped: number;
  error: string | null;
  /** Why the last connection closed, when the rig is not linked. */
  reason: string | null;
}
