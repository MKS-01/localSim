---
name: rig-ops
description: Working with the two Macs (primary M5 Pro, rig M1 Pro over a Thunderbolt Bridge): reaching the rig, what lsim rig setup automates versus the manual once-only steps, deploying lsimd, and macOS traps (openrsync, sleep, the _lsim user). Use before running anything on the rig, provisioning it, or debugging the link.
---

# Rig operations

This session runs on the **primary**. A command run here did not run on the rig.

## Reaching the rig

- Link: Thunderbolt Bridge (`bridge0`, IP). The rig's hostname and address get fixed in
  M0; until then ask the user rather than guessing.
- SSH is for provisioning and deploys only. Runtime traffic goes through `lsimd`'s
  mutual TLS, never over SSH tunnels.

## Setup: automated vs manual

`lsim rig setup` (`packages/provision`) runs over SSH and must be idempotent. Each step
has a matching `lsim doctor` check.

| Automated                                                            | Manual, once, by the user at the rig                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------- |
| Homebrew, Bun, JDK 21, Homebrew rsync                                | Turn on Remote Login (System Settings › General › Sharing) |
| Android cmdline-tools, emulator, platform-tools, system images, AVDs | Accept the Android SDK licences; type the sudo password    |
| The `_lsim` standard user that runs builds and emulators             | Sign in with an Apple ID to download Xcode (M3)            |
| `pmset` so the rig doesn't sleep on power with the lid closed        | Grant Screen Recording (M3; only a person can)             |
| Xcode licence, first launch, iOS runtimes (once Xcode exists)        | Turn on FileVault and the screen lock if they are off      |

Never script around a macOS privacy prompt (TCC); tell the user which switch to flip.

## Traps

- macOS ships **openrsync**, not GNU rsync. Source sync relies on GNU rsync's filter
  rules, so provisioning installs Homebrew `rsync` and the sync code calls it by full
  path.
- Builds and emulators run as `_lsim`, never as the owner or root. A command that needs
  the owner's keychain or home folder is a design bug.
- Emulator adb has no authentication: never expose its port on a network interface.
- Keep emulator boots and cold Gradle builds to the minimum; they are slow on the rig too.
