import type { Capacity, DeviceMemory, MemoryPressure } from "@localsim/protocol";

const GIB = 1024 ** 3;
// Assumed until measured on the rig; the sum is in docs/PLAN.md. Memory pressure, read
// separately, overrides these whenever the kernel disagrees.
export const BASELINE_BYTES = 4 * GIB; // macOS and lsimd at idle
export const OVERHEAD_BYTES = Math.round(1.3 * GIB); // QEMU, GPU buffers, encoder, on top of AVD RAM
export const RESERVE_BYTES = 8 * GIB; // what a Gradle build needs beside the devices

/** What one more emulator is expected to take: its AVD RAM plus the overhead. */
export const footprint = (avdRamBytes: number | null): number =>
  (avdRamBytes ?? 4 * GIB) + OVERHEAD_BYTES;

/** The same for any device: a simulator says itself, having no configured size. */
export const expectedBytes = (
  m: Pick<DeviceMemory, "configuredBytes" | "expectedBytes"> | undefined,
): number => m?.expectedBytes ?? footprint(m?.configuredBytes ?? null);

export interface CapacityInput {
  totalBytes: number;
  /** Memory held by each running or booting device: measured, else its estimate. */
  runningBytes: readonly number[];
  /** What the next device is expected to take. */
  nextBytes: number;
  pressure: MemoryPressure;
}

/**
 * How many devices the rig holds. Comfortable leaves a build's reserve free; max leaves
 * none. Footprints are summed, not counted, so a foldable takes more than a phone.
 */
export function capacity(i: CapacityInput): Capacity {
  const used = i.runningBytes.reduce((a, b) => a + b, 0);
  const running = i.runningBytes.length;
  const budget = Math.max(0, i.totalBytes - BASELINE_BYTES);
  const next = Math.max(1, i.nextBytes);
  const room = (free: number) => Math.max(0, running + Math.floor(free / next));
  let max = room(budget - used);
  let comfortable = Math.min(max, room(budget - RESERVE_BYTES - used));
  // The kernel's word beats the estimate.
  if (i.pressure !== "normal") comfortable = Math.min(comfortable, running);
  if (i.pressure === "critical") max = Math.min(max, running);
  return {
    running,
    comfortable,
    max,
    footprintBytes: next,
    baselineBytes: BASELINE_BYTES,
    reserveBytes: RESERVE_BYTES,
    devicesBytes: used,
    totalBytes: i.totalBytes,
  };
}

/** What booting one more device should do: go ahead, ask first, or refuse. */
export function bootGuard(c: Capacity): "ok" | "warn" | "refuse" {
  if (c.running >= c.max) return "refuse";
  if (c.running >= c.comfortable) return "warn";
  return "ok";
}
