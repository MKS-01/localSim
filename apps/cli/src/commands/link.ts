import { lookup } from "node:dns/promises";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { cpus, homedir, loadavg } from "node:os";
import { join } from "node:path";
import { readHostMemory } from "@mml/devices/host";
import { DeviceList, Hello } from "@mml/protocol";
import { sshShell } from "@mml/provision";
import { DEFAULT_MAX_MACS, fingerprint, identityScript, mtlsClientOptions } from "@mml/security";
import { createProxy } from "../proxy/server.ts";
import { interactive } from "../theme.ts";
import type { RigLink } from "../ui/home.tsx";
import { type LinkState, showOpen } from "../ui/open-panel.tsx";
import { runTasks } from "../ui/tasks.tsx";
import { buildViewer } from "../viewer-assets.ts";

// Where things live. The rig's identity is _mml's, in its 700 home.
export const LOCAL_HOME = join(homedir(), ".mml");
export const RIG_HOME = "/var/mml/.mml";
/** Xcode on the rig, for iOS simulators. Optional. */
const XCODE = "/Applications/Xcode.app/Contents/Developer";
const RIG_CODE = "/Users/Shared/mac-mobile-lab";
// The repo root, so commands work from any folder (rsync and git ls-files run here).
export const REPO = join(import.meta.dir, "../../../..");
const PORT = 7412;
export const AS_MML = "sudo -n -u _mml";

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const CALLSIGN = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * This Mac's name to the rig. Two Macs pinned to one rig each need their own, since the rig
 * keeps one certificate per name; the default keeps a single-Mac setup as it was.
 */
export function thisMac(home = LOCAL_HOME): string {
  const file = join(home, "callsign");
  return existsSync(file) ? readFileSync(file, "utf8").trim() || "primary" : "primary";
}

/** How many Macs one rig serves: the flag, else MML_MAX_MACS, else the default of two. */
export function maxMacs(flag?: number, env = process.env.MML_MAX_MACS): number {
  const n = flag ?? (env ? Number(env) : DEFAULT_MAX_MACS);
  if (!Number.isInteger(n) || n < 1 || n > 8) {
    throw new Error("--max-macs takes a whole number from 1 to 8");
  }
  return n;
}

/** The rig's addresses its certificate already names, then any new ones: never fewer. */
export function mergeAddresses(named: string, wanted: readonly string[]): string[] {
  const prior = named.split(",").flatMap((p) => (p.startsWith("IP:") ? [p.slice(3)] : []));
  return [...new Set([...prior.filter((ip) => IPV4.test(ip)), ...wanted])];
}

/**
 * The rig's IPv4 address, from HostName in the user's ssh config, so nothing here
 * hardcodes it. A name (rig.local) is resolved, so a network address can change.
 */
export async function rigAddress(rig: string): Promise<string> {
  const out = await new Response(
    Bun.spawn(["ssh", "-G", "-o", "RequestTTY=no", rig], { stdout: "pipe", stderr: "ignore" })
      .stdout,
  ).text();
  const host = /^hostname (\S+)$/m.exec(out)?.[1];
  if (!host) throw new Error(`${rig}: no HostName for it in ~/.ssh/config`);
  if (IPV4.test(host)) return host;
  try {
    return (await lookup(host, { family: 4 })).address;
  } catch {
    throw new Error(`${rig}: its HostName in ~/.ssh/config does not resolve; is the rig awake?`);
  }
}

/** How this Mac reaches an address: Thunderbolt (the bridge) or the local network. */
export type Via = "Thunderbolt" | "Wi-Fi" | "Ethernet" | "network";

export function linkVia(ip: string): Via {
  const route = Bun.spawnSync(["route", "-n", "get", ip]).stdout.toString();
  const iface = /interface: (\S+)/.exec(route)?.[1] ?? "";
  if (iface.startsWith("bridge")) return "Thunderbolt";
  // networksetup names the hardware behind each device: "Hardware Port: Wi-Fi / Device: en0".
  const ports = Bun.spawnSync(["networksetup", "-listallhardwareports"]).stdout.toString();
  const port = new RegExp(`Hardware Port: ([^\\n]+)\\nDevice: ${iface}\\n`).exec(ports)?.[1] ?? "";
  if (/wi-?fi|airport/i.test(port)) return "Wi-Fi";
  if (/ethernet|lan|thunderbolt/i.test(port)) return "Ethernet";
  return "network";
}

