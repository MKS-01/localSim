import { describe, expect, test } from "bun:test";
import { concat, nalUnits, ScrcpyVideo } from "../src/index.ts";

const SPS = [0x67, 0x42, 0xe0, 0x1f, 0xaa];
const PPS = [0x68, 0xce, 0x3c, 0x80];
const IDR = [0x65, 0x88, 0x84, 0x00, 0x11];
const P = [0x41, 0x9a, 0x02];

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const packet = (flag: number, body: number[]) =>
  new Uint8Array([flag, 0, 0, 0, 0, 0, 0, 0, ...u32(body.length), ...body]);

const stream = concat(
  new Uint8Array(u32(0x68323634)), // "h264"
  new Uint8Array([0x80, 0, 0, 0, ...u32(1080), ...u32(2340)]), // session
  packet(0x40, [0, 0, 0, 1, ...SPS, 0, 0, 0, 1, ...PPS]), // config
  packet(0x20, [0, 0, 0, 1, ...IDR]), // key
  packet(0x00, [0, 0, 0, 1, ...P]),
);

describe("scrcpy video", () => {
  test("turns packets into frames, parameter sets only on key frames, in any chunking", () => {
    const v = new ScrcpyVideo();
    const sessions: number[][] = [];
    v.onSession = (s) => sessions.push([s.width, s.height]);
    const frames = [];
    for (let i = 0; i < stream.byteLength; i += 7)
      frames.push(...v.push(stream.subarray(i, i + 7)));
    expect(sessions).toEqual([[1080, 2340]]);
    expect(frames.map((f) => f.key)).toEqual([true, false]);
    const types = (a: Uint8Array) => [...nalUnits(a)].map((n) => (n[0] ?? 0) & 0x1f);
    expect(types(frames[0]?.annexb ?? new Uint8Array())).toEqual([7, 8, 5]);
    expect(types(frames[1]?.annexb ?? new Uint8Array())).toEqual([1]);
  });

  test("refuses a stream that is not H.264 or has an oversized packet", () => {
    expect(() => new ScrcpyVideo().push(new Uint8Array(u32(0x00767039)))).toThrow("H.264");
    const v = new ScrcpyVideo();
    v.push(new Uint8Array(u32(0x68323634)));
    const huge = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, ...u32(0x7fffffff)]);
    expect(() => v.push(huge)).toThrow("oversized");
  });
});
