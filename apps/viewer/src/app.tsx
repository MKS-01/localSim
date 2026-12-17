import type { LogLine } from "@localsim/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./app.module.css";
import {
  BackIcon,
  CameraIcon,
  HomeIcon,
  LinkIcon,
  RecentsIcon,
  RecordIcon,
  RotateIcon,
} from "./icons.tsx";
import { type Page, type PanelTab, useViewer } from "./store.ts";
import type {
  InputMessage,
  ShotRequest,
  StartMessage,
  StreamStatus,
  WorkerOut,
} from "./stream/messages.ts";

const STATUS: Record<StreamStatus, { glyph: string; label: string; tone: string }> = {
  connecting: { glyph: "…", label: "connecting", tone: styles.dim ?? "" },
  waiting: { glyph: "…", label: "waiting for video", tone: styles.dim ?? "" },
  streaming: { glyph: "✓", label: "streaming", tone: styles.ok ?? "" },
  lost: { glyph: "✕", label: "connection lost, retrying", tone: styles.bad ?? "" },
  unsupported: { glyph: "✕", label: "browser unsupported", tone: styles.bad ?? "" },
};

// The canvas moves to the worker exactly once per page, whatever React re-runs.
let worker: Worker | null = null;
let screenEl: HTMLCanvasElement | null = null;
let onShot: ((png: Blob | null) => void) | null = null;

const notify = (level: "info" | "error", text: string) =>
  useViewer.getState().setNotice(level, text);

function download(blob: Blob, ext: string) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lsim-pixel-8-${stamp}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The picture exactly as decoded (device pixels), not a capture of the page. */
function screenshot() {
  if (!worker) return;
  onShot = (png) => {
    if (png) {
      download(png, "png");
      notify("info", "Screenshot saved to Downloads.");
    } else notify("error", "Nothing on screen to capture yet.");
  };
  worker.postMessage({ type: "shot" } satisfies ShotRequest);
}

function send(message: InputMessage["message"]) {
  worker?.postMessage({ type: "input", message } satisfies InputMessage);
}

/** Pointer position as fractions of the drawn screen, clamped to it. */
function position(el: HTMLElement, e: React.PointerEvent) {
  const r = el.getBoundingClientRect();
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
}

// Browser keys the emulator understands by the same name; anything else is ignored.
const NAMED_KEYS = new Set([
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function Screen() {
  const ref = useRef<HTMLCanvasElement>(null);
  const setStats = useViewer((s) => s.setStats);
  const pressed = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || worker) return;
    worker = new Worker("/worker.js", { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === "stats") setStats(m);
      else if (m.type === "logs") useViewer.getState().addLogs(m.lines);
      else if (m.type === "notice") notify(m.level, m.text);
      else if (m.type === "shot") {
        onShot?.(m.png);
        onShot = null;
      }
    };
    screenEl = el;
    const offscreen = el.transferControlToOffscreen();
    const msg: StartMessage = {
      type: "start",
      canvas: offscreen,
      url: `ws://${location.host}/ws/stream`,
    };
    worker.postMessage(msg, [offscreen]);
  }, [setStats]);

  const touch = (e: React.PointerEvent<HTMLCanvasElement>, down: boolean) => {
    send({ type: "touch", id: 0, ...position(e.currentTarget, e), down });
  };

  // The canvas keeps the picture's exact shape, so a touch maps onto it without letterboxing.
  const w = useViewer((s) => s.stats?.width || 720);
  const h = useViewer((s) => s.stats?.height || 1600);

  return (
    <div className={styles.fit}>
      <div className={styles.frame}>
        <ScreenEmpty />
        <canvas
          ref={ref}
          className={styles.screen}
          style={{ "--ar": w / h } as React.CSSProperties}
          width={360}
          height={800}
          tabIndex={0}
          aria-label="Device screen: click to tap, drag to swipe, type when focused"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.focus();
            pressed.current = true;
            touch(e, true);
          }}
          onPointerMove={(e) => {
            if (pressed.current) touch(e, true);
          }}
          onPointerUp={(e) => {
            pressed.current = false;
            touch(e, false);
          }}
          onPointerCancel={(e) => {
            pressed.current = false;
            touch(e, false);
          }}
          onKeyDown={(e) => {
            if (e.metaKey || e.ctrlKey) return; // leave browser shortcuts alone
            const key = e.key.length === 1 || NAMED_KEYS.has(e.key) ? e.key : null;
            if (!key) return;
            e.preventDefault();
            send({ type: "key", key });
          }}
        />
      </div>
    </div>
  );
}

