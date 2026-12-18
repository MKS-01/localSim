import { useEffect, useState } from "react";
import s from "./screens.module.css";

/** True once a wait has lasted ms, so a fast answer never flashes a loader. */
export function useAfter(ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return late;
}

/** A placeholder block the size of what will load into it. */
export function Skeleton({ w, h }: { w: string; h: string }) {
  return <div className={s.sk} style={{ width: w, height: h }} aria-hidden="true" />;
}

/** "Working, length unknown": a moving stripe, never a bar that fills on a guess. */
export function Stripe() {
  return (
    <div className={s.track} aria-hidden="true">
      <div className={s.stripe} />
    </div>
  );
}

/** Progress with a number, 0 to 1. */
export function Bar({ value, tone }: { value: number; tone?: "ok" | "bad" }) {
  const fill = tone === "ok" ? s.fillOk : tone === "bad" ? s.fillBad : s.fill;
  return (
    <div className={s.track} aria-hidden="true">
      <div className={fill} style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

/** What the Rigs page looks like before the rig's first answer: same layout, no data. */
export function RigsSkeleton({ rig }: { rig: string }) {
  const late = useAfter(400);
  return (
    <main className={s.page} aria-busy="true">
      <section className={s.panelBox}>
        <div className={s.titleRow}>
          <Skeleton w="120px" h="20px" />
          <Skeleton w="150px" h="22px" />
          <span className={s.skNote} role="status">
            {late ? `Asking ${rig} for its status` : ""}
          </span>
        </div>
        <div className={s.skFacts}>
          <Skeleton w="80%" h="12px" />
          <Skeleton w="70%" h="12px" />
          <Skeleton w="60%" h="12px" />
        </div>
      </section>
      <div className={s.skTiles}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={s.skTile}>
            <Skeleton w="46%" h="12px" />
            <Skeleton w="100%" h="38px" />
          </div>
        ))}
      </div>
      <div className={s.panelBox}>
        {[0, 1, 2].map((i) => (
          <div key={i} className={s.skRow}>
            <Skeleton w="70%" h="11px" />
            <Skeleton w="60%" h="11px" />
            <Skeleton w="50%" h="11px" />
            <Skeleton w="65%" h="11px" />
          </div>
        ))}
      </div>
    </main>
  );
}

/** The Devices page before the rig's first answer: cards and the install box, no data. */
export function DevicesSkeleton({ rig }: { rig: string }) {
  const late = useAfter(400);
  return (
    <div aria-busy="true" role="status">
      <ul className={s.cards}>
        {[0, 1, 2].map((i) => (
          <li key={i} className={s.card}>
            <Skeleton w="55%" h="14px" />
            <Skeleton w="40%" h="11px" />
            <Skeleton w="88px" h="32px" />
          </li>
        ))}
      </ul>
      <p className={s.dim}>{late ? `Asking ${rig} for its devices` : "\u00a0"}</p>
    </div>
  );
}

/** A device screen's shape while the first picture is on its way. */
export function ScreenSkeleton() {
  return <div className={s.skScreen} aria-hidden="true" />;
}

/** The Activity panel before the rig's first reading: tiles, capacity and workloads. */
export function ActivitySkeleton({ rig }: { rig: string }) {
  const late = useAfter(400);
  return (
    <div className={s.skStack} aria-busy="true">
      <span className={s.skNote} role="status">
        {late ? `Reading ${rig}` : ""}
      </span>
      {[0, 1].map((r) => (
        <div key={r} className={s.skTiles}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={s.skTile}>
              <Skeleton w="46%" h="12px" />
              <Skeleton w="100%" h={r === 0 ? "56px" : "32px"} />
            </div>
          ))}
        </div>
      ))}
      <div className={s.skTile}>
        <Skeleton w="30%" h="14px" />
        <Skeleton w="100%" h="28px" />
      </div>
      <div className={s.panelBox}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={s.skRow}>
            <Skeleton w="70%" h="11px" />
            <Skeleton w="60%" h="11px" />
            <Skeleton w="50%" h="11px" />
            <Skeleton w="65%" h="11px" />
          </div>
        ))}
      </div>
    </div>
  );
}
