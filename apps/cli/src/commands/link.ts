import { lookup } from "node:dns/promises";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { cpus, homedir, loadavg } from "node:os";
import { join } from "node:path";
import { readHostMemory } from "@localsim/devices/host";
import { DeviceList, Hello } from "@localsim/protocol";
import { sshShell } from "@localsim/provision";
import { fingerprint, identityScript, mtlsClientOptions } from "@localsim/security";
import { createProxy } from "../proxy/server.ts";
import { interactive } from "../theme.ts";
import type { RigLink } from "../ui/home.tsx";
import { type LinkState, showOpen } from "../ui/open-panel.tsx";
import { runTasks } from "../ui/tasks.tsx";
import { buildViewer } from "../viewer-assets.ts";

// Where things live. The rig's identity is _lsim's, in its 700 home.
export const LOCAL_HOME = join(homedir(), ".lsim");
const RIG_HOME = "/var/lsim/.lsim";
const RIG_CODE = "/Users/Shared/localsim";
// The repo root, so commands work from any folder (rsync and git ls-files run here).
const REPO = join(import.meta.dir, "../../../..");
const PORT = 7412;
const AS_LSIM = "sudo -n -u _lsim";

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The rig's IPv4 address, from HostName in the user's ssh config, so nothing here
 * hardcodes it. A name (rig.local) is resolved, so a network address can change.
 */
