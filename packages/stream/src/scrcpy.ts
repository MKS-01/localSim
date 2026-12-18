import { concat, type EncodedFrame } from "./flv.ts";
import { withLowLatencyVui } from "./sps.ts";

/**
 * scrcpy-server is the phone's own encoder and input injector. Its wire format changes
 * between versions and the two ends must match exactly, so the version is pinned here
 * with this parser, and `lsim rig setup` refuses a file with any other SHA-256.
 */
export const SCRCPY_VERSION = "5.1";
export const SCRCPY_SHA256 = "7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739";
export const SCRCPY_URL = `https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-server-v${SCRCPY_VERSION}`;

const START_CODE = new Uint8Array([0, 0, 0, 1]);
const CODEC_H264 = 0x68323634;
const NAL_SPS = 7;
// The top bits of a packet's first word, from scrcpy's protocol: session, config, key.
const FLAG_SESSION = 0x80;
const FLAG_CONFIG = 0x40;
const FLAG_KEY = 0x20;
/** A phone's encoder never sends a packet near this; a bigger length means a bad stream. */
const MAX_PACKET = 8 * 1024 * 1024;

/** What a capture session says about itself: a new one starts when the phone rotates. */
export interface ScrcpySession {
  width: number;
  height: number;
}

/**
 * Reads scrcpy's video socket (after the dummy byte and device name) into the same
 * Annex-B frames the emulator path produces. Feed bytes in any chunking.
 */
export class ScrcpyVideo {
  private buf: Uint8Array = new Uint8Array(0);
  private codecRead = false;
  private paramSets: Uint8Array | null = null;

  /** Called when the phone starts a new capture session (first frame, rotation). */
  onSession: (s: ScrcpySession) => void = () => {};

  push(chunk: Uint8Array): EncodedFrame[] {
    this.buf = concat(this.buf, chunk);
    const frames: EncodedFrame[] = [];
    let off = 0;
    if (!this.codecRead) {
      if (this.buf.byteLength < 4) return frames;
      const id = readU32(this.buf, 0);
      if (id !== CODEC_H264) throw new Error("the phone is not sending H.264");
      this.codecRead = true;
      off = 4;
    }
    while (this.buf.byteLength - off >= 12) {
      const flags = this.buf[off] ?? 0;
      if (flags & FLAG_SESSION) {
        this.onSession({ width: readU32(this.buf, off + 4), height: readU32(this.buf, off + 8) });
        off += 12;
        continue;
      }
      const size = readU32(this.buf, off + 8);
      if (size > MAX_PACKET) throw new Error("the phone sent an oversized video packet");
      if (this.buf.byteLength - off - 12 < size) break;
      const payload = this.buf.subarray(off + 12, off + 12 + size);
      off += 12 + size;
      if (flags & FLAG_CONFIG) {
        this.paramSets = lowLatency(payload);
        continue;
      }
      const key = (flags & FLAG_KEY) !== 0;
      // A key frame must decode on its own, so it carries the parameter sets in front.
      frames.push({
        key,
        annexb: key && this.paramSets ? concat(this.paramSets, payload) : payload.slice(),
      });
    }
    this.buf = this.buf.slice(off);
    return frames;
  }
}

/** The config packet is SPS + PPS in Annex-B; the SPS gets the "no reordering" VUI. */
function lowLatency(config: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const nal = trimZeros(config.subarray(start, end));
    parts.push(START_CODE, (nal[0] ?? 0) % 32 === NAL_SPS ? withLowLatencyVui(nal) : nal);
  };
  for (let i = 0; i + 2 < config.byteLength; i++) {
    if (config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1) {
      flush(i);
      start = i + 3;
      i += 2;
    }
  }
  flush(config.byteLength);
  return concat(...parts);
}

function trimZeros(nal: Uint8Array): Uint8Array {
  let end = nal.byteLength;
  while (end > 0 && nal[end - 1] === 0) end--;
  return nal.subarray(0, end);
}

const readU32 = (b: Uint8Array, o: number) =>
  (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
