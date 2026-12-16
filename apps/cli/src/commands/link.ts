import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { sshShell } from "@localsim/provision";
import { fingerprint, identityScript, mtlsClientOptions } from "@localsim/security";
import { createProxy } from "../proxy/server.ts";
import { buildViewer } from "../viewer-assets.ts";

// Where things live. The rig's identity is _lsim's, in its 700 home.
export const LOCAL_HOME = join(homedir(), ".lsim");
const RIG_HOME = "/var/lsim/.lsim";
const RIG_CODE = "/Users/Shared/localsim";
// The repo root, so commands work from any folder (rsync and git ls-files run here).
const REPO = join(import.meta.dir, "../../../..");
const PORT = 7412;
const AS_LSIM = "sudo -n -u _lsim";

/** The rig's bridge IP, from the user's ssh config, so nothing here hardcodes it. */
async function rigAddress(rig: string): Promise<string> {
  const out = await new Response(
    Bun.spawn(["ssh", "-G", "-o", "RequestTTY=no", rig], { stdout: "pipe", stderr: "ignore" })
      .stdout,
  ).text();
  const ip = /^hostname (\S+)$/m.exec(out)?.[1];
  if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    throw new Error(`${rig}: HostName in ~/.ssh/config must be the rig's bridge IP`);
  }
  return ip;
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
export async function pinCommand(rig: string): Promise<number> {
  const ip = await rigAddress(rig);
  const local = Bun.spawnSync(["sh", "-c", identityScript(LOCAL_HOME, "primary")]);
  if (local.exitCode !== 0) throw new Error(local.stderr.toString());
  const primaryCert = readFileSync(join(LOCAL_HOME, "identity.crt"), "utf8");

  await must(rig, `${AS_LSIM} sh -c ${shellQuote(identityScript(RIG_HOME, rig, ip))}`);
  const rigCert = await must(rig, `${AS_LSIM} cat ${RIG_HOME}/identity.crt`);
  await must(
    rig,
    `printf '%s' ${shellQuote(primaryCert)} | ${AS_LSIM} sh -c 'umask 077; cat > ${RIG_HOME}/peers/primary.crt'`,
  );

  mkdirSync(join(LOCAL_HOME, "rigs"), { recursive: true, mode: 0o700 });
  const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
  writeFileSync(rigCertPath, rigCert);
  chmodSync(rigCertPath, 0o644);

  console.log(`Pinned ${rig} and this Mac to each other.`);
  console.log(`  ${rig}  ${await fingerprint(rigCert)}`);
  console.log(`  primary    ${await fingerprint(primaryCert)}`);
  return 0;
}

/** lsim rig deploy: copy the tracked source to the rig and (re)start lsimd as _lsim. */
export async function deployCommand(rig: string, source: string): Promise<number> {
  const ip = await rigAddress(rig);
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
  console.log(`Copied ${list.length} files to ${rig}.`);
  await must(rig, `cd ${RIG_CODE} && bun install --frozen-lockfile >/dev/null`);

  // Stop the old lsimd, then start the new one detached, as _lsim, on the bridge only.
  await sshShell(rig).run(`${AS_LSIM} pkill -f 'apps/daemon/src/index.ts' ; sleep 1`);
  const start =
    // The whole subshell is redirected: any fd left on the SSH channel keeps ssh waiting.
    `cd /tmp && ${AS_LSIM} /bin/sh -c "(cd ${RIG_CODE} && trap '' HUP && ` +
    `HOME=/var/lsim PATH=/opt/homebrew/bin:/usr/bin:/bin exec /opt/homebrew/bin/bun apps/daemon/src/index.ts ` +
    `--bind ${ip} --port ${PORT} --home ${RIG_HOME} --rig ${rig} --source ${source}) ` +
    `</dev/null >/var/lsim/lsimd.log 2>&1 &"`;
  await must(rig, start);
  await Bun.sleep(1500);
  console.log((await must(rig, `${AS_LSIM} tail -3 /var/lsim/lsimd.log`)).trim());
  return 0;
}

/** lsim open: the loopback proxy to the rig, with the viewer. Prints a single-use URL. */
export async function openCommand(rig: string, port: number): Promise<number> {
  const ip = await rigAddress(rig);
  const rigCertPath = join(LOCAL_HOME, "rigs", `${rig}.crt`);
  if (!existsSync(rigCertPath)) {
    console.error(`${rig} is not pinned yet: run lsim pin first.`);
    return 1;
  }
  const self = {
    key: readFileSync(join(LOCAL_HOME, "identity.key"), "utf8"),
    cert: readFileSync(join(LOCAL_HOME, "identity.crt"), "utf8"),
  };
  if (!(await portFree(port))) {
    console.error(
      `Port ${port} is busy: lsim open is probably already running. Stop it, or use --port.`,
    );
    return 1;
  }
  const proxy = createProxy({
    port,
    rig: {
      url: `https://${ip}:${PORT}`,
      tls: mtlsClientOptions(self, readFileSync(rigCertPath, "utf8")),
    },
    assets: await buildViewer(),
  });
  console.log(`Viewer for ${rig} on http://127.0.0.1:${proxy.server.port}`);
  const url = proxy.launchUrl();
  console.log(`\nOpening Chrome. If it doesn't open, use this once (single use):\n  ${url}\n`);
  const chrome = Bun.spawnSync(["open", "-a", "Google Chrome", url]);
  if (chrome.exitCode !== 0) Bun.spawnSync(["open", url]);
  console.log("Ctrl+C stops the viewer.");
  await new Promise(() => {}); // serve until Ctrl+C
  return 0;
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
