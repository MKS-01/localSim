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

describe("input messages", () => {
  test("accepts a touch and a key", () => {
    expect(parseControl('{"type":"touch","id":0,"x":0.5,"y":0.25,"down":true}').ok).toBe(true);
    expect(parseControl('{"type":"key","key":"GoBack"}').ok).toBe(true);
  });

  test("refuses a touch off the screen, a bad finger id or extra fields", () => {
    expect(parseControl('{"type":"touch","id":0,"x":1.5,"y":0,"down":true}').ok).toBe(false);
    expect(parseControl('{"type":"touch","id":10,"x":0,"y":0,"down":true}').ok).toBe(false);
    expect(parseControl('{"type":"touch","id":0,"x":0,"y":0,"down":true,"cmd":"rm"}').ok).toBe(
      false,
    );
  });

  test("refuses an empty, overlong or non-printable key", () => {
    expect(parseControl('{"type":"key","key":""}').ok).toBe(false);
    expect(parseControl(`{"type":"key","key":"${"a".repeat(25)}"}`).ok).toBe(false);
    expect(parseControl('{"type":"key","key":"\\u0000"}').ok).toBe(false);
  });
});

describe("log messages", () => {
  const line = { t: 1, level: "I", tag: "MovieShelf", pid: 42, msg: "hello" };

  test("accepts a batch of lines", () => {
    expect(parseControl(JSON.stringify({ type: "log", lines: [line, line] })).ok).toBe(true);
  });

  test("refuses an unknown level, an overlong message or extra fields", () => {
    const bad = (l: object) => parseControl(JSON.stringify({ type: "log", lines: [l] })).ok;
    expect(bad({ ...line, level: "X" })).toBe(false);
    expect(bad({ ...line, msg: "a".repeat(1001) })).toBe(false);
    expect(bad({ ...line, extra: 1 })).toBe(false);
  });

  test("refuses too many lines in one message", () => {
    const lines = Array.from({ length: 201 }, () => line);
    expect(parseControl(JSON.stringify({ type: "log", lines })).ok).toBe(false);
  });
});

describe("device actions", () => {
  const ok = (m: object) => parseControl(JSON.stringify(m)).ok;

  test("accepts rotate, a URL, an app action and a notice", () => {
    expect(ok({ type: "rotate", to: "landscape" })).toBe(true);
    expect(ok({ type: "openUrl", url: "https://example.com/a?b=c&d=1#x" })).toBe(true);
    expect(ok({ type: "openUrl", url: "movieshelf://film/nosferatu" })).toBe(true);
    expect(ok({ type: "app", action: "launch", package: "dev.localsim.movieshelf" })).toBe(true);
    expect(ok({ type: "notice", level: "error", text: "app not installed" })).toBe(true);
  });

  test("refuses a URL that could break out of the device shell", () => {
    for (const url of [
      "https://x.y/'; reboot; '",
      'https://x.y/"a"',
      "https://x.y/`id`",
      "https://x.y/a b",
      "https://x.y/a\\nb",
      "no-scheme-here",
      `https://x.y/${"a".repeat(2001)}`,
    ]) {
      expect(ok({ type: "openUrl", url })).toBe(false);
    }
  });

  test("refuses a bad package name or unknown action", () => {
    expect(ok({ type: "app", action: "launch", package: "a; rm -rf /" })).toBe(false);
    expect(ok({ type: "app", action: "launch", package: "nodots" })).toBe(false);
    expect(ok({ type: "app", action: "install", package: "dev.localsim.movieshelf" })).toBe(false);
    expect(ok({ type: "rotate", to: "upside-down" })).toBe(false);
  });
});
