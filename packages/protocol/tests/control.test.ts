import { describe, expect, test } from "bun:test";
import {
  decodeVideoFrame,
  encodeVideoFrame,
  Hello,
  LIMITS,
  parseControl,
  VIDEO_FRAME,
} from "../src/index.ts";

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

describe("video frames", () => {
  const data = new Uint8Array([0, 0, 0, 1, 0x65, 0x88]);

  test("round-trip a key frame", () => {
    const enc = encodeVideoFrame({ key: true, captureUs: 1_797_000_000_123_456, data });
    const dec = decodeVideoFrame(enc);
    expect(dec).toEqual({ ok: true, value: { key: true, captureUs: 1_797_000_000_123_456, data } });
  });

  test("refuses an unknown kind or unknown flags", () => {
    const enc = encodeVideoFrame({ key: false, captureUs: 1, data });
    const badKind = enc.slice();
    badKind[0] = 9;
    expect(decodeVideoFrame(badKind).ok).toBe(false);
    const badFlags = enc.slice();
    badFlags[1] = 0b10;
    expect(decodeVideoFrame(badFlags).ok).toBe(false);
  });

  test("refuses an empty or oversized frame", () => {
    expect(decodeVideoFrame(new Uint8Array(VIDEO_FRAME.headerBytes)).ok).toBe(false);
    expect(decodeVideoFrame(new Uint8Array(LIMITS.videoFrameBytes + 1)).ok).toBe(false);
  });
});
