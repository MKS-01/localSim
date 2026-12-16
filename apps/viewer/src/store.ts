import type { LogLine } from "@localsim/protocol";
import { create } from "zustand";
import type { StatsMessage } from "./stream/messages.ts";

export type Page = "devices" | "builds" | "rigs";
export type PanelTab = "logs" | "inspect" | "app";

interface ViewerState {
  rig: string | null;
  stats: StatsMessage | null;
  page: Page;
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
