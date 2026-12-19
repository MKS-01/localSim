import type { Device, LogLine, Posture } from "@mml/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDevices, getVia, usePoll } from "./api.ts";
import styles from "./app.module.css";
import {
  BackIcon,
  CameraIcon,
  FoldClosedIcon,
  FoldHalfIcon,
  FoldOpenIcon,
  HomeIcon,
  LinkIcon,
  RecentsIcon,
  RecordIcon,
  RotateIcon,
} from "./icons.tsx";
import { Splitter, usePanelWidths } from "./panels.tsx";
import { Spinner, StatusIcon, type StatusKind } from "./screens/art.tsx";
import { DevicesScreen } from "./screens/devices.tsx";
import { openDevice } from "./screens/open.ts";
import { ScreenSkeleton } from "./screens/progress.tsx";
import { RigsScreen } from "./screens/rigs.tsx";
import { type Page, type PanelTab, useViewer } from "./store.ts";
import { setSender } from "./stream/control.ts";
import type {
  InputMessage,
  ResyncRequest,
  ShotRequest,
  StartMessage,
  StreamStatus,
  WorkerOut,
} from "./stream/messages.ts";

const STATUS: Record<StreamStatus, { kind: StatusKind; label: string; tone: string }> = {
  connecting: { kind: "busy", label: "connecting", tone: styles.dim ?? "" },
  waiting: { kind: "busy", label: "waiting for video", tone: styles.dim ?? "" },
  streaming: { kind: "ok", label: "streaming", tone: styles.ok ?? "" },
  lost: { kind: "bad", label: "connection lost, retrying", tone: styles.bad ?? "" },
  unsupported: { kind: "bad", label: "browser unsupported", tone: styles.bad ?? "" },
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
  const avd = useViewer.getState().shown ?? "device";
  a.download = `mml-${avd.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${stamp}.${ext}`;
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

/** Reconnects the stream so the rig replays its latest picture: what a page reload did. */
function reloadStream() {
  worker?.postMessage({ type: "resync" } satisfies ResyncRequest);
}

function send(message: InputMessage["message"]) {
  // The rig refuses input from a Mac that is only watching; not sending it says so sooner.
  if (message.type !== "select" && !useViewer.getState().driving) return;
  worker?.postMessage({ type: "input", message } satisfies InputMessage);
}

/** Pointer position as fractions of the drawn screen, clamped to it. */
function position(el: HTMLElement, e: React.PointerEvent) {
  const r = el.getBoundingClientRect();
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
}

// Browser keys a device understands by the same name; anything else is ignored.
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
      else if (m.type === "device") {
        // The rig follows with `drive` if this Mac is only watching the new device.
        useViewer.getState().setShown(m.avd);
        useViewer.getState().setDriving(true);
      } else if (m.type === "drive") useViewer.getState().setDriving(m.allowed);
      else if (m.type === "resynced")
        useViewer.getState().clearLogs(); // the rig resends them
      else if (m.type === "shot") {
        onShot?.(m.png);
        onShot = null;
      }
    };
    screenEl = el;
    setSender(send);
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
        <HingeMark />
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

/** Half open looks like open on screen: a hinge line over the picture says which it is. */
function HingeMark() {
  const shown = useShownDevice();
  const posture = useViewer((s) => (shown ? s.postures[shown.avd] : undefined));
  const streaming = useViewer((s) => s.stats?.status === "streaming");
  if (posture !== "half" || !streaming) return null;
  return (
    <div className={styles.hinge} aria-hidden="true">
      <span className={styles.hingeLabel}>half open · hinge</span>
    </div>
  );
}

const POSTURES: Record<Posture, { label: string; icon: React.ReactNode }> = {
  closed: { label: "Closed", icon: <FoldClosedIcon /> },
  half: { label: "Half open", icon: <FoldHalfIcon /> },
  open: { label: "Open", icon: <FoldOpenIcon /> },
};

/** Fold, half-open or unfold a foldable. Only shown for a device that folds. */
function PostureControl({ device, live }: { device: Device; live: boolean }) {
  const current = useViewer((s) => s.postures[device.avd] ?? "open");
  const postures = device.postures ?? [];
  if (postures.length === 0) return null;
  return (
    <fieldset className={styles.posture}>
      <legend className={styles.label}>POSTURE</legend>
      {postures.map((p) => {
        const on = p === current;
        return (
          <button
            key={p}
            type="button"
            className={`${styles.segment} ${on ? styles.segmentOn : ""}`}
            aria-pressed={on}
            disabled={!live}
            title={live ? undefined : "Waiting for the device"}
            onClick={() => {
              if (on) return;
              useViewer.getState().setPosture(device.avd, p);
              send({ type: "posture", to: p });
            }}
          >
            {POSTURES[p].icon}
            {POSTURES[p].label}
          </button>
        );
      })}
    </fieldset>
  );
}

