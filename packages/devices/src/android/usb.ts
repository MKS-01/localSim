import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import type { Device } from "@localsim/protocol";
import { type DeviceManager, type DeviceSession, OpenError } from "../port.ts";
import { type ActionResult, adbRun, appArgs, openUrlArgs } from "./adb.ts";
import { logcatLines } from "./logcat.ts";
import { startScrcpy } from "./scrcpy.ts";

export interface UsbOptions {
  sdk: string;
  /** The pinned scrcpy-server file on the rig. */
  jar: string;
  box: number;
}

export interface UsbPhone {
  serial: string;
  /** adb's word: "device", "unauthorized", "offline". */
  state: string;
  model: string;
}

const done = (text: string): ActionResult => ({ ok: true, text });
const fail = (text: string): ActionResult => ({ ok: false, text });

/**
 * A phone's name on the wire. The serial identifies the person's hardware, so it never
 * leaves the rig: a short hash of it stands in.
 */
export const usbId = (serial: string): string =>
  `usb-${createHash("sha256").update(serial).digest("hex").slice(0, 8)}`;

/** Phones on a USB cable from `adb devices -l`; emulators and network adb are not ours. */
export function parseUsbPhones(text: string): UsbPhone[] {
  return text.split("\n").flatMap((line) => {
    const m = /^(\S+)\s+(device|unauthorized|offline)\b(.*)$/.exec(line.trim());
    if (!m || !/\busb:/.test(m[3] ?? "")) return [];
    const model = /\bmodel:(\S+)/.exec(m[3] ?? "")?.[1]?.replaceAll("_", "-");
    return [{ serial: m[1] ?? "", state: m[2] ?? "", model: model ?? "Android phone" }];
  });
}

/** Real Android phones plugged into the rig, mirrored and driven through scrcpy-server. */
export function usbDevices(o: UsbOptions): DeviceManager {
  const adb = `${o.sdk}/platform-tools/adb`;
  const facts = new Map<string, { api: number | null; abi: string | null }>();

  async function phones(): Promise<UsbPhone[]> {
    const proc = Bun.spawn([adb, "devices", "-l"], {
      stdout: "pipe",
      stderr: "ignore",
      stdin: "ignore",
    });
    const text = await new Response(proc.stdout).text();
    await proc.exited;
    return parseUsbPhones(text);
  }
  const find = async (id: string) => (await phones()).find((p) => usbId(p.serial) === id);

  async function factsFor(p: UsbPhone) {
    const known = facts.get(p.serial);
    if (known) return known;
    const [api, abi] = await Promise.all([
      adbRun(adb, p.serial, ["shell", "getprop ro.build.version.sdk"]),
      adbRun(adb, p.serial, ["shell", "getprop ro.product.cpu.abi"]),
    ]);
    const f = {
      api: api.ok && Number(api.text) > 0 ? Number(api.text) : null,
      abi: abi.ok && /^[\w-]{1,32}$/.test(abi.text) ? abi.text : null,
    };
    if (f.api) facts.set(p.serial, f);
    return f;
  }

  return {
    async list(): Promise<Device[]> {
      return Promise.all(
        (await phones()).map(async (p) => {
          const ready = p.state === "device";
          const f = ready ? await factsFor(p) : { api: null, abi: null };
          return {
            avd: usbId(p.serial),
            name: p.model,
            platform: "android" as const,
            api: f.api,
            abi: f.abi,
            state: ready ? ("running" as const) : ("off" as const),
            kind: "usb" as const,
            ...(ready
              ? {}
              : {
                  detail:
                    p.state === "unauthorized"
                      ? "Not authorized: accept USB debugging on the phone"
                      : "Not responding: replug the cable",
                }),
          };
        }),
      );
    },

    async workloads() {
      return (await phones())
        .filter((p) => p.state === "device")
        .map((p) => ({
          id: usbId(p.serial),
          name: p.model,
          kind: "usb" as const,
          state: "connected" as const,
          memBytes: 0, // the phone does the work; the rig only relays its picture
          cpuPct: null,
          gpuPct: null,
          upS: null,
        }));
    },

    async boot() {
      return fail("A plugged-in phone is already on. Open it from the list.");
    },
    async stop() {
      return fail("Unplug the phone to disconnect it.");
    },

    async open(id): Promise<DeviceSession | null> {
      const p = await find(id);
      if (!p || p.state !== "device") return null;
      if (!existsSync(o.jar))
        throw new OpenError("The rig has no scrcpy-server. Run lsim rig setup.");
      const s = await startScrcpy({ adb, serial: p.serial, jar: o.jar, box: o.box }).catch((e) => {
        console.error(`lsimd: could not mirror a phone: ${(e as Error).message}`);
        throw new OpenError("Could not start mirroring the phone. Replug it and try again.");
      });
      return {
        video: s.video,
        input: { touch: s.touch, key: s.key },
        logs: logcatLines(adb, p.serial),
        actions: {
          async rotate(to) {
            // Turn auto-rotate off first, or the phone turns straight back.
            await adbRun(adb, p.serial, ["shell", "settings put system accelerometer_rotation 0"]);
            const r = await adbRun(adb, p.serial, [
              "shell",
              `settings put system user_rotation ${to === "landscape" ? 1 : 0}`,
            ]);
            return r.ok ? done(`Rotated to ${to}. Auto-rotate is now off on the phone.`) : r;
          },
          async openUrl(url) {
            const args = openUrlArgs(url);
            if (!args) return fail("That URL is not allowed.");
            const r = await adbRun(adb, p.serial, args);
            return r.ok ? done(`Opened ${url}`) : r;
          },
          async app(action, pkg) {
            const args = appArgs(action, pkg);
            if (!args) return fail("That package name is not allowed.");
            const r = await adbRun(adb, p.serial, args);
            const verb = {
              launch: "Launched",
              stop: "Stopped",
              clear: "Cleared data for",
              uninstall: "Uninstalled",
            };
            if (r.ok) return done(`${verb[action]} ${pkg}.`);
            const missing =
              /No activities found|Unknown package|not installed|DELETE_FAILED_INTERNAL|LAUNCHER/i;
            return missing.test(r.text) ? fail(`${pkg} is not installed on this phone.`) : r;
          },
        },
        close: s.close,
      };
    },

    async install(id, apkPath) {
      const p = await find(id);
      if (!p || p.state !== "device") return fail("That phone is not connected and authorized.");
      const r = await adbRun(adb, p.serial, ["install", "-r", "-t", apkPath]);
      if (r.ok) return done("Installed on the phone.");
      const code = /Failure \[[A-Z0-9_]+[^\]]*\]/.exec(r.text)?.[0];
      return fail(`Install failed: ${code ?? r.text.split(apkPath).join("the build")}`);
    },
  };
}

/** Emulators and phones as one list; a phone's id says which manager owns it. */
export function combineDevices(emulators: DeviceManager, usb: DeviceManager): DeviceManager {
  const owner = (id: string) => (id.startsWith("usb-") ? usb : emulators);
  return {
    async list() {
      const [a, b] = await Promise.all([emulators.list(), usb.list().catch(() => [])]);
      return [...a, ...b];
    },
    async memory() {
      return (await emulators.memory?.()) ?? [];
    },
    async workloads() {
      const [a, b] = await Promise.all([
        emulators.workloads?.() ?? [],
        usb.workloads?.().catch(() => []) ?? [],
      ]);
      return [...a, ...b];
    },
    boot: (id) => owner(id).boot(id),
    stop: (id) => owner(id).stop(id),
    open: (id) => owner(id).open(id),
    install: (id, apk) => owner(id).install(id, apk),
  };
}