async function rigAddress(rig: string): Promise<string> {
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

/** How this Mac reaches an address: the cable (Thunderbolt Bridge) or the local network. */
export type Via = "cable" | "Wi-Fi" | "Ethernet" | "network";

export function linkVia(ip: string): Via {
  const route = Bun.spawnSync(["route", "-n", "get", ip]).stdout.toString();
  const iface = /interface: (\S+)/.exec(route)?.[1] ?? "";
  if (iface.startsWith("bridge")) return "cable";
  // networksetup names the hardware behind each device: "Hardware Port: Wi-Fi / Device: en0".
  const ports = Bun.spawnSync(["networksetup", "-listallhardwareports"]).stdout.toString();
  const port = new RegExp(`Hardware Port: ([^\\n]+)\\nDevice: ${iface}\\n`).exec(ports)?.[1] ?? "";
  if (/wi-?fi|airport/i.test(port)) return "Wi-Fi";
  if (/ethernet|lan|thunderbolt/i.test(port)) return "Ethernet";
  return "network";
}

/** The rig's own cable and network addresses, read on the rig, for its certificate. */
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
 * lsim pin: the M0 stand-in for pairing. Each side makes its own key where it lives and
 * only certificates cross, over the SSH session the user already trusts. Real
 * numeric-comparison pairing replaces this in M1.
 */
export async function pinCommand(rig: string, lan = false): Promise<number> {
  let ip = "";
  let ips: string[] = [];
  let primaryCert = "";
  let rigCert = "";
  return runTasks(
    { command: "pin", right: `${rig} · M0 pairing stand-in` },
    [
      {
        title: lan ? "Find the rig's cable and network addresses" : "Find the rig's address",
        run: async () => {
          ip = await rigAddress(rig);
          // The cert must name every address the primary may dial: with --lan, all of them.
          ips = lan ? [...new Set([ip, ...(await rigAddresses(rig))])] : [ip];
          return lan ? `${ips.length} addresses, via ${linkVia(ip)}` : `via ${linkVia(ip)}`;
        },
      },
      {
        title: "This Mac's identity",
        run: async () => {
          const local = Bun.spawnSync(["sh", "-c", identityScript(LOCAL_HOME, "primary")]);
          if (local.exitCode !== 0) throw new Error(local.stderr.toString());
          primaryCert = readFileSync(join(LOCAL_HOME, "identity.crt"), "utf8");
          return "key in ~/.lsim";
        },
      },
      {
        title: "The rig's identity, as _lsim",
        run: async () => {
          await must(rig, `${AS_LSIM} sh -c ${shellQuote(identityScript(RIG_HOME, rig, ips))}`);
          rigCert = await must(rig, `${AS_LSIM} cat ${RIG_HOME}/identity.crt`);
          return "key in _lsim's home";
        },
      },
      {
        title: "Pin each Mac's certificate on the other",
        run: async () => {
          await must(
            rig,
            `printf '%s' ${shellQuote(primaryCert)} | ${AS_LSIM} sh -c 'umask 077; cat > ${RIG_HOME}/peers/primary.crt'`,
          );
          mkdirSync(join(LOCAL_HOME, "rigs"), { recursive: true, mode: 0o700 });
          const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
          writeFileSync(rigCertPath, rigCert);
          chmodSync(rigCertPath, 0o644);
          return "both pinned";
        },
      },
    ],
    async () => ({
      tone: "success",
      title: `Pinned ${rig} and this Mac to each other`,
      lines: [
        `${rig.padEnd(10)} ${await fingerprint(rigCert)}`,
        `${"primary".padEnd(10)} ${await fingerprint(primaryCert)}`,
      ],
    }),
  );
}

/** lsim rig deploy: copy the tracked source to the rig and (re)start lsimd as _lsim. */
export async function deployCommand(rig: string, source: string, lan = false): Promise<number> {
  let ip = "";
  let via: Via = "cable";
  return runTasks(
    { command: "rig deploy", right: `${rig} · source ${source}` },
    [
      {
        title: "Find the rig's address",
        run: async () => {
          ip = await rigAddress(rig);
          via = linkVia(ip);
          if (via !== "cable" && !lan) {
            throw new Error(
              `This Mac reaches ${rig} over ${via}, not the cable. lsimd listens on the cable only unless you opt in: lsim rig deploy --lan`,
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
        title: "Stop the old lsimd",
        run: async () => {
          await sshShell(rig).run(`${AS_LSIM} pkill -f 'apps/daemon/src/index.ts' ; sleep 1`);
          return "stopped";
        },
      },
      {
        title: lan
          ? "Start lsimd as _lsim, on the local network (--lan)"
          : "Start lsimd as _lsim, on the cable only",
        run: async () => {
          const start =
            // The whole subshell is redirected: any fd left on the SSH channel keeps ssh waiting.
            `cd /tmp && ${AS_LSIM} /bin/sh -c "(cd ${RIG_CODE} && trap '' HUP && ` +
            `HOME=/var/lsim PATH=/opt/homebrew/bin:/usr/bin:/bin exec /opt/homebrew/bin/bun apps/daemon/src/index.ts ` +
            `--bind ${ip}${lan ? " --lan" : ""} --port ${PORT} --home ${RIG_HOME} --rig ${rig} --source ${source}) ` +
            `</dev/null >/var/lsim/lsimd.log 2>&1 &"`;
          await must(rig, start);
          await Bun.sleep(1500);
          return via === "cable" ? `${ip}:${PORT}` : `${via}, port ${PORT}`;
        },
      },
    ],
    async () => ({
      tone: "success",
      title: "lsimd is running · last log lines",
      lines: (await must(rig, `${AS_LSIM} tail -3 /var/lsim/lsimd.log`)).trim().split("\n"),
    }),
  );
}

/** lsim open: the loopback proxy to the rig, with the viewer. Prints a single-use URL. */
export async function openCommand(rig: string, port: number): Promise<number> {
  const { ip, rigUrl, tls } = await pinnedLink(rig);
  const via = linkVia(ip);
  await certCoversAddress(rig, rigUrl, tls, via);
  if (!(await portFree(port))) {
    throw new Error(
      `Port ${port} is busy: lsim open is probably already running. Stop it, or use --port.`,
    );
  }
  const proxy = createProxy({
    port,
    rig: { url: rigUrl, tls },
    assets: await buildViewer(),
    via,
    host: localHost,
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

/** The rig's lsimd URL and this Mac's mTLS client options, once the two are pinned. */
async function pinnedLink(rig: string) {
  const ip = await rigAddress(rig);
  const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
  if (!existsSync(rigCertPath)) throw new Error(`${rig} is not pinned yet: run lsim pin first.`);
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
        `${rig}'s certificate doesn't name the address you reach it at over ${via}. Run lsim pin --lan, then lsim rig deploy --lan.`,
      );
    }
    // Any other failure (rig asleep, lsimd stopped) is shown live once the viewer is up.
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

/** lsimd over mTLS first; failing that, whether the rig answers SSH at all. */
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
