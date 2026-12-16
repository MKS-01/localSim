import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Identity } from "./mtls.ts";

/**
 * Throwaway identities for tests, generated per run so no key is ever committed.
 * Test-only: real identities live in the Keychain (M1).
 */
export function testIdentities() {
  const dir = mkdtempSync(join(tmpdir(), "lsim-test-ids-"));
  return {
    make(callsign: string): Identity {
      const key = join(dir, `${callsign}.key`);
      const cert = join(dir, `${callsign}.crt`);
      const res = Bun.spawnSync([
        "openssl",
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:P-256",
        "-nodes",
        "-days",
        "1",
        "-subj",
        `/CN=${callsign}`,
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        key,
        "-out",
        cert,
      ]);
      if (res.exitCode !== 0) throw new Error(`openssl failed: ${res.stderr.toString()}`);
      return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
