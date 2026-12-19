import { expect, test } from "bun:test";
import { mergeAddresses, nextStep } from "../src/commands/link.ts";
import { hasHost, sshBlock } from "../src/commands/scan.ts";

test("pinning again never drops an address the rig's certificate already names", () => {
  // The Thunderbolt Mac pins first; a Mac on the network adds its address; the Thunderbolt Mac pins again.
  const afterThunderbolt = mergeAddresses("", ["10.0.0.1"]);
  const afterNetwork = mergeAddresses("IP:10.0.0.1", ["192.168.1.20"]);
  expect(afterNetwork).toEqual(["10.0.0.1", "192.168.1.20"]);
  expect(mergeAddresses(`IP:${afterNetwork.join(",IP:")}`, afterThunderbolt)).toEqual(afterNetwork);
  // The next-step hint keeps the network opt-in and a non-default rig, or following it fails.
  expect(nextStep("rig deploy", "rig-bravo", true)).toBe(
    "Next: mml rig deploy --rig rig-bravo --lan",
  );
});

test("the rig is added to ssh config once, and a name or address cannot inject a line", () => {
  const block = sshBlock("rig-alpha", "192.168.1.20", "alpha");
  expect(block).toBe("\nHost rig-alpha\n  HostName 192.168.1.20\n  User alpha\n");
  expect(hasHost(`Host other rig-alpha\n  HostName x\n`, "rig-alpha")).toBe(true);
  expect(hasHost(block.replace("rig-alpha", "rig-bravo"), "rig-alpha")).toBe(false);
  expect(() => sshBlock("rig\n  ProxyCommand evil", "192.168.1.20")).toThrow();
  expect(() => sshBlock("rig-alpha", "192.168.1.20\n  ProxyCommand evil")).toThrow();
  expect(() => sshBlock("rig-alpha", "192.168.1.20", "a b")).toThrow();
});
