import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeviceManager } from "@localsim/devices";
import { Activity } from "@localsim/protocol";
import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { fileAudit, recentAudit } from "../src/audit/log.ts";
import { createDaemon } from "../src/server.ts";

const GIB = 1024 ** 3;
const EMU = Math.round(5.3 * GIB);
const ids = testIdentities();
const rig = ids.make("rig-alpha");
const alpha = ids.make("alpha");
const dir = mkdtempSync(join(tmpdir(), "lsim-activity-"));
const auditPath = join(dir, "audit.log");

const names = ["Emu_1", "Emu_2", "Emu_3", "Emu_4", "Emu_5", "Emu_6"];
const running = new Set(["Emu_1", "Emu_2", "Emu_3"]);
const manager: DeviceManager = {
  list: async () =>
    names.map((avd) => ({
      avd,
      name: avd.replace("_", " "),
      platform: "android" as const,
      api: 36,
      abi: "arm64-v8a",
      state: running.has(avd) ? ("running" as const) : ("off" as const),
    })),
  memory: async () =>
    names.map((avd) => ({
      avd,
      name: avd,
      running: running.has(avd),
      usedBytes: running.has(avd) ? EMU : null,
      configuredBytes: 4 * GIB,
    })),
  workloads: async () =>
    [...running].map((avd) => ({
      id: avd,
      name: avd,
      kind: "emulator" as const,
      state: "running" as const,
      memBytes: EMU,
      cpuPct: 120,
      gpuPct: null,
      upS: 60,
    })),
  boot: async (avd) => {
    running.add(avd);
    return { ok: true, text: `Booting ${avd}.` };
  },
  stop: async () => ({ ok: true, text: "" }),
  open: async () => null,
  install: async () => ({ ok: true, text: "" }),
};

const daemon = createDaemon({
  bind: "127.0.0.1",
  port: 0,
  identity: rig,
  pinnedPeers: [alpha.cert],
  peerNames: ["primary"],
  rig: "rig-alpha",
  version: "0.0.0",
  source: "emulator",
  devices: { manager, encode: async function* () {}, uploads: join(dir, "uploads") },
  hostMemory: async () => ({
    totalBytes: 32 * GIB,
    appBytes: 14 * GIB,
    wiredBytes: 3 * GIB,
    compressedBytes: 1 * GIB,
    cachedBytes: 6 * GIB,
    swapUsedBytes: 0,
    pressure: "normal" as const,
  }),
  audit: fileAudit(auditPath),
  recentAudit: (n) => recentAudit(auditPath, n),
});
const base = `https://127.0.0.1:${daemon.port}/v1`;
const tls = mtlsClientOptions(alpha, rig.cert);
const boot = (avd: string, confirm = false) =>
  fetch(`${base}/devices/${avd}/boot${confirm ? "?confirm=1" : ""}`, { method: "POST", tls });

afterAll(() => {
  daemon.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

test("boot is warned past comfortable, refused at max even when confirmed, and the refusal is audited", async () => {
  // 3 running: the 4th needs a yes.
  const ask = await boot("Emu_4");
  expect(ask.status).toBe(409);
  expect(await ask.json()).toMatchObject({ ok: false, confirm: true });
  expect(running.has("Emu_4")).toBe(false);
  expect((await boot("Emu_4", true)).status).toBe(200);
  // 4 running: the 5th still needs a yes, then the rig is full.
  expect(((await (await boot("Emu_5")).json()) as { confirm?: boolean }).confirm).toBe(true);
  expect((await boot("Emu_5", true)).status).toBe(200);
  const full = await boot("Emu_6", true);
  expect(full.status).toBe(409);
  expect(await full.json()).toMatchObject({
    ok: false,
    text: expect.stringContaining("full: 5 of 5"),
  });
  expect(running.has("Emu_6")).toBe(false);
  expect(recentAudit(auditPath, 5).some((a) => a.target.includes("refused") && !a.ok)).toBe(true);
});

test("the activity page names only localSim's workloads and sums memory to the rig's", async () => {
  const res = await fetch(`${base}/activity`, { tls });
  const a = Activity.parse(await res.json());
  expect(a.hardware).toBeNull(); // no sampler on this rig: the rest still works
  expect(a.capacity).toMatchObject({ running: 5, max: 5 });
  expect(a.workloads.map((w) => w.kind).sort()).toEqual(
    [...Array(5).fill("emulator"), "system"].sort(),
  );
  // Five emulators hold more than this fixture's "used" memory: the remainder clamps to 0.
  expect(a.workloads.find((w) => w.id === "system")?.memBytes).toBe(0);
});
