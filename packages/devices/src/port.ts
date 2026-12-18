import type { Device, DeviceMemory, LogLine, Posture, Workload } from "@localsim/protocol";
import type { EncodedFrame } from "@localsim/stream";
import type { ActionResult, AppAction } from "./android/adb.ts";
import type { RawFrame } from "./android/emulator.ts";

/** What lsimd can do to the device it is showing. */
export interface DeviceInput {
  touch(id: number, x: number, y: number, down: boolean): void;
  key(key: string): void;
}

export interface DeviceActions {
  rotate(to: "portrait" | "landscape"): Promise<ActionResult>;
  /** Foldables only. */
  posture?(to: Posture): Promise<ActionResult>;
  openUrl(url: string): Promise<ActionResult>;
  app(action: AppAction, pkg: string): Promise<ActionResult>;
}

/** One running device opened for viewing: its pictures, input, actions and log. */
export interface DeviceSession {
  /** Raw pictures that lsimd encodes. A device that already sends H.264 gives `video` instead. */
  pictures?: AsyncIterable<RawFrame>;
  video?: AsyncIterable<EncodedFrame>;
  input: DeviceInput;
  actions: DeviceActions;
  logs: AsyncIterable<LogLine>;
  close(): void;
}

/**
 * The device port: lsimd talks to every platform through this. Nothing boots on its own;
 * a device runs only after boot().
 */
export interface DeviceManager {
  list(): Promise<Device[]>;
  /** Each device's configured RAM, and what its emulator holds now when it runs. */
  memory?(): Promise<DeviceMemory[]>;
  /** One row per device that is running here, for the Activity page (no stream figures). */
  workloads?(): Promise<Omit<Workload, "stream">[]>;
  /** Starts booting and returns at once; list() shows "booting" until it is ready. */
  boot(avd: string): Promise<ActionResult>;
  stop(avd: string): Promise<ActionResult>;
  /** Null when the device is not running. */
  open(avd: string): Promise<DeviceSession | null>;
  /** Installs an APK already written to a private file on the rig. */
  install(avd: string, apkPath: string): Promise<ActionResult>;
}

/** A device that could not be opened, in words safe to show the user (no paths, no serials). */
export class OpenError extends Error {}
