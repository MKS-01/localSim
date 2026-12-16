import { expect, test } from "bun:test";
import { repeatWhenIdle } from "../src/idle.ts";

test("repeats the last frame while the source is quiet, then passes new ones through", async () => {
  async function* source() {
    yield "a";
    await Bun.sleep(55); // quiet: "a" should repeat about twice at 20 ms
    yield "b";
  }
  const got: string[] = [];
  for await (const x of repeatWhenIdle(source(), 20)) got.push(x);
  expect(got[0]).toBe("a");
  expect(got.at(-1)).toBe("b");
  expect(got.filter((x) => x === "a").length).toBeGreaterThanOrEqual(2);
});
