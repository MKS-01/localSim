/**
 * Shell script that creates a P-256 identity (key + self-signed cert, 10 years) in `dir`
 * if none exists. Run where the key must live (the rig as _lsim, or the primary), so the
 * private key never crosses the link. openssl does the crypto; nothing home-made.
 */
export function identityScript(dir: string, callsign: string, ip?: string): string {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(callsign)) throw new Error(`bad callsign: ${callsign}`);
  if (ip !== undefined && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error(`bad IP: ${ip}`);
  const san = ip ? `-addext 'subjectAltName=IP:${ip}'` : "";
  return [
    "set -e",
    "umask 077",
    `mkdir -p '${dir}/peers'`,
    `cd '${dir}'`,
    "if [ ! -f identity.key ]; then",
    "  openssl ecparam -name prime256v1 -genkey -noout -out identity.key",
    `  openssl req -new -x509 -key identity.key -out identity.crt -days 3650 -subj '/CN=${callsign}' ${san}`,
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
