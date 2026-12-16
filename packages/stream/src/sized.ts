import type { EncodedFrame } from "./flv.ts";

/** A raw picture of known size: what a screen-capture source yields. */
export interface SizedFrame {
  width: number;
  height: number;
  rgb: Uint8Array;
}

/** Starts one encoder for a run of same-size pictures; ends when its input ends. */
export type EncoderFor = (
  width: number,
  height: number,
  input: AsyncIterable<Uint8Array>,
) => AsyncIterable<EncodedFrame>;

/**
 * Encodes pictures whose size can change mid-stream (the device rotated). A raw-video
 * encoder is fixed to one size, so each change ends the current encoder and starts a new
 * one; the new one opens with a key frame, which viewers need anyway.
 */
export async function* encodeSized(
  source: AsyncIterable<SizedFrame>,
  encoderFor: EncoderFor,
): AsyncGenerator<EncodedFrame> {
  const it = source[Symbol.asyncIterator]();
  let head = await it.next();
  while (!head.done) {
    const { width, height } = head.value;
    const first = head.value.rgb;
    let next: IteratorResult<SizedFrame> | null = null;
    async function* run(): AsyncGenerator<Uint8Array> {
      yield first;
      while (true) {
        const r = await it.next();
        if (r.done || r.value.width !== width || r.value.height !== height) {
          next = r;
          return;
        }
        yield r.value.rgb;
      }
    }
    yield* encoderFor(width, height, run());
    if (next === null) return;
    head = next;
  }
}
