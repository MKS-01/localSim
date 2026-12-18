import type { Device } from "@localsim/protocol";
import { useEffect, useRef, useState } from "react";
import { type DeviceAction, deviceAction, installBuild, MAX_BUILD_BYTES } from "../api.ts";
import { ApkIcon, InstallIcon, PlayIcon, RefreshIcon, StopIcon, UploadIcon } from "../icons.tsx";
import { useViewer } from "../store.ts";
import { sendControl } from "../stream/control.ts";
import { EmptyDeviceArt, Spinner, StatusIcon, type StatusKind } from "./art.tsx";
import { RigOffline } from "./offline.tsx";
import { RigGlance } from "./overview.tsx";
import { Bar, DevicesSkeleton, Stripe } from "./progress.tsx";
import s from "./screens.module.css";

import { SetupGuide } from "./setup.tsx";

const STATE: Record<Device["state"], { icon: StatusKind; label: string; tone: string }> = {
  off: { icon: "off", label: "off", tone: s.dim ?? "" },
  booting: { icon: "busy", label: "booting", tone: s.dim ?? "" },
  running: { icon: "ok", label: "running", tone: s.ok ?? "" },
  stopping: { icon: "busy", label: "stopping", tone: s.dim ?? "" },
};

const notify = (ok: boolean, text: string) =>
  useViewer.getState().setNotice(ok ? "info" : "error", text);

/**
 * Shows a running device on this Mac's own stream, then opens its screen. The rig says
 * so with a notice if it can't; the page shows it at once and is put back if so.
 */
export async function openDevice(avd: string) {
  if (sendControl({ type: "select", avd })) {
    useViewer.getState().setShown(avd);
  } else {
    // The stream has not started yet: the older way, which shows it on every viewer.
    const r = await deviceAction(avd, "select");
    if (!r.ok) return notify(false, r.text);
  }
  useViewer.getState().setView("device");
}

/** When each boot or stop started, so a card remounted by navigation keeps its clock. */
const startedAt = new Map<string, number>();
/** lsimd gives up on a boot after this long (packages/devices bootTimeoutMs). */
const BOOT_LIMIT_S = 180;

const isIos = (d: Device) => d.platform === "ios";
const kindWord = (d: Device) => (isIos(d) ? "simulator" : "emulator");

function bootPhase(d: Device, s: number): string {
  if (s < 8) return `Starting the ${kindWord(d)}`;
  if (s < 45) return `${isIos(d) ? "iOS" : "Android"} is booting`;
  if (s < 120) return "Still booting: a first boot can take two minutes";
  return `Taking longer than usual. lsimd stops trying at ${BOOT_LIMIT_S / 60} minutes`;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Seconds since this device's boot or stop began, ticking while it is in progress. */
function useElapsed(avd: string, active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) {
      startedAt.delete(avd);
      return;
    }
    if (!startedAt.has(avd)) startedAt.set(avd, Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [avd, active]);
  const from = startedAt.get(avd);
  return from === undefined ? 0 : Math.max(0, Math.round((now - from) / 1000));
}

function Progress({ d }: { d: Device }) {
  const booting = d.state === "booting";
  const secs = useElapsed(d.avd, true);
  return (
    <div className={s.progress}>
      <div className={s.progressRow}>
        <Spinner />
        <span role="status">{booting ? bootPhase(d, secs) : `Stopping the ${kindWord(d)}`}</span>
        <span className={s.progressTime} aria-hidden="true">
          {clock(secs)}
        </span>
      </div>
      <Stripe />
      {booting && (
        <p className={s.hint}>
          Open appears here when {isIos(d) ? "iOS" : "Android"} is up. You can leave this page.
        </p>
      )}
    </div>
  );
}