/** The rig's own Thunderbolt and network addresses, read on the rig, for its certificate. */
async function rigAddresses(rig: string): Promise<string[]> {
  const out = await must(
    rig,
    `for i in $(ifconfig -l); do case $i in bridge*|en*) ipconfig getifaddr $i || true;; esac; done`,
  );
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter((ip) => IPV4.test(ip) && !ip.startsWith("169.254."));
}

async function must(rig: string, command: string): Promise<string> {
  const r = await sshShell(rig).run(command);
  if (r.code !== 0) throw new Error(`on ${rig}: ${r.stderr.trim() || `exit ${r.code}`}`);
  return r.stdout;
}

/**
 * mml pin: swap TLS certificates. Each side makes its own key where it lives and only
 * certificates cross, over the SSH link `mml pair` set up. Pairing and rig setup run this
 * themselves; by hand it adds an address (--lan) or renames this Mac.
 */
export async function pinCommand(
  rig: string,
  lan = false,
  as?: string,
  max?: number,
): Promise<number> {
  const name = as ?? thisMac();
  const limit = maxMacs(max);
  if (!CALLSIGN.test(name)) {
    throw new Error("--as takes a callsign: lowercase letters, digits and dashes, e.g. mac-bravo");
  }
  let ip = "";
  let ips: string[] = [];
  let macCert = "";
  let rigCert = "";
  let rigCertBefore = "";
  let isNew = false;
  return runTasks(
    { command: "pin", right: `${rig} · as ${name}` },
    [
      {
        title: lan ? "Find the rig's Thunderbolt and network addresses" : "Find the rig's address",
        run: async () => {
          ip = await rigAddress(rig);
          // The cert must name every address a Mac may dial: with --lan, all of them.
          ips = lan ? [...new Set([ip, ...(await rigAddresses(rig))])] : [ip];
          // Never fewer than before: another Mac pinned over the network needs the names it has.
          const named = await must(
            rig,
            `${AS_MML} sh -c 'cat ${RIG_HOME}/identity.san 2>/dev/null || true'`,
          );
          ips = mergeAddresses(named, ips);
          return lan ? `${ips.length} addresses, via ${linkVia(ip)}` : `via ${linkVia(ip)}`;
        },
      },
      {
        title: "This Mac's identity",
        run: async () => {
          const local = Bun.spawnSync(["sh", "-c", identityScript(LOCAL_HOME, name)]);
          if (local.exitCode !== 0) throw new Error(local.stderr.toString());
          macCert = readFileSync(join(LOCAL_HOME, "identity.crt"), "utf8");
          // Checked before anything on the rig changes.
          // One certificate per name: another Mac pinned as this name must not be overwritten.
          const held = await must(
            rig,
            `${AS_MML} sh -c 'cat ${RIG_HOME}/peers/${name}.crt 2>/dev/null || true'`,
          );
          if (held.trim() && held.trim() !== macCert.trim()) {
            throw new Error(
              `Another Mac is already pinned to ${rig} as ${name}. Name this one: mml pin --as <callsign>`,
            );
          }
          isNew = !held.trim();
          // A new name past the limit is refused before the rig changes.
          const pinned = (
            await must(rig, `${AS_MML} sh -c 'ls ${RIG_HOME}/peers 2>/dev/null || true'`)
          )
            .split("\n")
            .filter((f) => f.endsWith(".crt"));
          if (!pinned.includes(`${name}.crt`) && pinned.length >= limit) {
            throw new Error(
              `${rig} already serves ${pinned.length} Mac${pinned.length === 1 ? "" : "s"}, the most it is set to. Raise it with mml pin --max-macs <n> and mml rig deploy --max-macs <n>.`,
            );
          }
          return `key in ~/.mml, as ${name}`;
        },
      },
      {
        title: "The rig's identity, as _mml",
        run: async () => {
          rigCertBefore = await must(
            rig,
            `${AS_MML} sh -c 'cat ${RIG_HOME}/identity.crt 2>/dev/null || true'`,
          );
          await must(rig, `${AS_MML} sh -c ${shellQuote(identityScript(RIG_HOME, rig, ips))}`);
          rigCert = await must(rig, `${AS_MML} cat ${RIG_HOME}/identity.crt`);
          return "key in _mml's home";
        },
      },
      {
        title: "Pin each Mac's certificate on the other",
        run: async () => {
          await must(
            rig,
            `printf '%s' ${shellQuote(macCert)} | ${AS_MML} sh -c 'umask 077; cat > ${RIG_HOME}/peers/${name}.crt'`,
          );
          mkdirSync(LOCAL_HOME, { recursive: true, mode: 0o700 });
          writeFileSync(join(LOCAL_HOME, "callsign"), `${name}\n`);
          mkdirSync(join(LOCAL_HOME, "rigs"), { recursive: true, mode: 0o700 });
          const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
          writeFileSync(rigCertPath, rigCert);
          chmodSync(rigCertPath, 0o644);
          // A rig paired before _mml existed kept its audit lines in the owner's home.
          await must(
            rig,
            `f=$HOME/.mml/pair-audit.log; if [ -s "$f" ]; then ${AS_MML} sh -c 'umask 077; cat >> ${RIG_HOME}/audit.log' < "$f" && rm "$f"; fi`,
          );
          return "both pinned";
        },
      },
    ],
    async () => ({
      tone: "success",
      title: `Pinned ${rig} and this Mac to each other`,
      lines: [
        `${rig.padEnd(10)} ${await fingerprint(rigCert)}`,
        `${name.padEnd(10)} ${await fingerprint(macCert)}`,
        // A new address changes the rig's certificate, and a Mac pinned to the old one stops matching.
        ...(rigCertBefore.trim() && rigCertBefore.trim() !== rigCert.trim()
          ? [`The rig's certificate changed: run mml pin on each other Mac pinned to ${rig}.`]
          : []),
        // mmld reads the pinned Macs when it starts.
        ...(isNew ? [`${nextStep("rig deploy", rig, lan, max)}, so mmld lets this Mac in.`] : []),
      ],
    }),
  );
}

