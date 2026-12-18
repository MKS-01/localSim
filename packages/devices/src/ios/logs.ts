import { LIMITS, type LogLine } from "@localsim/protocol";

const LEVELS: Record<string, LogLine["level"]> = {
  Debug: "D",
  Info: "I",
  Default: "I",
  Error: "E",
  Fault: "F",
};

/**
 * iOS logs hundreds of lines a second, and its frameworks log inside every app too, which
 * would bury the app being tested: installed apps only, with Apple's own lines only when
 * they are errors.
 */
export const LOG_PREDICATE =
  'processImagePath CONTAINS "/Containers/Bundle/Application/" AND ' +
  '(NOT subsystem BEGINSWITH "com.apple." OR messageType == error OR messageType == fault)';

/** One `log stream --style ndjson` line; null for its header and anything malformed. */
export function parseSimLog(raw: string): LogLine | null {
  if (!raw.startsWith("{")) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw);
  } catch {
    return null;
  }
  // "2026-12-18 23:37:46.717810+0530" is not quite ISO 8601.
  const t = Date.parse(
    String(j.timestamp ?? "")
      .replace(" ", "T")
      .replace(/(\.\d{3})\d*/, "$1")
      .replace(/([+-]\d\d)(\d\d)$/, "$1:$2"),
  );
  const level = LEVELS[String(j.messageType)];
  if (!level || !Number.isFinite(t) || typeof j.eventMessage !== "string") return null;
  const process = String(j.processImagePath ?? "")
    .split("/")
    .pop();
  return {
    t,
    level,
    tag: (String(j.category || "") || process || "app").slice(0, LIMITS.logTagChars),
    pid: Math.max(0, Math.trunc(Number(j.processID) || 0)),
    msg: j.eventMessage.slice(0, LIMITS.logMessageChars),
  };
}

/** The simulator's app logs from now on, until `stop`. */
export function simLogs(cmd: string[], env: Record<string, string | undefined>) {
  const proc = Bun.spawn(cmd, { env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  async function* lines(): AsyncGenerator<LogLine> {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of proc.stdout) {
      const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = parts.pop() ?? "";
      for (const p of parts) {
        const line = parseSimLog(p);
        if (line) yield line;
      }
    }
  }
  return { lines: lines(), stop: () => proc.kill() };
}
