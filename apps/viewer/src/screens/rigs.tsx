import type { HostMemory, RigStatus } from "@localsim/protocol";
import { useCallback, useState } from "react";
import { getHost, getRig, usePoll } from "../api.ts";
import { useViewer } from "../store.ts";
import m from "./memory.module.css";
import { EmulatorMemory, MemoryCard } from "./memory.tsx";
import { RigOffline } from "./offline.tsx";
import s from "./screens.module.css";
import { SetupGuide } from "./setup.tsx";

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)}`;
const short = (key: string) => `${key.slice(0, 5)}…${key.slice(-5)}`;

function uptime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

function time(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toTimeString().slice(0, 5);
}

function Meter({ label, value, fraction }: { label: string; value: string; fraction: number }) {
  return (
    <div className={s.meter}>
      <span className={s.meterRow}>
        <span className={s.dim}>{label}</span>
        <span>{value}</span>
      </span>
      <div className={s.meterTrack} aria-hidden="true">
        <div className={s.meterFill} style={{ width: `${Math.round(fraction * 100)}%` }} />
      </div>
    </div>
  );
}

function emulatorNote(rig: RigStatus): string | undefined {
  const running = (rig.emulators ?? []).filter((e) => e.running);
  if (running.length === 0) return "no emulators running";
  const bytes = running.reduce((n, e) => n + (e.usedBytes ?? 0), 0);
  return `emulators ${gb(bytes)} GB of it`;
}

export function RigsScreen({ visible }: { visible: boolean }) {
  const [rig, setRig] = useState<RigStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [lastSeen, setLastSeen] = useState<number | null>(null);
  const name = useViewer((st) => st.rig) ?? "the rig";
  const reason = useViewer((st) => st.stats?.reason ?? null);
  const rtt = useViewer((st) => st.stats?.rttMs ?? null);
  const poll = useCallback(
    () =>
      getRig()
        .then((r) => {
          setRig(r);
          setFailed(false);
          setLastSeen(Date.now());
        })
        .catch(() => setFailed(true)),
    [],
  );
  usePoll(poll, 5000, visible);
  const [host, setHost] = useState<{ cpu: number; memory: HostMemory | null } | null>(null);
  const pollHost = useCallback(() => getHost().then(setHost), []);
  usePoll(pollHost, 5000, visible);

  if (failed) {
    return (
      <main className={s.page}>
        <div className={s.split}>
          <RigOffline rig={rig?.rig ?? name} reason={reason} lastSeen={lastSeen} retry={poll} />
          <SetupGuide
            rig={rig?.rig ?? name}
            seen={{ linked: false, hasDevices: false, hasRunning: false }}
          />
        </div>
      </main>
    );
  }
  if (!rig) {
    return (
      <main className={s.page}>
        <p className={s.dim}>… Asking {name} for its status</p>
      </main>
    );
  }
  return (
    <main className={s.page}>
      <section className={s.panelBox}>
        <div className={s.titleRow}>
          <h1 className={s.rigName}>{rig.rig}</h1>
          <span className={failed ? s.bad : s.ok}>
            <span aria-hidden="true">{failed ? "✕" : "✓"}</span>{" "}
            {failed
              ? "not reachable"
              : `linked${rtt !== null ? ` · rtt ${rtt.toFixed(1)} ms` : ""}`}
          </span>
        </div>
        <dl className={s.facts}>
          <div>
            <dt>Key</dt>
            <dd title={rig.key}>SHA-256 {short(rig.key)}</dd>
          </div>
          <div>
            <dt>lsimd</dt>
            <dd>
              {rig.version} · up {uptime(rig.uptimeS)}
            </dd>
          </div>
          <div>
            <dt>Video source</dt>
            <dd>{rig.source}</dd>
          </div>
        </dl>
        {!rig.memory && (
          // An lsimd from before the memory breakdown: show what it reports.
          <div className={s.facts}>
            <Meter label="CPU" value={`${Math.round(rig.cpu * 100)}%`} fraction={rig.cpu} />
            <Meter
              label="Memory"
              value={`${gb(rig.memUsedBytes)} / ${gb(rig.memTotalBytes)} GB`}
              fraction={rig.memTotalBytes ? rig.memUsedBytes / rig.memTotalBytes : 0}
            />
          </div>
        )}
      </section>

      {rig.memory && (
        <section className={s.section} aria-labelledby="mem-h">
          <h2 id="mem-h" className={s.label}>
            MEMORY · THIS MAC AND THE RIG
          </h2>
          <div className={m.row}>
            <MemoryCard
              title="This Mac"
              subtitle="primary · runs lsim and this page"
              memory={host?.memory ?? null}
              cpu={host?.cpu ?? null}
            />
            <MemoryCard
              title={rig.rig}
              subtitle={`rig · up ${uptime(rig.uptimeS)}`}
              memory={rig.memory}
              cpu={rig.cpu}
              footnote={emulatorNote(rig)}
            />
          </div>
          <p className={s.dim}>
            Used = App + Wired + Compressed, as Activity Monitor counts it. Cached files are freed
            on demand. The colour follows macOS memory pressure: teal normal, yellow high, red
            critical. Read every 5 s.
          </p>
        </section>
      )}

      {rig.emulators && (
        <EmulatorMemory rig={rig.rig} emulators={rig.emulators} memory={rig.memory ?? null} />
      )}

      <section className={s.section} aria-labelledby="peers-h">
        <h2 id="peers-h" className={s.label}>
          PAIRED MACHINES
        </h2>
        <div className={s.tableBox}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Machine</th>
                <th>Key</th>
              </tr>
            </thead>
            <tbody>
              {rig.peers.map((p) => (
                <tr key={p.key}>
                  <td>{p.name}</td>
                  <td title={p.key}>SHA-256 {short(p.key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={s.dim}>
          Pairing by six-digit comparison arrives in M1; today <code>lsim pin</code> pins the two
          Macs.
        </p>
      </section>

      <section className={s.section} aria-labelledby="audit-h">
        <h2 id="audit-h" className={s.label}>
          RECENT ACTIVITY · AUDIT LOG
        </h2>
        {rig.activity.length === 0 ? (
          <p className={s.dim}>Nothing yet: boots, installs and app actions appear here.</p>
        ) : (
          <div className={s.tableBox}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rig.activity.map((a, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: entries have no id of their own
                  <tr key={i}>
                    <td className={s.dim}>{time(a.t)}</td>
                    <td>{a.action}</td>
                    <td>{a.target}</td>
                    <td className={a.ok ? s.ok : s.bad}>{a.ok ? "✓ ok" : "✕ failed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={s.dim}>Read from the rig: callsigns and key fingerprints only.</p>
      </section>
    </main>
  );
}
