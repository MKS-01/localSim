import { DEFAULT_SYSTEM_IMAGE, doctor, rigSteps, sshShell } from "@localsim/provision";
import { exitCode, formatReport } from "./report.ts";

/** lsim doctor: check the rig, change nothing. */
export async function doctorCommand(rig: string): Promise<number> {
  console.log(`Checking ${rig} (changes nothing)\n`);
  const reports = await doctor(
    sshShell(rig),
    rigSteps({ host: rig, systemImage: DEFAULT_SYSTEM_IMAGE }),
  );
  for (const r of reports) console.log(formatReport(r));
  const code = exitCode(reports);
  console.log(code === 0 ? "\nRig ready." : "\nNot ready yet: lsim rig setup fixes the ✗ items.");
  return code;
}
