import type { Device } from "@localsim/protocol";
import type { ActionResult, AppAction } from "../android/adb.ts";

export interface Simulator {
  /** CoreSimulator's own id; only `simctl` and the helper see it. */
  udid: string;
  /** The name on the wire, e.g. "ios-iphone-17e-27.0". */
  id: string;
  name: string;
  os: string;
  state: Device["state"];
}

const UDID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const STATES: Record<string, Device["state"]> = {
  Shutdown: "off",
  Booting: "booting",
  Booted: "running",
  "Shutting Down": "stopping",
};

/** `simctl list devices -j`: usable iOS simulators, iPhones first. Watches and TVs are left out. */
export function parseSimulators(json: string): Simulator[] {
  const byRuntime = (JSON.parse(json) as { devices?: Record<string, unknown> }).devices ?? {};
  const out: Simulator[] = [];
  const used = new Set<string>();
  for (const [runtime, list] of Object.entries(byRuntime)) {
    const version = /\.iOS-(\d+(?:-\d+)*)$/.exec(runtime)?.[1]?.replaceAll("-", ".");
    if (!version || !Array.isArray(list)) continue;
    for (const d of list as Record<string, unknown>[]) {
      const udid = String(d.udid ?? "");
      if (d.isAvailable !== true || !UDID.test(udid)) continue;
      const name = String(d.name ?? "Simulator").slice(0, 64);
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 36);
      let id = `ios-${slug || "simulator"}-${version}`;
      // Two simulators may share a name; the second says which one it is.
      if (used.has(id)) id += `-${udid.slice(0, 4).toLowerCase()}`;
      used.add(id);
      out.push({ udid, id, name, os: `iOS ${version}`, state: STATES[String(d.state)] ?? "off" });
    }
  }
  const rank = (s: Simulator) => (s.name.startsWith("iPhone") ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

const BUNDLE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_-]+)+$/;
// file: is left out: a simulator shares the rig's file system.
const URL = /^(?!file:)[a-zA-Z][a-zA-Z0-9+.-]*:[^\s'"`\\]+$/i;

/** The simctl arguments for one app action, or null if the bundle id is not one. */
export function simAppArgs(
  action: Exclude<AppAction, "clear">,
  udid: string,
  bundle: string,
): string[] | null {
  if (bundle.length > 128 || !BUNDLE.test(bundle)) return null;
  return [{ launch: "launch", stop: "terminate", uninstall: "uninstall" }[action], udid, bundle];
}

export function simUrlArgs(udid: string, url: string): string[] | null {
  return url.length <= 2000 && URL.test(url) ? ["openurl", udid, url] : null;
}

/** Runs one tool without a shell. `text` is its whole output, for matching, not for the user. */
export async function run(
  cmd: string[],
  env: Record<string, string | undefined>,
  timeoutMs = 60_000,
): Promise<ActionResult> {
  const p = Bun.spawn(cmd, {
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: timeoutMs,
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, text: code === 0 ? out : `${out}\n${err}`.trim() };
}
