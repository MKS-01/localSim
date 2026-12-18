const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * How many primary Macs one rig serves: one rig and two Macs, three machines in all. A
 * starting point, not a design limit; `lsim pin` and `lsimd` both take `--max-primaries`.
 */
export const DEFAULT_MAX_PRIMARIES = 2;

/**
 * Shell script that creates a P-256 identity (key + self-signed cert, 10 years) in `dir`
 * if none exists. Run where the key must live (the rig as _lsim, or the primary), so the
 * private key never crosses the link. openssl does the crypto; nothing home-made.
 *
 * `ips` are the addresses the cert must name (the rig's cable address, plus its network
 * ones with --lan). When they change, the cert is re-issued from the same key, so the
 * key never changes and only the pinned cert needs swapping again.
 */
export function identityScript(dir: string, callsign: string, ips: readonly string[] = []): string {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(callsign)) throw new Error(`bad callsign: ${callsign}`);
  for (const ip of ips) if (!IPV4.test(ip)) throw new Error(`bad IP: ${ip}`);
  const want = ips.map((ip) => `IP:${ip}`).join(",");
  const san = want ? `-addext 'subjectAltName=${want}'` : "";
  return [
    "set -e",
    "umask 077",
    `mkdir -p '${dir}/peers'`,
    `cd '${dir}'`,
    "if [ ! -f identity.key ]; then",
    "  openssl ecparam -name prime256v1 -genkey -noout -out identity.key",
    "  rm -f identity.crt",
    "fi",
    // identity.san records what the cert names; a different list means a new cert.
    `if [ ! -f identity.crt ] || [ "$(cat identity.san 2>/dev/null)" != '${want}' ]; then`,
    `  openssl req -new -x509 -key identity.key -out identity.crt -days 3650 -subj '/CN=${callsign}' ${san}`,
    `  printf '%s' '${want}' > identity.san`,
    "fi",
    "chmod 600 identity.key",
    "chmod 644 identity.crt",
  ].join("\n");
}

/** SHA-256 fingerprint of a PEM certificate, as colon-separated hex. */
export async function fingerprint(pem: string): Promise<string> {
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ""), "base64");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", der));
  return [...hash].map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}
