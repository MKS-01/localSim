import { appendFileSync, chmodSync, existsSync, writeFileSync } from "node:fs";

/** One privileged action. Targets are package names or URLs: never users, hosts or paths. */
export interface AuditEntry {
  action: string;
  target: string;
  ok: boolean;
}

export type Audit = (e: AuditEntry) => void;

/** Append-only JSON lines, readable by _lsim alone. */
export function fileAudit(path: string): Audit {
  if (!existsSync(path)) writeFileSync(path, "", { mode: 0o600 });
  chmodSync(path, 0o600);
  return (e) => appendFileSync(path, `${JSON.stringify({ t: new Date().toISOString(), ...e })}\n`);
}
