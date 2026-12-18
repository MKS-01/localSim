import {
  assertReachable,
  DEFAULT_SYSTEM_IMAGE,
  doctor,
  rigSteps,
  sshShell,
} from "@localsim/provision";
import { interactive } from "../theme.ts";
import { showProvision } from "../ui/provision-panel.tsx";
import { exitCode, formatReport } from "./report.ts";

const verdict = (code: number) =>
  code === 0 ? "Rig ready." : "Not ready yet: lsim rig setup fixes the ✗ items.";

/** lsim doctor: check the rig, change nothing. */
export async function doctorCommand(rig: string): Promise<number> {
  const sh = sshShell(rig);
  await assertReachable(sh);
  const steps = rigSteps({ host: rig, systemImage: DEFAULT_SYSTEM_IMAGE });
  if (interactive()) {
    const reports = await showProvision(
      { command: "doctor", rig, note: "changes nothing", steps },
      (onProgress) => doctor(sh, steps, onProgress),
      (r) => ({ ok: exitCode(r) === 0, text: verdict(exitCode(r)) }),
    );
    return exitCode(reports);
  }
  console.log(`Checking ${rig} (changes nothing)\n`);
  const reports = await doctor(sh, steps);
  for (const r of reports) console.log(formatReport(r));
  const code = exitCode(reports);
  console.log(`\n${verdict(code)}`);
  return code;
}
