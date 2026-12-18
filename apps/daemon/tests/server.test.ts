import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { assertLinkAllowed, assertSingleInterface, createDaemon } from "../src/server.ts";

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
let daemon: ReturnType<typeof createDaemon>;
let base: string;

beforeAll(() => {
  daemon = createDaemon({
    bind: "127.0.0.1",
    port: 0,
    identity: rig,
    pinnedPeers: [alpha.cert],
    rig: "rig-alpha",
    version: "0.0.0",
  });
  base = `https://127.0.0.1:${daemon.port}`;
});

afterAll(() => {
  daemon?.stop(true);
  ids.cleanup();
});

const tls = () => mtlsClientOptions(alpha, rig.cert);

function openStream(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`wss://127.0.0.1:${daemon.port}/v1/stream`, { tls: tls() });
    ws.onopen = () => resolve(ws);
    ws.onerror = () => reject(new Error("ws error"));
  });
}

describe("bind", () => {
  test.each(["0.0.0.0", "::", "localhost", ""])("refuses %p", (bind) => {
    expect(() => assertSingleInterface(bind)).toThrow();
  });

  test("accepts one concrete address", () => {
    expect(() => assertSingleInterface("10.0.0.1")).not.toThrow();
  });

  test("listens on the local network only with --lan", () => {
    const at = (address: string) => [{ address }] as never;
    const ifs = { lo0: at("127.0.0.1"), bridge0: at("10.0.0.1"), en0: at("192.168.1.20") };
    expect(() => assertLinkAllowed("10.0.0.1", false, ifs)).not.toThrow();
    expect(() => assertLinkAllowed("192.168.1.20", false, ifs)).toThrow(/--lan/);
    expect(() => assertLinkAllowed("192.168.1.20", true, ifs)).not.toThrow();
    expect(() => assertLinkAllowed("192.168.9.9", true, ifs)).toThrow(/not an address/);
  });
});

describe("several addresses", () => {
  test("a Mac on each address is served, and an unpinned one is refused on both", async () => {
    // Loopback v4 and v6 stand in for the cable and the network.
    const rigTwo = ids.make("rig-bravo");
    const two = createDaemon({
      bind: ["127.0.0.1", "::1"],
      port: 0,
      identity: rigTwo,
      pinnedPeers: [alpha.cert],
      rig: "rig-alpha",
      version: "0.0.0",
    });
    try {
      expect(two.ports).toHaveLength(2);
      const [v4, v6] = two.ports;
      const bravo = ids.make("bravo");
      // Bun's fetch cannot match an IPv6 name in a certificate, so that one skips the name
      // check; the pinned certificate and the client certificate still decide who gets in.
      const noName = { checkServerIdentity: () => undefined };
      for (const [url, extra] of [
        [`https://127.0.0.1:${v4}`, {}],
        [`https://[::1]:${v6}`, noName],
      ] as const) {
        const hello = await fetch(`${url}/v1/hello`, {
          tls: { ...mtlsClientOptions(alpha, rigTwo.cert), ...extra },
        });
        expect(hello.ok).toBe(true);
        const refused = await fetch(`${url}/v1/hello`, {
          tls: { ...mtlsClientOptions(bravo, rigTwo.cert), ...extra },
        }).catch(() => null);
        expect(refused).toBeNull();
      }
    } finally {
      two.stop(true);
    }
  });

  test("one address that is not this Mac's stops the daemon before it listens", () => {
    const attempt = () =>
      createDaemon({
        bind: ["127.0.0.1", "203.0.113.9"],
        lan: true,
        port: 0,
        identity: rig,
        pinnedPeers: [alpha.cert],
        rig: "rig-alpha",
        version: "0.0.0",
      });
    expect(attempt).toThrow(/not an address/);
  });
});

describe("lsimd", () => {
  test("says hello to the pinned primary", async () => {
    const res = await fetch(`${base}/v1/hello`, { tls: tls() });
    expect(await res.json()).toEqual({
      protocol: 1,
      daemon: "lsimd",
      version: "0.0.0",
      rig: "rig-alpha",
    });
  });

  test("refuses a primary that never paired", async () => {
    const bravo = ids.make("bravo");
    const res = await fetch(`${base}/v1/hello`, { tls: mtlsClientOptions(bravo, rig.cert) }).catch(
      () => null,
    );
    expect(res).toBeNull();
  });

  test("answers a ping on the stream", async () => {
    const ws = await openStream();
    const reply = new Promise<string>((r) => {
      ws.onmessage = (e) => r(String(e.data));
    });
    ws.send(JSON.stringify({ type: "ping", id: 7 }));
    expect(JSON.parse(await reply)).toEqual({ type: "pong", id: 7 });
    ws.close();
  });

  test("closes the stream on an unknown message type", async () => {
    const ws = await openStream();
    const closed = new Promise<number>((r) => {
      ws.onclose = (e) => r(e.code);
    });
    ws.send(JSON.stringify({ type: "shell", cmd: "id" }));
    expect(await closed).toBe(1008);
  });
});
