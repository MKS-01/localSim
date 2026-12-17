import { describe, expect, test } from "bun:test";
import { parseDiscovery } from "../src/android/discovery.ts";

describe("emulator discovery file", () => {
  test("reads the gRPC port and per-run token", () => {
    const ini = "avd.name=lsim-pixel\ngrpc.port=8554\ngrpc.token=abc=def\nport.adb=5555\n";
    expect(parseDiscovery(ini)).toEqual({
      avd: "lsim-pixel",
      grpcPort: 8554,
      grpcToken: "abc=def",
      consolePort: null,
    });
  });

  test("ignores an emulator started without gRPC", () => {
    expect(parseDiscovery("avd.name=lsim-pixel\nport.adb=5555\n")).toBeNull();
  });
});
