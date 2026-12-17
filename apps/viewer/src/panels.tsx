import { useCallback, useEffect, useState } from "react";
import styles from "./app.module.css";

// Widths of the side panels beside the device screen: dragged, keyed, saved, and
// re-fitted whenever the window changes so the screen in the middle keeps its room.

export type Side = "left" | "right";
type Widths = Record<Side, number>;

const KEY = "lsim.panels";
const MIN: Widths = { left: 200, right: 280 };
const MAX: Widths = { left: 440, right: 640 };
/** The device screen never gets narrower than this because of a panel. */
const STAGE_MIN = 380;
/** Matches the media query that hides the left panel. */
const LEFT_HIDDEN_BELOW = 1200;
const STEP = 16;

/** Sizes that suit the window, used until the user drags and after a double-click. */
function defaults(vw: number): Widths {
  if (vw >= 1800) return { left: 300, right: 440 };
  if (vw >= 1500) return { left: 270, right: 380 };
  return { left: 240, right: 320 };
}

function fit(w: Widths, vw: number): Widths {
  const clamp = (v: number, side: Side) => Math.round(Math.min(MAX[side], Math.max(MIN[side], v)));
  const left = vw < LEFT_HIDDEN_BELOW ? 0 : clamp(w.left, "left");
  let right = clamp(w.right, "right");
  // Give the screen its minimum first, taking from the right panel, then from the left.
  const over = left + right + STAGE_MIN - vw;
  if (over > 0) right = Math.max(MIN.right, right - over);
  return { left: left === 0 ? w.left : left, right };
}

function load(vw: number): { w: Widths; custom: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Widths> | null;
    if (saved && typeof saved.left === "number" && typeof saved.right === "number") {
      return { w: { left: saved.left, right: saved.right }, custom: true };
    }
  } catch {
    // A broken saved value just means the defaults.
  }
  return { w: defaults(vw), custom: false };
}

/** The panel widths as CSS variables for the layout grid, plus a way to change them. */
export function usePanelWidths() {
  const [state, setState] = useState(() => load(window.innerWidth));
  const [vw, setVw] = useState(window.innerWidth);

  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Untouched panels follow the window's size class; dragged ones keep the user's choice.
  const wanted = state.custom ? state.w : defaults(vw);
  const shown = fit(wanted, vw);

  const set = useCallback((side: Side, px: number) => {
    setState((s) => {
      const base = s.custom ? s.w : defaults(window.innerWidth);
      const w = { ...base, [side]: px };
      localStorage.setItem(KEY, JSON.stringify(w));
      return { w, custom: true };
    });
  }, []);
  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    setState({ w: defaults(window.innerWidth), custom: false });
  }, []);

  const style = {
    "--left-w": `${shown.left}px`,
    "--right-w": `${shown.right}px`,
  } as React.CSSProperties;
  return { widths: shown, set, reset, style };
}

/**
 * The drag handle on a panel's inner edge. A separator in ARIA terms: arrows resize,
 * Home and End jump to the limits, double-click (or Enter) restores the default sizes.
 */
export function Splitter({
  side,
  width,
  onResize,
  onReset,
}: {
  side: Side;
  width: number;
  onResize: (side: Side, px: number) => void;
  onReset: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  // Dragging right widens the left panel and narrows the right one.
  const sign = side === "left" ? 1 : -1;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId); // keeps the drag when the pointer outruns the grip
    } catch {
      // No capture (e.g. a synthetic event): the drag still works while over the grip.
    }
    const startX = e.clientX;
    const startW = width;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const px = startW + sign * (ev.clientX - startX);
      onResize(side, Math.min(MAX[side], Math.max(MIN[side], px)));
    };
    const up = () => {
      setDragging(false);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys: Record<string, number> = {
      ArrowLeft: width - sign * STEP,
      ArrowRight: width + sign * STEP,
      Home: MIN[side],
      End: MAX[side],
    };
    const next = keys[e.key];
    if (next !== undefined) {
      e.preventDefault();
      onResize(side, Math.min(MAX[side], Math.max(MIN[side], next)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onReset();
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot take focus or be dragged; this is the ARIA window-splitter pattern
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "left" ? "Resize the devices panel" : "Resize the device panel"}
      aria-valuenow={width}
      aria-valuemin={MIN[side]}
      aria-valuemax={MAX[side]}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      className={`${styles.splitter} ${side === "left" ? styles.splitterLeft : styles.splitterRight} ${dragging ? styles.splitterOn : ""}`}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
    />
  );
}
