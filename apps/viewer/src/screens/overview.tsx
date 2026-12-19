import type { AuditRecord } from "@mml/protocol";
import { useViewer } from "../store.ts";
import { StatusIcon } from "./art.tsx";
import { Skeleton } from "./progress.tsx";
import { time } from "./rigs.tsx";
import s from "./screens.module.css";

/** The last few things done on the rig; the Rigs page has the rest. */
export function RecentActivity({ entries }: { entries: AuditRecord[] | null }) {
  const setPage = useViewer((st) => st.setPage);
  return (
    <section aria-labelledby="recent-h" className={s.section}>
      <div className={s.glanceHead}>
        <h2 id="recent-h" className={s.label}>
          RECENT ACTIVITY
        </h2>
        <button type="button" className={s.linkBtn} onClick={() => setPage("rigs")}>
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
  );
}