/** The hint repeats the flags that got this far: without them it fails or hits another rig. */
export function nextStep(command: string, rig: string, lan = false, max?: number): string {
  const other = rig === (process.env.MML_RIG ?? "rig-alpha") ? "" : ` --rig ${rig}`;
  return `Next: mml ${command}${other}${lan ? " --lan" : ""}${max ? ` --max-macs ${max}` : ""}`;
}

/** mml rig deploy: copy the tracked source to the rig and (re)start mmld as _mml. */
export async function deployCommand(
  rig: string,
  source: string,
  lan = false,
  max?: number,
): Promise<number> {
  const limit = maxMacs(max);
  let ip = "";
  let via: Via = "Thunderbolt";
  return runTasks(
    { command: "rig deploy", right: `${rig} · source ${source}` },
    [
      {
        title: "Find the rig's address",
        run: async () => {
          ip = await rigAddress(rig);
          via = linkVia(ip);
          if (via !== "Thunderbolt" && !lan) {
            throw new Error(
              `This Mac reaches ${rig} over ${via}, not Thunderbolt. mmld listens on Thunderbolt only unless you opt in: mml rig deploy --lan`,
            );
          }
          return `via ${via}`;
        },
      },
      {
        title: "Copy the source to the rig",
        run: async () => {
          const files = Bun.spawnSync({
            cwd: REPO,
            cmd: [
              "git",
              "ls-files",
              "--cached",
              "--others",
              "--exclude-standard",
              "--",
              "apps",
              "packages",
              "native",
              "package.json",
              "bun.lock",
              "tsconfig.json",
              "tsconfig.base.json",
            ],
          });
          const list = files.stdout
            .toString()
            .split("\n")
            .filter((f) => f && !f.startsWith("samples/"));
          const sync = Bun.spawnSync(
            ["rsync", "-a", "--delete", "--files-from=-", "./", `${rig}:${RIG_CODE}/`],
            { cwd: REPO, stdin: new TextEncoder().encode(list.join("\n")), stderr: "pipe" },
          );
          if (sync.exitCode !== 0) throw new Error(`rsync: ${sync.stderr.toString()}`);
          return `${list.length} files`;
        },
      },
      {
        title: "Install dependencies on the rig",
        run: async () => {
          await must(rig, `cd ${RIG_CODE} && bun install --frozen-lockfile >/dev/null`);
          return "frozen lockfile";
        },
      },
      {
        title: "Build the iOS helper",
        run: async () => {
          // xcode-select may still point at the Command Line Tools, and changing it needs sudo.
          const { stdout } = await sshShell(rig).run(
            `test -d ${XCODE} && cd ${RIG_CODE}/native/mml-helper && ` +
              `DEVELOPER_DIR=${XCODE} swift build -c release 2>&1 | tail -1 || echo "no Xcode"`,
          );
          if (stdout.includes("no Xcode")) return "skipped: no Xcode, so no iOS simulators";
          // Android works without it, so a failed build is reported, not fatal.
          return stdout.includes("Build complete")
            ? "built"
            : "not built: iOS simulators will not open";
        },
      },
      {
        title: "Stop the old mmld",
        run: async () => {
          await sshShell(rig).run(`${AS_MML} pkill -f 'apps/daemon/src/index.ts' ; sleep 1`);
          return "stopped";
        },
      },
      {
        title: lan
          ? "Start mmld as _mml, on Thunderbolt and the local network (--lan)"
          : "Start mmld as _mml, on Thunderbolt only",
        run: async () => {
          // With --lan, every address the rig's certificate names, so a Mac on Thunderbolt and
          // one on the network both reach it. Without it, only the address dialled now.
          const binds = lan ? [...new Set([ip, ...(await rigAddresses(rig))])] : [ip];
          const start =
            // The whole subshell is redirected: any fd left on the SSH channel keeps ssh waiting.
            `cd /tmp && ${AS_MML} /bin/sh -c "(cd ${RIG_CODE} && trap '' HUP && ` +
            `HOME=/var/mml PATH=/opt/homebrew/bin:/usr/bin:/bin exec /opt/homebrew/bin/bun apps/daemon/src/index.ts ` +
            `${binds.map((b) => `--bind ${b}`).join(" ")}${lan ? " --lan" : ""} --max-macs ${limit} --port ${PORT} --home ${RIG_HOME} --rig ${rig} --source ${source}) ` +
            `</dev/null >/var/mml/mmld.log 2>&1 &"`;
          await must(rig, start);
          await Bun.sleep(1500);
          return via === "Thunderbolt" ? `${ip}:${PORT}` : `${via}, port ${PORT}`;
        },
      },
    ],
    async () => ({
      tone: "success",
      title: "mmld is running · last log lines",
      lines: [
        ...(await must(rig, `${AS_MML} tail -3 /var/mml/mmld.log`)).trim().split("\n"),
        nextStep("open", rig),
      ],
    }),
  );
}

