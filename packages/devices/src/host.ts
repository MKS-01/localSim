import { totalmem } from "node:os";
import type { HostMemory, MemoryPressure } from "@localsim/protocol";

/** kern.memorystatus_vm_pressure_level: 1 normal, 2 warn, 4 critical. */
const PRESSURE: Record<string, MemoryPressure> = { "1": "normal", "2": "warn", "4": "critical" };

/**
 * Splits memory the way Activity Monitor does, from `vm_stat` and two sysctls:
 * app = anonymous − purgeable, cached = file-backed + purgeable.
 */
export function parseHostMemory(
  vmStat: string,
  totalBytes: number,
  pressureLevel: string,
  swapUsage: string,
): HostMemory {
  const page = Number(/page size of (\d+) bytes/.exec(vmStat)?.[1] ?? 16384);
  const pages = (label: string) => {
    const m = new RegExp(`^"?${label}"?:\\s+(\\d+)`, "m").exec(vmStat);
    return Number(m?.[1] ?? 0) * page;
  };
  const purgeable = pages("Pages purgeable");
  const mib = /used = ([\d.]+)M/.exec(swapUsage)?.[1];
  return {
    totalBytes,
    appBytes: Math.max(0, pages("Anonymous pages") - purgeable),
    wiredBytes: pages("Pages wired down"),
    compressedBytes: pages("Pages occupied by compressor"),
    cachedBytes: pages("File-backed pages") + purgeable,
    swapUsedBytes: mib ? Math.round(Number(mib) * 1024 * 1024) : 0,
    pressure: PRESSURE[pressureLevel.trim()] ?? "normal",
  };
}

async function out(cmd: string[]): Promise<string> {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const [text] = await Promise.all([new Response(p.stdout).text(), p.exited]);
  return text;
}

/** This Mac's memory now. Null off macOS or when the tools fail. */
export async function readHostMemory(): Promise<HostMemory | null> {
  if (process.platform !== "darwin") return null;
  try {
    const [vm, level, swap] = await Promise.all([
      out(["/usr/bin/vm_stat"]),
      out(["/usr/sbin/sysctl", "-n", "kern.memorystatus_vm_pressure_level"]),
      out(["/usr/sbin/sysctl", "-n", "vm.swapusage"]),
    ]);
    return vm.includes("page size") ? parseHostMemory(vm, totalmem(), level, swap) : null;
  } catch {
    return null;
  }
}

/** Resident memory of each pid, in bytes; pids that are gone are left out. */
export async function residentBytes(pids: readonly number[]): Promise<Map<number, number>> {
  const ok = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (ok.length === 0) return new Map();
  const text = await out(["/bin/ps", "-o", "pid=,rss=", "-p", ok.join(",")]).catch(() => "");
  return new Map(
    text
      .trim()
      .split("\n")
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter(([pid, kb]) => Number.isInteger(pid) && Number.isFinite(kb))
      .map(([pid, kb]) => [pid as number, (kb as number) * 1024]),
  );
}

/** ps's elapsed time, [[dd-]hh:]mm:ss, in seconds. */
export function parseEtime(t: string): number | null {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(t);
  if (!m) return null;
  const [, d, h, mi, se] = m.map((x) => Number(x ?? 0));
  return (d ?? 0) * 86400 + (h ?? 0) * 3600 + (mi ?? 0) * 60 + (se ?? 0);
}

export interface ProcessStat {
  rssBytes: number;
  /** Percent of one core. */
  cpuPct: number;
  upS: number | null;
}

/** Memory, CPU and uptime of each pid; pids that are gone are left out. */
export async function processStats(pids: readonly number[]): Promise<Map<number, ProcessStat>> {
  const ok = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (ok.length === 0) return new Map();
  const text = await out(["/bin/ps", "-o", "pid=,rss=,pcpu=,etime=", "-p", ok.join(",")]).catch(
    () => "",
  );
  const stats = new Map<number, ProcessStat>();
  for (const line of text.trim().split("\n")) {
    const [pid, kb, cpu, etime] = line.trim().split(/\s+/);
    if (!Number.isInteger(Number(pid)) || !Number.isFinite(Number(kb))) continue;
    stats.set(Number(pid), {
      rssBytes: Number(kb) * 1024,
      cpuPct: Number(cpu) || 0,
      upS: parseEtime(etime ?? ""),
    });
  }
  return stats;
}
