import { describe, expect, test } from "bun:test";
import { codecString, concat, FlvToAnnexB, nalUnits } from "../src/index.ts";

const SPS = new Uint8Array([0x67, 0x42, 0xe0, 0x1f, 0xaa]);
const PPS = new Uint8Array([0x68, 0xce, 0x3c, 0x80]);
const IDR = new Uint8Array([0x65, 0x88, 0x84, 0x00, 0x11]);
const P = new Uint8Array([0x41, 0x9a, 0x02]);

const u24 = (n: number) => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [(n >>> 24) & 0xff, ...u24(n)];

function tag(body: Uint8Array): Uint8Array {
  const head = new Uint8Array([9, ...u24(body.byteLength), 0, 0, 0, 0, 0, 0, 0]);
  return concat(head, body, new Uint8Array(u32(11 + body.byteLength)));
}

const header = new Uint8Array([0x46, 0x4c, 0x56, 1, 1, ...u32(9), ...u32(0)]);
const config = tag(
  new Uint8Array([
    0x17,
    0,
    0,
    0,
    0,
    1,
    0x42,
    0xe0,
    0x1f,
    0xff,
    0xe1,
    ...[0, SPS.byteLength],
    ...SPS,
    1,
    ...[0, PPS.byteLength],
    ...PPS,
  ]),
);
const keyTag = tag(new Uint8Array([0x17, 1, 0, 0, 0, ...u32(IDR.byteLength), ...IDR]));
const interTag = tag(new Uint8Array([0x27, 1, 0, 0, 0, ...u32(P.byteLength), ...P]));
const stream = concat(header, config, keyTag, interTag);

const annexb = (...nals: Uint8Array[]) =>
  concat(...nals.flatMap((n) => [new Uint8Array([0, 0, 0, 1]), n]));

describe("FlvToAnnexB", () => {
  test("a key frame carries SPS and PPS in front; an inter frame does not", () => {
    const frames = new FlvToAnnexB().push(stream);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toEqual({ key: true, annexb: annexb(SPS, PPS, IDR) });
    expect(frames[1]).toEqual({ key: false, annexb: annexb(P) });
  });

  test("emits each frame as soon as its tag is complete, in any chunking", () => {
    const flv = new FlvToAnnexB();
    const seen: boolean[] = [];
    for (const byte of stream) for (const f of flv.push(new Uint8Array([byte]))) seen.push(f.key);
    expect(seen).toEqual([true, false]);
  });

  test("does not hold a complete frame back waiting for the next one", () => {
    const flv = new FlvToAnnexB();
    expect(flv.push(concat(header, config, keyTag))).toHaveLength(1);
  });

  test("refuses a stream that is not FLV", () => {
    expect(() => new FlvToAnnexB().push(new Uint8Array(16))).toThrow(/not an FLV/);
  });
});

describe("codec helpers", () => {
  test("splits Annex-B into NAL units with 3- and 4-byte start codes", () => {
    const mixed = concat(new Uint8Array([0, 0, 1]), SPS, new Uint8Array([0, 0, 0, 1]), PPS);
    expect([...nalUnits(mixed)]).toEqual([SPS, PPS]);
  });

  test("builds the WebCodecs codec string from the SPS", () => {
    expect(codecString(annexb(SPS, PPS, IDR))).toBe("avc1.42e01f");
    expect(codecString(annexb(P))).toBeNull();
  });
});
