---
name: localsim-docs
description: How to keep localSim's docs true after a feature, flag, command, wire message or decision changes: which file owns which fact, the README's house style (shared with duskread, appscreenmap and mac-mlx-cluster), and the checks to run. Use after any change a user could notice, before a commit that touches behaviour, or when asked to update, review or sync the README or docs.
---

# Keep localSim's docs true

The code is the authority, then `git log`. Never copy a fact from one doc into another:
find it in the source and write it once, in its home. This skill wins over `/forge:sync-docs`
for this repo; use that one's sweep only where this is silent.

## Where each fact lives

| Fact | Home | Never also in |
| --- | --- | --- |
| What it does, how to run it, commands and flags, what a user sees | `README.md` | CLAUDE.md |
| Build and verify commands, traps, invariants, the file map | `CLAUDE.md` | README |
| A wire message, route, field, size limit or version rule | `docs/PROTOCOL.md`, in the same commit as the code | README |
| Why, what was rejected, what supersedes what | `docs/PLAN.md` (dated, newest first) | README, CLAUDE.md |
| Reaching the rig, setup steps, macOS traps | `.claude/skills/rig-ops/SKILL.md` | README |
| How to verify a change | `.claude/skills/localsim-verify/SKILL.md` | README |

A claim about the future (a roadmap, "next", "planned") goes in `docs/PLAN.md` only. The
README says what works now, and marks anything built but not yet tried on real hardware with
the word **Early** and what is unchecked, as the two-Mac section does. Drop the word only
once the user says they checked it on hardware.

## README style

Same shape as the sibling repos (duskread, appscreenmap, mac-mlx-cluster), in this order:

1. Centred mark, `h1`, one-line `h3` tagline, one sub-line, badge row, nav row, the diagram,
   one command in a code block, a short `[!NOTE]` with the status and what is not in yet.
2. **What it does**: open with the problem in two sentences, then italic question bullets with
   plain answers. No feature inventory here.
3. **Get started**: requirements in one line, then numbered steps that can be pasted.
4. **Commands**: one table, the same rows and flags as `COMMANDS` in
   `apps/cli/src/ui/home.tsx`.
5. **The dashboard**, then one section per mode of use (without Thunderbolt, two Macs), then
   **Security**, **Develop**, **License**.

Voice: short sentences, second person, no marketing words, no emoji. A section is a few
paragraphs or one list, not both. Tables are for commands and tools.

## When something changes

Find the change, then update only the homes it touches:

1. `git diff` and `git log` since the last doc commit: list each user-visible fact that moved
   (a command, flag, default, number, screen, message, limit, name).
2. Re-derive, don't recall. Commands and flags: `apps/cli/src/index.ts` and `home.tsx`.
   Daemon flags: `apps/daemon/src/index.ts`. Defaults and limits: the constant in code
   (for example `DEFAULT_MAX_PRIMARIES`). Wire: `packages/protocol/src/index.ts`.
3. Edit each home. If the wire changed, `docs/PROTOCOL.md` is part of the same commit.
4. If a decision was made or reversed, add or amend a dated entry in `docs/PLAN.md` and mark
   what it supersedes.
5. If the architecture picture changed, update `docs/media/how-it-works.svg` and its alt text.
6. Sweep: `grep -rn` each old name, flag or number across `README.md`, `CLAUDE.md`,
   `docs/`, `.claude/skills/`. Nothing may say what the code no longer does.

## Rules that apply to every doc

- **Names for the two Macs and the link.** The rig is the rig. Every Mac that connects is a
  **Mac**: say **Thunderbolt Mac** and **network Mac** when it matters. Never "primary" (it
  once named both Macs) and never "cable" as the name of a link or a Mac: say "Thunderbolt".
  "Cable" is only for the physical thing ("check the Thunderbolt cable", "a USB cable").
  The user has asked for this twice; check new text and code strings for both words.
- Machines are named by callsign (`rig-alpha`, `mac-bravo`): never a real hostname, user
  name, email, home path or an IP outside the bridge. Sample data uses NATO callsigns.
- Never claim a latency, capacity or hardware result that was not measured: say it is not
  measured. A skipped check is reported as skipped.
- Commands must be runnable as written, and Bun only, never npm.
- No Mermaid for diagrams people look at: inline SVG or HTML in the project's tokens.
- Comments in docs say why, and detail belongs in the commit or `docs/PLAN.md`.

## Before committing

```bash
bash scripts/check-private.sh   # no emails, home paths or keys
make check                      # markdown is excluded from Biome; this still catches code
```

Commit docs apart from code when they describe code already committed, with a sentence-case
imperative subject. Do not tag, release or publish.
