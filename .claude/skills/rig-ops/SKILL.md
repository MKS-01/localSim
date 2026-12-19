---
name: rig-ops
description: Working with the two Macs (yours and the rig, joined by a Thunderbolt Bridge): reaching the rig, what mml rig setup automates versus the manual once-only steps, deploying mmld, and macOS traps (openrsync, sleep, the _mml user). Use before running anything on the rig, provisioning it, or debugging the link.
---

# Rig operations

This session runs on the **Mac**. A command run here did not run on the rig.

## Reaching the rig

- Link: Thunderbolt Bridge (`bridge0`), static IPv4 with no router: rig `10.0.0.1/24`,
  Mac `10.0.0.2/24`. Reach it as `ssh rig-alpha` (an alias in the user's
  `~/.ssh/config`; key passphrase lives in the macOS Keychain). Plain `ssh` from the
  Mac runs on the rig with a minimal PATH: prefix `/opt/homebrew/bin`.
- If `10.0.0.1` stops answering, check the rig's bridge address first
  (`ifconfig bridge0`): macOS can drop back to a `169.254.x.x` link-local address,
  and the two subnets then can't reach each other.
- Over Wi-Fi (an experiment; Thunderbolt 4 or newer is the supported link): the rig's network address in `HostName`, `mml pin --lan`
  (cert names it), `mml rig deploy --lan`. Prefer a DHCP reservation. Wi-Fi delay
  spikes (60–300 ms every other packet, measured) come from AWDL (AirDrop, Sidecar)
  hopping the radio. mmld refuses a non-bridge address without
  `--lan`, and logs no network IPs.
- Pairing a Mac: `mml pair --on-rig` in a terminal on the rig (it refuses over SSH), then
  `mml pair` on the Mac. A rig that already has a deploy but no clone can run it as
  `bun /Users/Shared/mac-mobile-lab/apps/cli/src/index.ts pair --on-rig`. `mml pair` never edits an
  existing `Host` entry: its own settings are in `~/.mml/rigs/<rig>.ssh`, included at the top of
  `~/.ssh/config`, so they win; `HostName` stays the user's. The user does this: it needs a person at both keyboards.
- Two Macs on one rig (default limit 2; `--max-macs`): the second Mac pairs with
  `mml pair --lan --as <its own name>` while the rig runs `mml pair --on-rig --lan`. The first
  Mac must have run `mml pin --lan`, and runs `mml rig deploy --lan` after the second has paired, so `mmld` listens on the
  network and announces itself. A name another Mac holds is refused; the rig's certificate
  only gains addresses, and a pin that changes it says to re-pin the others. The Mac on the
  Thunderbolt drives a shared device; the rest watch.
- SSH is for provisioning and deploys only. Runtime traffic goes through `mmld`'s
  mutual TLS, never over SSH tunnels.

## Setup: automated vs manual

`mml rig setup` (`packages/provision`) runs over SSH and must be idempotent. Each step
has a matching `mml doctor` check.

| Automated                                                             | Manual, once, by the user at the rig                       |
| --------------------------------------------------------------------- | ---------------------------------------------------------- |
| Homebrew, Bun, JDK 21, Homebrew rsync, macmon, scrcpy-server (pinned) | Turn on Remote Login (System Settings › General › Sharing) |
| Android cmdline-tools, emulator, platform-tools, system images, AVDs  | Accept the Android SDK licences; type the sudo password    |
| The `_mml` standard user that runs builds and emulators              | Sign in with an Apple ID to download Xcode (iOS only)      |
| `pmset` so the rig doesn't sleep on power with the lid closed         | Xcode licence, first launch, iOS runtime (doctor says how) |
| `mml-helper`, built by `mml rig deploy` when Xcode exists           | Turn on FileVault and the screen lock if they are off      |

Never script around a macOS privacy prompt (TCC); tell the user which switch to flip.

## Moving a rig set up before the rename (once, not run yet)

Before 2026-12-20 the project was localSim: user `_lsim`, home `/var/lsim`, command `lsim`. The
user does these. SSH keeps working through the old `~/.lsim` include, so no new pairing is needed.

1. Stop everything the old user runs. It holds port 7412, and `mml rig deploy` can't stop it:
   `ssh rig-alpha 'cd /tmp && sudo -n -u _lsim pkill -u _lsim .'`
2. `mml rig setup`. It stops at the `_mml` user: run the sudo script it prints.
3. **Before anything else**, copy the old user's `.android`: the adb key the USB phones trust,
   and the AVDs. In a terminal on the rig (it needs room for a second copy of the AVDs):

   ```bash
   sudo sh -c 'cp -Rp /var/lsim/.android /var/mml/ &&
     chown -R _mml:_mml /var/mml/.android &&
     sed -i "" "s,/var/lsim,/var/mml,g" /var/mml/.android/avd/*.ini'
   ```

4. `mml rig setup` again, which ends by pinning (`mml pin --as <name>` if this Mac had its own
   name), then `mml rig deploy --source emulator` and `mml open`.
5. Create iOS simulators again: they were in `_lsim`'s device set.

Keep `_lsim` and `/var/lsim` until the phone, an emulator and a simulator all open. Only then
remove them, with `/etc/sudoers.d/lsim`, `/Users/Shared/localsim` and `~/.lsim` on both Macs (take
its `Include` line out of `~/.ssh/config` only after `mml pair` has written the new one).

## Traps

- **Two Macs, one `/Users/Shared/mac-mobile-lab`.** `mml rig deploy` from either Mac replaces the code
  and restarts `mmld` for both. Keep their checkouts in step, and don't deploy while the other
  Mac is in use.
- **Simulators as `_mml`:** `cd /tmp && sudo -n -u _mml env HOME=/var/mml
  DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl …`. Without `sudo` you
  get the owner's device set. `xcode-select` may point at the Command Line Tools, so always
  set `DEVELOPER_DIR`.

- macOS ships **openrsync**, not GNU rsync. Source sync relies on GNU rsync's filter
  rules, so provisioning installs Homebrew `rsync` and the sync code calls it by full
  path.
- Builds and emulators run as `_mml`, never as the owner or root. A command that needs
  the owner's keychain or home folder is a design bug.
- A real phone's trust is `_mml`'s adb key (`~_mml/.android/adbkey`). A phone whose
  screen can't be used can't accept a new prompt, so never delete that folder or run adb as a
  different user against it.
- Emulator adb has no authentication: never expose its port on a network interface.
- Keep emulator boots and cold Gradle builds to the minimum; they are slow on the rig too.
