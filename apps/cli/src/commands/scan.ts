import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { type FoundRig, scanLan } from "@localsim/link";
import { runTasks } from "../ui/tasks.tsx";
import { linkVia, thisMac } from "./link.ts";

export const SSH_CONFIG = join(homedir(), ".ssh", "config");
const ALIAS = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ACCOUNT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,31}$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Whether an ssh config already has a Host entry for this alias. */
export function hasHost(config: string, alias: string): boolean {
  return config
    .split("\n")
    .some((l) => /^\s*host\s/i.test(l) && l.trim().split(/\s+/).slice(1).includes(alias));
}

/** The ssh config entry for the rig; the address and names are checked, so nothing can inject a line. */
export function sshBlock(
  alias: string,
  ip: string,
  account?: string,
  extra: readonly string[] = [],
): string {
  if (!ALIAS.test(alias)) throw new Error("the rig's name is not a valid ssh alias");
  if (!IPV4.test(ip)) throw new Error("not an IPv4 address");
  if (account !== undefined && !ACCOUNT.test(account))
    throw new Error("--user is not an account name");
  return `\nHost ${alias}\n  HostName ${ip}\n${account ? `  User ${account}\n` : ""}${extra.map((l) => `  ${l}\n`).join("")}`;
}

function reachable(ip: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: ip, port, timeout: 1500 });
    const done = (ok: boolean) => {
      s.destroy();
      resolve(ok);
    };
    s.once("connect", () => done(true));
    s.once("timeout", () => done(false));
    s.once("error", () => done(false));
  });
}

/** Prefers an address this Mac reaches over the network: scanning is for the Wi-Fi way in. */
function pick(found: FoundRig): string {
  const network = found.addresses.find((ip) => linkVia(ip) !== "Thunderbolt");
  const ip = network ?? found.addresses[0];
  if (!ip) throw new Error("no address");
  return ip;
}

/**
 * lsim scan: find the rig on this network and, with --write, add it to ~/.ssh/config so the
 * other commands can reach it. Addresses and hostnames stay off the screen: callsigns only.
 */
export async function scanCommand(rig: string, write: boolean, account?: string): Promise<number> {
  let found: FoundRig[] = [];
  let match: FoundRig | undefined;
  let ip = "";
  let via = "";
  let note = "";
  return runTasks(
    { command: "scan", right: `looking for ${rig} on this network` },
    [
      {
        title: "Look for rigs on this network",
        run: async () => {
          found = await scanLan();
          if (found.length === 0) {
            throw new Error(
              "No rig answered. lsimd announces itself only with --lan (lsim rig deploy --lan), and both Macs must be on the same network.",
            );
          }
          return `${found.length} found: ${found.map((f) => f.rig).join(", ")}`;
        },
      },
      {
        title: `Find ${rig}`,
        run: async () => {
          match = found.find((f) => f.rig === rig);
          if (!match) {
            throw new Error(`${rig} is not among them. Name one with --rig ${found[0]?.rig}.`);
          }
          return "answered";
        },
      },
      {
        title: "Reach it",
        run: async () => {
          if (!match) throw new Error("no rig");
          ip = pick(match);
          via = linkVia(ip);
          if (!(await reachable(ip, match.port))) {
            throw new Error(`${rig} announced itself but does not answer on its port from here.`);
          }
          return `over ${via}`;
        },
      },
      {
        title: "Add it to ~/.ssh/config",
        run: async () => {
          const config = existsSync(SSH_CONFIG) ? readFileSync(SSH_CONFIG, "utf8") : "";
          if (hasHost(config, rig)) {
            note = `~/.ssh/config already has ${rig}; check its HostName is the address you reach it at.`;
            return "already there";
          }
          if (!write) return "not written (add --write)";
          mkdirSync(join(homedir(), ".ssh"), { recursive: true, mode: 0o700 });
          appendFileSync(SSH_CONFIG, sshBlock(rig, ip, account), { mode: 0o600 });
          chmodSync(SSH_CONFIG, 0o600);
          return "added";
        },
      },
    ],
    async () => {
      const config = existsSync(SSH_CONFIG) ? readFileSync(SSH_CONFIG, "utf8") : "";
      const lines = note ? [note] : [];
      if (!hasHost(config, rig)) {
        return {
          tone: "success" as const,
          title: `${rig} is on this network`,
          lines: [...lines, "Run lsim scan --write to add it to ~/.ssh/config."],
        };
      }
      const ssh = Bun.spawnSync([
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=5",
        rig,
        "true",
      ]);
      lines.push(
        ssh.exitCode === 0
          ? `SSH to ${rig} works. Next: lsim pin --lan --as <a name for this Mac> (now ${thisMac()}).`
          : `This Mac can't SSH to ${rig} yet. Pair them: lsim pair --on-rig --lan on the rig, then lsim pair --lan --as <a name for this Mac> here.`,
      );
      return { tone: "success" as const, title: `${rig} is ready to pin over ${via}`, lines };
    },
  );
}
