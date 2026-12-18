import type { Device, LogLine, Posture } from "@localsim/protocol";
import { create } from "zustand";
import type { StatsMessage } from "./stream/messages.ts";

export type Page = "devices" | "builds" | "rigs";
/** Devices page: the list, or one device's live screen. */
export type DevicesView = "list" | "device";
export type PanelTab = "logs" | "inspect" | "app";

interface ViewerState {
  rig: string | null;
  stats: StatsMessage | null;
  page: Page;
  view: DevicesView;
  /** The rig's devices from the last poll; null before the first answer. */
  devices: Device[] | null;
  /** Why the last device list failed, or null when it worked. */
  devicesError: string | null;
  setDevicesError(why: string | null): void;
  /** The device the stream shows, as the rig last said. */
  shown: string | null;
  /** The last posture set on each foldable, by AVD; a foldable boots open. */
  postures: Record<string, Posture>;
  setPosture(avd: string, posture: Posture): void;
  setDevices(devices: Device[] | null): void;
  setShown(avd: string | null): void;
  /** False while a Mac on Thunderbolt drives the shown device: this one watches. */
  driving: boolean;
  setDriving(driving: boolean): void;
  setView(view: DevicesView): void;
  tab: PanelTab;
  logs: LogLine[];
  /** The latest answer to a device action, shown under the toolbar. */
  notice: { level: "info" | "error"; text: string; at: number } | null;
  setNotice(level: "info" | "error", text: string): void;
  addLogs(lines: LogLine[]): void;
  clearLogs(): void;
  setRig(rig: string): void;
  setStats(stats: StatsMessage): void;
  setPage(page: Page): void;
  setTab(tab: PanelTab): void;
}

const MAX_LOGS = 2000;

/** Only slow-changing state lives here: per-frame work stays in the worker. */
export const useViewer = create<ViewerState>((set) => ({
  rig: null,
  stats: null,
  page: "devices",
  view: "list",
  devices: null,
  devicesError: null,
  setDevicesError: (devicesError) => set({ devicesError }),
  shown: null,
  postures: {},
  setPosture: (avd, posture) => set((s) => ({ postures: { ...s.postures, [avd]: posture } })),
  setDevices: (devices) => set({ devices }),
  // A device that goes away takes its logs with it.
  setShown: (shown) => set((s) => (s.shown === shown ? {} : { shown, logs: [] })),
  driving: true,
  setDriving: (driving) => set({ driving }),
  setView: (view) => set({ view }),
  tab: "logs",
  logs: [],
  notice: null,
  setNotice: (level, text) => set({ notice: { level, text, at: Date.now() } }),
  // Bounded: a chatty device must not grow the page without limit.
  addLogs: (lines) => set((s) => ({ logs: [...s.logs, ...lines].slice(-MAX_LOGS) })),
  clearLogs: () => set({ logs: [] }),
  setRig: (rig) => set({ rig }),
  setStats: (stats) => set({ stats }),
  setPage: (page) => set({ page }),
  setTab: (tab) => set({ tab }),
}));
