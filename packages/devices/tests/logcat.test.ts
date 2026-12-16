import { expect, test } from "bun:test";
import { parseLogcat } from "../src/android/logcat.ts";

test("parses an epoch-format line", () => {
  expect(
    parseLogcat("  1734412345.123  1234  1256 I ActivityManager: Displayed .MainActivity"),
  ).toEqual({
    t: 1734412345123,
    level: "I",
    tag: "ActivityManager",
    pid: 1234,
    msg: "Displayed .MainActivity",
  });
});

test("keeps colons inside the message and trims tag padding", () => {
  const l = parseLogcat("1734412345.001  7  8 E MovieShelf  : TypeError: x is not a function");
  expect(l?.tag).toBe("MovieShelf");
  expect(l?.msg).toBe("TypeError: x is not a function");
});

test("skips buffer headers and junk", () => {
  expect(parseLogcat("--------- beginning of main")).toBeNull();
  expect(parseLogcat("")).toBeNull();
});

test("cuts an overlong message to the wire limit", () => {
  const l = parseLogcat(`1.000 1 1 D T: ${"a".repeat(5000)}`);
  expect(l?.msg.length).toBe(1000);
});
