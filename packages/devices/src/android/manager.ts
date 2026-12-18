import { join } from "node:path";
import type { Device, DeviceMemory } from "@localsim/protocol";
import { processStats, residentBytes } from "../host.ts";
import type { DeviceManager, DeviceSession } from "../port.ts";
import { type ActionResult, adbRun, appArgs, openUrlArgs } from "./adb.ts";
import { AVD_NAME, avdRamBytes, emulatorArgs, freePorts, listAvds } from "./avd.ts";
import { type RunningEmulator, runningEmulators } from "./discovery.ts";
import { emulatorFrames } from "./emulator.ts";
import { emulatorInput } from "./input.ts";
import { logcatLines } from "./logcat.ts";

export interface AndroidOptions {
  /** _lsim's home: AVDs live in <home>/.android/avd, discovery files under Library. */
  home: string;
  sdk: string;
  /** Frames are scaled to fit this box. */
  box: number;
  /** How long a boot may take before it counts as failed. */
  bootTimeoutMs?: number;
}

const done = (text: string): ActionResult => ({ ok: true, text });
const fail = (text: string): ActionResult => ({ ok: false, text });

/** Android emulators on this rig, run as the user lsimd runs as (_lsim). */
export function androidDevices(o: AndroidOptions): DeviceManager {
  const adb = join(o.sdk, "platform-tools/adb");
  const emulator = join(o.sdk, "emulator/emulator");
  const protoPath = join(o.sdk, "emulator/lib/emulator_controller.proto");
  const bootTimeout = o.bootTimeoutMs ?? 180_000;
  // Only what lsimd is in the middle of; everything else is read from the system.
  const transient = new Map<string, "booting" | "stopping">();

  const running = (avd: string): RunningEmulator | undefined =>
    runningEmulators(o.home).find((e) => e.avd === avd);
  const serial = (e: RunningEmulator) => `emulator-${e.consolePort ?? 5554}`;
  const known = (avd: string) => AVD_NAME.test(avd) && listAvds(o.home).some((a) => a.avd === avd);

  async function bootCompleted(e: RunningEmulator): Promise<boolean> {
    const r = await adbRun(adb, serial(e), ["shell", "getprop sys.boot_completed"]);
    return r.ok && r.text.trim() === "1";
  }

  async function waitFor(check: () => Promise<boolean>, ms: number): Promise<boolean> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await check().catch(() => false)) return true;
      await Bun.sleep(2000);
    }
    return false;
  }

  return {
    async list(): Promise<Device[]> {
      const live = new Set(runningEmulators(o.home).map((e) => e.avd));
      return listAvds(o.home).map((a) => ({
        ...a,
        platform: "android" as const,
        state: transient.get(a.avd) ?? (live.has(a.avd) ? "running" : "off"),
      }));
    },

    async memory(): Promise<DeviceMemory[]> {
      const live = runningEmulators(o.home);
      const rss = await residentBytes(live.flatMap((e) => (e.pid ? [e.pid] : [])));
      return listAvds(o.home).map((a) => {
        const e = live.find((x) => x.avd === a.avd);
        return {
          avd: a.avd,
          name: a.name,
          running: !!e,
          usedBytes: e?.pid ? (rss.get(e.pid) ?? null) : null,
          configuredBytes: avdRamBytes(o.home, a.avd),
        };
      });
    },

    async workloads() {
      const live = runningEmulators(o.home);
      const stats = await processStats(live.flatMap((e) => (e.pid ? [e.pid] : [])));
      const avds = listAvds(o.home);
      return live.map((e) => {
        const st = e.pid ? stats.get(e.pid) : undefined;
        return {
          id: e.avd,
          name: avds.find((a) => a.avd === e.avd)?.name ?? e.avd,
          kind: "emulator" as const,
          state: "running" as const,
          memBytes: st?.rssBytes ?? 0,
          cpuPct: st ? Math.round(st.cpuPct) : null,
          gpuPct: null, // macOS does not attribute GPU time to a process without root
          upS: st?.upS ?? null,
        };
      });
    },

    async boot(avd) {
      if (!known(avd)) return fail(`No device named ${avd} on this rig.`);
      if (transient.has(avd) || running(avd)) return fail(`${avd} is already running.`);
      const used = runningEmulators(o.home).flatMap((e) => (e.consolePort ? [e.consolePort] : []));
      const ports = freePorts(used);
      const args = ports && emulatorArgs(avd, ports);
      if (!args) return fail("No free emulator port on this rig.");
      transient.set(avd, "booting");
      const proc = Bun.spawn([emulator, ...args], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
        env: { ...process.env, ANDROID_SDK_ROOT: o.sdk, ANDROID_HOME: o.sdk },
      });
      proc.unref(); // the emulator outlives an lsimd restart
      void waitFor(async () => {
        const e = running(avd);
        return !!e && (await bootCompleted(e));
      }, bootTimeout).then((ok) => {
        transient.delete(avd);
        if (!ok) proc.kill();
      });
      return done(`Booting ${avd}.`);
    },

    async stop(avd) {
      const e = running(avd);
      if (!e || transient.get(avd) === "stopping") return fail(`${avd} is not running.`);
      transient.set(avd, "stopping");
      const r = await adbRun(adb, serial(e), ["emu", "kill"]);
      if (!r.ok) {
        transient.delete(avd);
        return r;
      }
      void waitFor(async () => !running(avd), 30_000).then(() => transient.delete(avd));
      return done(`Stopping ${avd}.`);
    },

    async open(avd): Promise<DeviceSession | null> {
      const e = running(avd);
      if (!e || transient.has(avd)) return null;
      const s = serial(e);
      const input = await emulatorInput({ protoPath, port: e.grpcPort, token: e.grpcToken });
      async function* pictures() {
        for await (const f of emulatorFrames({
          protoPath,
          port: e?.grpcPort ?? 0,
          token: e?.grpcToken ?? "",
          box: o.box,
        })) {
          input.setFrame(f); // touches follow the picture's shape and the fold
          yield f;
        }
      }
      return {
        pictures: pictures(),
        input,
        logs: logcatLines(adb, s),
        actions: {
          async rotate(to) {
            await input.rotate(to);
            return done(`Rotated to ${to}.`);
          },
          async posture(to) {
            const avd = listAvds(o.home).find((a) => a.avd === e?.avd);
            if (!avd?.postures?.includes(to)) return fail("This device does not fold that way.");
            await input.posture(to);
            const word = { closed: "Folded", half: "Half-opened", open: "Unfolded" };
            // The picture barely changes between half and open, so report what Android says.
            await Bun.sleep(600);
            const r = await adbRun(adb, s, ["shell", "dumpsys device_state"]);
            const state = /mCommittedState=.*?name='([A-Z_]+)'/.exec(r.text)?.[1];
            return done(`${word[to]} ${avd.name}.${state ? ` Android reports ${state}.` : ""}`);
          },
          async openUrl(url) {
            const args = openUrlArgs(url);
            if (!args) return fail("That URL is not allowed.");
            const r = await adbRun(adb, s, args);
            return r.ok ? done(`Opened ${url}`) : r;
          },
          async app(action, pkg) {
            const args = appArgs(action, pkg);
            if (!args) return fail("That package name is not allowed.");
            const r = await adbRun(adb, s, args);
            const verb = {
              launch: "Launched",
              stop: "Stopped",
              clear: "Cleared data for",
              uninstall: "Uninstalled",
            };
            if (r.ok) return done(`${verb[action]} ${pkg}.`);
            // monkey and pm print internals when the app is missing; say it plainly instead.
            const missing =
              /No activities found|Unknown package|not installed|DELETE_FAILED_INTERNAL|LAUNCHER/i;
            return missing.test(r.text) ? fail(`${pkg} is not installed on this device.`) : r;
          },
        },
        close: () => input.close(),
      };
    },

    async install(avd, apkPath) {
      const e = running(avd);
      if (!e || transient.has(avd)) return fail(`${avd} is not running. Boot it first.`);
      // -r replaces an installed copy, -t allows debug (test-only) builds.
      const r = await adbRun(adb, serial(e), ["install", "-r", "-t", apkPath]);
      if (r.ok) return done(`Installed on ${avd}.`);
      // adb names the file it failed on; that path is the rig's, so only the reason goes out.
      const code = /Failure \[[A-Z0-9_]+[^\]]*\]/.exec(r.text)?.[0];
      return fail(`Install failed: ${code ?? r.text.split(apkPath).join("the build")}`);
    },
  };
}