function DeviceCard({ d, refresh }: { d: Device; refresh: () => void }) {
  const [busy, setBusy] = useState<DeviceAction | "open" | null>(null);
  const usb = d.kind === "usb";
  // A phone is "connected" or not: it has no boot to wait for.
  const st = usb
    ? d.state === "running"
      ? { ...STATE.running, label: "connected" }
      : { ...STATE.off, label: "unavailable" }
    : STATE[d.state];
  // lsimd asks before a boot past comfortable: the question waits here for a yes or no.
  const [ask, setAsk] = useState<string | null>(null);
  const act = async (action: DeviceAction, confirm = false) => {
    setBusy(action);
    setAsk(null);
    if (action === "boot" || action === "stop") startedAt.set(d.avd, Date.now());
    const r = await deviceAction(d.avd, action, confirm);
    setBusy(null);
    if (!r.ok) {
      startedAt.delete(d.avd);
      if (r.confirm) setAsk(r.text);
      else notify(false, r.text);
    }
    refresh();
  };
  const open = async () => {
    setBusy("open");
    await openDevice(d.avd);
    setBusy(null);
  };

  // Say what a boot came to, once, when the state moves on from booting.
  const prev = useRef(d.state);
  useEffect(() => {
    if (prev.current === "booting" && d.state === "running") {
      notify(true, `${d.name} is up. Press Open to see its screen.`);
    } else if (prev.current === "booting" && d.state === "off") {
      notify(
        false,
        `${d.name} did not finish booting, so lsimd stopped it. Try Boot again; if it fails twice, run lsim doctor.`,
      );
    }
    prev.current = d.state;
  }, [d.state, d.name]);

  const running = d.state === "running";
  const inProgress = d.state === "booting" || d.state === "stopping" || busy === "boot";
  return (
    <li className={`${s.card} ${running ? s.cardOn : ""}`}>
      <div className={s.cardRow}>
        <b>{d.name}</b>
        <span className={st.tone}>
          <StatusIcon kind={st.icon} /> {st.label}
        </span>
      </div>
      <div className={s.cardSub}>
        {isIos(d) ? (
          <span className={s.tagIos}>iOS</span>
        ) : (
          <span className={s.tagAndroid}>ANDROID</span>
        )}
        {usb && <span className={s.tagPlain}>USB PHONE</span>}
        {d.postures && <span className={s.tagPlain}>FOLDABLE</span>}
        {[d.os ?? (d.api ? `API ${d.api}` : null), d.abi].filter(Boolean).join(" · ") || d.avd}
      </div>
      <div className={s.cardActions}>
        {running && (
          <>
            <button type="button" className={s.primary} disabled={busy !== null} onClick={open}>
              {busy === "open" ? (
                <>
                  <Spinner /> Opening…
                </>
              ) : (
                "Open"
              )}
            </button>
            {!usb && (
              <button
                type="button"
                className={`${s.button} ${s.btnBusy}`}
                disabled={busy !== null}
                onClick={() => act("stop")}
              >
                {busy === "stop" ? (
                  <>
                    <Spinner /> Stopping…
                  </>
                ) : (
                  <>
                    <StopIcon /> Stop
                  </>
                )}
              </button>
            )}
          </>
        )}
        {usb && d.state === "off" && <p className={s.hint}>{d.detail ?? "Not available."}</p>}
        {!usb && d.state === "off" && busy !== "boot" && (
          <button
            type="button"
            className={`${s.buttonAccent} ${s.btnBusy}`}
            disabled={busy !== null}
            onClick={() => act("boot")}
          >
            <PlayIcon /> Boot
          </button>
        )}
        {ask && (
          <div className={s.confirm}>
            <span>{ask}</span>
            <span>
              <button type="button" className={s.buttonAccent} onClick={() => act("boot", true)}>
                Boot anyway
              </button>{" "}
              <button type="button" className={s.button} onClick={() => setAsk(null)}>
                Cancel
              </button>
            </span>
          </div>
        )}
        {inProgress && !running && (
          <Progress d={busy === "boot" ? { ...d, state: "booting" } : d} />
        )}
      </div>
    </li>
  );
}

