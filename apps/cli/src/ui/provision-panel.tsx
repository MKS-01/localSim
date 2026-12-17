import type { Step, StepReport } from "@localsim/provision";
import { Box, render, Text, useAnimation, useApp } from "ink";
import { useEffect, useRef, useState } from "react";
import { theme } from "../theme.ts";
import { Card, Frame, SPINNER, secs, width } from "./kit.tsx";

type Status = StepReport["outcome"]["status"];

const LOOK: Record<Status, { glyph: string; word: string; color: string }> = {
  ok: { glyph: "✓", word: "present", color: theme.success },
  fixed: { glyph: "✓", word: "fixed now", color: theme.success },
  failed: { glyph: "✕", word: "failed", color: theme.danger },
  manual: { glyph: "!", word: "manual", color: theme.warning },
  skipped: { glyph: "·", word: "skipped", color: theme.dim },
};
const BAR = 48;

export interface PanelProps {
  command: string;
  rig: string;
  note: string;
  steps: readonly Step[];
  reports: readonly StepReport[];
  /** Milliseconds each reported step took, same order as reports. */
  times: readonly number[];
  elapsedMs: number;
  frame: number;
  /** Set once the run is over; replaces the spinner row. */
  verdict?: { ok: boolean; text: string };
}

/** Variant B on the CLI canvas: a framed step list, a per-step bar, cards for what needs a person. */
export function ProvisionPanel(p: PanelProps) {
  const running = p.verdict ? -1 : p.reports.length;
  const cards = p.reports.filter(
    (r) => r.outcome.status === "manual" || r.outcome.status === "failed",
  );
  return (
    <Box flexDirection="column" width={width()} gap={1}>
      <Frame command={p.command} right={`${p.rig} · ${p.note}`}>
        <Box gap={2}>
          <Bar steps={p.steps} reports={p.reports} running={running} />
          <Text color={theme.text2}>
            {p.reports.length}/{p.steps.length} · {secs(p.elapsedMs)}
          </Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {p.steps.map((step, i) => {
            const report = p.reports[i];
            if (report) return <Row key={step.id} report={report} ms={p.times[i] ?? 0} />;
            const isRunning = i === running;
            return (
              <Box key={step.id} gap={1}>
                <Text color={isRunning ? theme.accent : theme.dim}>
                  {isRunning ? SPINNER[p.frame % SPINNER.length] : "·"}
                </Text>
                <Box width={44} flexShrink={0}>
                  <Text color={isRunning ? theme.text : theme.dim} wrap="truncate-end">
                    {step.title}
                  </Text>
                </Box>
                <Text color={isRunning ? theme.accent : theme.dim}>
                  {isRunning ? "checking…" : "waiting"}
                </Text>
              </Box>
            );
          })}
        </Box>
      </Frame>
      {cards.length > 0 && (
        <Box flexDirection="column">
          {cards.map((r) => (
            <StepCard key={r.step.id} report={r} />
          ))}
        </Box>
      )}
      {p.verdict && (
        <Text color={p.verdict.ok ? theme.success : theme.text2}>
          {p.verdict.ok ? "✓ " : ""}
          {p.verdict.text}
        </Text>
      )}
    </Box>
  );
}

function Bar({
  steps,
  reports,
  running,
}: {
  steps: readonly Step[];
  reports: readonly StepReport[];
  running: number;
}) {
  const cell = Math.max(1, Math.floor(BAR / Math.max(steps.length, 1)));
  return (
    <Text>
      {steps.map((step, i) => {
        const r = reports[i];
        const color = r ? LOOK[r.outcome.status].color : i === running ? theme.accent : theme.line;
        return (
          <Text key={step.id} color={color}>
            {"━".repeat(cell)}
          </Text>
        );
      })}
    </Text>
  );
}

function Row({ report, ms }: { report: StepReport; ms: number }) {
  const look = LOOK[report.outcome.status];
  const quiet = report.outcome.status === "skipped";
  return (
    <Box gap={1}>
      <Box flexShrink={0}>
        <Text color={look.color}>{look.glyph}</Text>
      </Box>
      <Box width={44} flexShrink={0}>
        <Text color={quiet ? theme.dim : theme.text} wrap="truncate-end">
          {report.step.title}
        </Text>
      </Box>
      <Box width={10} flexShrink={0}>
        <Text color={look.color}>{look.word}</Text>
      </Box>
      <Box flexGrow={1} flexShrink={1} minWidth={0}>
        <Text color={theme.dim} wrap="truncate-end">
          {report.outcome.detail}
        </Text>
      </Box>
      <Box flexShrink={0}>
        <Text color={theme.dim}>{quiet ? "" : secs(ms)}</Text>
      </Box>
    </Box>
  );
}

function StepCard({ report }: { report: StepReport }) {
  const { outcome, step } = report;
  if (outcome.status === "manual") {
    return (
      <Card
        tone="warning"
        title={`${step.title} · run once on the rig`}
        lines={outcome.instructions}
      />
    );
  }
  const lines = outcome.status === "failed" ? outcome.error.split("\n") : [];
  return <Card tone="danger" title={step.title} lines={lines} />;
}

type Run = (onProgress: (r: StepReport) => void) => Promise<StepReport[]>;

type Head = Pick<PanelProps, "command" | "rig" | "note" | "steps">;
type Verdict = (reports: StepReport[]) => { ok: boolean; text: string };

function Live(props: {
  head: Head;
  run: Run;
  verdict: Verdict;
  done: (reports: StepReport[]) => void;
}) {
  const { exit } = useApp();
  const [reports, setReports] = useState<StepReport[]>([]);
  const [times, setTimes] = useState<number[]>([]);
  const [verdict, setVerdict] = useState<PanelProps["verdict"]>();
  const { frame, time } = useAnimation({ interval: 80, isActive: !verdict });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let last = performance.now();
    props
      .run((r) => {
        // Taken now: the state updater runs later, after last has moved on.
        const now = performance.now();
        const took = now - last;
        last = now;
        setReports((p) => [...p, r]);
        setTimes((p) => [...p, took]);
      })
      .then((all) => {
        props.done(all);
        setVerdict(props.verdict(all));
      }, exit);
  }, [props, exit]);

  // Exit after the verdict frame has painted, so the last screen stays in the scrollback.
  useEffect(() => {
    if (verdict) exit();
  }, [verdict, exit]);

  return (
    <ProvisionPanel
      {...props.head}
      reports={reports}
      times={times}
      elapsedMs={time}
      frame={frame}
      {...(verdict ? { verdict } : {})}
    />
  );
}

/** Runs a provision job under the live panel and resolves with its reports. */
export async function showProvision(head: Head, run: Run, verdict: Verdict): Promise<StepReport[]> {
  let result: StepReport[] = [];
  const app = render(<Live head={head} run={run} verdict={verdict} done={(r) => (result = r)} />);
  await app.waitUntilExit();
  return result;
}
