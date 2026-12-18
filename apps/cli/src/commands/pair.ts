import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { homedir, type NetworkInterfaceInfo, networkInterfaces, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { advertise, PAIR_SERVICE, scanLan } from "@localsim/link";
import { PAIR_LIMITS, PAIR_PORT, type PairHello, type PairOffer, SshKey } from "@localsim/protocol";
import { identityScript, openPairing, PairingUnreachable, startPairing } from "@localsim/security";
import { printCard } from "../ui/print.tsx";
import {
  AS_LSIM,
  LOCAL_HOME,
  linkVia,
  pinCommand,
  REPO,
  RIG_HOME,
  rigAddress,
  thisMac,
} from "./link.ts";
import { hasHost, SSH_CONFIG, sshBlock } from "./scan.ts";

const CALLSIGN = /^[a-z][a-z0-9-]{0,31}$/;
const HOST_KEY = "/etc/ssh/ssh_host_ed25519_key.pub";
/** The rig's fixed Thunderbolt address, as scripts/rig-bootstrap.sh sets it. */
const RIG_IP = process.env.LSIM_RIG_IP ?? "10.0.0.1";

/** This Mac's usable addresses: Thunderbolt's bridge, and with --lan its network ones. */
export function pairingAddresses(
  lan: boolean,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  return (
    Object.entries(interfaces)
      // Only bridge0 is Thunderbolt: bridge100 and up are Internet Sharing and VMs.
      .filter(([name]) => name === "bridge0" || (lan && /^en\d+$/.test(name)))
      .flatMap(([, addrs]) => addrs ?? [])
      .filter((a) => a.family === "IPv4" && !a.address.startsWith("169.254."))
      .map((a) => a.address)
      .slice(0, 4)
  );
}

/** "type base64" from a public key file: its comment (often a name or email) is dropped. */
export function keyOnly(line: string): string {
  const key = line.trim().split(/\s+/).slice(0, 2).join(" ");
  if (!SshKey.safeParse(key).success) throw new Error("not a public key lsim can use");
  return key;
}

/** Adds a Mac's key to authorized_keys, once. */
export function authorize(sshDir: string, mac: Pick<PairHello, "name" | "sshKey">): void {
  mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  const file = join(sshDir, "authorized_keys");
  const now = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (now.split("\n").some((l) => !l.trim().startsWith("#") && l.includes(mac.sshKey))) return;
  const gap = now && !now.endsWith("\n") ? "\n" : "";
  appendFileSync(file, `${gap}${mac.sshKey} lsim-${mac.name}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}

/** First line of ~/.ssh/config, so what pairing proved wins over any older entry or Host *. */
export const SSH_INCLUDE = "Include ~/.lsim/rigs/*.ssh";

/** lsim's own ssh settings for a paired rig: its account, and only the host key the code covered. */
export function trustBlock(rig: string, account: string, identityFile?: string): string {
  return [
    `Host ${rig}`,
    `  User ${account}`,
    `  HostKeyAlias lsim-${rig}`,
    `  UserKnownHostsFile ~/.lsim/rigs/${rig}.known_hosts`,
    "  StrictHostKeyChecking yes",
    ...(identityFile ? [`  IdentityFile ${identityFile}`] : []),
    "",
  ].join("\n");
}

/** The user's ssh config with lsim's include on top and, if the rig is new, its address. */
export function withRig(config: string, rig: string, ip: string): string {
  const entry = hasHost(config, rig) ? "" : sshBlock(rig, ip);
  const gap = entry && config && !config.endsWith("\n") ? "\n" : "";
  const top = config.split("\n").includes(SSH_INCLUDE) ? "" : `${SSH_INCLUDE}\n\n`;
  return top + config + gap + entry;
}

async function ask(question: string, signal?: AbortSignal): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.once("SIGINT", () => process.exit(130));
  try {
    return (await (signal ? rl.question(question, { signal }) : rl.question(question))).trim();
  } finally {
    rl.close();
  }
}

function needsPerson(): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Pairing needs a person at the keyboard: run it in a terminal.");
  }
}

/** Gives Thunderbolt its fixed address when it has none; macOS asks for the password. */
function setUpBridge(role: "rig" | "mac"): void {
  if (pairingAddresses(false).length > 0) return;
  const script = join(REPO, "scripts/rig-bootstrap.sh");
  if (!existsSync(script)) {
    throw new Error("Thunderbolt has no address here. Run this from a clone of the localSim repo.");
  }
  console.log("Thunderbolt has no fixed address yet. Setting it up first.");
  const run = Bun.spawnSync(["bash", script, role], {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  if (run.exitCode !== 0 || pairingAddresses(false).length === 0) {
    throw new Error("Thunderbolt still has no address. Check the Thunderbolt cable and try again.");
  }
}

function remoteLoginOn(): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: "127.0.0.1", port: 22, timeout: 1500 });
    const end = (on: boolean) => {
      s.destroy();
      resolve(on);
    };
    s.once("connect", () => end(true));
    s.once("timeout", () => end(false));
    s.once("error", () => end(false));
  });
}

/** One line in the rig's audit log; the owner's home holds it until _lsim exists (lsim pin moves it). */
function audit(target: string, ok: boolean): void {
  const line = `${JSON.stringify({ t: new Date().toISOString(), action: "pair", target, ok })}\n`;
  const asLsim = Bun.spawnSync(
    ["sh", "-c", `cd /tmp && ${AS_LSIM} sh -c 'umask 077; cat >> ${RIG_HOME}/audit.log'`],
    { stdin: new TextEncoder().encode(line), stdout: "ignore", stderr: "ignore" },
  );
  if (asLsim.exitCode === 0) return;
  mkdirSync(LOCAL_HOME, { recursive: true, mode: 0o700 });
  appendFileSync(join(LOCAL_HOME, "pair-audit.log"), line, { mode: 0o600 });
}

/** A certificate for this pairing window only: its key is deleted before anyone connects. */
function throwawayIdentity(rig: string) {
  const dir = mkdtempSync(join(tmpdir(), "lsim-pair-"));
  try {
    const made = Bun.spawnSync(["sh", "-c", identityScript(dir, rig)]);
    if (made.exitCode !== 0) throw new Error("openssl could not make the pairing certificate.");
    return {
      key: readFileSync(join(dir, "identity.key"), "utf8"),
      cert: readFileSync(join(dir, "identity.crt"), "utf8"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** lsim pair --on-rig: opens pairing for two minutes and lets in the Mac whose code is typed here. */
export async function pairOnRigCommand(rig: string, lan: boolean): Promise<number> {
  needsPerson();
  if (process.env.SSH_CONNECTION) {
    throw new Error("Pairing opens only at the rig itself, not over SSH.");
  }
  if (!CALLSIGN.test(rig)) {
    throw new Error("--rig names this rig: lowercase letters, digits and dashes, e.g. rig-alpha");
  }
  if (!lan) setUpBridge("rig");
  if (!(await remoteLoginOn()) || !existsSync(HOST_KEY)) {
    throw new Error(
      "Remote Login is off. Turn it on in System Settings > General > Sharing, then run this again.",
    );
  }
  const binds = pairingAddresses(lan);
  if (binds.length === 0) throw new Error("This Mac has no address to pair on.");

  let wrong = 0;
  const pairing = openPairing({
    binds,
    port: PAIR_PORT,
    throwaway: throwawayIdentity(rig),
    rig,
    account: userInfo().username,
    hostKey: keyOnly(readFileSync(HOST_KEY, "utf8")),
    askCode: (name, left, signal) =>
      ask(
        `\n${name} wants to pair. Type the 6 digits it shows (${left} ${left === 1 ? "try" : "tries"} left): `,
        signal,
      ),
    refused: (name) => {
      wrong += 1;
      audit(name, false);
      console.log("That is not the code.");
    },
    accept: async (mac) => {
      // Logged first: if it can't be logged, nobody is let in.
      audit(mac.name, true);
      try {
        authorize(join(homedir(), ".ssh"), mac);
      } catch (e) {
        audit(mac.name, false);
        throw e;
      }
    },
  });
  const announce = lan ? advertise(rig, PAIR_PORT, PAIR_SERVICE) : undefined;
  // Ctrl+C at the prompt exits from here, and must not leave the announcement running.
  process.once("exit", () => announce?.stop());
  printCard({
    tone: "info",
    title: `${rig} is open for pairing for 2 minutes`,
    lines: [`On your Mac, run: lsim pair${lan ? " --lan --as <a name for it>" : ""}`],
  });
  const end = await pairing.done;
  announce?.stop();
  if (end.ok) {
    printCard({
      tone: "success",
      title: `Paired with ${end.name}`,
      lines: ["Go back to your Mac and confirm there."],
    });
    return 0;
  }
  // Closed by reconnects rather than wrong codes: that is what an attack looks like.
  if (end.why === "tries" && wrong < PAIR_LIMITS.tries) audit("too many reconnects", false);
  throw new Error(
    {
      expired: "The two minutes are up and no Mac was paired. Run it again.",
      tries: "Too many tries, so pairing closed and no Mac was paired.",
      failed: `No Mac was paired: ${end.error}`,
      stopped: "Pairing was stopped.",
    }[end.why],
  );
}

interface MacKey {
  sshKey: string;
  /** Set when the key is lsim's own, so the ssh config must name it. */
  identityFile?: string;
  /** Writes a newly made key to disk; called only after the user confirms. */
  save(): void;
}

/** The key SSH would offer this rig, or one made for lsim when this Mac has none. */
function macSshKey(rig: string): MacKey {
  const config = Bun.spawnSync(["ssh", "-G", rig]).stdout.toString();
  const agent = Bun.spawnSync(["ssh-add", "-L"]).stdout.toString();
  const files = [...config.matchAll(/^identityfile (.+)$/gm)].map((m) =>
    (m[1] ?? "").replace(/^~/, homedir()),
  );
  for (const f of files.sort((a, b) => Number(/ed25519$/.test(b)) - Number(/ed25519$/.test(a)))) {
    try {
      const sshKey = keyOnly(readFileSync(`${f}.pub`, "utf8"));
      // A .pub alone is no use unless ssh-agent holds its private half.
      if (existsSync(f) || agent.includes(sshKey)) return { sshKey, save() {} };
    } catch {}
  }
  const own = join(LOCAL_HOME, "ssh_ed25519");
  const identityFile = "~/.lsim/ssh_ed25519";
  if (existsSync(own)) {
    return { sshKey: keyOnly(readFileSync(`${own}.pub`, "utf8")), identityFile, save() {} };
  }
  const dir = mkdtempSync(join(tmpdir(), "lsim-key-"));
  try {
    const f = join(dir, "key");
    const made = Bun.spawnSync(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "", "-f", f]);
    if (made.exitCode !== 0) throw new Error("ssh-keygen could not make a key for this Mac.");
    const [secret, pub] = [readFileSync(f, "utf8"), readFileSync(`${f}.pub`, "utf8")];
    return {
      sshKey: keyOnly(pub),
      identityFile,
      save() {
        mkdirSync(LOCAL_HOME, { recursive: true, mode: 0o700 });
        writeFileSync(own, secret, { mode: 0o600 });
        writeFileSync(`${own}.pub`, pub);
      },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Where the rig may be listening: over --lan whoever announces pairing, else Thunderbolt. */
async function findPairing(rig: string, lan: boolean): Promise<string | null> {
  if (lan) {
    const found = (await scanLan(undefined, PAIR_SERVICE)).find((f) => f.rig === rig);
    return found?.addresses[0] ?? null;
  }
  const config = existsSync(SSH_CONFIG) ? readFileSync(SSH_CONFIG, "utf8") : "";
  if (!hasHost(config, rig)) return RIG_IP;
  const ip = await rigAddress(rig);
  return linkVia(ip) === "Thunderbolt" ? ip : RIG_IP;
}

/** Saves what the code proved. Returns whether ~/.ssh/config gained an entry for the rig. */
function saveRig(ip: string, offer: PairOffer, identityFile?: string): boolean {
  const { rig, account, hostKey } = offer;
  const file = (ext: string) => join(LOCAL_HOME, "rigs", `${rig}.${ext}`);
  mkdirSync(join(LOCAL_HOME, "rigs"), { recursive: true, mode: 0o700 });
  const known = `lsim-${rig} ${hostKey}\n`;
  // A different host key is a new or reinstalled rig: the certificate pinned before is dead.
  if (existsSync(file("known_hosts")) && readFileSync(file("known_hosts"), "utf8") !== known) {
    rmSync(file("crt"), { force: true });
  }
  writeFileSync(file("known_hosts"), known, { mode: 0o600 });
  writeFileSync(file("ssh"), trustBlock(rig, account, identityFile), { mode: 0o600 });
  const config = existsSync(SSH_CONFIG) ? readFileSync(SSH_CONFIG, "utf8") : "";
  mkdirSync(join(homedir(), ".ssh"), { recursive: true, mode: 0o700 });
  writeFileSync(SSH_CONFIG, withRig(config, rig, ip), { mode: 0o600 });
  return !hasHost(config, rig);
}

/** lsim pair: shows 6 digits to type on the rig, then sets up SSH and, if it can, pins. */
export async function pairCommand(rig: string, lan: boolean, as?: string): Promise<number> {
  needsPerson();
  const name = as ?? thisMac();
  if (!CALLSIGN.test(name)) {
    throw new Error("--as takes a callsign: lowercase letters, digits and dashes, e.g. mac-bravo");
  }
  if (!lan) setUpBridge("mac");
  const { sshKey, identityFile, save } = macSshKey(rig);

  console.log(
    `\nOn the rig, run: lsim pair --on-rig${lan ? " --lan" : ""}\nLooking for ${rig} (Ctrl+C stops)…`,
  );
  const deadline = Date.now() + PAIR_LIMITS.windowMs;
  let ip = "";
  let session: Awaited<ReturnType<typeof startPairing>> | undefined;
  while (!session) {
    ip = (await findPairing(rig, lan)) ?? "";
    try {
      if (!ip) throw new PairingUnreachable();
      session = await startPairing(`wss://${ip}:${PAIR_PORT}/v1/pair`, { name, sshKey });
    } catch (e) {
      if (!(e instanceof PairingUnreachable)) throw e;
      if (Date.now() > deadline) {
        throw new Error(
          `${rig} never opened pairing. Run lsim pair --on-rig on it, then try again.`,
        );
      }
      await Bun.sleep(1000);
    }
  }
  const { offer, code } = session;
  if (offer.rig !== rig) {
    session.close();
    session.result.catch(() => {});
    throw new Error(`That rig calls itself ${offer.rig}. Run lsim pair --rig ${offer.rig}.`);
  }
  printCard({
    tone: "info",
    title: `${code.slice(0, 3)} ${code.slice(3)}`,
    lines: [`Type these digits on ${rig}.`],
  });
  const result = await session.result;
  session.close();
  if (!result.ok) throw new Error(`${rig} did not pair: ${result.text}`);

  // "Paired" came over a link nothing vouches for yet, so the rig's own screen has the last word.
  const yes = await ask(`Does the rig's own screen say "Paired with ${name}"? [y/N] `);
  if (!/^y(es)?$/i.test(yes)) {
    throw new Error(
      "Nothing was saved on this Mac. If the rig refused the code, something between the two Macs may be interfering.",
    );
  }
  save();
  const added = saveRig(ip, offer, identityFile);
  writeFileSync(join(LOCAL_HOME, "callsign"), `${name}\n`);

  // Plain ssh, exactly as every later command runs it.
  const ssh = (command: string) =>
    Bun.spawnSync(["ssh", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", rig, command], {
      stdin: "ignore",
    }).exitCode;
  if (ssh("true") !== 0) {
    throw new Error(
      added
        ? `Paired, but SSH to ${rig} does not work yet. If your key has a passphrase, run ssh-add, then lsim doctor.`
        : `Paired, but the ${rig} entry already in ~/.ssh/config does not reach it. Check its HostName is the rig's address, then run lsim doctor.`,
    );
  }
  const ready = ssh(`${AS_LSIM} true`) === 0;
  // No _lsim yet means no identity on the rig, so rig setup must pin again at its end.
  if (!ready) rmSync(join(LOCAL_HOME, "rigs", `${rig}.crt`), { force: true });
  printCard({
    tone: "success",
    title: `Paired with ${rig}`,
    lines: [
      added ? "Added it to ~/.ssh/config." : "Kept the entry already in ~/.ssh/config.",
      ready ? "Swapping certificates next." : "Next: lsim doctor, then lsim rig setup.",
    ],
  });
  return ready ? pinCommand(rig, lan, name) : 0;
}