/** What to show in the bezel while there is no picture: why, and what to do about it. */
function ScreenEmpty() {
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const reason = useViewer((s) => s.stats?.reason ?? null);
  const error = useViewer((s) => s.stats?.error ?? null);
  const rig = useViewer((s) => s.rig) ?? "the rig";
  const shownName = useShownDevice()?.name ?? null;
  const waitingMs = useViewer((s) => s.stats?.waitingMs ?? 0);
  const resyncs = useViewer((s) => s.stats?.resyncs ?? 0);
  if (status === "streaming") return null;

  let body: React.ReactNode;
  if (status === "connecting") {
    body = (
      <p className={styles.loading}>
        <Spinner /> Reaching {rig}
      </p>
    );
  } else if (status === "lost") {
    body = (
      <>
        <b className={styles.bad}>
          <StatusIcon kind="bad" /> Rig not linked
        </b>
        <p>
          This Mac can't reach mmld on {rig}
          {reason ? ` (${reason})` : ""}. Retrying every second.
        </p>
        <ol className={styles.steps}>
          <li>Check the Thunderbolt cable between the two Macs.</li>
          <li>
            Check the rig: <code>mml doctor</code>
          </li>
          <li>
            Restart mmld: <code>mml rig deploy --source emulator</code>
          </li>
        </ol>
      </>
    );
  } else if (status === "waiting" && shownName) {
    // Words move on with the wait, so a long one never looks like a hang.
    const slow = waitingMs > 4000;
    const gaveUp = resyncs >= 3 && waitingMs > 6000;
    body = (
      <>
        {!gaveUp && <ScreenSkeleton />}
        <b className={styles.loading}>
          {!gaveUp && <Spinner />}
          {gaveUp
            ? `No picture from ${shownName} yet`
            : slow
              ? `Still opening ${shownName}`
              : `Opening ${shownName}`}
        </b>
        <p>
          {gaveUp
            ? "The rig sent nothing after three reconnects. The device may still be starting its home screen, or the encoder on the rig stopped."
            : resyncs > 0
              ? `Reconnecting the stream to get a fresh picture (try ${resyncs} of 3).`
              : slow
                ? "A device only sends a picture when its screen changes. Reconnecting to get the latest one."
                : "Connecting to its screen and waiting for the first picture."}
        </p>
        {(slow || gaveUp) && (
          <div className={styles.row}>
            <button type="button" className={styles.tool} onClick={reloadStream}>
              Reload stream
            </button>
            <button
              type="button"
              className={styles.tool}
              onClick={() => useViewer.getState().setView("list")}
            >
              All devices
            </button>
          </div>
        )}
        {gaveUp && (
          <p className={styles.dim}>
            Still stuck? Check the rig: <code>mml doctor</code>
          </p>
        )}
      </>
    );
  } else if (status === "waiting") {
    body = (
      <>
        <b>No device shown</b>
        <p>{rig} is linked, but no device is open. Boot or open one from the device list.</p>
        <button
          type="button"
          className={styles.tool}
          onClick={() => useViewer.getState().setView("list")}
        >
          All devices
        </button>
      </>
    );
  } else {
    body = (
      <>
        <b className={styles.bad}>
          <StatusIcon kind="bad" /> This browser can't show the stream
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
      {/* A still screen and a frozen one look the same; this is the way out of the second. */}
      <button type="button" className={styles.linkButton} onClick={reloadStream}>
        ↻ Reload stream
      </button>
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
          <StatusIcon kind={notice.level === "error" ? "bad" : "ok"} /> {notice.text}
        </span>
      )}
    </div>
  );
}

/** Green is Android's alone; iOS wears the UI blue. */
function PlatformTag({ platform }: { platform: Device["platform"] }) {
  return platform === "ios" ? (
    <span className={styles.tagIos}>iOS</span>
  ) : (
    <span className={styles.tagAndroid}>ANDROID</span>
  );
}

/** The device the stream shows, from the last device list. */
function useShownDevice() {
  const shown = useViewer((s) => s.shown);
  const devices = useViewer((s) => s.devices);
  return devices?.find((d) => d.avd === shown) ?? null;
}

