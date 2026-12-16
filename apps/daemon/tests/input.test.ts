import { afterAll, beforeAll, expect, test } from "bun:test";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { createDaemon } from "../src/server.ts";

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
const calls: unknown[][] = [];
let daemon: ReturnType<typeof createDaemon>;

beforeAll(() => {
  daemon = createDaemon({
    bind: "127.0.0.1",
    port: 0,
    identity: rig,
    pinnedPeers: [alpha.cert],
    rig: "rig-alpha",
    version: "0.0.0",
    input: {
      touch: (...a) => calls.push(["touch", ...a]),
      key: (...a) => calls.push(["key", ...a]),
    },
  });
});

afterAll(() => {
  daemon?.stop(true);
  ids.cleanup();
});

async function open() {
  const ws = new WebSocket(`wss://127.0.0.1:${daemon.port}/v1/stream`, {
    tls: mtlsClientOptions(alpha, rig.cert),
  });
  await new Promise<void>((r) => (ws.onopen = () => r()));
  return ws;
}

test("touch and key messages reach the device", async () => {
  const ws = await open();
  ws.send(JSON.stringify({ type: "touch", id: 0, x: 0.5, y: 0.25, down: true }));
  ws.send(JSON.stringify({ type: "key", key: "GoBack" }));
  await Bun.sleep(50);
  expect(calls).toEqual([
    ["touch", 0, 0.5, 0.25, true],
    ["key", "GoBack"],
  ]);
  ws.close();
});

test("a malformed input message never reaches the device and ends the session", async () => {
  calls.length = 0;
  const ws = await open();
  const closed = new Promise<number>((r) => (ws.onclose = (e) => r(e.code)));
  ws.send(JSON.stringify({ type: "touch", id: 0, x: 2, y: 0, down: true }));
  expect(await closed).toBe(1008);
  expect(calls).toEqual([]);
});
