import { afterAll, expect, test } from "bun:test";
import { PAIR_LIMITS, type PairHello } from "@localsim/protocol";
import { openPairing, type PairingOptions, startPairing } from "../src/index.ts";
import { testIdentities } from "../src/testing.ts";

const ids = testIdentities();
afterAll(() => ids.cleanup());

const key = (c: string) => `ssh-ed25519 ${c.repeat(68)}`;
const mac = { name: "mac-alpha", sshKey: key("A") };

/** A rig on loopback whose "person at the keyboard" answers from `typed`. */
function rig(typed: (signal: AbortSignal) => Promise<string>, more: Partial<PairingOptions> = {}) {
  const accepted: PairHello[] = [];
  const refused: string[] = [];
  const p = openPairing({
    binds: ["127.0.0.1"],
    port: 0,
    throwaway: ids.make("rig-alpha"),
    rig: "rig-alpha",
    account: "alpha",
    hostKey: key("B"),
    askCode: (_name, _left, signal) => typed(signal),
    accept: async (m) => void accepted.push(m),
    refused: (n) => void refused.push(n),
    ...more,
  });
  return { ...p, accepted, refused, url: `wss://127.0.0.1:${p.port}/v1/pair` };
}
const never = () => new Promise<string>(() => {});
const wrongOf = (code: string) => (code === "000000" ? "000001" : "000000");

test("the typed code lets the Mac in, not before, and the port closes after", async () => {
  const code = Promise.withResolvers<string>();
  let asked = 0;
  const r = rig(async () => {
    const c = await code.promise;
    asked += 1;
    expect(r.accepted).toHaveLength(0);
    return asked === 1 ? wrongOf(c) : `${c.slice(0, 3)} ${c.slice(3)}`;
  });
  const s = await startPairing(r.url, mac);
  expect(s.code).toMatch(/^\d{6}$/);
  expect(s.offer).toMatchObject({ rig: "rig-alpha", account: "alpha", hostKey: key("B") });
  code.resolve(s.code);
  expect(await s.result).toMatchObject({ ok: true });
  expect(await r.done).toEqual({ ok: true, name: "mac-alpha" });
  expect(r.accepted).toMatchObject([mac]);
  expect(r.refused).toEqual(["mac-alpha"]);
  expect(startPairing(r.url, mac)).rejects.toThrow(/not open/);
});

test("three wrong codes close pairing and let nobody in", async () => {
  const code = Promise.withResolvers<string>();
  const r = rig(async () => wrongOf(await code.promise));
  const s = await startPairing(r.url, mac);
  code.resolve(s.code);
  expect(await s.result).toMatchObject({ ok: false });
  expect(await r.done).toEqual({ ok: false, why: "tries" });
  expect(r.refused).toHaveLength(PAIR_LIMITS.tries);
  expect(r.accepted).toHaveLength(0);
});

test("reconnecting for another code is limited too, and a second Mac waits its turn", async () => {
  const r = rig(never);
  for (let i = 0; i < PAIR_LIMITS.tries; i++) {
    const s = await startPairing(r.url, mac);
    if (i === 0) await expect(startPairing(r.url, mac)).rejects.toThrow(/not open/);
    await Bun.sleep(50);
    s.result.catch(() => {});
    s.close();
    await Bun.sleep(50);
  }
  expect(await r.done).toEqual({ ok: false, why: "tries" });
});

test("the window closes on time, even with a code on screen", async () => {
  const r = rig(never, { windowMs: 300 });
  const s = await startPairing(r.url, mac);
  expect(await s.result).toMatchObject({ ok: false });
  expect(await r.done).toEqual({ ok: false, why: "expired" });
  expect(r.accepted).toHaveLength(0);
});

test("a machine in the middle swapping the keys gives the two sides different codes", async () => {
  const shown = Promise.withResolvers<string>();
  const real = rig(() => shown.promise);
  const middle = rig(never, { hostKey: key("C") });
  const victim = await startPairing(middle.url, mac);
  const attacker = await startPairing(real.url, { ...mac, sshKey: key("C") });
  shown.resolve(victim.code); // the user types what their own Mac shows
  expect(await attacker.result).toMatchObject({ ok: false });
  expect(real.accepted).toHaveLength(0);
  victim.result.catch(() => {});
  await middle.stop();
});

test("the Mac refuses a rig that reveals a nonce it did not commit to", async () => {
  const fake = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: ids.make("rig-bravo"),
    fetch: (req, s) => (s.upgrade(req) ? undefined : new Response()),
    websocket: {
      message(ws, m) {
        const hello = JSON.parse(String(m)).type === "pair.hello";
        ws.send(
          JSON.stringify(
            hello
              ? {
                  type: "pair.offer",
                  v: 1,
                  rig: "rig-alpha",
                  account: "alpha",
                  hostKey: key("B"),
                  commit: "0".repeat(64),
                }
              : { type: "pair.reveal", nonce: "1".repeat(64) },
          ),
        );
      },
    },
  });
  await expect(startPairing(`wss://127.0.0.1:${fake.port}/`, mac)).rejects.toThrow(
    /changed its answer/,
  );
  fake.stop(true);
});

test("refuses a web page, an unknown message and an oversized one", async () => {
  const r = rig(never);
  const page = await fetch(r.url.replace("wss", "https"), {
    headers: { origin: "https://example.com" },
    tls: { rejectUnauthorized: false },
  });
  expect(page.status).toBe(403);
  for (const bad of [
    JSON.stringify({ type: "pair.other" }),
    `${JSON.stringify({ type: "pair.hello", v: 1, ...mac })}${" ".repeat(5000)}`,
  ]) {
    const ws = new WebSocket(r.url, { tls: { rejectUnauthorized: false } });
    let replies = 0;
    ws.onmessage = () => {
      replies += 1;
    };
    await new Promise<void>((done) => {
      ws.onopen = () => ws.send(bad);
      ws.onclose = () => done();
    });
    expect(replies).toBe(0);
  }
  await r.stop();
  expect(await r.done).toEqual({ ok: false, why: "stopped" });
  expect(() => rig(never, { binds: ["0.0.0.0"] })).toThrow();
});