/** Jump between running devices without going back to the list. */
function DeviceSwitcher() {
  const shown = useViewer((s) => s.shown);
  const devices = useViewer((s) => s.devices);
  const running = devices?.filter((d) => d.state === "running") ?? [];
  if (running.length === 0) return <b>No device</b>;
  return (
    <>
      <label htmlFor="switch-device" className={styles.srOnly}>
        Device
      </label>
      <select
        id="switch-device"
        className={styles.switcher}
        value={shown ?? ""}
        onChange={(e) => e.target.value && openDevice(e.target.value)}
      >
        {!shown && <option value="">Choose a device</option>}
        {running.map((d) => (
          <option key={d.avd} value={d.avd}>
            {d.name}
          </option>
        ))}
      </select>
    </>
  );
}

function DeviceStage() {
  const device = useShownDevice();
  const status = useViewer((s) => s.stats?.status ?? "connecting");
  const width = useViewer((s) => s.stats?.width ?? 0);
  const height = useViewer((s) => s.stats?.height ?? 0);
  const s = STATUS[status];
  const live = status === "streaming";
  const landscape = width > height;
  const ios = device?.platform === "ios";
  const recorder = useRecorder();
  const driving = useViewer((s) => s.driving);
  const [urlOpen, setUrlOpen] = useState(false);
  return (
    <main className={styles.stage}>
      <div className={styles.deviceTitle}>
        <button
          type="button"
          className={styles.back}
          onClick={() => useViewer.getState().setView("list")}
        >
          <BackIcon /> Devices
        </button>
        <DeviceSwitcher />
        {!driving && (
          <span
            className={styles.tagPlain}
            title="A Mac on Thunderbolt is driving this device; you can watch"
          >
            VIEW ONLY
          </span>
        )}
        {device && (
          <>
            <PlatformTag platform={device.platform} />
            {device.postures && <span className={styles.tagPlain}>FOLDABLE</span>}
            <span>
              {[device.os ?? (device.api ? `API ${device.api}` : null), device.abi]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        )}
        <span className={s.tone}>
          <StatusIcon kind={s.kind} /> {s.label}
        </span>
      </div>
      <div role="toolbar" aria-label="Device controls" className={styles.toolbar}>
        {!ios && (
          <Tool
            icon={<BackIcon />}
            label="Back"
            onClick={live ? () => send({ type: "key", key: "GoBack" }) : undefined}
          />
        )}
        <Tool
          icon={<HomeIcon />}
          label="Home"
          onClick={live ? () => send({ type: "key", key: "GoHome" }) : undefined}
        />
        <Tool
          icon={<RecentsIcon />}
          label={ios ? "App switcher" : "Recents"}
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
      {device && <PostureControl device={device} live={live} />}
      {urlOpen && <OpenUrl onDone={() => setUrlOpen(false)} />}
      <Notice />
      <Screen />
      <Stats />
    </main>
  );
}

function Sidebar() {
  // Xcode creates a dozen simulators; the idle ones stay on the Devices page.
  const devices = (useViewer((s) => s.devices) ?? []).filter(
    (d) => d.platform !== "ios" || d.state !== "off",
  );
  const shown = useViewer((s) => s.shown);
  return (
    <aside className={styles.sidebar} aria-label="Devices and tunnels">
      <section className={styles.group}>
        <h2 className={styles.label}>DEVICES</h2>
        {devices.map((d) => {
          const on = d.avd === shown;
          const running = d.state === "running";
          return (
            <button
              key={d.avd}
              type="button"
              className={`${styles.device} ${on ? styles.deviceOn : ""}`}
              aria-pressed={on}
              disabled={!running}
              onClick={() => !on && openDevice(d.avd)}
            >
              <span className={styles.deviceRow}>
                <b>{d.name}</b>
                <span className={running ? styles.ok : styles.dim}>
                  <StatusIcon kind={running ? "ok" : d.state === "off" ? "off" : "busy"} />{" "}
                  {d.state}
                </span>
              </span>
              <span className={styles.deviceSub}>
                <PlatformTag platform={d.platform} />
                {d.os ?? (d.api ? `API ${d.api}` : d.avd)}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className={styles.newDevice}
          onClick={() => useViewer.getState().setView("list")}
        >
          All devices
        </button>
      </section>

      <section className={styles.group}>
        <h2 className={styles.label}>TUNNELS</h2>
        <p className={styles.note}>
          Dev server (:8081) and adb tunnels to this Mac arrive in M2, inside the same TLS link.
        </p>
      </section>

      <section className={styles.group}>
        <h2 className={styles.label}>RIG LOAD</h2>
        <p className={styles.note}>CPU and memory are on the Rigs page.</p>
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
            text="Hover the screen to see the view under the pointer: bounds, test ID, accessibility label. Needs a view-tree dump from the device, which mmld does not take yet."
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
  const ios = useShownDevice()?.platform === "ios";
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
            {logs.length > 0
              ? "No lines match the filter."
              : ios
                ? "Waiting for logs from apps you install. iOS's own are left out; print() does not reach the log, os_log and NSLog do."
                : "Waiting for device logs…"}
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
const BUNDLE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_-]+)+$/;
type AppAction = "launch" | "stop" | "clear" | "uninstall";

function AppTab() {
  const [pkg, setPkg] = useState("dev.mml.movieshelf");
  const [confirm, setConfirm] = useState<AppAction | null>(null);
  const live = useViewer((s) => s.stats?.status === "streaming");
  const ios = useShownDevice()?.platform === "ios";
  const valid = (ios ? BUNDLE_ID : PACKAGE).test(pkg);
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
        {ios ? "Bundle id" : "Package"}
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
      {!valid && (
        <span className={styles.bad}>
          <StatusIcon kind="bad" /> Not a {ios ? "bundle id" : "package name"}, e.g. com.example.app
        </span>
      )}
      <div className={styles.appActions}>
        {button("launch", "Launch")}
        {button("stop", "Force stop")}
        {!ios && button("clear", "Clear data", true)}
        {button("uninstall", "Uninstall", true)}
      </div>
      <p className={styles.dim}>
        Results appear under the device toolbar.{" "}
        {ios ? "Uninstall asks" : "Clear data and uninstall ask"} for a second click, and every
        action is written to the rig's audit log.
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
  const devicesError = useViewer((s) => s.devicesError);
  const linked = (status === "streaming" || status === "waiting") && !devicesError;
  const rtt = useViewer((s) => s.stats?.rttMs ?? null);
  const [via, setVia] = useState<string | null>(null);
  useEffect(() => {
    void getVia().then(setVia);
  }, []);
  // Wi-Fi delay changes a lot from moment to moment, so the pill shows the live round trip.
  const detail = linked ? [via, rtt === null ? null : `${Math.round(rtt)} ms`].filter(Boolean) : [];
  return (
    <header className={styles.header}>
      <span className={styles.wordmark}>
        <img src="/icon.svg" alt="" width={24} height={24} />
        <span>
          mac-mobile-<span className={styles.wordmarkAccent}>lab</span>
        </span>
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
      <button
        type="button"
        className={styles.rigPill}
        onClick={() => setPage("rigs")}
        title={linked ? "Rig status" : "Not linked: see what to check"}
      >
        <span
          className={`${styles.dot} ${linked ? styles.dotOn : styles.dotOff}`}
          aria-hidden="true"
        />
        {rig ?? "…"} · {linked ? "linked" : "not linked"}
        {detail.length > 0 && <span className={styles.pillDetail}> · {detail.join(" · ")}</span>}
      </button>
    </header>
  );
}

export function App() {
  const setRig = useViewer((s) => s.setRig);
  const page = useViewer((s) => s.page);
  const view = useViewer((s) => s.view);
  useEffect(() => {
    fetch("/api/hello")
      .then((r) => r.json() as Promise<{ rig: string }>)
      .then((h) => setRig(h.rig))
      .catch(() => {});
  }, [setRig]);

  const refresh = useCallback(() => {
    getDevices()
      .then((l) => {
        const st = useViewer.getState();
        st.setDevices(l.devices);
        st.setDevicesError(null);
      })
      .catch((e: Error) => {
        const st = useViewer.getState();
        st.setDevices(null);
        st.setDevicesError(e.message);
      });
  }, []);
  usePoll(refresh, 2000);

  const onDevice = page === "devices" && view === "device";
  const panels = usePanelWidths();
  return (
    <div className={styles.shell}>
      <Header />
      {/* Hidden, not unmounted: the stream canvas belongs to the worker for the page's life. */}
      <div className={styles.body} hidden={!onDevice} style={panels.style}>
        <Sidebar />
        <DeviceStage />
        <Panel />
        {/* On the grid, not in the panels: a scrolling panel would clip or carry them away. */}
        <Splitter
          side="left"
          width={panels.widths.left}
          onResize={panels.set}
          onReset={panels.reset}
        />
        <Splitter
          side="right"
          width={panels.widths.right}
          onResize={panels.set}
          onReset={panels.reset}
        />
      </div>
      {page === "devices" && view === "list" && (
        <DevicesScreen refresh={refresh} notice={<Notice />} />
      )}
      {page === "builds" && (
        <Placeholder
          title="Builds"
          text="Sync your project to the rig, run its mml.toml recipe there, and install the result. Arrives in M2; until then, install an .apk or a zipped simulator .app from the Devices page."
        />
      )}
      {page === "rigs" && <RigsScreen visible />}
    </div>
  );
}
