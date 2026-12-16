import { useEffect, useRef } from "react";
import styles from "./app.module.css";
import { useViewer } from "./store.ts";
import type { StartMessage, StatsMessage, StreamStatus } from "./stream/messages.ts";

const STATUS: Record<StreamStatus, { glyph: string; label: string; tone: string }> = {
  connecting: { glyph: "…", label: "connecting", tone: styles.dim ?? "" },
  waiting: { glyph: "…", label: "waiting for video", tone: styles.dim ?? "" },
  streaming: { glyph: "✓", label: "streaming", tone: styles.ok ?? "" },
  lost: { glyph: "✕", label: "connection lost, retrying", tone: styles.bad ?? "" },
  unsupported: { glyph: "✕", label: "browser unsupported", tone: styles.bad ?? "" },
};

// The canvas moves to the worker exactly once per page, whatever React re-runs.
let started = false;

function Stage() {
  const ref = useRef<HTMLCanvasElement>(null);
  const setStats = useViewer((s) => s.setStats);

  useEffect(() => {
    const el = ref.current;
    if (!el || started) return;
    started = true;
    const worker = new Worker("/worker.js", { type: "module" });
    worker.onmessage = (e: MessageEvent<StatsMessage>) => setStats(e.data);
    const offscreen = el.transferControlToOffscreen();
    const msg: StartMessage = {
      type: "start",
      canvas: offscreen,
      url: `ws://${location.host}/ws/stream`,
    };
    worker.postMessage(msg, [offscreen]);
  }, [setStats]);

  return (
    <main className={styles.stage}>
      <canvas ref={ref} className={styles.screen} width={360} height={800} />
    </main>
  );
}

function Header() {
  const rig = useViewer((s) => s.rig);
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const s = STATUS[status];
  return (
    <header className={styles.header}>
      <span className={styles.wordmark}>localSim</span>
      <span className={styles.rig}>{rig ?? "…"}</span>
      <span className={`${styles.status} ${s.tone}`}>
        <span aria-hidden="true">{s.glyph}</span> {s.label}
      </span>
    </header>
  );
}

const ms = (v: number | null) => (v === null ? "–" : `${v.toFixed(1)} ms`);

function Footer() {
  const st = useViewer((s) => s.stats);
  if (!st) return <footer className={styles.footer}>starting…</footer>;
  return (
    <footer className={styles.footer}>
      <span>{st.fps} fps</span>
      <span>decode {ms(st.decodeMs)}</span>
      <span>rtt {ms(st.rttMs)}</span>
      {st.width > 0 && (
        <span>
          {st.width}×{st.height}
        </span>
      )}
      {st.codec && <span>{st.codec}</span>}
      {st.dropped > 0 && <span>{st.dropped} skipped</span>}
      {st.error && <span className={styles.bad}>{st.error}</span>}
    </footer>
  );
}

export function App() {
  const setRig = useViewer((s) => s.setRig);
  useEffect(() => {
    fetch("/api/hello")
      .then((r) => r.json() as Promise<{ rig: string }>)
      .then((h) => setRig(h.rig))
      .catch(() => {});
  }, [setRig]);

  return (
    <div className={styles.shell}>
      <Header />
      <Stage />
      <Footer />
    </div>
  );
}