/** mml open: the loopback proxy to the rig, with the viewer. Prints a single-use URL. */
export async function openCommand(rig: string, port: number): Promise<number> {
  const { ip, rigUrl, tls } = await pinnedLink(rig);
  const via = linkVia(ip);
  await certCoversAddress(rig, rigUrl, tls, via);
  if (!(await portFree(port))) {
    throw new Error(
      `Port ${port} is busy: mml open is probably already running. Stop it, or use --port.`,
    );
  }
  const proxy = createProxy({
    port,
    rig: { url: rigUrl, tls },
    assets: await buildViewer(),
    via,
    host: localHost,
    as: thisMac(),
  });
  const viewerUrl = `http://127.0.0.1:${proxy.server.port}`;
  const openBrowser = () => {
    const url = proxy.launchUrl();
    if (Bun.spawnSync(["open", "-a", "Google Chrome", url]).exitCode !== 0) {
      Bun.spawnSync(["open", url]);
    }
  };

  if (interactive()) {
    openBrowser();
    await showOpen({
      rig,
      via,
      url: viewerUrl,
      probe: () => probeRig(rigUrl, tls),
      // Each open WebSocket is one viewer tab streaming through the proxy.
      viewers: () => proxy.server.pendingWebSockets,
      openBrowser,
      copyUrl: () => {
        Bun.spawnSync(["pbcopy"], { stdin: new TextEncoder().encode(proxy.launchUrl()) });
      },
    });
    proxy.server.stop(true);
    return 0;
  }

  console.log(`Viewer for ${rig} on ${viewerUrl}`);
  const url = proxy.launchUrl();
  console.log(`\nOpening Chrome. If it doesn't open, use this once (single use):\n  ${url}\n`);
  const chrome = Bun.spawnSync(["open", "-a", "Google Chrome", url]);
  if (chrome.exitCode !== 0) Bun.spawnSync(["open", url]);
  console.log("Ctrl+C stops the viewer.");
  await new Promise(() => {}); // serve until Ctrl+C
  return 0;
}