function Tool({
  icon,
  label,
  onClick,
  pressed,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: (() => void) | undefined;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={`${styles.tool} ${pressed ? styles.toolOn : ""}`}
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={pressed}
      aria-label={label}
      title={onClick ? label : `${label}: waiting for the device`}
    >
      {icon}
      <span className={styles.toolLabel}>{label}</span>
    </button>
  );
}

/** What to show in the bezel while there is no picture: why, and what to do about it. */
function ScreenEmpty() {
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const reason = useViewer((s) => s.stats?.reason ?? null);
  const error = useViewer((s) => s.stats?.error ?? null);
  const rig = useViewer((s) => s.rig) ?? "the rig";
  if (status === "streaming") return null;

  let body: React.ReactNode;
  if (status === "connecting") {
    body = (
      <p className={styles.dim}>
        <span aria-hidden="true">…</span> Reaching {rig}
      </p>
    );
  } else if (status === "lost") {
    body = (
      <>
        <b className={styles.bad}>
          <span aria-hidden="true">✕</span> Rig not linked
        </b>
        <p>
          This Mac can't reach lsimd on {rig}
          {reason ? ` (${reason})` : ""}. Retrying every second.
        </p>
        <ol className={styles.steps}>
          <li>Check the Thunderbolt cable between the two Macs.</li>
          <li>
            Check the rig: <code>lsim doctor</code>
          </li>
          <li>
            Restart lsimd: <code>lsim rig deploy --source emulator</code>
          </li>
        </ol>
      </>
    );
  } else if (status === "waiting") {
    body = (
      <>
        <b>No device running</b>
        <p>
          {rig} is linked, but no emulator is streaming. Start the Android emulator on the rig; the
          screen appears here by itself.
        </p>
        <ol className={styles.steps}>
          <li>Start the emulator on the rig as _lsim (by hand until M1).</li>
          <li>
            Make sure lsimd streams it: <code>lsim rig deploy --source emulator</code>
          </li>
        </ol>
      </>
    );
  } else {
    body = (
      <>
        <b className={styles.bad}>
          <span aria-hidden="true">✕</span> This browser can't show the stream
        </b>
        <p>{error ?? "It has no WebCodecs H.264 decoder."} Use a desktop Chrome.</p>
      </>
    );
  }
  return (
    <div className={styles.screenEmpty} role="status">
      <div className={styles.screenEmptyBody}>{body}</div>
    </div>
  );
}

const ms = (v: number | null) => (v === null ? "–" : `${v.toFixed(1)} ms`);

function Stats() {
  const st = useViewer((s) => s.stats);
  if (!st) return <div className={styles.stats}>starting…</div>;
  return (
    <div className={styles.stats}>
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
    </div>
  );
}

/** Records what the viewer shows; the file is the stream as decoded, at its frame rate. */
function useRecorder() {
  const rec = useRef<MediaRecorder | null>(null);
  const [on, setOn] = useState(false);
  const toggle = () => {
    if (rec.current) {
      rec.current.stop();
      return;
    }
    if (!screenEl) return;
    let stream: MediaStream;
    try {
      stream = screenEl.captureStream(30);
    } catch {
      notify("error", "This browser cannot record the screen canvas.");
      return;
    }
    const type = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const parts: Blob[] = [];
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = () => {
      rec.current = null;
      setOn(false);
      for (const t of stream.getTracks()) t.stop();
      download(
        new Blob(parts, { type: r.mimeType }),
        r.mimeType.startsWith("video/mp4") ? "mp4" : "webm",
      );
      notify("info", "Recording saved to Downloads.");
    };
    r.start(1000);
    rec.current = r;
    setOn(true);
    notify("info", "Recording… press Stop to save.");
  };
  return { on, toggle };
}

