import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { decodeVideoFrame } from "@localsim/protocol";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import type { EncodedFrame } from "@localsim/stream";
import type { ServerWebSocket } from "bun";
import { createDaemon, MAX_BUFFERED_BYTES, sendFrame } from "../src/server.ts";

/** A video source the test feeds one frame at a time. */
function pushable() {
  const queue: EncodedFrame[] = [];
  let wake: (() => void) | null = null;
  return {
    push(f: EncodedFrame) {
      queue.push(f);
      wake?.();
    },
    async *[Symbol.asyncIterator]() {
      while (true) {
        const next = queue.shift();
        if (next) yield next;
        else await new Promise<void>((r) => (wake = r));
      }
    },
  };
}

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
const source = pushable();
let daemon: ReturnType<typeof createDaemon>;

beforeAll(() => {
  daemon = createDaemon({
    bind: "127.0.0.1",
    port: 0,
    identity: rig,
    pinnedPeers: [alpha.cert],
    rig: "rig-alpha",
    version: "0.0.0",
    video: source,
  });
});

afterAll(() => {
  daemon?.stop(true);
  ids.cleanup();
});

const frame = (key: boolean, tag: number): EncodedFrame => ({
  key,
  annexb: new Uint8Array([0, 0, 0, 1, key ? 0x65 : 0x41, tag]),
});

test("a new viewer starts at a key frame and then gets every frame", async () => {
  const ws = new WebSocket(`wss://127.0.0.1:${daemon.port}/v1/stream`, {
    tls: mtlsClientOptions(alpha, rig.cert),
  });
  ws.binaryType = "arraybuffer";
  const got: Array<[boolean, number]> = [];
  const three = new Promise<void>((resolve) => {
    ws.onmessage = (e) => {
      const f = decodeVideoFrame(e.data as ArrayBuffer);
      if (f.ok) got.push([f.value.key, f.value.data.at(-1) ?? -1]);
      if (got.length === 3) resolve();
    };
  });
  await new Promise<void>((r) => (ws.onopen = () => r()));
  await Bun.sleep(20); // let the daemon register the viewer

  source.push(frame(false, 1)); // undecodable without a key frame: must be skipped
  source.push(frame(true, 2));
  source.push(frame(false, 3));
  source.push(frame(false, 4));
  await three;
  expect(got).toEqual([
    [true, 2],
    [false, 3],
    [false, 4],
  ]);
  ws.close();
});

test("a viewer joining a still screen is caught up from the last key frame", async () => {
  // The previous test left key 2, then 3 and 4. No new frames come: the screen is still.
  const ws = new WebSocket(`wss://127.0.0.1:${daemon.port}/v1/stream`, {
    tls: mtlsClientOptions(alpha, rig.cert),
  });
  ws.binaryType = "arraybuffer";
  const got: Array<[boolean, number]> = [];
  await new Promise<void>((resolve) => {
    ws.onmessage = (e) => {
      const f = decodeVideoFrame(e.data as ArrayBuffer);
      if (f.ok) got.push([f.value.key, f.value.data.at(-1) ?? -1]);
      if (got.length === 3) resolve();
    };
  });
  expect(got).toEqual([
    [true, 2],
    [false, 3],
    [false, 4],
  ]);
  ws.close();
});

describe("sendFrame (drop, never queue)", () => {
  function fakeSocket(buffered: number, sendResult: number) {
    const sent: Uint8Array[] = [];
    const ws = {
      data: { needKey: false },
      getBufferedAmount: () => buffered,
      send: (b: Uint8Array) => {
        sent.push(b);
        return sendResult;
      },
    };
    return { ws: ws as unknown as ServerWebSocket<{ needKey: boolean }>, sent };
  }
  const bytes = new Uint8Array(10);

  test("a lagging viewer drops frames and then waits for a key frame", () => {
    const { ws, sent } = fakeSocket(MAX_BUFFERED_BYTES + 1, 10);
    expect(sendFrame(ws, false, bytes)).toBe(false);
    expect(ws.data.needKey).toBe(true);
    expect(sent).toHaveLength(0);
  });

  test("a frame Bun had to drop also forces a wait for the next key frame", () => {
    const { ws } = fakeSocket(0, 0);
    expect(sendFrame(ws, true, bytes)).toBe(false);
    expect(ws.data.needKey).toBe(true);
  });

  test("a caught-up viewer resumes at the next key frame", () => {
    const { ws, sent } = fakeSocket(0, 10);
    ws.data.needKey = true;
    expect(sendFrame(ws, false, bytes)).toBe(false);
    expect(sendFrame(ws, true, bytes)).toBe(true);
    expect(sendFrame(ws, false, bytes)).toBe(true);
    expect(sent).toHaveLength(2);
  });
});
