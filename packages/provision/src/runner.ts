import { type RigShell, RigUnreachable } from "./shell.ts";
import type { CheckResult, Step } from "./step.ts";

export type Outcome =
  | { status: "ok"; detail: string }
  | { status: "fixed"; detail: string }
  | { status: "failed"; detail: string; error: string }
  | { status: "manual"; detail: string; instructions: string[] }
  | { status: "skipped"; detail: string };

export interface StepReport {
  step: Step;
  outcome: Outcome;
}

async function safeCheck(step: Step, sh: RigShell): Promise<CheckResult> {
  try {
    return await step.check(sh);
  } catch (e) {
    // An unreachable rig is not a failed check: every step would read "missing" and mislead.
    if (e instanceof RigUnreachable) throw e;
    return { ok: false, detail: `check errored: ${(e as Error).message}` };
  }
}

/** Checks only; changes nothing. Every step is checked, even after a failure. */
export async function doctor(
  sh: RigShell,
  steps: readonly Step[],
  onProgress?: (report: StepReport) => void,
): Promise<StepReport[]> {
  const reports: StepReport[] = [];
  for (const step of steps) {
    const c = await safeCheck(step, sh);
    const outcome: Outcome = c.ok
      ? { status: "ok", detail: c.detail }
      : step.fix.kind === "manual"
        ? { status: "manual", detail: c.detail, instructions: step.fix.instructions }
        : {
            status: "failed",
            detail: c.detail,
            error: `fix: lsim rig setup (${step.fix.describe})`,
          };
    const report = { step, outcome };
    reports.push(report);
    onProgress?.(report);
  }
  return reports;
}

/**
 * Brings the rig up to date. Steps are ordered so later ones depend on earlier ones:
 * passing steps are left alone, automated fixes are applied and re-checked, and the
 * run stops at the first step that needs a person or fails, marking the rest skipped.
 */
export async function setup(
  sh: RigShell,
  steps: readonly Step[],
  onProgress?: (report: StepReport) => void,
): Promise<StepReport[]> {
  const reports: StepReport[] = [];
  let blocked: string | null = null;
  for (const step of steps) {
    let outcome: Outcome;
    if (blocked) {
      outcome = { status: "skipped", detail: `waits for: ${blocked}` };
    } else {
      outcome = await runOne(sh, step);
      if (outcome.status === "manual" || outcome.status === "failed") blocked = step.title;
    }
    const report = { step, outcome };
    reports.push(report);
    onProgress?.(report);
  }
  return reports;
}

async function runOne(sh: RigShell, step: Step): Promise<Outcome> {
  const before = await safeCheck(step, sh);
  if (before.ok) return { status: "ok", detail: before.detail };
  if (step.fix.kind === "manual") {
    try {
      await step.fix.prepare?.(sh);
    } catch (e) {
      return { status: "failed", detail: before.detail, error: (e as Error).message };
    }
    return { status: "manual", detail: before.detail, instructions: step.fix.instructions };
  }
  try {
    await step.fix.apply(sh);
  } catch (e) {
    return { status: "failed", detail: before.detail, error: (e as Error).message };
  }
  const after = await safeCheck(step, sh);
  return after.ok
    ? { status: "fixed", detail: after.detail }
    : { status: "failed", detail: after.detail, error: "applied, but the check still fails" };
}
