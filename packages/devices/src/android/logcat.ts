import type { LogLine } from "@localsim/protocol";
import { LIMITS } from "@localsim/protocol";

// `adb logcat -v epoch`:  "  1734412345.123  1234  1256 I Tag     : message"
const LINE = /^\s*(\d+)\.(\d{3})\s+(\d+)\s+\d+\s+([VDIWEF])\s+(.*?)\s*: (.*)$/;

/** Parses one `logcat -v epoch` line; null for headers ("--------- beginning of main"). */
export function parseLogcat(raw: string): LogLine | null {
  const m = LINE.exec(raw);
  if (!m) return null;
  const [, sec, millis, pid, level, tag, msg] = m;
  return {
    t: Number(sec) * 1000 + Number(millis),
    level: level as LogLine["level"],
    tag: (tag ?? "").slice(0, LIMITS.logTagChars),
    pid: Number(pid),
    msg: (msg ?? "").slice(0, LIMITS.logMessageChars),
  };
}

/**
 * Streams the device's log from now on. Runs the SDK's adb, which talks to its own
 * server on loopback; nothing here listens on a network interface.
 */
export async function* logcatLines(adb: string, serial: string): AsyncGenerator<LogLine> {
  const proc = Bun.spawn([adb, "-s", serial, "logcat", "-v", "epoch", "-T", "1"], {
    stdout: "pipe",
    stderr: "ignore",
    stdin: "ignore",
  });
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for await (const chunk of proc.stdout) {
      const text = rest + decoder.decode(chunk, { stream: true });
      const lines = text.split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) {
        const parsed = parseLogcat(l);
        if (parsed) yield parsed;
      }
    }
  } finally {
    proc.kill();
  }
}