function OpenUrl({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState("");
  const valid = /^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s'"`\\]+$/.test(url);
  return (
    <form
      className={styles.urlRow}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        send({ type: "openUrl", url });
        onDone();
      }}
    >
      <label htmlFor="openurl" className={styles.srOnly}>
        URL or deep link
      </label>
      <input
        id="openurl"
        className={`${styles.input} ${styles.grow}`}
        // biome-ignore lint/a11y/noAutofocus: opened by an explicit click, focus belongs here
        autoFocus
        placeholder="https://… or movieshelf://…"
        value={url}
        onChange={(e) => setUrl(e.target.value.trim())}
        onKeyDown={(e) => e.key === "Escape" && onDone()}
      />
      <button type="submit" className={styles.tool} disabled={!valid}>
        Open
      </button>
    </form>
  );
}

function Notice() {
  const notice = useViewer((s) => s.notice);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => tick((n) => n + 1), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const fresh = notice && Date.now() - notice.at < 6000;
  return (
    <div role="status" className={styles.notice}>
      {fresh && (
        <span className={notice.level === "error" ? styles.bad : styles.ok}>
          <span aria-hidden="true">{notice.level === "error" ? "✕" : "✓"}</span> {notice.text}
        </span>
      )}
    </div>
  );
}

function DeviceStage() {
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const width = useViewer((s) => s.stats?.width ?? 0);
  const height = useViewer((s) => s.stats?.height ?? 0);
  const s = STATUS[status];
  const live = status === "streaming";
  const landscape = width > height;
  const recorder = useRecorder();
  const [urlOpen, setUrlOpen] = useState(false);
  return (
    <main className={styles.stage}>
      <div className={styles.deviceTitle}>
        {live ? (
          <>
            <b>Pixel 8</b>
            <span className={styles.tagAndroid}>ANDROID</span>
            <span>API 36 · arm64</span>
          </>
        ) : (
          <b>No device</b>
        )}
        <span className={s.tone}>
          <span aria-hidden="true">{s.glyph}</span> {s.label}
        </span>
      </div>
      <div role="toolbar" aria-label="Device controls" className={styles.toolbar}>
        <Tool
          icon={<BackIcon />}
          label="Back"
          onClick={live ? () => send({ type: "key", key: "GoBack" }) : undefined}
        />
        <Tool
          icon={<HomeIcon />}
          label="Home"
          onClick={live ? () => send({ type: "key", key: "GoHome" }) : undefined}
        />
        <Tool
          icon={<RecentsIcon />}
          label="Recents"
          onClick={live ? () => send({ type: "key", key: "AppSwitch" }) : undefined}
        />
        <Tool
          icon={<RotateIcon />}
          label={landscape ? "Portrait" : "Landscape"}
          onClick={
            live
              ? () => send({ type: "rotate", to: landscape ? "portrait" : "landscape" })
              : undefined
          }
        />
        <Tool icon={<CameraIcon />} label="Screenshot" onClick={live ? screenshot : undefined} />
        <Tool
          icon={<RecordIcon />}
          label={recorder.on ? "Stop" : "Record"}
          pressed={recorder.on}
          onClick={live || recorder.on ? recorder.toggle : undefined}
        />
        <Tool
          icon={<LinkIcon />}
          label="Open URL"
          pressed={urlOpen}
          onClick={live ? () => setUrlOpen((v) => !v) : undefined}
        />
      </div>
      {urlOpen && <OpenUrl onDone={() => setUrlOpen(false)} />}
      <Notice />
      <Screen />
      <Stats />
    </main>
  );
}

function Sidebar() {
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  return (
    <aside className={styles.sidebar} aria-label="Devices and tunnels">
      <section className={styles.group}>
        <h2 className={styles.label}>DEVICES</h2>
        {status === "streaming" ? (
          <button
            type="button"
            className={`${styles.device} ${styles.deviceOn}`}
            aria-pressed="true"
          >
            <span className={styles.deviceRow}>
              <b>Pixel 8</b>
              <span className={styles.ok}>
                <span aria-hidden="true">✓</span> running
              </span>
            </span>
            <span className={styles.deviceSub}>
              <span className={styles.tagAndroid}>ANDROID</span>API 36 · arm64
            </span>
          </button>
        ) : (
          <div className={styles.deviceEmpty}>
            {status === "waiting" ? (
              <>
                <b>No devices running</b>
                <span>Start the emulator on the rig.</span>
              </>
            ) : status === "unsupported" ? (
              <b>Devices need a desktop Chrome</b>
            ) : (
              <>
                <b>Rig not linked</b>
                <span>Devices appear once the rig answers.</span>
              </>
            )}
          </div>
        )}
        <button type="button" className={`${styles.device} ${styles.deviceFuture}`} disabled>
          <b>iPhone simulator</b>
          <span className={styles.deviceSub}>
            <span className={styles.tagIos}>iOS</span>arrives in M3
          </span>
        </button>
        <button type="button" className={styles.newDevice} disabled>
          + New device
        </button>
        <p className={styles.note}>
          Creating devices from here arrives in M1; today the rig has one.
        </p>
      </section>

      <section className={styles.group}>
        <h2 className={styles.label}>TUNNELS</h2>
        <p className={styles.note}>
          Dev server (:8081) and adb tunnels to this Mac arrive in M2, inside the same TLS link.
        </p>
      </section>

      <section className={styles.group}>
        <h2 className={styles.label}>RIG LOAD</h2>
        <p className={styles.note}>CPU and memory from the rig: not reported yet.</p>
      </section>
    </aside>
  );
}

