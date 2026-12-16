import { withLowLatencyVui } from "./sps.ts";

/** One H.264 access unit, Annex-B, as it left the encoder. */
export interface EncodedFrame {
  key: boolean;
  annexb: Uint8Array;
}

const START_CODE = new Uint8Array([0, 0, 0, 1]);
const TAG_VIDEO = 9;
const CODEC_AVC = 7;

/**
 * Turns ffmpeg's FLV output into Annex-B access units. FLV is used only because each tag
 * carries its length: a frame can be passed on the moment it is written, where raw
 * Annex-B would need the next frame's start code (one frame of added latency).
 */
export class FlvToAnnexB {
  private buf: Uint8Array = new Uint8Array(0);
  private headerDone = false;
  private lengthSize = 4;
  private paramSets: Uint8Array | null = null;

  /** Feed bytes in any chunking; returns the frames completed by this chunk. */
  push(chunk: Uint8Array): EncodedFrame[] {
    this.buf = concat(this.buf, chunk);
    const frames: EncodedFrame[] = [];
    let off = 0;

    if (!this.headerDone) {
      if (this.buf.byteLength < 13) return frames;
      if (this.buf[0] !== 0x46 || this.buf[1] !== 0x4c || this.buf[2] !== 0x56) {
        throw new Error("not an FLV stream");
      }
      const headerSize = readU32(this.buf, 5);
      off = headerSize + 4; // + PreviousTagSize0
      this.headerDone = true;
    }

    while (this.buf.byteLength - off >= 11) {
      const type = (this.buf[off] ?? 0) & 0x1f;
      const size = readU24(this.buf, off + 1);
      const total = 11 + size + 4;
      if (this.buf.byteLength - off < total) break;
      if (type === TAG_VIDEO) {
        const f = this.videoTag(this.buf.subarray(off + 11, off + 11 + size));
        if (f) frames.push(f);
      }
      off += total;
    }
    this.buf = this.buf.slice(off);
    return frames;
  }

  private videoTag(d: Uint8Array): EncodedFrame | null {
    if (d.byteLength < 5) return null;
    const b0 = d[0] ?? 0;
    if (b0 & 0x80) throw new Error("enhanced FLV is not supported; expected legacy AVC");
    if ((b0 & 0x0f) !== CODEC_AVC) throw new Error(`unexpected FLV codec ${b0 & 0x0f}`);
    const key = b0 >> 4 === 1;
    const packetType = d[1];
    const body = d.subarray(5);

    if (packetType === 0) {
      this.readConfig(body);
      return null;
    }
    if (packetType !== 1) return null;

    const nals: Uint8Array[] = [];
    let p = 0;
    while (p + this.lengthSize <= body.byteLength) {
      let len = 0;
      for (let i = 0; i < this.lengthSize; i++) len = len * 256 + (body[p + i] ?? 0);
      p += this.lengthSize;
      if (len === 0 || p + len > body.byteLength) break;
      nals.push(START_CODE, body.subarray(p, p + len));
      p += len;
    }
    if (nals.length === 0) return null;
    // A key frame must decode on its own, so it carries the parameter sets in front.
    if (key && this.paramSets) nals.unshift(this.paramSets);
    return { key, annexb: concat(...nals) };
  }

  /** AVCDecoderConfigurationRecord: NAL length size, SPS and PPS. */
  private readConfig(c: Uint8Array): void {
    if (c.byteLength < 7) throw new Error("short AVC config");
    this.lengthSize = ((c[4] ?? 3) & 0x03) + 1;
    const parts: Uint8Array[] = [];
    let p = 5;
    for (const countMask of [0x1f, 0xff]) {
      const n = (c[p] ?? 0) & countMask;
      p += 1;
      for (let i = 0; i < n; i++) {
        const len = ((c[p] ?? 0) << 8) | (c[p + 1] ?? 0);
        p += 2;
        const nal = c.subarray(p, p + len);
        // SPS gets a "no reordering" VUI so the browser shows each frame as it decodes.
        parts.push(START_CODE, countMask === 0x1f ? withLowLatencyVui(nal) : nal);
        p += len;
      }
    }
    this.paramSets = concat(...parts);
  }
}

const readU24 = (b: Uint8Array, o: number) =>
  ((b[o] ?? 0) << 16) | ((b[o + 1] ?? 0) << 8) | (b[o + 2] ?? 0);
const readU32 = (b: Uint8Array, o: number) => readU24(b, o) * 256 + (b[o + 3] ?? 0);

export function concat(...parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.byteLength;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}
