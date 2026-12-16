import { describe, expect, test } from "bun:test";
import { Hello, LIMITS, parseControl } from "../src/index.ts";

describe("parseControl", () => {
  test("accepts a ping", () => {
    expect(parseControl('{"type":"ping","id":1}')).toEqual({
      ok: true,
      value: { type: "ping", id: 1 },
    });
  });

  test("refuses an unknown type", () => {
    expect(parseControl('{"type":"shell","cmd":"rm -rf /"}').ok).toBe(false);
  });

  test("refuses extra keys on a known type", () => {
    expect(parseControl('{"type":"ping","id":1,"cmd":"x"}').ok).toBe(false);
  });

  test("refuses an oversized message before parsing it", () => {
    const big = JSON.stringify({
      type: "ping",
      id: 1,
      pad: "x".repeat(LIMITS.controlMessageBytes),
    });
    expect(parseControl(big)).toEqual({ ok: false, reason: "message too large" });
  });

  test("refuses binary and non-JSON input", () => {
    expect(parseControl(new Uint8Array([1, 2])).ok).toBe(false);
    expect(parseControl("{nope").ok).toBe(false);
  });
});

describe("Hello", () => {
  test("names the rig by callsign only", () => {
    const ok = { protocol: 1, daemon: "lsimd", version: "0.0.0", rig: "rig-alpha" };
    expect(Hello.safeParse(ok).success).toBe(true);
    expect(Hello.safeParse({ ...ok, rig: "Someones-MacBook-Pro.local" }).success).toBe(false);
  });
});
