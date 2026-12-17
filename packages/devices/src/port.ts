import type { Device, DeviceMemory, LogLine, Posture } from "@localsim/protocol";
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
  pictures: AsyncIterable<RawFrame>;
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
  /** Starts booting and returns at once; list() shows "booting" until it is ready. */
  boot(avd: string): Promise<ActionResult>;
  stop(avd: string): Promise<ActionResult>;
  /** Null when the device is not running. */
  open(avd: string): Promise<DeviceSession | null>;
  /** Installs an APK already written to a private file on the rig. */
  install(avd: string, apkPath: string): Promise<ActionResult>;
}
