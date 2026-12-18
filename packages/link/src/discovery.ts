/**
 * Finding a rig on the local network, over Bonjour (macOS's own `dns-sd`). lsimd advertises
 * itself only with --lan, as a callsign and a port. Everything heard here comes from the
 * network and is untrusted: it is validated, handed to `dns-sd` as arguments (never a
 * shell), and only ever used to learn an address. Trust comes from the pinned keys.
 */

export const SERVICE = "_lsim._tcp";
/** Announced by `lsim pair --on-rig --lan` while pairing is open, and only then. */
export const PAIR_SERVICE = "_lsim-pair._tcp";
export type Service = typeof SERVICE | typeof PAIR_SERVICE;

const CALLSIGN = /^[a-z][a-z0-9-]{0,31}$/;
const INSTANCE = /^lsim ([a-z][a-z0-9-]{0,31})$/;
const HOST = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}(\.[A-Za-z0-9-]{1,63}){0,4}\.?$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const MAX_FOUND = 8;

export interface FoundRig {
  /** The rig's callsign, e.g. rig-alpha. */
  rig: string;
  port: number;
  /** IPv4 addresses it answered on. Not for logs: only for the ssh config and a reachability check. */
  addresses: string[];
}

/** Instance names from `dns-sd -B`; anything that isn't "lsim <callsign>" is dropped. */
export function parseBrowse(out: string, service: Service = SERVICE): string[] {
  const names = new Set<string>();
  for (const line of out.split("\n")) {
    const m = /\bAdd\s+\d+\s+\d+\s+local\.\s+(\S+)\.\s+(.+?)\s*$/.exec(line);
    if (m?.[1] === service && m[2] && INSTANCE.test(m[2])) names.add(m[2]);
  }
  return [...names].slice(0, MAX_FOUND);
}

/** The host, port and callsign from `dns-sd -L`, or null if any of them is not what lsimd sends. */
export function parseLookup(out: string): { host: string; port: number; rig: string } | null {
  const reach = /can be reached at (\S+?):(\d{1,5}) /.exec(out);
  const txt = /^ (.*)$/m.exec(out)?.[1] ?? "";
  const rig = /(?:^|\s)rig=(\S+)/.exec(txt)?.[1] ?? "";
  const version = /(?:^|\s)v=(\S+)/.exec(txt)?.[1];
  const host = reach?.[1] ?? "";
  const port = Number(reach?.[2]);
  if (!HOST.test(host) || !CALLSIGN.test(rig) || version !== "1") return null;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return { host, port, rig };
}

/** Usable IPv4 addresses from `dns-sd -G v4`: not loopback, link-local or "no such record". */
export function parseAddresses(out: string): string[] {
  const found = new Set<string>();
  for (const line of out.split("\n")) {
    if (!/\bAdd\b/.test(line) || /No Such Record/i.test(line)) continue;
    const ip = line
      .trim()
      .split(/\s+/)
      .find((t) => IPV4.test(t));
    if (!ip) continue;
    const octets = ip.split(".").map(Number);
    if (octets.some((o) => o > 255)) continue;
    if (octets[0] === 127 || octets[0] === 0 || (octets[0] === 169 && octets[1] === 254)) continue;
    found.add(ip);
  }
  return [...found];
}

/** Runs a command for a while and returns what it printed; dns-sd never exits by itself. */
async function runFor(cmd: string[], ms: number): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const timer = setTimeout(() => proc.kill(), ms);
  try {
    return await new Response(proc.stdout).text();
  } finally {
    clearTimeout(timer);
    proc.kill();
  }
}

/** Looks for rigs on this network. Takes a few seconds: Bonjour answers when it answers. */
export async function scanLan(
  ms = { browse: 2500, lookup: 2000, address: 1500 },
  service: Service = SERVICE,
): Promise<FoundRig[]> {
  const names = parseBrowse(await runFor(["dns-sd", "-B", service, "local"], ms.browse), service);
  const found = await Promise.all(
    names.map(async (name): Promise<FoundRig | null> => {
      const hit = parseLookup(await runFor(["dns-sd", "-L", name, service, "local"], ms.lookup));
      if (!hit) return null;
      const addresses = parseAddresses(await runFor(["dns-sd", "-G", "v4", hit.host], ms.address));
      return addresses.length ? { rig: hit.rig, port: hit.port, addresses } : null;
    }),
  );
  return found.filter((f): f is FoundRig => f !== null);
}

/** Announces this rig on the network until stopped. Never throws: a rig without it still works. */
export function advertise(rig: string, port: number, service: Service = SERVICE): { stop(): void } {
  if (!CALLSIGN.test(rig) || !Number.isInteger(port)) return { stop() {} };
  try {
    const proc = Bun.spawn(
      ["dns-sd", "-R", `lsim ${rig}`, service, "local", String(port), `rig=${rig}`, "v=1"],
      { stdout: "ignore", stderr: "ignore", stdin: "ignore" },
    );
    return { stop: () => proc.kill() };
  } catch {
    return { stop() {} };
  }
}
