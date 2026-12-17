import { expect, test } from "bun:test";
import { parseHostMemory } from "../src/host.ts";

test("splits memory as Activity Monitor does, with the kernel's pressure level", () => {
  const vm = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                   100.
Pages wired down:                             200.
Pages purgeable:                               10.
File-backed pages:                            300.
Anonymous pages:                              410.
Pages occupied by compressor:                  50.
`;
  const page = 16384;
  const m = parseHostMemory(
    vm,
    2 ** 30,
    "2\n",
    "total = 2048.00M  used = 512.00M  free = 1536.00M",
  );
  expect(m).toEqual({
    totalBytes: 2 ** 30,
    appBytes: 400 * page,
    wiredBytes: 200 * page,
    compressedBytes: 50 * page,
    cachedBytes: 310 * page,
    swapUsedBytes: 512 * 1024 * 1024,
    pressure: "warn",
  });
  expect(parseHostMemory(vm, 1, "4", "").pressure).toBe("critical");
});
