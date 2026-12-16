// End to end on loopback: browser-style client -> lsim proxy -> lsimd over pinned mTLS.
// Lives outside apps/ because it is the one place both apps meet.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { createProxy } from "../../apps/cli/src/proxy/server.ts";
import { createDaemon } from "../../apps/daemon/src/server.ts";

const ids = testIdentities();
const rigId = ids.make("rig-alpha");
const alpha = ids.make("alpha");
let daemon: ReturnType<typeof createDaemon>;
let proxy: ReturnType<typeof createProxy>;

beforeAll(() => {
  daemon = createDaemon({
    bind: "127.0.0.1",
    port: 0,
    identity: rigId,
    pinnedPeers: [alpha.cert],
    rig: "rig-alpha",
    version: "0.0.0",
  });
  proxy = createProxy({
    port: 0,
    rig: { url: `https://127.0.0.1:${daemon.port}`, tls: mtlsClientOptions(alpha, rigId.cert) },
    assets: (path) => (path === "/" ? new Response("viewer") : null),
  });
});

afterAll(() => {
  proxy?.stop();
  daemon?.stop(true);
  ids.cleanup();
});

test("a logged-in browser reaches lsimd's hello and stream through the proxy", async () => {
  const login = await fetch(proxy.launchUrl(), { redirect: "manual" });
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const host = `127.0.0.1:${proxy.server.port}`;

  const hello = await fetch(`http://${host}/api/hello`, { headers: { cookie } });
  expect(await hello.json()).toEqual({
    protocol: 1,
    daemon: "lsimd",
    version: "0.0.0",
    rig: "rig-alpha",
  });

  const ws = new WebSocket(`ws://${host}/ws/stream`, {
    headers: { cookie, origin: `http://${host}` },
  });
  const pong = new Promise<string>((resolve, reject) => {
    ws.onmessage = (e) => resolve(String(e.data));
    ws.onerror = () => reject(new Error("ws failed"));
  });
  ws.onopen = () => ws.send(JSON.stringify({ type: "ping", id: 1 }));
  expect(JSON.parse(await pong)).toEqual({ type: "pong", id: 1 });
  ws.close();
});

test("a proxy holding an unpaired identity cannot reach lsimd", async () => {
  const bravo = ids.make("bravo");
  const rogue = createProxy({
    port: 0,
    rig: { url: `https://127.0.0.1:${daemon.port}`, tls: mtlsClientOptions(bravo, rigId.cert) },
    assets: (path) => (path === "/" ? new Response("viewer") : null),
  });
  try {
    const login = await fetch(rogue.launchUrl(), { redirect: "manual" });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const res = await fetch(`http://127.0.0.1:${rogue.server.port}/api/hello`, {
      headers: { cookie },
    });
    expect(res.status).toBe(502);
  } finally {
    rogue.stop();
  }
});
