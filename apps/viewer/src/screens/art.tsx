import { AlertIcon, CheckIcon, CrossIcon, RingIcon } from "../icons.tsx";
import s from "./screens.module.css";

// Line drawings for empty states: hairline strokes in currentColor, tokens only (Ghost).

function Mac({ x, label }: { x: number; label: string }) {
  return (
    <g>
      <rect x={x} y={8} width={72} height={46} rx={6} />
      <rect x={x + 6} y={14} width={60} height={34} rx={2} className={s.artFaint} />
      <path d={`M${x - 8} 60 h88 l-6 6 h-76 z`} />
      <text x={x + 36} y={86} textAnchor="middle" className={s.artLabel}>
        {label}
      </text>
    </g>
  );
}

/** This Mac, the link, the rig: whole, connecting, or broken. */
export function LinkArt({
  state,
  left = "this Mac",
  right = "rig",
}: {
  state: "linked" | "connecting" | "broken";
  left?: string;
  right?: string;
}) {
  return (
    <svg
      className={s.art}
      viewBox="0 0 300 96"
      width="300"
      height="96"
      role="img"
      aria-label={
        state === "broken"
          ? `${left} and ${right}: link broken`
          : `${left} and ${right}: ${state === "linked" ? "linked" : "connecting"}`
      }
    >
      <Mac x={14} label={left} />
      <Mac x={214} label={right} />
      {state === "broken" ? (
        <>
          <path d="M94 34 h34" />
          <path d="M172 34 h34" />
          <g className={s.artBad}>
            <path d="M143 26 l14 14 M157 26 l-14 14" />
          </g>
        </>
      ) : (
        <path d="M94 34 h112" className={state === "connecting" ? s.artFlow : s.artOn} />
      )}
    </svg>
  );
}

/** An empty device outline: nothing here yet. */
export function EmptyDeviceArt() {
  return (
    <svg className={s.art} viewBox="0 0 160 110" width="160" height="110" aria-hidden="true">
      <rect x={20} y={14} width={70} height={92} rx={8} className={s.artFaint} />
      <rect x={64} y={4} width={54} height={102} rx={10} />
      <rect
        x={70}
        y={14}
        width={42}
        height={80}
        rx={3}
        strokeDasharray="4 4"
        className={s.artFaint}
      />
      <path d="M86 100 h10" />
      <path d="M91 46 v16 M83 54 h16" className={s.artAccent} />
    </svg>
  );
}

/** A hairline ring that turns; with reduced motion it holds still and the words carry it. */
export function Spinner({ label }: { label?: string }) {
  return (
    <svg
      className={s.spinner}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <circle cx="8" cy="8" r="6.5" className={s.spinnerTrack} />
      <path d="M8 1.5 a6.5 6.5 0 0 1 6.5 6.5" className={s.spinnerArc} />
    </svg>
  );
}

export type StatusKind = "ok" | "bad" | "warn" | "off" | "busy";

/** The icon beside a status word. Colour comes from the surrounding tone, never alone. */
export function StatusIcon({ kind }: { kind: StatusKind }) {
  return (
    <span className={s.si} aria-hidden="true">
      {kind === "busy" ? (
        <Spinner />
      ) : kind === "ok" ? (
        <CheckIcon size={14} />
      ) : kind === "bad" ? (
        <CrossIcon size={14} />
      ) : kind === "warn" ? (
        <AlertIcon size={14} />
      ) : (
        <RingIcon size={14} />
      )}
    </span>
  );
}
