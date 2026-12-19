import type { Activity, Device, RigStatus } from "@mml/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { getActivity, getRig, installBuild, MAX_BUILD_BYTES, usePoll } from "../api.ts";
import { ApkIcon, InstallIcon, PlayIcon, RefreshIcon, UploadIcon } from "../icons.tsx";
import { useViewer } from "../store.ts";
import { EmptyDeviceArt, Spinner, StatusIcon } from "./art.tsx";
import b from "./bench.module.css";
import { Bench } from "./bench.tsx";
import { RigOffline } from "./offline.tsx";
import { openDevice } from "./open.ts";
import { RecentActivity } from "./overview.tsx";
import { Bar, DevicesSkeleton, Stripe } from "./progress.tsx";
import s from "./screens.module.css";

import { SetupGuide } from "./setup.tsx";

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
function InstallRun({
  run,
  onRetry,
  onDismiss,
}: {
  run: Run;
  onRetry: (() => void) | null;
  onDismiss: () => void;
}) {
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
            <Spinner /> Installing on {run.device} as _mml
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
            <button type="button" className={s.button} onClick={onDismiss}>
              Dismiss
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
            <button type="button" className={s.button} onClick={onDismiss}>
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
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

  const uploading = run?.phase === "uploading" || run?.phase === "installing";

  const pick = (f: File | undefined) => {
    // One install at a time: the whole page takes a drop, also while one is under way.
    if (uploading) return;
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
    if (r.ok) setFile((now) => (now === file ? null : now));
  };

  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!files(e)) return;
      // Without this the browser opens the file and leaves the dashboard.
      e.preventDefault();
      setDrag(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrag(false);
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      setDrag(false);
      pickRef.current(e.dataTransfer?.files[0]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // The focused row and the boot question must scroll clear of the bar, whatever its height.
  const dock = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = dock.current;
    const page = bar?.parentElement;
    if (!bar || !page) return;
    const watch = new ResizeObserver(() => {
      page.style.scrollPaddingBottom = `${bar.offsetHeight}px`;
    });
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);

  // While a run card is up it names the file, so the bar goes back to its idle words.
  const hint = result
    ? result.text
    : uploading
      ? "One at a time: drop the next build when this one is done."
      : file && !run
        ? running.length === 0
          ? `Boot ${fits === "ios" ? "an iOS simulator" : "an Android device"} first: this build installs only there.`
          : `${mbText(file.size)} MB · pick the device, then Install. It goes through this Mac's mml proxy, installs as _mml and is audited.`
        : running.length === 0
          ? "Drop an .apk or a zipped .app anywhere on this page. It installs on a running device."
          : "Drop an .apk or a zipped .app anywhere on this page.";

  return (
    <section ref={dock} aria-labelledby="install-h" className={`${s.section} ${b.dock}`}>
      {run && (
        <InstallRun
          run={run}
          onRetry={file && avd ? install : null}
          onDismiss={() => setRun(null)}
        />
      )}
      <div className={`${s.drop} ${s.dropSlim} ${drag ? s.dropOn : ""}`}>
        <div className={s.dropText}>
          <h2 id="install-h" className={s.dropTitle}>
            {drag && !uploading
              ? "Drop to add this build"
              : ((run ? null : file?.name) ?? "Install a build")}
          </h2>
          <span role="status" className={result ? s.bad : s.dim}>
            {result && <StatusIcon kind="bad" />} {hint}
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
    </section>
  );
}

/** The bench, the list, the install bar and what happened lately, once the rig has devices. */
function Lab({
  devices,
  refresh,
  notice,
}: {
  devices: Device[];
  refresh: () => void;
  notice: React.ReactNode;
}) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [status, setStatus] = useState<RigStatus | null>(null);
  const pollActivity = useCallback(() => getActivity().then(setActivity, () => {}), []);
  const pollStatus = useCallback(() => getRig().then(setStatus, () => {}), []);
  usePoll(pollActivity, 5000);
  usePoll(pollStatus, 5000);
  return (
    <>
      <Bench
        devices={devices}
        refresh={refresh}
        capacity={activity?.capacity ?? null}
        memory={status?.emulators ?? []}
        notice={notice}
      />
      <Install devices={devices} />
      <RecentActivity entries={status?.activity.slice(0, 5) ?? null} />
    </>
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
        text={`${rig} is linked, but mmld lists no devices.`}
        steps={[
          <>
            Serve the rig's devices: <code>mml rig deploy --source emulator</code>
          </>,
          <>
            For iOS, install Xcode on the rig, then run <code>mml doctor</code>.
          </>,
          <>
            No AVD yet? Create one on the rig as _mml with <code>avdmanager create avd</code>, using
            the system image <code>mml rig setup</code> installed.
          </>,
        ]}
      />
    );
  }

  if (devices && devices.length > 0) {
    return (
      <main className={s.page}>
        <Lab devices={devices} refresh={refresh} notice={notice} />
      </main>
    );
  }

  return (
    <main className={s.page}>
      <h1 className={s.label}>DEVICES ON {rig.toUpperCase()}</h1>
      {notice}
      {/* Not set up yet: the state on the left, the whole way there on the right. */}
      <div className={s.split}>
        {body}
        <SetupGuide seen={{ linked: devices !== null, hasDevices: false, hasRunning: false }} />
      </div>
    </main>
  );
}
