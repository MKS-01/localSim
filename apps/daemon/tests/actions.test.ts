import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { fileAudit } from "../src/audit/log.ts";
import { createDaemon, type DeviceActions } from "../src/server.ts";

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
const dir = mkdtempSync(join(tmpdir(), "lsim-audit-"));
const auditPath = join(dir, "audit.log");
const calls: string[] = [];

const actions: DeviceActions = {
  rotate: async (to) => {
    calls.push(`rotate ${to}`);
    return { ok: true, text: `Rotated to ${to}.` };
  },
  openUrl: async (url) => {
    calls.push(`open ${url}`);
    return { ok: true, text: "Opened" };
  },
  app: async (action, pkg) => {
    calls.push(`${action} ${pkg}`);
    return action === "launch"
      ? { ok: false, text: "No activities found" }
      : { ok: true, text: "done" };
  },
};

const base = {
  bind: "127.0.0.1",
  port: 0,
  identity: rig,
  pinnedPeers: [alpha.cert],
  peerNames: ["alpha"],
  rig: "rig-alpha",
  version: "0.0.0",
} as const;
const withActions = createDaemon({ ...base, actions, audit: fileAudit(auditPath) });
const without = createDaemon(base);

afterAll(() => {
  withActions.stop(true);
  without.stop(true);
  ids.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

async function open(port: number | undefined, from?: string) {
  const ws = new WebSocket(`wss://127.0.0.1:${port}/v1/stream`, {
    tls: mtlsClientOptions(alpha, rig.cert),
    ...(from ? { headers: { "x-lsim-from": from } } : {}),
  });
  await new Promise<void>((r) => (ws.onopen = () => r()));
  return ws;
}

function nextNotice(ws: WebSocket) {
  return new Promise<{ level: string; text: string }>((resolve) => {
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      const m = JSON.parse(e.data);
      if (m.type === "notice") resolve(m);
    };
  });
}

test("an action runs, answers with a notice, and is audited by the primary's name", async () => {
  const ws = await open(withActions.port, "alpha");
  const ok = nextNotice(ws);
  ws.send(JSON.stringify({ type: "app", action: "uninstall", package: "dev.localsim.movieshelf" }));
  expect(await ok).toEqual({ type: "notice", level: "info", text: "done" } as never);
  const bad = nextNotice(ws);
  ws.send(JSON.stringify({ type: "app", action: "launch", package: "dev.localsim.movieshelf" }));
  expect((await bad).level).toBe("error");
  ws.close();

  expect(calls).toEqual(["uninstall dev.localsim.movieshelf", "launch dev.localsim.movieshelf"]);
  const lines = readFileSync(auditPath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  expect(lines.map((l) => [l.action, l.target, l.ok, l.by])).toEqual([
    ["app.uninstall", "dev.localsim.movieshelf", true, "alpha"],
    ["app.launch", "dev.localsim.movieshelf", false, "alpha"],
  ]);
  expect(statSync(auditPath).mode & 0o777).toBe(0o600);

  // A name that is not a pinned peer's is dropped, not recorded.
  const other = await open(withActions.port, "mallory");
  const done = nextNotice(other);
  other.send(JSON.stringify({ type: "rotate", to: "landscape" }));
  await done;
  other.close();
  const last = readFileSync(auditPath, "utf8").trim().split("\n").pop() ?? "";
  expect(JSON.parse(last)).toMatchObject({ action: "rotate" });
  expect(JSON.parse(last).by).toBeUndefined();
});

test("a rig without device actions refuses them with a notice", async () => {
  const ws = await open(without.port);
  const n = nextNotice(ws);
  ws.send(JSON.stringify({ type: "rotate", to: "landscape" }));
  expect((await n).level).toBe("error");
  ws.close();
  // A device that does not fold refuses a posture the same way.
  const ws2 = await open(withActions.port);
  const fold = nextNotice(ws2);
  ws2.send(JSON.stringify({ type: "posture", to: "closed" }));
  expect(await fold).toEqual({
    type: "notice",
    level: "error",
    text: "This device does not fold.",
  } as never);
  ws2.close();
});

test("a viewer may not send rig-only messages", async () => {
  const ws = await open(withActions.port);
  const closed = new Promise<number>((r) => (ws.onclose = (e) => r(e.code)));
  ws.send(JSON.stringify({ type: "notice", level: "info", text: "spoof" }));
  expect(await closed).toBe(1008);
  const ws2 = await open(withActions.port);
  const closed2 = new Promise<number>((r) => (ws2.onclose = (e) => r(e.code)));
  ws2.send(JSON.stringify({ type: "device", avd: null }));
  expect(await closed2).toBe(1008);
});

test("a URL that could escape the device shell never reaches the device", async () => {
  const ws = await open(withActions.port);
  const closed = new Promise<number>((r) => (ws.onclose = (e) => r(e.code)));
  ws.send(JSON.stringify({ type: "openUrl", url: "https://x/';reboot;'" }));
  expect(await closed).toBe(1008);
  expect(calls.some((c) => c.startsWith("open"))).toBe(false);
});
