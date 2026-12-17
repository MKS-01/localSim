import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emulatorArgs, listAvds, parseAvdConfig, parseRamSize } from "../src/android/avd.ts";
import { touchPoint } from "../src/android/input.ts";

test("reads an AVD's name, API level and ABI", () => {
  const text =
    "avd.ini.displayname=Pixel 8\nabi.type=arm64-v8a\nimage.sysdir.1=system-images/android-36/google_apis_playstore/arm64-v8a/\n";
  expect(parseAvdConfig("Pixel_8", text)).toEqual({
    avd: "Pixel_8",
    name: "Pixel 8",
    api: 36,
    abi: "arm64-v8a",
  });
  const fold = "hw.sensor.hinge=yes\nhw.sensor.posture_list=1, 2, 3\n";
  expect(parseAvdConfig("Fold", fold).postures).toEqual(["closed", "half", "open"]);
  expect(parseRamSize("hw.ramSize=2048\n")).toBe(2 * 1024 ** 3);
  expect(parseRamSize("hw.ramSize = 4G\n")).toBe(4 * 1024 ** 3);
  expect(parseRamSize("hw.lcd.width=1080\n")).toBeNull();
});

test("touches land on the folded screen, and a wide panel is not taken for a turned one", () => {
  const panel = { width: 2076, height: 2152 };
  const fold = { width: 1080, height: 2424, x: 0, y: 0 };
  expect(touchPoint(1, 1, { width: 712, height: 1600, fold }, panel)).toEqual({ x: 1079, y: 2423 });
  expect(touchPoint(1, 0, { width: 1543, height: 1600 }, panel)).toEqual({ x: 2075, y: 0 });
  expect(touchPoint(1, 0, { width: 1600, height: 1543 }, panel)).toEqual({ x: 2151, y: 0 });
});

test("lists AVD folders and skips names a command line must never see", () => {
  const home = mkdtempSync(join(tmpdir(), "lsim-avd-"));
  for (const name of ["Pixel_8", "bad;name"]) {
    mkdirSync(join(home, ".android/avd", `${name}.avd`), { recursive: true });
  }
  writeFileSync(join(home, ".android/avd/Pixel_8.avd/config.ini"), "hw.device.name=pixel_8\n");
  expect(listAvds(home).map((a) => a.avd)).toEqual(["Pixel_8"]);
  rmSync(home, { recursive: true });
});

test("the emulator launch refuses a name that could carry an option", () => {
  expect(emulatorArgs("Pixel_8", { console: 5554, grpc: 8554 })).toContain("-grpc-use-token");
  expect(emulatorArgs("-wipe-data", { console: 5554, grpc: 8554 })).toBeNull();
});
