import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** What a running emulator publishes about itself: its gRPC port and per-run token. */
export interface RunningEmulator {
  avd: string;
  grpcPort: number;
  grpcToken: string;
  /** Console port (serial emulator-<port>), when the file says. */
  consolePort: number | null;
  /** The emulator's process, from the discovery file's name. */
  pid?: number;
}

/** Parses one pid_<n>.ini discovery file. Returns null if it has no gRPC endpoint. */
export function parseDiscovery(text: string): RunningEmulator | null {
  const kv = new Map(
    text
      .split("\n")
      .map((l) => l.split("="))
      .filter((p) => p.length >= 2)
      .map(([k = "", ...v]) => [k.trim(), v.join("=").trim()] as const),
  );
  const port = Number(kv.get("grpc.port"));
  const token = kv.get("grpc.token");
  const avd = kv.get("avd.name") ?? kv.get("avd.id");
  if (!Number.isInteger(port) || port <= 0 || !token || !avd) return null;
  const serial = Number(kv.get("port.serial"));
  return {
    avd,
    grpcPort: port,
    grpcToken: token,
    consolePort: Number.isInteger(serial) && serial > 0 ? serial : null,
  };
}

/**
 * Running emulators for this user. Each run writes a discovery file under
 * ~/Library/Caches/TemporaryItems/avd/running (macOS); its token changes every boot.
 */
export function runningEmulators(home: string): RunningEmulator[] {
  const dir = join(home, "Library/Caches/TemporaryItems/avd/running");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^pid_\d+\.ini$/.test(f) && alive(Number(f.slice(4, -4))))
    .flatMap((f) => {
      const e = parseDiscovery(readFileSync(join(dir, f), "utf8"));
      return e ? [{ ...e, pid: Number(f.slice(4, -4)) }] : [];
    });
}

/** A crashed emulator leaves its file behind; only a live process counts as running. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
