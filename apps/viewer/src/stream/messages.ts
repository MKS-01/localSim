/** Messages between the main thread and the stream worker. */

export type StreamStatus = "connecting" | "waiting" | "streaming" | "lost" | "unsupported";

export interface StartMessage {
  type: "start";
  canvas: OffscreenCanvas;
  url: string;
}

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
}
