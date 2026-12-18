import { describe, expect, test } from "bun:test";
import { parseMacmon } from "../src/hardware.ts";

const LINE = JSON.stringify({
  pcpu_usage: [2064, 0.384],
  ecpu_usage: [1020, 0.12],
  gpu_usage: [612, 0.21],
  cpu_power: 3.14,
  gpu_power: 1.84,
  media_power: null,
  all_power: 14.2,
  temp: { cpu_temp_avg: 52.4, gpu_temp_avg: 49.1 },
  fans: [{ rpm: 0 }, { rpm: 0 }],
  soc: { chip_name: "Apple M1 Pro", pcpu_cores: 8, ecpu_cores: 2, gpu_cores: 16 },
});

describe("macmon", () => {
  test("a sample line becomes the wire shape, and anything else is ignored", () => {
    const h = parseMacmon(LINE);
    expect(h?.p).toEqual({ pct: 38.4, mhz: 2064, cores: 8 });
    expect(h?.power).toEqual({ cpuW: 3.1, gpuW: 1.8, mediaW: null, totalW: 14.2 });
    expect([h?.chip, h?.gpuCores, h?.tempC.cpu, h?.fansRpm]).toEqual(["Apple M1 Pro", 16, 52, 0]);
    expect(parseMacmon("not json")).toBeNull();
    expect(parseMacmon("{}")).toBeNull();
  });
});
