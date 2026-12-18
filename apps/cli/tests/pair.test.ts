import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  authorize,
  keyOnly,
  pairingAddresses,
  SSH_INCLUDE,
  trustBlock,
  withRig,
} from "../src/commands/pair.ts";

const sshKey = `ssh-ed25519 ${"A".repeat(68)}`;

test("pairing listens on Thunderbolt only, and on the network only with --lan", () => {
  const v4 = (address: string) => [{ address, family: "IPv4" }] as NetworkInterfaceInfo[];
  const ifs = {
    lo0: v4("127.0.0.1"),
    bridge0: v4("10.0.0.1"),
    bridge100: v4("192.168.64.1"),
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

test("what pairing proved wins over an older entry and a lax Host *, and is added once", () => {
  const dir = mkdtempSync(join(tmpdir(), "lsim-ssh-"));
  const old =
    "Host *\n  StrictHostKeyChecking no\n  UserKnownHostsFile /dev/null\nHost rig-alpha\n  HostName 10.0.0.9\n  User bravo\n";
  const config = withRig(old, "rig-alpha", "10.0.0.1");
  expect(config).toBe(`${SSH_INCLUDE}\n\n${old}`); // the user's own entry is untouched
  expect(withRig(config, "rig-alpha", "10.0.0.1")).toBe(config);
  expect(withRig("", "rig-alpha", "10.0.0.1")).toContain("Host rig-alpha\n  HostName 10.0.0.1\n");

  // ssh expands ~ from the account, not $HOME, so the include points at the test's folder.
  writeFileSync(join(dir, "rig-alpha.ssh"), trustBlock("rig-alpha", "alpha"));
  writeFileSync(join(dir, "config"), config.replace("~/.lsim/rigs", dir));
  const out = Bun.spawnSync([
    "ssh",
    "-F",
    join(dir, "config"),
    "-G",
    "rig-alpha",
  ]).stdout.toString();
  expect(out).toMatch(/^hostname 10\.0\.0\.9$/m);
  expect(out).toMatch(/^user alpha$/m);
  expect(out).toMatch(/^hostkeyalias lsim-rig-alpha$/m);
  expect(out).toMatch(/^stricthostkeychecking (yes|true)$/m);
  expect(out).toMatch(/^userknownhostsfile \S+\/\.lsim\/rigs\/rig-alpha\.known_hosts$/m);
  rmSync(dir, { recursive: true });
});
