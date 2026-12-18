import type { HostMemory, MemoryPressure } from "@localsim/protocol";
import type { CSSProperties } from "react";
import { StatusIcon, type StatusKind } from "./art.tsx";
import s from "./memory.module.css";

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);
const used = (m: HostMemory) => m.appBytes + m.wiredBytes + m.compressedBytes;

/** Glyph and word with every colour: pressure is never told by colour alone. */
const PRESSURE: Record<MemoryPressure, { kind: StatusKind; word: string }> = {
  normal: { kind: "ok", word: "normal" },
  warn: { kind: "warn", word: "high" },
  critical: { kind: "bad", word: "critical" },
};

const PARTS = [
  ["App", "appBytes", s.app],
  ["Wired", "wiredBytes", s.wired],
  ["Compressed", "compressedBytes", s.compressed],
  ["Cached", "cachedBytes", s.cached],
] as const;

const pct = (part: number, total: number): CSSProperties => ({
  width: `${total ? Math.min(100, (part / total) * 100) : 0}%`,
});

export function PressureBadge({ pressure }: { pressure: MemoryPressure }) {
  const p = PRESSURE[pressure];
  return (
    <span className={s.badge} data-pressure={pressure}>
      <StatusIcon kind={p.kind} /> pressure {p.word}
    </span>
  );
}

/** One Mac's memory: used of total, pressure, and Activity Monitor's four parts as one bar. */
export function MemoryCard({
  title,
  subtitle,
  memory,
  cpu,
  footnote,
}: {
  title: string;
  subtitle: string;
  memory: HostMemory | null;
  cpu: number | null;
  footnote?: string | undefined;
}) {
  if (!memory) {
    return (
      <section className={s.card} aria-label={`${title} memory`}>
        <div className={s.head}>
          <h3 className={s.title}>{title}</h3>
          <span className={s.dim}>{subtitle}</span>
        </div>
        <p className={s.dim}>Memory isn't available from this Mac yet.</p>
      </section>
    );
  }
  const total = memory.totalBytes;
  return (
    <section className={s.card} data-pressure={memory.pressure} aria-label={`${title} memory`}>
      <div className={s.head}>
        <h3 className={s.title}>{title}</h3>
        <span className={s.dim}>{subtitle}</span>
      </div>
      <div className={s.usedRow}>
        <span className={s.big}>{gb(used(memory))}</span>
        <span className={s.text2}>of {gb(total)} GB used</span>
        <span className={s.grow} />
        <PressureBadge pressure={memory.pressure} />
      </div>
      <div
        className={s.bar}
        role="img"
        aria-label={`${gb(used(memory))} of ${gb(total)} GB used, pressure ${PRESSURE[memory.pressure].word}`}
      >
        {PARTS.map(([label, key, cls]) => (
          <div key={key} className={cls} style={pct(memory[key], total)} title={label} />
        ))}
      </div>
      <dl className={s.parts}>
        {PARTS.map(([label, key, cls]) => (
          <div key={key}>
            <dt>
              <span className={`${s.swatch} ${cls}`} aria-hidden="true" />
              {label}
            </dt>
            <dd>{gb(memory[key])} GB</dd>
          </div>
        ))}
      </dl>
      <div className={s.foot}>
        {cpu !== null && <span>CPU {Math.round(cpu * 100)}%</span>}
        <span>Swap {gb(memory.swapUsedBytes)} GB</span>
        {footnote && <span className={s.dim}>{footnote}</span>}
      </div>
    </section>
  );
}
