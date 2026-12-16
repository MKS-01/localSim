import type { StepReport } from "@localsim/provision";

const MARK: Record<StepReport["outcome"]["status"], string> = {
  ok: "✓",
  fixed: "✓",
  failed: "✗",
  manual: "!",
  skipped: "·",
};

/** One line per step, plus what to do for anything not done. Plain text: safe to pipe. */
export function formatReport(report: StepReport): string {
  const { step, outcome } = report;
  const label = outcome.status === "fixed" ? `${outcome.detail} (fixed now)` : outcome.detail;
  const lines = [`${MARK[outcome.status]} ${step.title.padEnd(48)} ${label}`];
  if (outcome.status === "failed") lines.push(indent(outcome.error));
  if (outcome.status === "manual") lines.push(indent(outcome.instructions.join("\n")));
  return lines.join("\n");
}

const indent = (s: string) =>
  s
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n");

/** Exit code: 0 only when every step is done. */
export function exitCode(reports: StepReport[]): number {
  return reports.every((r) => r.outcome.status === "ok" || r.outcome.status === "fixed") ? 0 : 1;
}
