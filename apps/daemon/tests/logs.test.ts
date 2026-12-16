import { afterAll, beforeAll, expect, test } from "bun:test";
import { LIMITS, type LogLine, parseControl } from "@localsim/protocol";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { createDaemon, LOG_HISTORY, logBatches } from "../src/server.ts";

const line = (n: number, msg = `line ${n}`): LogLine => ({
  t: n,
  level: "I",
  tag: "T",
  pid: 1,
  msg,
});

test("every batch is a valid message within the size and count limits", () => {
  const lines = Array.from({ length: 1000 }, (_, i) => line(i, "x".repeat(1000)));
  const batches = logBatches(lines);
  let total = 0;
  for (const b of batches) {
    expect(new TextEncoder().encode(b).byteLength).toBeLessThanOrEqual(LIMITS.controlMessageBytes);
    const parsed = parseControl(b);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.type === "log") total += parsed.value.lines.length;
  }
  expect(total).toBe(1000);
});

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
let daemon: ReturnType<typeof createDaemon>;

async function* source() {
  for (let i = 0; i < LOG_HISTORY + 20; i++) yield line(i);
}

beforeAll(async () => {
  daemon = createDaemon({
    bind: "127.0.0.1",
    port: 0,
    identity: rig,
    pinnedPeers: [alpha.cert],
    rig: "rig-alpha",
    version: "0.0.0",
    logs: source(),
  });
  await Bun.sleep(50); // let the source run dry into the history
});

afterAll(() => {
  daemon?.stop(true);
  ids.cleanup();
});

test("a new viewer gets the last lines of history, oldest first", async () => {
  const ws = new WebSocket(`wss://127.0.0.1:${daemon.port}/v1/stream`, {
    tls: mtlsClientOptions(alpha, rig.cert),
  });
  const got: number[] = [];
  await new Promise<void>((resolve) => {
    ws.onmessage = (e) => {
      const m = parseControl(String(e.data));
      if (m.ok && m.value.type === "log") got.push(...m.value.lines.map((l) => l.t));
      if (got.length >= LOG_HISTORY) resolve();
    };
  });
  expect(got.length).toBe(LOG_HISTORY);
  expect(got[0]).toBe(20);
  expect(got.at(-1)).toBe(LOG_HISTORY + 19);
  ws.close();
});
