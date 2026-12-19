---
name: mac-mobile-lab-setup
description: Set up mac-mobile-lab for someone, from two unpaired Macs to a device in the browser. Use when asked to set up, install or pair the two Macs or a rig, or when the rig stops accepting this Mac. Says which steps to run yourself and which only the person can do.
---

# Set up mac-mobile-lab

You are helping someone set this up. Run what you can yourself. For a step marked **Person**,
give the exact command, say which Mac it runs on, and wait. One handover at a time.

The **rig** is the spare Mac. Your session should be on the other one, the person's own **Mac**.
Ask if you can't tell.

## 1. See what is already done

Skip the steps that already hold.

```bash
command -v mml                                              # installed on this Mac?
ssh -o BatchMode=yes -o ConnectTimeout=5 rig-alpha true     # can this Mac SSH to the rig?
ssh rig-alpha id _lsim                                      # succeeds only on a rig from before the rename
mml doctor                                                  # what the rig still needs (changes nothing)
test -f ~/.mml/rigs/rig-alpha.crt                           # certificates swapped?
```

SSH working does not mean the certificates are swapped, and `mml doctor` does not check them.
`mml rig setup` (step 5) swaps them at its end, so run it if that file is missing. If `id _lsim`
succeeds, read the `_lsim` row under "When something fails" first.

## 2. What they need

Two Apple silicon Macs, a Thunderbolt 4 (or newer) cable, [Bun](https://bun.sh) on both, and
Remote Login on for the rig (System Settings › General › Sharing). iOS simulators also need
Xcode on the rig.

## 3. Install

On this Mac, from the clone (you):

```bash
make install
```

**Person**, in a terminal on the rig (you can't reach it yet):

```bash
git clone https://github.com/MKS-01/mac-mobile-lab && cd mac-mobile-lab && make install
```

## 4. Pair

**Person**, both commands, the rig first. The window is 2 minutes.

```bash
~/.local/bin/mml pair --on-rig    # on the rig, in its own terminal
mml pair                          # on this Mac, in their own terminal
```

The Mac shows 6 digits. They type them on the rig, then confirm on the Mac. Pairing also gives
the Thunderbolt link its address if it has none, and macOS asks for a password then.

Do not run either command with your tools, drive it through tmux or `expect`, or type the code.
A person reading one screen and typing on the other is what proves both Macs are theirs.

Then check: `ssh -o BatchMode=yes rig-alpha true` returns silently.

## 5. Prepare the rig (you)

```bash
mml rig setup
```

It stops at the first step it can't finish and exits 1. A `!` line needs the person: it prints the
fix. A `✗` line is an error: read it and fix the cause before running it again. Repeat until it says
**Rig ready**.

- **The sudo step:** read the script first (`ssh rig-alpha cat .mml/sudo/system.sh`) and tell them
  what it does. **Person** runs `ssh -t rig-alpha 'sudo bash ~/.mml/sudo/system.sh'`.
- **Homebrew, Android licences, Xcode, FileVault:** **Person**. Pass on what the command says.

## 6. Start it (you)

```bash
mml rig deploy                      # starts mmld with the rig's emulators and simulators
mml open                            # opens the dashboard; keeps running until stopped
```

Run `mml open` in the background, or let them run it.

## 7. Hand over

**Person**, in the browser. With no device yet, the dashboard's setup guide shows a command they
run on the rig to create one. Then press Boot, wait for Open (about 30 seconds), and tap the screen. Say it
works only once they tell you it does.

## When something fails

| You see | Do |
| --- | --- |
| `Permission denied (publickey…)` or `Could not resolve hostname rig-alpha` | Not paired. Step 4. |
| `mml open` says port 7410 is busy | It is already running. |
| `10.0.0.1` stops answering | `rig-ops`, "Reaching the rig". |
| The rig has an `_lsim` user | It predates the rename. `rig-ops`, "Moving a rig set up before the rename", **before any deploy**. |
| Wi-Fi, or a second Mac | `rig-ops`. Only if they ask. |

## Rules

- Never ask for, type or store their password.
- Never loosen the security rules in `CLAUDE.md` to get past a step.
- Never delete `/var/mml/.android`: a phone on USB trusts the key inside it.
