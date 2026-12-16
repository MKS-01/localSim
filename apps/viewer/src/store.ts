import { create } from "zustand";
import type { StatsMessage } from "./stream/messages.ts";

interface ViewerState {
  rig: string | null;
  stats: StatsMessage | null;
  setRig(rig: string): void;
  setStats(stats: StatsMessage): void;
}

/** Only slow-changing state lives here: per-frame work stays in the worker. */
export const useViewer = create<ViewerState>((set) => ({
  rig: null,
  stats: null,
  setRig: (rig) => set({ rig }),
  setStats: (stats) => set({ stats }),
}));
