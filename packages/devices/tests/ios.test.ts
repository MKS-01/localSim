import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  combineDevices,
  type DeviceManager,
  hidKey,
  parseSimLog,
  parseSimulators,
  simAppArgs,
  simInput,
  simUrlArgs,
  unpackApp,
} from "../src/index.ts";

const UDID = "00000000-AAAA-4BBB-8CCC-000000000001";
const device = (n: number, name: string, over = {}) => ({
  udid: UDID.slice(0, -1) + n,
  name,
  state: "Shutdown",
  isAvailable: true,
  ...over,
});

describe("simulators", () => {
  test("lists usable iOS ones under readable ids, iPhones first", () => {
    const list = parseSimulators(
      JSON.stringify({
        devices: {
          "com.apple.CoreSimulator.SimRuntime.iOS-27-0": [
            device(1, "iPad Pro 13-inch (M5)"),
            device(2, "iPhone 17e", { state: "Booted" }),
            device(3, "iPhone 17e"),
            device(4, "iPhone Air", { isAvailable: false }),
            device(5, "iPhone Air", { udid: "--set" }),
          ],
          "com.apple.CoreSimulator.SimRuntime.watchOS-27-0": [device(6, "Watch")],
        },
      }),
    );
    expect(list.map((s) => [s.id, s.state, s.os])).toEqual([
      ["ios-iphone-17e-27.0", "running", "iOS 27.0"],
      ["ios-iphone-17e-27.0-0000", "off", "iOS 27.0"],
      ["ios-ipad-pro-13-inch-m5-27.0", "off", "iOS 27.0"],
    ]);
  });

  test("refuses values that could reach past simctl's argument", () => {
    expect(simAppArgs("stop", UDID, "dev.local-sim.App")).toEqual([
      "terminate",
      UDID,
      "dev.local-sim.App",
    ]);
    expect(simAppArgs("launch", UDID, "--console.x")).toBeNull();
    expect(simAppArgs("launch", UDID, "a.b; id")).toBeNull();
    expect(simUrlArgs(UDID, "movieshelf://film/1")).not.toBeNull();
    expect(simUrlArgs(UDID, "FILE:///etc/hosts")).toBeNull();
    expect(simUrlArgs(UDID, "-x")).toBeNull();
  });

  test("touches and keys become the helper's commands", () => {
    const sent: string[] = [];
    const input = simInput((l) => sent.push(l));
    input.touch(0, 0.5, 0.25, true);
    input.touch(0, 0.5, 0.5, true);
    input.touch(1, 0.1, 0.1, true);
    input.touch(0, 0.5, 0.5, false);
    input.touch(0, 0.5, 0.5, false);
    for (const k of ["H", "?", "Enter", "GoHome", "GoBack"]) input.key(k);
    expect(sent).toEqual([
      "t d 0.50000 0.25000",
      "t m 0.50000 0.50000",
      "t u 0.50000 0.50000",
      "k 11 1",
      "k 56 1",
      "k 40 0",
      "h",
    ]);
    // Spot checks where the two character rows could slip out of step.
    expect(["0", " ", "-", ";", "/"].map((k) => hidKey(k)?.usage)).toEqual([39, 44, 45, 51, 56]);
  });

  test("reads a log line, and skips the stream's header", () => {
    const line = {
      timestamp: "2026-12-18 23:37:46.717810+0530",
      messageType: "Error",
      category: "net",
      processID: 42,
      processImagePath: "/x/Containers/Bundle/Application/y/Shelf.app/Shelf",
      eventMessage: "no route",
    };
    expect(parseSimLog(JSON.stringify(line))).toEqual({
      t: Date.UTC(2026, 11, 18, 18, 7, 46, 717),
      level: "E",
      tag: "net",
      pid: 42,
      msg: "no route",
    });
    expect(parseSimLog("Filtering the log data using …")).toBeNull();
  });
});

// The checks use macOS's own zipinfo, bsdtar and plutil, as the rig does.
describe.if(process.platform === "darwin")("unpackApp", () => {
  const root = mkdtempSync(join(tmpdir(), "lsim-app-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const build = (name: string, platform: string, extra?: (app: string) => void) => {
    const src = join(root, name);
    const app = join(src, "Shelf.app");
    mkdirSync(app, { recursive: true });
    writeFileSync(
      join(app, "Info.plist"),
      `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleSupportedPlatforms</key><array><string>${platform}</string></array></dict></plist>`,
    );
    extra?.(app);
    const out = join(root, name, "up");
    mkdirSync(out);
    const zip = join(out, "app.zip");
    Bun.spawnSync(["/usr/bin/zip", "-qry", zip, "Shelf.app"], { cwd: src });
    return { zip, out };
  };

  test("accepts a simulator build and refuses the rest, leaving nothing behind", async () => {
    const good = build("good", "iPhoneSimulator");
    const r = await unpackApp(good.zip);
    expect(r.ok && r.app.endsWith("/Shelf.app")).toBe(true);
    if (r.ok) r.done();

    const phone = build("phone", "iPhoneOS");
    expect(await unpackApp(phone.zip)).toMatchObject({
      ok: false,
      text: expect.stringMatching(/real iPhone/),
    });
    const link = build("link", "iPhoneSimulator", (app) => symlinkSync("/etc", join(app, "etc")));
    expect(await unpackApp(link.zip)).toMatchObject({
      ok: false,
      text: expect.stringMatching(/outside itself/),
    });
    expect(await unpackApp(good.zip, { bytes: 10, entries: 10 })).toMatchObject({
      ok: false,
      text: expect.stringMatching(/more than/),
    });
    for (const b of [good, phone, link]) expect(readdirSync(b.out)).toEqual(["app.zip"]);
  });
});

test("combined managers route by prefix, and one failing hides no other", async () => {
  const named = (text: string, list: DeviceManager["list"] = async () => []): DeviceManager => ({
    list,
    boot: async () => ({ ok: true, text }),
    stop: async () => ({ ok: true, text }),
    open: async () => null,
    install: async () => ({ ok: true, text }),
  });
  const one = {
    avd: "Pixel_8",
    name: "Pixel 8",
    platform: "android" as const,
    api: 36,
    abi: null,
    state: "off" as const,
  };
  const all = combineDevices(
    named("emulator", async () => [one]),
    { "ios-": named("simulator", () => Promise.reject(new Error("no Xcode"))) },
  );
  expect(await all.list()).toEqual([one]);
  expect((await all.boot("ios-iphone-17e-27.0")).text).toBe("simulator");
  expect((await all.boot("Pixel_8")).text).toBe("emulator");
});
