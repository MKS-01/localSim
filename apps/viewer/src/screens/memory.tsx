import type { DeviceMemory, HostMemory, MemoryPressure } from "@localsim/protocol";
import type { CSSProperties } from "react";
import s from "./memory.module.css";

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);
const used = (m: HostMemory) => m.appBytes + m.wiredBytes + m.compressedBytes;

/** Glyph and word with every colour: pressure is never told by colour alone. */
const PRESSURE: Record<MemoryPressure, { glyph: string; word: string }> = {
  normal: { glyph: "✓", word: "normal" },
  warn: { glyph: "!", word: "high" },
  critical: { glyph: "✕", word: "critical" },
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
      <span aria-hidden="true">{p.glyph}</span> pressure {p.word}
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

/** Running emulators first, then the rest; each bar is its share of the rig's memory. */
export function EmulatorMemory({
  rig,
  emulators,
  memory,
}: {
  rig: string;
  emulators: readonly DeviceMemory[];
  memory: HostMemory | null;
}) {
  const total = memory?.totalBytes ?? 0;
  const running = emulators.filter((e) => e.running);
  const inUse = running.reduce((n, e) => n + (e.usedBytes ?? 0), 0);
  const rows = [...emulators].sort((a, b) => Number(b.running) - Number(a.running));
  // Cached files are given back on demand, so they count as room.
  const room = memory ? memory.totalBytes - used(memory) : null;
  const biggestOff = Math.max(
    0,
    ...emulators.filter((e) => !e.running).map((e) => e.configuredBytes ?? 0),
  );
  return (
    <section className={s.section} aria-labelledby="emu-mem-h">
      <div className={s.sectionHead}>
        <h2 id="emu-mem-h" className={s.label}>
          EMULATORS ON {rig.toUpperCase()}
        </h2>
        <span className={s.text2}>
          {running.length} running · {gb(inUse)} GB
          {total ? ` · ${Math.round((inUse / total) * 100)}% of the rig` : ""}
        </span>
      </div>
      {emulators.length === 0 ? (
        <p className={s.dim}>No devices on this rig yet: lsim rig setup creates them.</p>
      ) : (
        <div className={s.tableBox} data-pressure={memory?.pressure ?? "normal"}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Device</th>
                <th>State</th>
                <th>In memory now</th>
                <th>Configured RAM</th>
                <th>Share of the rig{total ? `'s ${gb(total)} GB` : ""}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.avd}>
                  <td>
                    {e.name} <span className={s.tagAndroid}>ANDROID</span>
                  </td>
                  <td className={e.running ? s.ok : s.dim}>{e.running ? "✓ running" : "○ off"}</td>
                  <td className={e.running ? "" : s.dim}>
                    {e.running && e.usedBytes !== null ? `${gb(e.usedBytes)} GB` : "—"}
                  </td>
                  <td className={e.running ? s.text2 : s.dim}>
                    {e.configuredBytes !== null ? `${gb(e.configuredBytes)} GB` : "—"}
                  </td>
                  <td className={s.shareCell}>
                    <div className={s.bar} aria-hidden="true">
                      {e.running && e.usedBytes !== null && (
                        <div className={s.app} style={pct(e.usedBytes, total)} />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {memory && room !== null && <Room memory={memory} room={room} biggestOff={biggestOff} />}
      <p className={s.dim}>
        "In memory now" is the emulator process's resident memory; it can pass the configured RAM by
        the emulator's own overhead.
      </p>
    </section>
  );
}

function Room({
  memory,
  room,
  biggestOff,
}: {
  memory: HostMemory;
  room: number;
  biggestOff: number;
}) {
  if (memory.pressure !== "normal") {
    return (
      <div className={s.room} data-pressure={memory.pressure}>
        <span aria-hidden="true">{PRESSURE[memory.pressure].glyph}</span>
        <span>
          Memory pressure is {PRESSURE[memory.pressure].word} on the rig: stop a device before
          booting another, or it will swap and the stream will stutter.
        </span>
      </div>
    );
  }
  const fits = biggestOff === 0 || room > biggestOff * 1.5;
  return (
    <div className={s.room} data-pressure={fits ? "normal" : "warn"}>
      <span aria-hidden="true">{fits ? "✓" : "!"}</span>
      <span>
        About {gb(room)} GB free, counting cached files.
        {biggestOff > 0 &&
          (fits
            ? " Enough to boot another device."
            : ` The largest device that's off wants ${gb(biggestOff)} GB plus overhead: it may push the rig into swap.`)}
      </span>
    </div>
  );
}
