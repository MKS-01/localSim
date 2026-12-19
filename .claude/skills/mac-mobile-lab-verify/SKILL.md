---
name: mac-mobile-lab-verify
description: mac-mobile-lab's verify recipe, in tiers (static, unit + security-refusal tests, Swift helper, run on the rig, latency). Use after any change before calling it done, and to grade a milestone against its acceptance list in docs/PLAN.md.
---

# Verify a mac-mobile-lab change

Run the tiers in order and report each as **passed**, **failed** or **skipped** (with the
reason). Never imply a skipped tier passed.

1. **Static:** `make check` (tsc in every workspace).
2. **Unit:** `make test` (`bun test`). A change to `packages/security`,
   `packages/protocol`, the proxy or `mmld` routes must keep the **refusal tests**
   green: an unpaired peer, a wrong Origin or Host, an oversized frame and an
   out-of-scope action are all rejected. A new control adds its own refusal test.
   Keep the suite lean: a change adds at most one test per new behaviour or refusal,
   extending an existing test where one fits. No case matrices or helper-by-helper tests.
3. **Swift helper:** `make helper`, only when `native/` changed.
4. **Run it (manual handoff):** anything touching a device, the link or the stream runs
   on the rig. Deploy, start it, then stop and tell the user exactly what to open on the
   Mac and what they should see. Never drive the rig's devices blind.
   Two Macs on one rig is the same kind of handoff: `mml rig deploy --lan`, then say what to
   see. Each Mac opens a different device and both stay live; both opening the same device
   shows VIEW ONLY on the network Mac; `mml pin` on a third Mac is refused; the audit log
   names who booted what (`by`). Never claim it works without the second Mac.
   To screenshot or click through the viewer without the rig (a fake API behind
   `apps/cli/src/viewer-assets.ts`), use Playwright's `chrome-headless-shell`: the installed
   Chrome, headless, quits on its own after about 40 s.
5. **Latency:** for any change on the stream path, the user measures glass-to-glass
   before and after (stopwatch overlay + slow-motion phone video). Report both numbers;
   never estimate them.

For a milestone, grade against exactly the numbered acceptance list in `docs/PLAN.md`,
then hand the diff to the `change-evaluator` agent (and `design-reviewer` for viewer UI).
