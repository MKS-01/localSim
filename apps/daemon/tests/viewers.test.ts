import { afterAll, expect, test } from "bun:test";
import type { DeviceManager } from "@localsim/devices";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { createDaemon } from "../src/server.ts";

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
const bravo = ids.make("bravo");

const state: Record<string, "running" | "off"> = {
  Pixel_7: "off",
  Pixel_8: "running",
  Pixel_9: "running",
};
const closed: string[] = [];
const touched: string[] = [];
const manager: DeviceManager = {
  list: async () =>
    Object.entries(state).map(([avd, s]) => ({
      avd,
      name: avd.replace("_", " "),
      platform: "android" as const,
      api: 36,
      abi: "arm64-v8a",
      state: s,
    })),
  boot: async () => ({ ok: true, text: "" }),
  stop: async (avd) => {
    state[avd] = "off";
    return { ok: true, text: "" };
  },
  open: async (avd) =>
    state[avd] === "running"
      ? {
          pictures: (async function* () {})(),
          logs: (async function* () {})(),
          input: { touch: (id) => void touched.push(`${avd}:${id}`), key() {} },
          actions: {
            rotate: async () => ({ ok: true, text: "" }),
            openUrl: async () => ({ ok: true, text: "" }),
            app: async () => ({ ok: true, text: "" }),
          },
          close: () => void closed.push(avd),
        }
      : null,
  install: async () => ({ ok: true, text: "" }),
};

const common = {
  identity: rig,
  pinnedPeers: [alpha.cert],
  rig: "rig-alpha",
  version: "0.0.0",
  devices: { manager, encode: async function* () {}, uploads: "/nonexistent" },
} as const;
// Loopback v4 stands in for Thunderbolt, v6 for the network.
const daemon = createDaemon({
  ...common,
  bind: ["127.0.0.1", "::1"],
  port: 0,
  linkOf: (b) => (b === "::1" ? "network" : "Thunderbolt"),
});
const [thunderboltPort, networkPort] = daemon.ports;

afterAll(() => {
  daemon.stop(true);
  ids.cleanup();
});

async function viewer(port: number | undefined, host = "127.0.0.1") {
  // Bun cannot match an IPv6 name in a certificate, so that viewer skips the rig's check; the
  // daemon still demands this viewer's pinned certificate.
  const tls = mtlsClientOptions(alpha, rig.cert);
  const ws = new WebSocket(`wss://${host}:${port}/v1/stream`, {
    tls: host === "127.0.0.1" ? tls : { ...tls, rejectUnauthorized: false },
  });
  const seen: { type: string; avd?: string | null; allowed?: boolean; level?: string }[] = [];
  ws.onmessage = (e) => {
    if (typeof e.data === "string") seen.push(JSON.parse(e.data));
  };
  await new Promise((r) => (ws.onopen = r));
  const select = (avd: string | null) => ws.send(JSON.stringify({ type: "select", avd }));
  const last = (type: string) => seen.filter((m) => m.type === type).at(-1);
  return { ws, seen, select, last };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++) await Bun.sleep(10);
  expect(done()).toBe(true);
}

test("each viewer shows its own device, and a device nobody watches is closed", async () => {
  const a = await viewer(thunderboltPort);
  const b = await viewer(thunderboltPort);
  a.select("Pixel_8");
  b.select("Pixel_9");
  await until(() => a.last("device")?.avd === "Pixel_8" && b.last("device")?.avd === "Pixel_9");
  expect(a.seen.some((m) => m.avd === "Pixel_9")).toBe(false);

  // A device that is off leaves the viewer where it was, with the reason.
  a.select("Pixel_7");
  await until(() => a.last("notice")?.level === "error");
  expect(a.last("device")?.avd).toBe("Pixel_8");

  b.ws.close();
  await until(() => closed.includes("Pixel_9"));
  expect(closed).not.toContain("Pixel_8");

  // Stopping a device shows nothing to whoever watched it.
  await fetch(`https://127.0.0.1:${thunderboltPort}/v1/devices/Pixel_8/stop`, {
    method: "POST",
    tls: mtlsClientOptions(alpha, rig.cert),
  });
  await until(() => a.last("device")?.avd === null);
  a.ws.close();
  state.Pixel_8 = "running";
});

test("a Mac on Thunderbolt drives a shared device; one on the network watches", async () => {
  const thunderbolt = await viewer(thunderboltPort);
  const network = await viewer(networkPort, "[::1]");
  network.select("Pixel_8");
  await until(() => network.last("device")?.avd === "Pixel_8");
  // Alone on the device, the network Mac may drive it.
  expect(network.last("drive")).toBeUndefined();

  thunderbolt.select("Pixel_8");
  await until(() => network.last("drive")?.allowed === false);
  const touch = (v: typeof thunderbolt, id: number) =>
    v.ws.send(JSON.stringify({ type: "touch", id, x: 0.5, y: 0.5, down: true }));
  touched.length = 0;
  touch(network, 1);
  touch(thunderbolt, 2);
  await until(() => touched.includes("Pixel_8:2"));
  expect(touched).toEqual(["Pixel_8:2"]);

  // Its actions are refused with a reason, not run.
  network.ws.send(JSON.stringify({ type: "rotate", to: "landscape" }));
  await until(() => network.last("notice")?.level === "error");

  thunderbolt.ws.close();
  await until(() => network.last("drive")?.allowed === true);
  network.ws.close();
});

test("a rig pinned to more Macs than it is set to serve will not start", () => {
  const start = (maxMacs?: number) =>
    createDaemon({
      ...common,
      bind: "127.0.0.1",
      port: 0,
      pinnedPeers: [alpha.cert, bravo.cert],
      ...(maxMacs ? { maxMacs } : {}),
    });
  expect(() => start(1)).toThrow(/serves 1/);
  start().stop(true); // two Macs is what a rig serves by default
});
