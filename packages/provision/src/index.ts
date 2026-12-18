export {
  ANDROID_SDK,
  DEFAULT_SYSTEM_IMAGE,
  imageDir,
  JAVA_HOME,
  LSIM_HOME,
  LSIM_USER,
  type RigConfig,
  rigSteps,
  SCRCPY_JAR,
  systemScript,
} from "./rig-steps.ts";
export { doctor, type Outcome, type StepReport, setup } from "./runner.ts";
export {
  assertReachable,
  type RigShell,
  RigUnreachable,
  type ShellResult,
  sshShell,
} from "./shell.ts";
export type { AutoFix, CheckResult, ManualFix, Step } from "./step.ts";
