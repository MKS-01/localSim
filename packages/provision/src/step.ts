import type { RigShell } from "./shell.ts";

export interface CheckResult {
  ok: boolean;
  detail: string;
}

/** Automated: lsim runs it over SSH without a password. */
export interface AutoFix {
  kind: "auto";
  describe: string;
  apply(sh: RigShell): Promise<void>;
}

/** Manual: needs a person (sudo password, a licence, a privacy switch). Never run by lsim. */
export interface ManualFix {
  kind: "manual";
  instructions: string[];
  /** Password-free groundwork setup may do first, e.g. upload a script for the user to run. */
  prepare?(sh: RigShell): Promise<void>;
}

export interface Step {
  id: string;
  title: string;
  check(sh: RigShell): Promise<CheckResult>;
  fix: AutoFix | ManualFix;
}

/** Runs a command and fails loudly with the tail of its output, for apply() bodies. */
export async function must(sh: RigShell, command: string): Promise<string> {
  const r = await sh.run(command);
  if (r.code !== 0) {
    const tail = `${r.stdout}\n${r.stderr}`.trim().split("\n").slice(-8).join("\n");
    throw new Error(`command failed (exit ${r.code}): ${command}\n${tail}`);
  }
  return r.stdout;
}

/** True when the command exits 0. */
export async function succeeds(sh: RigShell, command: string): Promise<boolean> {
  return (await sh.run(command)).code === 0;
}
