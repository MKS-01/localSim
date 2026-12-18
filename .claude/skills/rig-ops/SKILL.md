---
name: rig-ops
description: Working with the two Macs (Mac M5 Pro, rig M1 Pro over a Thunderbolt Bridge): reaching the rig, what lsim rig setup automates versus the manual once-only steps, deploying lsimd, and macOS traps (openrsync, sleep, the _lsim user). Use before running anything on the rig, provisioning it, or debugging the link.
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
- Over Wi-Fi (an experiment; Thunderbolt 4 or newer is the supported link): the rig's network address in `HostName`, `lsim pin --lan`
  (cert names it), `lsim rig deploy --lan`. Prefer a DHCP reservation. Wi-Fi delay
  spikes (60–300 ms every other packet, measured) come from AWDL (AirDrop, Sidecar)
  hopping the radio. lsimd refuses a non-bridge address without
  `--lan`, and logs no network IPs.
- Pairing a Mac: `lsim pair --on-rig` in a terminal on the rig (it refuses over SSH), then
  `lsim pair` on the Mac. A rig that already has a deploy but no clone can run it as
  `bun /Users/Shared/localsim/apps/cli/src/index.ts pair --on-rig`. `lsim pair` never edits an
  existing `Host` entry: its own settings are in `~/.lsim/rigs/<rig>.ssh`, included at the top of
  `~/.ssh/config`, so they win; `HostName` stays the user's. The user does this: it needs a person at both keyboards.
- Two Macs on one rig (default limit 2; `--max-macs`): the second Mac pairs with
  `lsim pair --lan --as <its own name>` while the rig runs `lsim pair --on-rig --lan`. The first
  Mac must have run `lsim pin --lan`, and runs `lsim rig deploy --lan` after the second has paired, so `lsimd` listens on the
  network and announces itself. A name another Mac holds is refused; the rig's certificate
  only gains addresses, and a pin that changes it says to re-pin the others. The Mac on the
  Thunderbolt drives a shared device; the rest watch.
- SSH is for provisioning and deploys only. Runtime traffic goes through `lsimd`'s
  mutual TLS, never over SSH tunnels.

## Setup: automated vs manual

`lsim rig setup` (`packages/provision`) runs over SSH and must be idempotent. Each step
has a matching `lsim doctor` check.

| Automated                                                             | Manual, once, by the user at the rig                       |
| --------------------------------------------------------------------- | ---------------------------------------------------------- |
| Homebrew, Bun, JDK 21, Homebrew rsync, macmon, scrcpy-server (pinned) | Turn on Remote Login (System Settings › General › Sharing) |
| Android cmdline-tools, emulator, platform-tools, system images, AVDs  | Accept the Android SDK licences; type the sudo password    |
| The `_lsim` standard user that runs builds and emulators              | Sign in with an Apple ID to download Xcode (iOS only)      |
| `pmset` so the rig doesn't sleep on power with the lid closed         | Xcode licence, first launch, iOS runtime (doctor says how) |
| `lsim-helper`, built by `lsim rig deploy` when Xcode exists           | Turn on FileVault and the screen lock if they are off      |

Never script around a macOS privacy prompt (TCC); tell the user which switch to flip.

## Traps

- **Two Macs, one `/Users/Shared/localsim`.** `lsim rig deploy` from either Mac replaces the code
  and restarts `lsimd` for both. Keep their checkouts in step, and don't deploy while the other
  Mac is in use.
- **Simulators as `_lsim`:** `cd /tmp && sudo -n -u _lsim env HOME=/var/lsim
  DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl …`. Without `sudo` you
  get the owner's device set. `xcode-select` may point at the Command Line Tools, so always
  set `DEVELOPER_DIR`.

- macOS ships **openrsync**, not GNU rsync. Source sync relies on GNU rsync's filter
  rules, so provisioning installs Homebrew `rsync` and the sync code calls it by full
  path.
- Builds and emulators run as `_lsim`, never as the owner or root. A command that needs
  the owner's keychain or home folder is a design bug.
- A real phone's trust is `_lsim`'s adb key (`~_lsim/.android/adbkey`). The phone with the
  broken screen can't accept a new prompt, so never delete that folder or run adb as a
  different user against it.
- Emulator adb has no authentication: never expose its port on a network interface.
- Keep emulator boots and cold Gradle builds to the minimum; they are slow on the rig too.
