import type { Activity, RigStatus } from "@localsim/protocol";
import { useCallback, useState } from "react";
import { getActivity, getRig, usePoll } from "../api.ts";
import { useViewer } from "../store.ts";
import { StatusIcon } from "./art.tsx";
import { Bar, Skeleton } from "./progress.tsx";
import { time } from "./rigs.tsx";
import s from "./screens.module.css";

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);

/** Room for devices and the last few things done: what the Devices page asks next. */
export function RigGlance() {
  const rig = useViewer((st) => st.rig) ?? "the rig";
  const setPage = useViewer((st) => st.setPage);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [status, setStatus] = useState<RigStatus | null>(null);
  const pollActivity = useCallback(() => getActivity().then(setActivity, () => {}), []);
  const pollStatus = useCallback(() => getRig().then(setStatus, () => {}), []);
  usePoll(pollActivity, 5000);
  usePoll(pollStatus, 5000);

  const c = activity?.capacity ?? null;
  const mem = activity?.memory ?? null;
  const used = mem ? mem.appBytes + mem.wiredBytes + mem.compressedBytes : 0;
  const entries = status?.activity.slice(0, 5) ?? null;
  const toRigs = () => setPage("rigs");

  return (
    <>
      <section aria-labelledby="room-h" className={s.section}>
        <div className={s.glanceHead}>
          <h2 id="room-h" className={s.label}>
            ROOM ON {rig.toUpperCase()}
          </h2>
          <button type="button" className={s.linkBtn} onClick={toRigs}>
            Open Rigs →
          </button>
        </div>
        {activity === null ? (
          <div className={s.glanceBox} aria-busy="true">
            <Skeleton w="60%" h="14px" />
            <Skeleton w="100%" h="6px" />
          </div>
        ) : c === null ? (
          <p className={s.dim}>The rig has not reported its capacity yet.</p>
        ) : (
          <div className={s.glanceBox}>
            <div className={s.glanceRow}>
              <span className={s.ok}>
                <StatusIcon kind="ok" /> {c.running} running
              </span>
              {c.comfortable > c.running && (
                <span>
                  <StatusIcon kind="off" /> {c.comfortable - c.running} more comfortable
                </span>
              )}
              {c.max > c.comfortable && (
                <span className={s.warn}>
                  <StatusIcon kind="warn" /> {c.max - Math.max(c.comfortable, c.running)} only
                  without a build
                </span>
              )}
            </div>
            {mem && (
              <>
                <Bar value={mem.totalBytes ? Math.min(1, used / mem.totalBytes) : 0} />
                <span className={s.dim}>
                  {gb(used)} of {gb(mem.totalBytes)} GB in use on the rig
                </span>
              </>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="recent-h" className={s.section}>
        <div className={s.glanceHead}>
          <h2 id="recent-h" className={s.label}>
            RECENT ACTIVITY
          </h2>
          <button type="button" className={s.linkBtn} onClick={toRigs}>
            See all →
          </button>
        </div>
        {entries === null ? (
          <div className={s.glanceBox} aria-busy="true">
            <Skeleton w="100%" h="12px" />
            <Skeleton w="100%" h="12px" />
            <Skeleton w="100%" h="12px" />
          </div>
        ) : entries.length === 0 ? (
          <p className={s.dim}>Nothing yet: boots, installs and app actions appear here.</p>
        ) : (
          <div className={s.tableBox}>
            <table className={s.table}>
              <tbody>
                {entries.map((a, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: entries have no id of their own
                  <tr key={i}>
                    <td className={s.dim}>{time(a.t)}</td>
                    <td>{a.action}</td>
                    <td>{a.target}</td>
                    <td className={s.dim}>{a.by ?? ""}</td>
                    <td className={a.ok ? s.ok : s.bad}>
                      <StatusIcon kind={a.ok ? "ok" : "bad"} /> {a.ok ? "ok" : "failed"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
