import { describe, expect, test } from "bun:test";
import { bootGuard, capacity } from "../src/capacity.ts";

const GIB = 1024 ** 3;
const at = (gb: number, running: number[], pressure: "normal" | "warn" | "critical" = "normal") =>
  capacity({
    totalBytes: gb * GIB,
    runningBytes: running.map((g) => g * GIB),
    nextBytes: 5.3 * GIB,
    pressure,
  });

describe("capacity", () => {
  test("the design's sum: 32 GB holds 3 comfortably and 5 at most, however many run", () => {
    for (const running of [[], [5.1, 5.6]]) {
      const c = at(32, running);
      expect([c.comfortable, c.max]).toEqual([3, 5]);
    }
    expect([at(16, []).comfortable, at(16, []).max]).toEqual([0, 2]);
  });

  test("the kernel's pressure overrides the estimate, and the guard follows", () => {
    expect(bootGuard(at(32, [5.1, 5.6]))).toBe("ok");
    expect(bootGuard(at(32, [5.3, 5.3, 5.3]))).toBe("warn");
    expect(bootGuard(at(32, [5.3, 5.3, 5.3, 5.3, 5.3]))).toBe("refuse");
    expect(bootGuard(at(32, [5.1, 5.6], "warn"))).toBe("warn");
    expect(bootGuard(at(32, [5.1, 5.6], "critical"))).toBe("refuse");
  });
});
