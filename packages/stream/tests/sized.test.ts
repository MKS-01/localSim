import { expect, test } from "bun:test";
import type { EncodedFrame } from "../src/flv.ts";
import { encodeSized, type SizedFrame } from "../src/sized.ts";

const pic = (w: number, h: number, tag: number): SizedFrame => ({
  width: w,
  height: h,
  rgb: new Uint8Array([tag]),
});

test("restarts the encoder when the picture changes size", async () => {
  async function* source() {
    yield pic(720, 1600, 1);
    yield pic(720, 1600, 2);
    yield pic(1600, 720, 3); // rotated
    yield pic(1600, 720, 4);
  }
  const runs: string[] = [];
  // A fake encoder: one key frame per run, then one frame per picture, tagged.
  async function* encoder(w: number, h: number, input: AsyncIterable<Uint8Array>) {
    runs.push(`${w}x${h}`);
    let first = true;
    for await (const rgb of input) {
      const f: EncodedFrame = { key: first, annexb: rgb };
      first = false;
      yield f;
    }
  }
  const out: Array<[boolean, number]> = [];
  for await (const f of encodeSized(source(), encoder)) out.push([f.key, f.annexb[0] ?? -1]);
  expect(runs).toEqual(["720x1600", "1600x720"]);
  expect(out).toEqual([
    [true, 1],
    [false, 2],
    [true, 3],
    [false, 4],
  ]);
});
