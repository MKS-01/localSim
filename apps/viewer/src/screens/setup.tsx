import { CheckIcon } from "../icons.tsx";
import s from "./screens.module.css";

/** What the dashboard can see for itself; a step it can't see stays unticked. */
export interface SetupSeen {
  linked: boolean;
  hasDevices: boolean;
  hasRunning: boolean;
}

interface Step {
  title: string;
  body: React.ReactNode;
  done: boolean;
}

const AVD_CMD =
  'avdmanager create avd -n Pixel_8 -d pixel_8 -k "system-images;android-36;google_apis_playstore;arm64-v8a"';

/**
 * The whole path from two Macs to a running device, with a tick wherever the dashboard
 * knows a step is done. Shown beside an empty or offline state so nothing is a dead end.
 */
export function SetupGuide({ rig, seen }: { rig: string; seen: SetupSeen }) {
  const steps: Step[] = [
    {
      title: "Connect the two Macs",
      body: (
        <>
          Thunderbolt cable, Thunderbolt Bridge on both, fixed addresses. Put the rig's bridge
          address as <code>HostName</code> under{" "}
          <code>Host {rig === "the rig" ? "<rig name>" : rig}</code> in <code>~/.ssh/config</code>,
          and turn on Remote Login on the rig.
        </>
      ),
      done: seen.linked,
    },
    {
      title: "Prepare the rig",
      body: (
        <>
          <code>lsim rig setup</code> installs Homebrew, Bun, a JDK, the Android SDK and the{" "}
          <code>_lsim</code> user, and keeps the rig awake. Then <code>lsim doctor</code>. It lists
          the few things only you can do at the rig (SDK licences, sudo once, FileVault). For iOS
          simulators, install Xcode on the rig too.
        </>
      ),
      done: seen.linked,
    },
    {
      title: "Pin this Mac and the rig",
      body: (
        <>
          <code>lsim pin</code>: each Mac keeps its own key; only certificates cross. Pairing by six
          digits replaces this in M1.
        </>
      ),
      done: seen.linked,
    },
    {
      title: "Start lsimd on the rig",
      body: (
        <>
          <code>lsim rig deploy --source emulator</code>, then <code>lsim open</code> on this Mac.
        </>
      ),
      done: seen.linked,
    },
    {
      title: "Create an Android device",
      body: (
        <>
          On the rig, as <code>_lsim</code>: <code className={s.wrap}>{AVD_CMD}</code>
        </>
      ),
      done: seen.hasDevices,
    },
    {
      title: "Boot it and open it",
      body: <>Press Boot on its card; Open appears once Android is up (about 30 s).</>,
      done: seen.hasRunning,
    },
  ];
  const next = steps.findIndex((st) => !st.done);
  return (
    <aside className={s.guide} aria-labelledby="setup-h">
      <section className={s.needs} aria-labelledby="needs-h">
        <h2 id="needs-h" className={s.label}>
          WHAT YOU NEED
        </h2>
        <ul>
          <li>Two Apple silicon Macs: this one, and a spare one as the rig</li>
          <li>A Thunderbolt cable between them</li>
          <li>Desktop Chrome on this Mac</li>
        </ul>
      </section>
      <h2 id="setup-h" className={s.label}>
        SET UP A RIG · {steps.filter((st) => st.done).length} OF {steps.length} DONE
      </h2>
      <ol className={s.steps}>
        {steps.map((st, i) => (
          <li
            key={st.title}
            className={`${s.step} ${st.done ? s.stepDone : ""} ${i === next ? s.stepNext : ""}`}
            aria-current={i === next ? "step" : undefined}
          >
            <span className={s.stepMark} aria-hidden="true">
              {st.done ? <CheckIcon size={14} /> : i + 1}
            </span>
            <div className={s.stepText}>
              <b>
                {st.title}
                {st.done && <span className={s.srOnly}> (done)</span>}
              </b>
              <p>{st.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className={s.dim}>
        Ticks are what this dashboard can see; it can't check the Thunderbolt link.
      </p>
    </aside>
  );
}
