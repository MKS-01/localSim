import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Device } from "@localsim/protocol";
import { type EncodedFrame, ScrcpyVideo } from "@localsim/stream";
import type { ActionResult } from "../android/adb.ts";
import { type DeviceManager, type DeviceSession, OpenError } from "../port.ts";
import { installError, unpackApp } from "./app.ts";
import { simInput } from "./input.ts";
import { LOG_PREDICATE, simLogs } from "./logs.ts";
import { parseSimulators, run, type Simulator, simAppArgs, simUrlArgs } from "./simctl.ts";

export interface IosOptions {
  /** Xcode's Contents/Developer. Without one the rig simply has no simulators. */
  developerDir: string;
  /** The built native/lsim-helper. */
  helper: string;
  box: number;
  bootTimeoutMs?: number;
}

/**
 * What one booted simulator takes, until it can be measured. iOS 27 runs some 280 processes:
 * 10 GiB settled and 14 GiB just after a first boot, on the rig (docs/PLAN.md).
 */
export const SIMULATOR_BYTES = 10 * 1024 ** 3;
/** A young simulator is still growing, so its reading would let one boot too many through. */
const SETTLE_S = 60;

interface Usage {
  udid: string;
  memBytes: number;
  cpuMs: number;
  upS: number;
}

const done = (text: string): ActionResult => ({ ok: true, text });
const fail = (text: string): ActionResult => ({ ok: false, text });

/** Shares one call between callers for `ms`: three pages may poll at once. */
function shared<T>(ms: number, fn: () => Promise<T>) {
  let at = 0;
  let last: Promise<T> | null = null;
  return {
    get(): Promise<T> {
      if (!last || Date.now() - at > ms) {
        at = Date.now();
        last = fn();
        last.catch(() => {
          last = null;
        });
      }
      return last;
    },
    drop() {
      last = null;
    },
  };
}

