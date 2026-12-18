import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorize, keyOnly, pairingAddresses, trustLines } from "../src/commands/pair.ts";
import { sshBlock } from "../src/commands/scan.ts";

const sshKey = `ssh-ed25519 ${"A".repeat(68)}`;

test("pairing listens on Thunderbolt only, and on the network only with --lan", () => {
  const v4 = (address: string) => [{ address, family: "IPv4" }] as NetworkInterfaceInfo[];
  const ifs = {
    lo0: v4("127.0.0.1"),
    bridge0: v4("10.0.0.1"),
    bridge1: v4("169.254.3.4"),
    en0: v4("192.168.1.20"),
    utun3: v4("100.64.0.2"),
  };
  expect(pairingAddresses(false, ifs)).toEqual(["10.0.0.1"]);
  expect(pairingAddresses(true, ifs)).toEqual(["10.0.0.1", "192.168.1.20"]);
});

test("a paired Mac's key is added once, without its comment, beside the keys already there", () => {
  const dir = mkdtempSync(join(tmpdir(), "lsim-auth-"));
  const file = join(dir, "authorized_keys");
  writeFileSync(file, "existing-line"); // no newline at the end
  const mac = { name: "mac-alpha", sshKey: keyOnly(`${sshKey} someone's laptop`) };
  authorize(dir, mac);
  authorize(dir, mac);
  expect(readFileSync(file, "utf8")).toBe(`existing-line\n${sshKey} lsim-mac-alpha\n`);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(() => keyOnly("command=evil ssh-ed25519")).toThrow();
  rmSync(dir, { recursive: true });
});

test("ssh reads the paired rig's entry as strict, tied to the host key the code covered", () => {
  const dir = mkdtempSync(join(tmpdir(), "lsim-ssh-"));
  const config = join(dir, "config");
  writeFileSync(config, sshBlock("rig-alpha", "10.0.0.1", "alpha", trustLines("rig-alpha")));
  const out = Bun.spawnSync(["ssh", "-F", config, "-G", "rig-alpha"]).stdout.toString();
  expect(out).toContain("hostkeyalias lsim-rig-alpha");
  expect(out).toMatch(/^stricthostkeychecking (yes|true)$/m);
  expect(out).toContain("/.lsim/rigs/rig-alpha.known_hosts");
  rmSync(dir, { recursive: true });
});
