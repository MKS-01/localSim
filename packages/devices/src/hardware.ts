import type { Hardware } from "@localsim/protocol";

type Json = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const orNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const pair = (v: unknown): [number, number] => (Array.isArray(v) ? [num(v[0]), num(v[1])] : [0, 0]); // [MHz, busy fraction]

/** One line of `macmon pipe --soc-info`, or null when it is not one. */
export function parseMacmon(line: string): Hardware | null {
  let d: Json;
  try {
    d = JSON.parse(line) as Json;
  } catch {
    return null;
  }
  if (typeof d !== "object" || d === null || !("pcpu_usage" in d)) return null;
  const soc = (d.soc ?? {}) as Json;
  const temp = (d.temp ?? {}) as Json;
  const fans = Array.isArray(d.fans) ? (d.fans as Json[]) : [];
  const [pMhz, pBusy] = pair(d.pcpu_usage);
  const [eMhz, eBusy] = pair(d.ecpu_usage);
  const [gMhz, gBusy] = pair(d.gpu_usage);
  const pct = (f: number) => Math.round(f * 1000) / 10;
  const w = (v: unknown) => Math.round(num(v) * 10) / 10;
  return {
    chip: typeof soc.chip_name === "string" ? soc.chip_name.slice(0, 64) : "Apple silicon",
    gpuCores: orNull(soc.gpu_cores),
    p: { pct: pct(pBusy), mhz: Math.round(pMhz), cores: num(soc.pcpu_cores) },
    e: { pct: pct(eBusy), mhz: Math.round(eMhz), cores: num(soc.ecpu_cores) },
    gpu: { pct: pct(gBusy), mhz: Math.round(gMhz) },
    power: {
      cpuW: w(d.cpu_power),
      gpuW: w(d.gpu_power),
      mediaW: d.media_power === null || d.media_power === undefined ? null : w(d.media_power),
      totalW: w(d.all_power ?? d.sys_power),
    },
    tempC: {
      cpu: orNull(temp.cpu_temp_avg) === null ? null : Math.round(num(temp.cpu_temp_avg)),
      gpu: orNull(temp.gpu_temp_avg) === null ? null : Math.round(num(temp.gpu_temp_avg)),
    },
    fansRpm: fans.length > 0 ? Math.round(Math.max(...fans.map((f) => num(f.rpm)))) : null,
  };
}

export interface Sampler {
  /** The newest sample; starts macmon if it is not running. Null if it never answers. */
  latest(): Promise<Hardware | null>;
  stop(): void;
}

/**
 * Keeps macmon running only while someone asks. Each latest() call is a heartbeat; with no
 * heartbeat for `idleMs` the process is stopped, so a rig nobody is watching samples nothing.
 */
export function macmonSampler(bin: string, idleMs = 6000, intervalMs = 1000): Sampler {
  let proc: ReturnType<typeof Bun.spawn> | null = null;
  let last: Hardware | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let broken = false;

  function stop() {
    proc?.kill();
    proc = null;
    last = null;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function start() {
    let p: ReturnType<typeof Bun.spawn>;
    try {
      p = Bun.spawn([bin, "pipe", "--soc-info", "-i", String(intervalMs)], {
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
      });
    } catch {
      broken = true; // not installed: say so once, quietly, and answer null
      return;
    }
    proc = p;
    void (async () => {
      let buf = "";
      const decoder = new TextDecoder();
      for await (const chunk of p.stdout as ReadableStream<Uint8Array>) {
        buf += decoder.decode(chunk, { stream: true });
        let nl = buf.indexOf("\n");
        while (nl >= 0) {
          const h = parseMacmon(buf.slice(0, nl));
          if (h) last = h;
          buf = buf.slice(nl + 1);
          nl = buf.indexOf("\n");
        }
      }
      if (proc === p) proc = null; // macmon ended on its own; the next call starts it again
    })();
  }

  return {
    async latest() {
      if (broken) return null;
      if (timer) clearTimeout(timer);
      timer = setTimeout(stop, idleMs);
      if (!proc) start();
      for (let i = 0; i < 30 && !last && proc; i++) await Bun.sleep(100);
      return last;
    },
    stop,
  };
}