const TABS: Array<[PanelTab, string]> = [
  ["logs", "Logs"],
  ["inspect", "Inspect"],
  ["app", "App"],
];

function Panel() {
  const tab = useViewer((s) => s.tab);
  const setTab = useViewer((s) => s.setTab);
  return (
    <aside className={styles.panel} aria-label="Device panel">
      <div role="tablist" aria-label="Panel" className={styles.tabs}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`${styles.tab} ${tab === id ? styles.tabOn : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className={styles.panelBody}>
        {tab === "logs" && <Logs />}
        {tab === "inspect" && (
          <Empty
            title="Inspect"
            text="Hover the screen to see the view under the pointer: bounds, test ID, accessibility label. Needs a view-tree dump from the device, which lsimd does not take yet."
          />
        )}
        {tab === "app" && <AppTab />}
      </div>
    </aside>
  );
}

const LEVELS: Array<LogLine["level"]> = ["V", "D", "I", "W", "E"];
const RANK: Record<LogLine["level"], number> = { V: 0, D: 1, I: 2, W: 3, E: 4, F: 5 };
const LEVEL_CLASS: Record<LogLine["level"], string | undefined> = {
  V: styles.dim,
  D: styles.dim,
  I: styles.logInfo,
  W: styles.logWarn,
  E: styles.bad,
  F: styles.bad,
};

function clock(t: number) {
  return new Date(t).toTimeString().slice(0, 8);
}

function Logs() {
  const logs = useViewer((s) => s.logs);
  const clearLogs = useViewer((s) => s.clearLogs);
  const [filter, setFilter] = useState("");
  const [min, setMin] = useState<LogLine["level"]>("I");
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // follow new lines until the user scrolls up

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return logs
      .filter((l) => RANK[l.level] >= RANK[min])
      .filter((l) => !f || l.tag.toLowerCase().includes(f) || l.msg.toLowerCase().includes(f))
      .slice(-500);
  }, [logs, filter, min]);

  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div className={styles.logs}>
      <div className={styles.logBar}>
        <label htmlFor="logfilter" className={styles.dim}>
          Filter
        </label>
        <input
          id="logfilter"
          className={styles.input}
          placeholder="tag or text, e.g. MovieShelf"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <fieldset className={styles.levels}>
          <legend className={styles.srOnly}>Lowest level shown</legend>
          {LEVELS.map((lv) => (
            <button
              key={lv}
              type="button"
              aria-pressed={min === lv}
              className={`${styles.level} ${min === lv ? styles.levelOn : ""}`}
              onClick={() => setMin(lv)}
              title={`${lv} and above`}
            >
              {lv}
            </button>
          ))}
          <button type="button" className={styles.level} onClick={clearLogs}>
            Clear
          </button>
        </fieldset>
      </div>
      <div
        ref={box}
        className={styles.logList}
        role="log"
        aria-live="off"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {shown.length === 0 ? (
          <p className={styles.dim}>
            {logs.length === 0 ? "Waiting for device logs…" : "No lines match the filter."}
          </p>
        ) : (
          shown.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: log lines have no identity of their own
            <div key={i} className={styles.logLine}>
              <span className={styles.dim}>{clock(l.t)}</span>{" "}
              <span className={LEVEL_CLASS[l.level]}>{l.level}</span>{" "}
              <span className={styles.logTag}>{l.tag}</span> {l.msg}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
type AppAction = "launch" | "stop" | "clear" | "uninstall";

function AppTab() {
  const [pkg, setPkg] = useState("dev.localsim.movieshelf");
  const [confirm, setConfirm] = useState<AppAction | null>(null);
  const live = useViewer((s) => s.stats?.status === "streaming");
  const valid = PACKAGE.test(pkg);
  const run = (action: AppAction) => {
    setConfirm(null);
    send({ type: "app", action, package: pkg });
  };
  // Destructive actions take a second click on the same button: no dialogs, no accidents.
  const button = (action: AppAction, label: string, danger = false) => {
    const asking = confirm === action;
    return (
      <button
        type="button"
        className={`${styles.tool} ${danger ? styles.danger : ""}`}
        disabled={!live || !valid}
        onClick={() => (danger && !asking ? setConfirm(action) : run(action))}
        onBlur={() => asking && setConfirm(null)}
      >
        {asking ? `Confirm: ${label.toLowerCase()}` : label}
      </button>
    );
  };
  return (
    <div className={styles.appTab}>
      <label htmlFor="pkg" className={styles.dim}>
        Package
      </label>
      <input
        id="pkg"
        className={styles.input}
        value={pkg}
        spellCheck={false}
        onChange={(e) => {
          setPkg(e.target.value.trim());
          setConfirm(null);
        }}
        aria-invalid={!valid}
      />
      {!valid && <span className={styles.bad}>✕ Not a package name, e.g. com.example.app</span>}
      <div className={styles.appActions}>
        {button("launch", "Launch")}
        {button("stop", "Force stop")}
        {button("clear", "Clear data", true)}
        {button("uninstall", "Uninstall", true)}
      </div>
      <p className={styles.dim}>
        Results appear under the device toolbar. Clear data and uninstall ask for a second click,
        and every action is written to the rig's audit log.
      </p>
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.empty}>
      <b>{title}</b>
      <p>{text}</p>
      <span className={styles.dim}>not built yet</span>
    </div>
  );
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <main className={styles.placeholder}>
      <h1>{title}</h1>
      <p>{text}</p>
    </main>
  );
}

const PAGES: Array<[Page, string]> = [
  ["devices", "Devices"],
  ["builds", "Builds"],
  ["rigs", "Rigs"],
];

function Header() {
  const rig = useViewer((s) => s.rig);
  const page = useViewer((s) => s.page);
  const setPage = useViewer((s) => s.setPage);
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const linked = status === "streaming" || status === "waiting";
  return (
    <header className={styles.header}>
      <span className={styles.wordmark}>
        LOCAL<span className={styles.wordmarkAccent}>SIM</span>
      </span>
      <nav aria-label="Main" className={styles.nav}>
        {PAGES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={page === id ? "page" : undefined}
            className={`${styles.navItem} ${page === id ? styles.navOn : ""}`}
            onClick={() => setPage(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <span className={styles.rigPill}>
        <span
          className={`${styles.dot} ${linked ? styles.dotOn : styles.dotOff}`}
          aria-hidden="true"
        />
        {rig ?? "…"} · {linked ? "linked" : "not linked"}
      </span>
    </header>
  );
}

export function App() {
  const setRig = useViewer((s) => s.setRig);
  const page = useViewer((s) => s.page);
  useEffect(() => {
    fetch("/api/hello")
      .then((r) => r.json() as Promise<{ rig: string }>)
      .then((h) => setRig(h.rig))
      .catch(() => {});
  }, [setRig]);

  return (
    <div className={styles.shell}>
      <Header />
      {/* Hidden, not unmounted: the stream canvas belongs to the worker for the page's life. */}
      <div className={styles.body} hidden={page !== "devices"}>
        <Sidebar />
        <DeviceStage />
        <Panel />
      </div>
      {page === "builds" && (
        <Placeholder
          title="Builds"
          text="Sync your project to the rig, run its lsim.toml recipe there, and install the result. Arrives in M2."
        />
      )}
      {page === "rigs" && (
        <Placeholder
          title="Rigs"
          text="Pair a rig by comparing six digits on both Macs, and see each rig's link and health. Arrives in M1; today, lsim pin does the pairing."
        />
      )}
    </div>
  );
}
