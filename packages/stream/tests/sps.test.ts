import { describe, expect, test } from "bun:test";
import { escapeRbsp, unescapeRbsp, withLowLatencyVui } from "../src/sps.ts";

const hex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));

// A real SPS from macOS VideoToolbox (baseline, 720x1600): no VUI, so decoders delay output.
const VIDEOTOOLBOX_SPS = hex("27420020ab405a064c80");
// The same SPS after the rewrite; ffmpeg's trace_headers reads max_num_reorder_frames = 0.
const REWRITTEN = hex("27420020ab405a064d00da08846a");

describe("withLowLatencyVui", () => {
  test("adds a no-reordering VUI to VideoToolbox's SPS", () => {
    expect(withLowLatencyVui(VIDEOTOOLBOX_SPS)).toEqual(REWRITTEN);
  });

  test("leaves an SPS that already has a VUI unchanged", () => {
    expect(withLowLatencyVui(REWRITTEN)).toEqual(REWRITTEN);
  });

  test("returns an unparseable SPS unchanged instead of breaking the stream", () => {
    const junk = hex("6742e01faa");
    expect(withLowLatencyVui(junk)).toEqual(junk);
  });

  test("leaves High-profile SPS alone (fields it does not parse)", () => {
    const high = hex("6764001fac");
    expect(withLowLatencyVui(high)).toEqual(high);
  });
});

describe("emulation prevention", () => {
  test("round-trips bytes that would look like a start code", () => {
    const rbsp = hex("0000010000020000030000ff");
    const escaped = escapeRbsp(rbsp);
    expect(escaped).toEqual(hex("0000030100000302000003030000ff"));
    expect(unescapeRbsp(escaped)).toEqual(rbsp);
  });
});
