import {
  appendFileSync,
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readSync,
  writeFileSync,
} from "node:fs";
import { AuditRecord } from "@localsim/protocol";

/** One privileged action. Targets are package names, URLs or AVD names: never users, hosts or paths. */
export interface AuditEntry {
  action: string;
  target: string;
  ok: boolean;
  /** The pinned primary that asked, by callsign, when it said. */
  by?: string;
}

export type Audit = (e: AuditEntry) => void;

/** Append-only JSON lines, readable by _lsim alone. */
export function fileAudit(path: string): Audit {
  if (!existsSync(path)) writeFileSync(path, "", { mode: 0o600 });
  chmodSync(path, 0o600);
  return (e) => appendFileSync(path, `${JSON.stringify({ t: new Date().toISOString(), ...e })}\n`);
}

/** The last n entries, newest first; lines that fail the schema are skipped. */
export function recentAudit(path: string, n: number): AuditRecord[] {
  if (!existsSync(path)) return [];
  // Only the tail: the log only grows, and this runs on every Rigs poll.
  const fd = openSync(path, "r");
  const size = fstatSync(fd).size;
  const want = Math.min(size, 64 * 1024);
  const buf = Buffer.alloc(want);
  readSync(fd, buf, 0, want, size - want);
  closeSync(fd);
  const lines = buf.toString("utf8").trim().split("\n");
  if (want < size) lines.shift(); // the first line may be cut in half
  const out: AuditRecord[] = [];
  for (const line of lines.reverse()) {
    try {
      const e = JSON.parse(line);
      // Long URLs are cut for display rather than dropped.
      if (typeof e?.target === "string") e.target = e.target.slice(0, 200);
      const r = AuditRecord.safeParse(e);
      if (r.success) out.push(r.data);
    } catch {}
    if (out.length >= n) break;
  }
  return out;
}
