---
name: mac-mobile-lab-design-system
description: mac-mobile-lab's tokens and visual rules (packages/design-tokens/tokens.css): Ghost dark base with the "platform pair" accent (Xcode blue UI, Android green for Android only, teal success). Use before touching any colour, type, spacing, radius or motion value in the viewer or CLI, when adding a screen, or when asked to retheme.
---

# mac-mobile-lab design system

Ghost (dark, monospace, hairlines, 8px radius, flat) with one project-specific twist:
the **platform pair**. The decision and the rejected accents are in `docs/PLAN.md`.

## Source of truth

`packages/design-tokens/tokens.css`. The viewer imports it; the CLI mirrors the same
hex values in its theme file. A token changes in both places in one commit.

## Colour rules

| Token                    | Value                 | Use for                                                      | Never for           |
| ------------------------ | --------------------- | ------------------------------------------------------------ | ------------------- |
| `--accent`               | `#4da3ff`             | links, focus, selection, primary action, iOS tags            | body text           |
| `--android`              | `#3ddc84`             | Android device and job tags, the `[android]` recipe section  | generic UI, success |
| `--success`              | `#2fc7c7`             | passed and running-ok states, always with a check glyph      | anything Android    |
| `--warning` / `--danger` | `#e6c35a` / `#ff5d5d` | manual steps and warnings / failures and destructive actions | decoration          |

- Two-colour accents break Ghost's one-accent rule on purpose: the green carries
  information (which platform). Do not add a third hue.
- Status is never colour alone: pair it with a glyph (✓ ✕) or a word.
- Selected state: `--accent-08` background plus an `--accent` border and text.
- Text contrast is at least 4.5:1 on `--bg`; `--dim` is the floor for small grey text.

## Icon

A phone in a viewfinder: `apps/viewer/src/icon.svg`, the one file behind the README, the dashboard
header, its loading screen and its browser tab. `docs/media/how-it-works.svg` holds a copy, since
GitHub won't load one SVG from another: change both together. It stays blue and white; never
recolour it green, which means Android.

## Type, shape, motion

IBM Plex Mono for body text, Martian Mono for display and wordmark. `--radius` is 8px
everywhere. No shadows: depth comes from `--bg` → `--panel` → `--line`. Only two
curves exist, `--ease-out` and `--ease-drawer`. Reduced motion keeps fades and drops
movement.

## Reference

The prototype screens (Pair, Devices, Builds) are on the plan canvas:
https://claude.ai/artifact/RnzZK1eH5EbDKJEefmQTwa
