import {
  assertReachable,
  DEFAULT_SYSTEM_IMAGE,
  rigSteps,
  setup,
  sshShell,
} from "@localsim/provision";
import { interactive } from "../theme.ts";
import { showProvision } from "../ui/provision-panel.tsx";
import { exitCode, formatReport } from "./report.ts";

const verdict = (code: number) =>
  code === 0 ? "Rig ready." : "Stopped at the step above. Do it, then run lsim rig setup again.";

/** lsim rig setup: apply what can be automated; print exact commands for the rest. */
export async function rigSetupCommand(rig: string): Promise<number> {
  const sh = sshShell(rig);
  await assertReachable(sh);
  const steps = rigSteps({ host: rig, systemImage: DEFAULT_SYSTEM_IMAGE });
  if (interactive()) {
    const reports = await showProvision(
      { command: "rig setup", rig, note: "done steps are left alone", steps },
      (onProgress) => setup(sh, steps, onProgress),
      (r) => ({ ok: exitCode(r) === 0, text: verdict(exitCode(r)) }),
    );
    return exitCode(reports);
  }
  console.log(`Setting up ${rig}. Steps already done are left alone.\n`);
  const reports = await setup(sh, steps, (r) => console.log(formatReport(r)));
  const code = exitCode(reports);
  console.log(`\n${verdict(code)}`);
  return code;
}
