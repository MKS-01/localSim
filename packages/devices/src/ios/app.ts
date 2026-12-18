import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import type { ActionResult } from "../android/adb.ts";
import { run } from "./simctl.ts";

/** Limits on what an uploaded archive may unpack to. */
export const APP_LIMITS = { bytes: 2 * 1024 ** 3, entries: 50_000 };

export type Unpacked = { ok: true; app: string; done: () => void } | { ok: false; text: string };

/** The .app folders under `dir`, or null if any link in it leads out (or nowhere). */
function findApps(dir: string): string[] | null {
  const root = realpathSync(dir) + sep;
  const apps: string[] = [];
  // Walked by hand: a recursive readdir would follow the very links being checked.
  const walk = (at: string, inApp: boolean): boolean =>
    readdirSync(at, { withFileTypes: true }).every((e) => {
      const path = join(at, e.name);
      if (e.isSymbolicLink()) {
        // The real path, not the text of the link: links can be chained to mislead.
        return existsSync(path) && `${realpathSync(path)}${sep}`.startsWith(root);
      }
      if (!e.isDirectory()) return true;
      const isApp = !inApp && /\.app$/i.test(e.name);
      if (isApp) apps.push(path);
      return walk(path, inApp || isApp);
    });
  return walk(dir, false) ? apps : null;
}

/**
 * Unpacks a zipped simulator .app beside the upload and checks it before simctl sees it:
 * sizes first, then no link that leaves the folder, then that it is built for a simulator.
 */
export async function unpackApp(zip: string, limits = APP_LIMITS): Promise<Unpacked> {
  const refuse = (text: string): Unpacked => ({ ok: false, text });
  const listed = await run(["/usr/bin/zipinfo", "-t", zip], {});
  const m = /(\d+) files?, (\d+) bytes uncompressed/.exec(listed.text);
  if (!m) return refuse("That zip could not be read.");
  if (Number(m[1]) > limits.entries || Number(m[2]) > limits.bytes) {
    return refuse("That zip unpacks to more than the rig allows.");
  }

  const dir = mkdtempSync(join(dirname(zip), "app-"));
  const done = () => rmSync(dir, { recursive: true, force: true });
  const no = (text: string) => {
    done();
    return refuse(text);
  };
  try {
    // bsdtar refuses "..", absolute paths and writing through links unless told otherwise.
    // The headers can lie about sizes, so a file past the limit also stops it (512-byte blocks).
    const x = await run(
      [
        "/bin/sh",
        "-c",
        'ulimit -f "$1"; exec /usr/bin/bsdtar -xf "$2" -C "$3"',
        "sh",
        String(Math.ceil(limits.bytes / 512)),
        zip,
        dir,
      ],
      {},
    );
    if (!x.ok) return no("That zip could not be unpacked.");

    const apps = findApps(dir);
    if (!apps) return no("That app links to files outside itself.");
    const app = apps[0];
    if (!app || apps.length > 1) return no("The zip must hold exactly one .app.");
    const plist = join(app, "Info.plist");
    if (!statSync(plist, { throwIfNoEntry: false })?.isFile())
      return no("That .app has no Info.plist.");
    const platforms = await run(
      ["/usr/bin/plutil", "-extract", "CFBundleSupportedPlatforms", "json", "-o", "-", plist],
      {},
    );
    if (!platforms.ok || !platforms.text.includes('"iPhoneSimulator"')) {
      return no("That app is built for a real iPhone. Build it for a simulator (iphonesimulator).");
    }
    return { ok: true, app, done };
  } catch {
    return no("That zip could not be read.");
  }
}

/** Why simctl refused an install, without its paths. */
export function installError(r: ActionResult): string {
  const code = /domain=([A-Za-z]+), code=(\d+)/.exec(r.text);
  return `Install failed${code ? `: ${code[1]} ${code[2]}` : ""}. Is it built for Apple silicon and this iOS version?`;
}
