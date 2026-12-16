import { DEFAULT_SYSTEM_IMAGE, rigSteps, setup, sshShell } from "@localsim/provision";
import { exitCode, formatReport } from "./report.ts";

/** lsim rig setup: apply what can be automated; print exact commands for the rest. */
export async function rigSetupCommand(rig: string): Promise<number> {
  console.log(`Setting up ${rig}. Steps already done are left alone.\n`);
  const reports = await setup(
    sshShell(rig),
    rigSteps({ host: rig, systemImage: DEFAULT_SYSTEM_IMAGE }),
    (r) => console.log(formatReport(r)),
  );
  const code = exitCode(reports);
  console.log(
    code === 0
      ? "\nRig ready."
      : "\nStopped at the step above. Do it, then run lsim rig setup again.",
  );
  return code;
}
