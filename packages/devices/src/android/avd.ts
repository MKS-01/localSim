import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Posture } from "@localsim/protocol";

/** One Android virtual device on disk, before anything about it is running. */
export interface Avd {
  avd: string;
  name: string;
  api: number | null;
  abi: string | null;
  /** Only on a foldable: the postures its hinge sensor defines. */
  postures?: Posture[];
}

/** The emulator's posture numbers (Posture.PostureValue in emulator_controller.proto). */
export const POSTURE_VALUE: Record<Posture, number> = { closed: 1, half: 2, open: 3 };

/** What `emulator -avd` accepts; anything else never reaches a command line. */
export const AVD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function ini(text: string): Map<string, string> {
  return new Map(
    text
      .split("\n")
      .map((l) => l.split("="))
      .filter((p) => p.length >= 2)
      .map(([k = "", ...v]) => [k.trim(), v.join("=").trim()] as const),
  );
}

/** Reads one AVD's config.ini: its display name, API level and ABI. */
export function parseAvdConfig(avd: string, text: string): Avd {
  const kv = ini(text);
  const api = /android-(\d+)/.exec(kv.get("image.sysdir.1") ?? "")?.[1];
  // A device id like pixel_9_pro_fold reads better as "Pixel 9 Pro Fold".
  const fromId = (kv.get("hw.device.name") ?? "").replace(
    /(^|_)([a-z])/g,
    (_, sep: string, c: string) => `${sep}${c.toUpperCase()}`,
  );
  const display = kv.get("avd.ini.displayname") || fromId || avd;
  const byValue = new Map(Object.entries(POSTURE_VALUE).map(([k, v]) => [v, k as Posture]));
  const postures =
    kv.get("hw.sensor.hinge") === "yes"
      ? (kv.get("hw.sensor.posture_list") ?? "")
          .split(",")
          .flatMap((v) => byValue.get(Number(v.trim())) ?? [])
      : [];
  return {
    avd,
    name: display.replace(/_/g, " ").slice(0, 64),
    api: api ? Number(api) : null,
    abi: kv.get("abi.type")?.slice(0, 32) || null,
    ...(postures.length > 0 ? { postures } : {}),
  };
}

/** hw.ramSize from an AVD's config.ini ("2048", "2048M" or "2G"), in bytes. */
export function parseRamSize(text: string): number | null {
  const m = /^hw\.ramSize\s*=\s*(\d+)\s*([MG]?)B?\s*$/im.exec(text);
  if (!m) return null;
  return Number(m[1]) * 1024 ** (m[2]?.toUpperCase() === "G" ? 3 : 2);
}

/** The RAM an AVD was configured with, or null if its config doesn't say. */
export function avdRamBytes(home: string, avd: string): number | null {
  if (!AVD_NAME.test(avd)) return null;
  const config = join(home, ".android/avd", `${avd}.avd`, "config.ini");
  return existsSync(config) ? parseRamSize(readFileSync(config, "utf8")) : null;
}

/** The AVDs in <home>/.android/avd, by folder: <name>.avd/config.ini. */
export function listAvds(home: string): Avd[] {
  const dir = join(home, ".android/avd");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".avd"))
    .map((f) => f.slice(0, -".avd".length))
    .filter((name) => AVD_NAME.test(name))
    .map((name) => {
      const config = join(dir, `${name}.avd`, "config.ini");
      return parseAvdConfig(name, existsSync(config) ? readFileSync(config, "utf8") : "");
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Console port n gives serial emulator-n and adb port n+1; the emulator wants it even. */
export interface EmulatorPorts {
  console: number;
  grpc: number;
}

/**
 * argv for a headless emulator. gRPC needs the per-boot token; console and adb stay on
 * loopback (the emulator's default), so nothing here listens on the bridge.
 */
export function emulatorArgs(avd: string, ports: EmulatorPorts): string[] | null {
  if (!AVD_NAME.test(avd)) return null;
  if (ports.console % 2 !== 0 || ports.console < 5554 || ports.console > 5682) return null;
  return [
    "-avd",
    avd,
    "-no-window",
    "-no-audio",
    "-no-boot-anim",
    "-port",
    String(ports.console),
    "-grpc",
    String(ports.grpc),
    "-grpc-use-token",
  ];
}

/** The first free console port pair, given the ones in use. */
export function freePorts(used: readonly number[]): EmulatorPorts | null {
  for (let console = 5554; console <= 5682; console += 2) {
    if (!used.includes(console)) return { console, grpc: 8554 + (console - 5554) };
  }
  return null;
}

/** An APK is a zip: refuse anything else before adb sees it. */
export function looksLikeZip(head: Uint8Array): boolean {
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}
