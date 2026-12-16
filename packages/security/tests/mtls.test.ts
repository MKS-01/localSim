import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { type Identity, mtlsClientOptions, mtlsServerOptions } from "../src/index.ts";

// Keys are generated per run: nothing secret-looking is ever committed.
let dir: string;
function makeIdentity(name: string): Identity {
  const key = join(dir, `${name}.key`);
  const cert = join(dir, `${name}.crt`);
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
    `/CN=${name}`,
    "-addext",
    "subjectAltName=IP:127.0.0.1",
    "-keyout",
    key,
    "-out",
    cert,
  ]);
  if (res.exitCode !== 0) throw new Error(`openssl failed: ${res.stderr.toString()}`);
  return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
}

let rig: Identity;
let alpha: Identity; // the paired primary
let bravo: Identity; // a machine that never paired
let server: ReturnType<typeof Bun.serve>;

interface Outcome {
  status: string | null; // HTTP status line, or null if no HTTP response arrived
  protocol: string | null;
  error: string | null;
}

/** Raw TLS client so each refusal can be pinned to the handshake, not a fetch abstraction. */
function attempt(opts: tls.ConnectionOptions): Promise<Outcome> {
  return new Promise((resolve) => {
    let body = "";
    let protocol: string | null = null;
    let error: string | null = null;
    const s = tls.connect({ host: "127.0.0.1", port: server.port, ca: rig.cert, ...opts }, () => {
      protocol = s.getProtocol();
      s.write("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
    });
    s.on("data", (c) => {
      body += c;
    });
    s.on("error", (e: NodeJS.ErrnoException) => {
      error = e.code ?? e.message;
    });
    s.on("close", () => {
      const line = body.split("\r\n")[0];
      resolve({ status: line?.startsWith("HTTP/") ? line : null, protocol, error });
    });
    setTimeout(() => s.destroy(), 3000);
  });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "lsim-mtls-"));
  rig = makeIdentity("rig-alpha");
  alpha = makeIdentity("alpha");
  bravo = makeIdentity("bravo");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: mtlsServerOptions(rig, [alpha.cert]),
    fetch: () => new Response("ok"),
  });
});

afterAll(() => {
  server?.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

describe("mtls", () => {
  test("accepts the pinned peer over TLS 1.3", async () => {
    const r = await attempt({ key: alpha.key, cert: alpha.cert });
    expect(r.protocol).toBe("TLSv1.3");
    expect(r.status).toBe("HTTP/1.1 200 OK");
  });

  test("refuses an unpaired peer", async () => {
    const r = await attempt({ key: bravo.key, cert: bravo.cert });
    expect(r.status).toBeNull();
  });

  test("refuses a client with no certificate", async () => {
    const r = await attempt({});
    expect(r.status).toBeNull();
  });

  test("refuses TLS 1.2 even from the pinned peer", async () => {
    const r = await attempt({ key: alpha.key, cert: alpha.cert, maxVersion: "TLSv1.2" });
    expect(r.status).toBeNull();
    expect(r.protocol).toBeNull();
  });

  test("refuses plain HTTP", async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/`).catch(() => null);
    expect(res?.ok ?? false).toBe(false);
  });

  test("a client refuses a rig that is not the pinned one", async () => {
    const impostor = makeIdentity("rig-bravo");
    const r = await attempt({
      ...mtlsClientOptions(alpha, impostor.cert),
    } as tls.ConnectionOptions);
    expect(r.status).toBeNull();
    expect(r.error).not.toBeNull();
  });

  test("will not build server options with no pinned peers", () => {
    expect(() => mtlsServerOptions(rig, [])).toThrow(/no pinned peers/);
  });
});