/** iOS simulators on this rig, in the device set of the user lsimd runs as (_lsim). */
export function iosDevices(o: IosOptions): DeviceManager {
  const simctl = join(o.developerDir, "usr/bin/simctl");
  const env = { ...process.env, DEVELOPER_DIR: o.developerDir };
  const sim = (args: string[], timeoutMs?: number) => run([simctl, ...args], env, timeoutMs);
  const transient = new Map<string, "booting" | "stopping">();

  const listed = shared(1000, async (): Promise<Simulator[]> => {
    if (!existsSync(simctl)) return [];
    const r = await sim(["list", "devices", "-j"], 15_000);
    return r.ok ? parseSimulators(r.text) : [];
  });
  const stateOf = (s: Simulator) => transient.get(s.id) ?? s.state;
  const find = async (id: string) => (await listed.get()).find((s) => s.id === id);

  let before = new Map<string, { cpuMs: number; at: number; pct: number | null }>();
  const measured = shared(900, async () => {
    const live = (await listed.get()).filter((s) => s.state !== "off");
    if (live.length === 0 || !existsSync(o.helper))
      return new Map<string, Usage & { pct: number | null }>();
    const r = await run([o.helper, "usage", ...live.map((s) => s.udid)], env, 10_000);
    const rows = r.ok ? (JSON.parse(r.text) as Usage[]) : [];
    const now = Date.now();
    const next: typeof before = new Map();
    const out = new Map<string, Usage & { pct: number | null }>();
    for (const u of rows) {
      // CPU is what was used since the last reading; processes that ended take theirs along.
      const prev = before.get(u.udid);
      const pct = prev
        ? Math.max(0, Math.round(((u.cpuMs - prev.cpuMs) / Math.max(1, now - prev.at)) * 100))
        : null;
      next.set(u.udid, { cpuMs: u.cpuMs, at: now, pct });
      out.set(u.udid, { ...u, pct });
    }
    before = next;
    return out;
  });

  function settle(id: string, work: Promise<unknown>) {
    void work
      .catch(() => {})
      .finally(() => {
        transient.delete(id);
        listed.drop();
      });
  }

  return {
    async list(): Promise<Device[]> {
      return (await listed.get()).map((s) => ({
        avd: s.id,
        name: s.name,
        platform: "ios" as const,
        kind: "simulator" as const,
        os: s.os,
        api: null,
        abi: "arm64",
        state: stateOf(s),
      }));
    },

    async memory() {
      const use = await measured.get();
      return (await listed.get()).map((s) => {
        const u = use.get(s.udid);
        const settled = u && stateOf(s) === "running" && u.upS >= SETTLE_S;
        return {
          avd: s.id,
          name: s.name,
          running: stateOf(s) !== "off",
          usedBytes: settled ? u.memBytes : null,
          configuredBytes: null,
          expectedBytes: SIMULATOR_BYTES,
        };
      });
    },

    async workloads() {
      const use = await measured.get();
      return (await listed.get()).flatMap((s) => {
        const u = use.get(s.udid);
        if (!u) return [];
        return {
          id: s.id,
          name: s.name,
          kind: "simulator" as const,
          state: "running" as const,
          memBytes: u.memBytes,
          cpuPct: u.pct === null ? null : Math.min(6400, u.pct),
          gpuPct: null,
          upS: u.upS,
        };
      });
    },

    async boot(id) {
      const s = await find(id);
      if (!s) return fail(`No device named ${id} on this rig.`);
      if (stateOf(s) !== "off") return fail(`${s.name} is already running.`);
      transient.set(id, "booting");
      const r = await sim(["boot", s.udid]);
      if (!r.ok) {
        transient.delete(id);
        listed.drop();
        return fail(`${s.name} did not start. Run lsim doctor to check Xcode on the rig.`);
      }
      const limit = o.bootTimeoutMs ?? 180_000;
      settle(
        id,
        sim(["bootstatus", s.udid], limit).then(async (up) => {
          // Killed at the limit: a half-booted simulator would hold its memory for nothing.
          if (!up.ok) await sim(["shutdown", s.udid]);
        }),
      );
      return done(`Booting ${s.name}.`);
    },

    async stop(id) {
      const s = await find(id);
      if (!s || stateOf(s) !== "running") return fail(`${s?.name ?? id} is not running.`);
      transient.set(id, "stopping");
      settle(id, sim(["shutdown", s.udid]));
      return done(`Stopping ${s.name}.`);
    },

    async open(id): Promise<DeviceSession | null> {
      const s = await find(id);
      if (!s || stateOf(s) !== "running") return null;
      if (!existsSync(o.helper)) {
        throw new OpenError("The rig has no lsim-helper. Run lsim rig deploy to build it.");
      }
      const proc = Bun.spawn([o.helper, "sim", s.udid, "--box", String(o.box)], {
        env,
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
      let open = true;
      const send = (line: string) => {
        if (!open) return;
        proc.stdin.write(`${line}\n`);
        proc.stdin.flush();
      };
      const why = new Response(proc.stderr).text();
      async function* video(): AsyncGenerator<EncodedFrame> {
        const parser = new ScrcpyVideo();
        for await (const chunk of proc.stdout) yield* parser.push(chunk);
        if (!open) return;
        open = false;
        const last = (await why).trim().split("\n").pop()?.replace("lsim-helper: ", "");
        throw new Error(last?.slice(0, 200) || "the simulator's screen closed");
      }
      const logs = simLogs(
        // biome-ignore format: one command line
        [simctl, "spawn", s.udid, "log", "stream", "--style", "ndjson", "--level", "debug", "--predicate", LOG_PREDICATE],
        env,
      );
      return {
        video: video(),
        input: simInput(send),
        logs: logs.lines,
        actions: {
          async rotate(to) {
            send(`r ${to}`);
            return done(`Turned to ${to}. An app that supports only one way up stays as it is.`);
          },
          async openUrl(url) {
            const args = simUrlArgs(s.udid, url);
            if (!args) return fail("That URL is not allowed.");
            const r = await sim(args);
            return r.ok ? done(`Opened ${url}`) : fail("No app on this simulator opens that URL.");
          },
          async app(action, bundle) {
            if (action === "clear") {
              return fail("iOS cannot clear one app's data. Uninstall it and install it again.");
            }
            const args = simAppArgs(action, s.udid, bundle);
            if (!args) return fail("That bundle id is not allowed.");
            // simctl reports success for uninstalling an app that was never there.
            const there = await sim(["get_app_container", s.udid, bundle]);
            if (!there.ok) return fail(`${bundle} is not installed on this simulator.`);
            const r = await sim(args);
            if (!r.ok && /nothing to terminate/.test(r.text))
              return fail(`${bundle} is not running.`);
            if (!r.ok) return fail(`iOS refused to ${action} ${bundle}.`);
            const verb = { launch: "Launched", stop: "Stopped", uninstall: "Uninstalled" };
            return done(`${verb[action]} ${bundle}.`);
          },
        },
        close() {
          open = false;
          proc.stdin.end(); // the helper leaves when its input closes
          logs.stop();
        },
      };
    },

    async install(id, zip) {
      const s = await find(id);
      if (!s || stateOf(s) !== "running")
        return fail(`${s?.name ?? id} is not running. Boot it first.`);
      const app = await unpackApp(zip);
      if (!app.ok) return fail(app.text);
      try {
        const r = await sim(["install", s.udid, app.app], 180_000);
        return r.ok ? done(`Installed on ${s.name}.`) : fail(installError(r));
      } finally {
        app.done();
      }
    },
  };
}