type Run = {
  name: string;
  mb: number;
  avd: string;
  device: string;
  phase: "uploading" | "installing" | "done" | "failed";
  progress: number;
  text: string;
};

const mbText = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/** Upload, install, done: each phase says where it is, and the upload has a number. */
function InstallRun({ run, onRetry }: { run: Run; onRetry: (() => void) | null }) {
  const { phase } = run;
  const upload = phase === "uploading" ? "now" : "done";
  const install =
    phase === "uploading"
      ? ""
      : phase === "installing"
        ? "now"
        : phase === "failed"
          ? "fail"
          : "done";
  const done = phase === "done" ? "done" : "";
  const cls = (t: string) =>
    t === "now" ? s.flowNow : t === "done" ? s.flowDone : t === "fail" ? s.flowFail : "";
  const sub =
    phase === "uploading"
      ? `${mbText(run.progress * run.mb * 1024 * 1024)} of ${run.mb.toFixed(1)} MB · ${Math.round(run.progress * 100)}%`
      : phase === "installing"
        ? `${run.mb.toFixed(1)} MB · uploaded`
        : phase === "done"
          ? `Installed on ${run.device}`
          : "Install failed";
  return (
    <div
      className={`${s.flowCard} ${phase === "done" ? s.flowOk : phase === "failed" ? s.flowBad : ""}`}
    >
      <div className={s.flowSteps}>
        <span className={cls(upload)}>
          <UploadIcon size={14} /> Upload
        </span>
        <span aria-hidden="true">—</span>
        <span className={cls(install)}>
          <InstallIcon size={14} /> Install
        </span>
        <span aria-hidden="true">—</span>
        <span className={cls(done)}>
          <StatusIcon kind="ok" /> Done
        </span>
      </div>
      <div className={s.flowFile}>
        <ApkIcon size={20} />
        <div>
          <span>{run.name}</span>
          <span className={s.dim}>{sub}</span>
        </div>
      </div>
      {phase === "uploading" && <Bar value={run.progress} />}
      {phase === "installing" && <Stripe />}
      {phase === "done" && <Bar value={1} tone="ok" />}
      {phase === "failed" && <Bar value={1} tone="bad" />}
      <div className={s.flowFoot} role="status">
        {phase === "uploading" && (
          <span className={s.dim}>
            <Spinner /> Uploading to the rig
          </span>
        )}
        {phase === "installing" && (
          <span className={s.dim}>
            <Spinner /> Installing on {run.device} as _lsim
          </span>
        )}
        {phase === "done" && (
          <>
            <span className={s.ok}>
              <StatusIcon kind="ok" /> Installed
            </span>
            <button type="button" className={s.primary} onClick={() => openDevice(run.avd)}>
              <PlayIcon /> Open {run.device}
            </button>
          </>
        )}
        {phase === "failed" && (
          <>
            <span className={s.bad}>
              <StatusIcon kind="bad" /> {run.text}
            </span>
            {onRetry && (
              <button type="button" className={s.button} onClick={onRetry}>
                <RefreshIcon /> Retry
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Idle simulators shown before "Show more": Xcode creates a dozen. */
const IDLE_SIMULATORS = 3;

/** Every device, with the simulators nobody is using folded away. */
function DeviceCards({ devices, refresh }: { devices: Device[]; refresh: () => void }) {
  const [all, setAll] = useState(false);
  const idle = devices.filter((d) => isIos(d) && d.state === "off");
  const hidden = new Set(all ? [] : idle.slice(IDLE_SIMULATORS).map((d) => d.avd));
  return (
    <ul className={s.cards}>
      {devices
        .filter((d) => !hidden.has(d.avd))
        .map((d) => (
          <DeviceCard key={d.avd} d={d} refresh={refresh} />
        ))}
      {idle.length > IDLE_SIMULATORS && (
        <li className={`${s.card} ${s.cardMore}`}>
          <button
            type="button"
            className={s.button}
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
          >
            {all ? "Show fewer simulators" : `Show ${hidden.size} more simulators`}
          </button>
        </li>
      )}
    </ul>
  );
}

/** Which devices a build runs on, from its name: an .apk is Android, a zipped .app is iOS. */
const platformOf = (name: string): Device["platform"] | null =>
  /\.apk$/i.test(name) ? "android" : /\.zip$/i.test(name) ? "ios" : null;

function Install({ devices }: { devices: Device[] }) {
  const [file, setFile] = useState<File | null>(null);
  const fits = file && platformOf(file.name);
  const running = devices.filter((d) => d.state === "running" && (!fits || d.platform === fits));
  const [target, setTarget] = useState("");
  const [drag, setDrag] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const avd = running.some((d) => d.avd === target)
    ? target
    : running.length === 1
      ? (running[0]?.avd ?? "")
      : "";

  const pick = (f: File | undefined) => {
    setResult(null);
    if (!f) return;
    if (/\.aab$/i.test(f.name)) {
      setFile(null);
      return setResult({
        ok: false,
        text: "An .aab needs bundletool to install; that arrives with builds (M2). Use an .apk.",
      });
    }
    if (/\.ipa$/i.test(f.name)) {
      setFile(null);
      return setResult({
        ok: false,
        text: "An .ipa is built for a real iPhone. Build for a simulator and zip the .app.",
      });
    }
    if (!platformOf(f.name)) {
      setFile(null);
      return setResult({
        ok: false,
        text: "Use an .apk for Android, or a .zip holding a simulator .app for iOS.",
      });
    }
    if (f.size > MAX_BUILD_BYTES) {
      setFile(null);
      return setResult({ ok: false, text: "That build is over 512 MB." });
    }
    setRun(null);
    setFile(f);
  };

  const install = async () => {
    if (!file || !avd) return;
    const device = running.find((d) => d.avd === avd)?.name ?? avd;
    const base = { name: file.name, mb: file.size / 1024 / 1024, avd, device, text: "" };
    setRun({ ...base, phase: "uploading", progress: 0 });
    setResult(null);
    const r = await installBuild(avd, file, (p) =>
      setRun((cur) =>
        cur && cur.phase !== "done" && cur.phase !== "failed"
          ? { ...cur, progress: p, phase: p >= 1 ? "installing" : "uploading" }
          : cur,
      ),
    );
    setRun({ ...base, phase: r.ok ? "done" : "failed", progress: 1, text: r.text });
    if (r.ok) setFile(null);
  };

  const uploading = run?.phase === "uploading" || run?.phase === "installing";
  const note = result
    ? `${result.text}`
    : running.length === 0
      ? fits
        ? `Boot an ${fits === "ios" ? "iOS simulator" : "Android device"} first: this build installs only there.`
        : "Boot a device first: a build installs only on a running device."
      : "Up to 512 MB. The build goes through this Mac's lsim proxy to the rig, installs as _lsim, and is audited.";

  return (
    <section aria-labelledby="install-h" className={s.section}>
      <h2 id="install-h" className={s.label}>
        INSTALL A BUILD
      </h2>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop is a mouse shortcut; "Choose file…" is the keyboard path */}
      <div
        className={`${s.drop} ${drag ? s.dropOn : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <div className={s.dropText}>
          <b>
            {drag ? "Drop to add this build" : (file?.name ?? "Drop an .apk or a zipped .app here")}
          </b>
          <span className={s.dim}>
            {file
              ? `${(file.size / 1024 / 1024).toFixed(1)} MB · pick the device, then Install`
              : "or choose a file from this Mac"}
          </span>
        </div>
        <div className={s.dropControls}>
          <label htmlFor="install-target" className={s.dim}>
            Install on
          </label>
          <select
            id="install-target"
            className={s.select}
            value={avd}
            onChange={(e) => setTarget(e.target.value)}
            disabled={running.length === 0}
          >
            <option value="">{running.length ? "Choose a device" : "No device running"}</option>
            {running.map((d) => (
              <option key={d.avd} value={d.avd}>
                {d.name}
              </option>
            ))}
          </select>
          <label className={s.button}>
            Choose file…
            <input
              type="file"
              accept=".apk,.zip"
              className={s.srOnly}
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className={`${s.primary} ${s.btnBusy}`}
            disabled={!file || !avd || uploading}
            onClick={install}
          >
            {uploading ? (
              <>
                <Spinner /> Installing…
              </>
            ) : (
              <>
                <InstallIcon /> Install
              </>
            )}
          </button>
        </div>
      </div>
      {run && <InstallRun run={run} onRetry={file && avd ? install : null} />}
      {!run && (
        <p role="status" className={result ? s.bad : s.dim}>
          {result && <StatusIcon kind="bad" />} {note}
        </p>
      )}
    </section>
  );
}

function Problem({
  art,
  title,
  text,
  steps,
  bad,
}: {
  art?: React.ReactNode;
  title: string;
  text: string;
  steps: React.ReactNode[];
  bad?: boolean;
}) {
  return (
    <div className={s.problem}>
      {art}
      <b className={bad ? s.bad : undefined}>
        {bad && (
          <>
            <StatusIcon kind="bad" />{" "}
          </>
        )}
        {title}
      </b>
      <p>{text}</p>
      <ol>
        {steps.map((step, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of steps
          <li key={i}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

export function DevicesScreen({
  refresh,
  notice,
}: {
  refresh: () => void;
  notice: React.ReactNode;
}) {
  const devices = useViewer((st) => st.devices);
  const rig = useViewer((st) => st.rig) ?? "the rig";
  const status = useViewer((st) => st.stats?.status ?? "connecting");
  const reason = useViewer((st) => st.stats?.reason ?? null);
  const devicesError = useViewer((st) => st.devicesError);
  const running = devices?.filter((d) => d.state === "running").length ?? 0;

  let body: React.ReactNode;
  if (devices === null && (devicesError || status === "lost" || status === "unsupported")) {
    body = <RigOffline rig={rig} reason={devicesError ?? reason} retry={refresh} />;
  } else if (devices === null) {
    body = <DevicesSkeleton rig={rig} />;
  } else if (devices.length === 0) {
    body = (
      <Problem
        art={<EmptyDeviceArt />}
        title="No devices on the rig yet"
        text={`${rig} is linked, but lsimd lists no devices.`}
        steps={[
          <>
            Serve the rig's devices: <code>lsim rig deploy --source emulator</code>
          </>,
          <>
            For iOS, install Xcode on the rig, then run <code>lsim doctor</code>.
          </>,
          <>
            No AVD yet? Create one on the rig as _lsim with <code>avdmanager create avd</code>,
            using the system image <code>lsim rig setup</code> installed.
          </>,
        ]}
      />
    );
  } else {
    body = (
      <>
        <DeviceCards devices={devices} refresh={refresh} />
        <p className={s.dim}>
          Nothing starts on its own: each device stays off until you boot it. Boot and Stop run on
          the rig as _lsim and are written to its audit log.
        </p>
        <Install devices={devices} />
        <RigGlance />
      </>
    );
  }

  return (
    <main className={s.page}>
      <div className={s.titleRow}>
        <h1 className={s.label}>DEVICES ON {rig.toUpperCase()}</h1>
        {devices && devices.length > 0 && (
          <span className={s.dim}>
            {devices.length} {devices.length === 1 ? "device" : "devices"} · {running} running
          </span>
        )}
      </div>
      {notice}
      {devices && devices.length > 0 ? (
        body
      ) : (
        // Not set up yet: the state on the left, the whole way there on the right.
        <div className={s.split}>
          {body}
          <SetupGuide
            rig={rig}
            seen={{ linked: devices !== null, hasDevices: false, hasRunning: false }}
          />
        </div>
      )}
    </main>
  );
}
