import { Box, renderToString, Text } from "ink";
import type { ReactNode } from "react";
import { theme } from "../theme.ts";

/** Pieces every lsim screen shares (variant B on the CLI canvas). */

export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export const width = () => Math.min(100, process.stdout.columns || 100);

export const secs = (ms: number) =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`;

/** The framed panel: `lsim <command>` on the left, context on the right. */
export function Frame(p: { command: string; right?: string; children?: ReactNode }) {
  return (
    <Box borderStyle="round" borderColor={theme.line} flexDirection="column" paddingX={1}>
      <Box justifyContent="space-between" gap={2}>
        <Text>
          <Text color={theme.accent} bold>
            lsim
          </Text>{" "}
          <Text bold>{p.command}</Text>
        </Text>
        {p.right && (
          <Text color={theme.dim} wrap="truncate-end">
            {p.right}
          </Text>
        )}
      </Box>
      {p.children}
    </Box>
  );
}

export type Tone = "success" | "warning" | "danger" | "info";
const TONE: Record<Tone, { glyph: string; color: string }> = {
  success: { glyph: "✓", color: theme.success },
  warning: { glyph: "!", color: theme.warning },
  danger: { glyph: "✕", color: theme.danger },
  info: { glyph: "›", color: theme.accent },
};

/** A titled card under the frame: what needs a person, what failed, what to keep. */
export function Card(p: { tone: Tone; title: string; lines?: readonly string[] }) {
  const t = TONE[p.tone];
  return (
    <Box borderStyle="round" borderColor={theme.line} flexDirection="column" paddingX={1}>
      <Text color={t.color}>
        {t.glyph} {p.title}
      </Text>
      {(p.lines ?? []).map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines are static text
        <Text key={i} color={p.tone === "danger" ? theme.text2 : theme.text}>
          {l}
        </Text>
      ))}
    </Box>
  );
}

/** Prints a finished screen once, with no live region: help text and errors. */
export function printOnce(node: ReactNode, to: "out" | "err" = "out") {
  const s = renderToString(
    <Box flexDirection="column" width={width()}>
      {node}
    </Box>,
    { columns: width() },
  );
  (to === "out" ? process.stdout : process.stderr).write(`${s}\n`);
}