/** The rig's mmld URL and this Mac's mTLS client options, once the two are pinned. */
async function pinnedLink(rig: string) {
  const ip = await rigAddress(rig);
  const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
  if (!existsSync(rigCertPath)) throw new Error(`${rig} is not pinned yet: run mml pair first.`);
  const self = {
    key: readFileSync(join(LOCAL_HOME, "identity.key"), "utf8"),
    cert: readFileSync(join(LOCAL_HOME, "identity.crt"), "utf8"),
  };
  return {
    ip,
    rigUrl: `https://${ip}:${PORT}`,
    tls: mtlsClientOptions(self, readFileSync(rigCertPath, "utf8")),
  };
}

/**
 * The rig's cert names the addresses it was pinned on. Reached at another one (its network
 * address before pin --lan, or after the router gave it a new one), TLS fails on the name:
 * say what to run instead of leaving the page unlinked.
 */
async function certCoversAddress(
  rig: string,
  rigUrl: string,
  tls: ReturnType<typeof mtlsClientOptions>,
  via: Via,
): Promise<void> {
  try {
    await fetch(`${rigUrl}/v1/hello`, { tls, signal: AbortSignal.timeout(3000) });
  } catch (e) {
    if (/ALTNAME|altname|Hostname\/IP does not match/i.test((e as Error).message)) {
      throw new Error(
        `${rig}'s certificate doesn't name the address you reach it at over ${via}. Run mml pin --lan, then mml rig deploy --lan.`,
      );
    }
    // Any other failure (rig asleep, mmld stopped) is shown live once the viewer is up.
  }
}

/** This Mac's half of the Rigs page: CPU from the load average, memory as Activity Monitor splits it. */
async function localHost() {
  const cores = Math.max(1, cpus().length);
  return {
    cpu: Math.min(1, (loadavg()[0] ?? 0) / cores),
    memory: await readHostMemory(),
  };
}

export const isPinned = (rig: string) => existsSync(join(LOCAL_HOME, "rigs", `${rig}.crt`));

/** mmld over mTLS first; failing that, whether the rig answers SSH at all. */
export async function checkRig(rig: string): Promise<RigLink> {
  if (!isPinned(rig)) return { state: "unpinned" };
  let link: Awaited<ReturnType<typeof pinnedLink>>;
  try {
    link = await pinnedLink(rig);
  } catch {
    return { state: "offline" };
  }
  const probe = await probeRig(link.rigUrl, link.tls);
  if (probe.linked) return { state: "connected", rttMs: probe.rttMs };
  return (await tcpOpen(link.ip, 22, 1000)) ? { state: "no-daemon" } : { state: "offline" };
}

function tcpOpen(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = connect({ host, port });
    const done = (ok: boolean) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

/** One status poll over the pinned mTLS link: reachable, round trip, the device shown. */
async function probeRig(
  rigUrl: string,
  tls: ReturnType<typeof mtlsClientOptions>,
): Promise<LinkState> {
  const get = (path: string) =>
    fetch(`${rigUrl}${path}`, { tls, signal: AbortSignal.timeout(2000) });
  try {
    const start = performance.now();
    const hello = await get("/v1/hello");
    if (!hello.ok || !Hello.safeParse(await hello.json()).success) return { linked: false };
    const rttMs = performance.now() - start;
    const res = await get("/v1/devices");
    const list = res.ok ? DeviceList.safeParse(await res.json()) : null;
    if (!list?.success) return { linked: true, rttMs, device: null, running: 0 };
    const { devices, active } = list.data;
    return {
      linked: true,
      rttMs,
      device: devices.find((d) => d.avd === active) ?? null,
      running: devices.filter((d) => d.state === "running").length,
    };
  } catch {
    return { linked: false };
  }
}

async function portFree(port: number): Promise<boolean> {
  try {
    Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() }).stop(true);
    return true;
  } catch {
    return false;
  }
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
