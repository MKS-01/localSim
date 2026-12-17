import { Box, render, Text, useAnimation, useApp } from "ink";
import { useEffect, useRef, useState } from "react";
import { interactive, theme } from "../theme.ts";
import { Card, Frame, SPINNER, secs, type Tone, width } from "./kit.tsx";

/** One step of a command: resolves with a short detail, throws to stop the run. */
export interface Task {
  title: string;
  run(): Promise<string>;
}

type Result = { ok: true; detail: string; ms: number } | { ok: false; error: string; ms: number };

/** What to show once every task is done: the card the user keeps. */
export interface Summary {
  tone: Tone;
  title: string;
  lines?: readonly string[];
}

export interface TaskHead {
  command: string;
  right: string;
}

export function TaskPanel(p: {
  head: TaskHead;
  tasks: readonly Task[];
  results: readonly Result[];
  frame: number;
  summary?: Summary | undefined;
}) {
  const failed = p.results.find((r): r is Extract<Result, { ok: false }> => !r.ok);
  const running = p.summary || failed ? -1 : p.results.length;
  return (
    <Box flexDirection="column" width={width()} gap={1}>
      <Frame command={p.head.command} right={p.head.right}>
        <Box flexDirection="column" marginTop={1}>
          {p.tasks.map((t, i) => {
            const r = p.results[i];
            const isRunning = i === running;
            const [glyph, color] = r
              ? r.ok
                ? ["✓", theme.success]
                : ["✕", theme.danger]
              : isRunning
                ? [SPINNER[p.frame % SPINNER.length], theme.accent]
                : ["·", theme.dim];
            const detail = r ? (r.ok ? r.detail : "failed") : isRunning ? "working…" : "";
            return (
              <Box key={t.title} gap={1}>
                <Box flexShrink={0}>
                  <Text color={color}>{glyph}</Text>
                </Box>
                <Box width={44} flexShrink={0}>
                  <Text color={r || isRunning ? theme.text : theme.dim} wrap="truncate-end">
                    {t.title}
                  </Text>
                </Box>
                <Box flexGrow={1} flexShrink={1} minWidth={0}>
                  <Text
                    color={r && !r.ok ? theme.danger : isRunning ? theme.accent : theme.dim}
                    wrap="truncate-end"
                  >
                    {detail}
                  </Text>
                </Box>
                <Box flexShrink={0}>
                  <Text color={theme.dim}>{r ? secs(r.ms) : ""}</Text>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Frame>
      {failed && (
        <Card
          tone="danger"
          title={p.tasks[p.results.indexOf(failed)]?.title ?? "failed"}
          lines={failed.error.split("\n")}
        />
      )}
      {p.summary && !failed && <Card {...p.summary} />}
    </Box>
  );
}

async function runAll(tasks: readonly Task[], onResult: (r: Result) => void): Promise<Result[]> {
  const out: Result[] = [];
  for (const t of tasks) {
    const start = performance.now();
    let r: Result;
    try {
      r = { ok: true, detail: await t.run(), ms: performance.now() - start };
    } catch (e) {
      r = { ok: false, error: (e as Error).message, ms: performance.now() - start };
    }
    out.push(r);
    onResult(r);
    if (!r.ok) break;
  }
  return out;
}

function Live(p: {
  head: TaskHead;
  tasks: readonly Task[];
  summary: () => Promise<Summary>;
  done: (ok: boolean) => void;
}) {
  const { exit } = useApp();
  const [results, setResults] = useState<Result[]>([]);
  const [summary, setSummary] = useState<Summary>();
  const [over, setOver] = useState(false);
  const { frame } = useAnimation({ interval: 80, isActive: !over });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    runAll(p.tasks, (r) => setResults((all) => [...all, r]))
      .then(async (all) => {
        const ok = all.length === p.tasks.length && all.every((r) => r.ok);
        if (ok) setSummary(await p.summary());
        p.done(ok);
        setOver(true);
      })
      .catch(exit);
  }, [p, exit]);

  useEffect(() => {
    if (over) exit();
  }, [over, exit]);

  return (
    <TaskPanel head={p.head} tasks={p.tasks} results={results} frame={frame} summary={summary} />
  );
}

/**
 * Runs tasks in order and stops at the first failure: a live panel in a terminal, one
 * plain line per task otherwise. Returns the exit code.
 */
export async function runTasks(
  head: TaskHead,
  tasks: readonly Task[],
  summary: () => Promise<Summary>,
): Promise<number> {
  if (interactive()) {
    let ok = false;
    const app = render(<Live head={head} tasks={tasks} summary={summary} done={(o) => (ok = o)} />);
    await app.waitUntilExit();
    return ok ? 0 : 1;
  }
  const results = await runAll(tasks, () => {});
  results.forEach((r, i) => {
    const title = (tasks[i]?.title ?? "").padEnd(48);
    const error = r.ok ? "" : r.error.replace(/^/gm, "    ");
    console.log(r.ok ? `✓ ${title} ${r.detail}` : `✗ ${title} failed\n${error}`);
  });
  const ok = results.length === tasks.length && results.every((r) => r.ok);
  if (ok) {
    const s = await summary();
    console.log(`\n${s.title}`);
    for (const l of s.lines ?? []) console.log(`  ${l}`);
  }
  return ok ? 0 : 1;
}
