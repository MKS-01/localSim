// The Devices page's two halves: what is running (the bench), and every device to boot from.
import type { Capacity, Device, DeviceMemory } from "@mml/protocol";
import { useEffect, useRef, useState } from "react";
import { type DeviceAction, deviceAction } from "../api.ts";
import { PlayIcon, StopIcon } from "../icons.tsx";
import { Spinner, StatusIcon, type StatusKind } from "./art.tsx";
import b from "./bench.module.css";
import { notify, openDevice } from "./open.ts";
import { Stripe } from "./progress.tsx";
import s from "./screens.module.css";

const STATE: Record<Device["state"], { icon: StatusKind; label: string; tone: string }> = {
  off: { icon: "off", label: "off", tone: s.dim ?? "" },
  booting: { icon: "busy", label: "booting", tone: s.dim ?? "" },
  running: { icon: "ok", label: "running", tone: s.ok ?? "" },
  stopping: { icon: "busy", label: "stopping", tone: s.dim ?? "" },
};

const isIos = (d: Device) => d.platform === "ios";
const isUsb = (d: Device) => d.kind === "usb";
const kindWord = (d: Device) => (isIos(d) ? "simulator" : "emulator");
const version = (d: Device) => d.os ?? (d.api ? `API ${d.api}` : d.avd);

// A phone is "connected" or not: it has no boot to wait for.
function stateOf(d: Device) {
  if (!isUsb(d)) return STATE[d.state];
  return d.state === "running"
    ? { ...STATE.running, label: "connected" }
    : { ...STATE.off, label: "unavailable" };
}

export type Family = "android" | "iphone" | "ipad";

/** The wire says only the platform, so iPads are told apart by the name Xcode gives them. */
export const familyOf = (d: Device): Family =>
  !isIos(d) ? "android" : /^iPad/.test(d.name) ? "ipad" : "iphone";

const FAMILIES: Array<[Family, string, string]> = [
  ["android", "Android", "ANDROID"],
  ["iphone", "iPhone", "IPHONE"],
  ["ipad", "iPad", "IPAD"],
];

/** When each boot or stop started, so a card remounted by navigation keeps its clock. */
const startedAt = new Map<string, number>();
/** Bench order is boot order, so a new card never moves one under the cursor. */
let benchOrder: string[] = [];
/** mmld gives up on a boot after this long (packages/devices bootTimeoutMs). */
const BOOT_LIMIT_S = 180;

function bootPhase(d: Device, s: number): string {
  if (s < 8) return `Starting the ${kindWord(d)}`;
  if (s < 45) return `${isIos(d) ? "iOS" : "Android"} is booting`;
  if (s < 120) return "Still booting: a first boot can take two minutes";
  return `Taking longer than usual. mmld stops trying at ${BOOT_LIMIT_S / 60} minutes`;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Seconds since this device's boot or stop began, ticking while it is in progress. */
function useElapsed(avd: string): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt.has(avd)) startedAt.set(avd, Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [avd]);
  const from = startedAt.get(avd);
  return from === undefined ? 0 : Math.max(0, Math.round((now - from) / 1000));
}

function Progress({ d }: { d: Device }) {
  const booting = d.state === "booting";
  const secs = useElapsed(d.avd);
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
    </div>
  );
}

/**
 * Says what each boot came to, once, when the state moves on from booting. Watched for the
 * whole list: a boot that fails leaves the bench, taking its card with it.
 */
function useBootOutcomes(devices: Device[]) {
  const before = useRef(new Map<string, Device["state"]>());
  useEffect(() => {
    for (const d of devices) {
      const was = before.current.get(d.avd);
      if (d.state === "off") startedAt.delete(d.avd);
      if (d.state === "running") startedAt.delete(d.avd);
      if (was === "booting" && d.state === "running") {
        notify(true, `${d.name} is up. Press Open to see its screen.`);
      } else if (was === "booting" && d.state === "off") {
        notify(
          false,
          `${d.name} did not finish booting, so mmld stopped it. Try Boot again; if it fails twice, run mml doctor.`,
        );
      }
      before.current.set(d.avd, d.state);
    }
  }, [devices]);
}

/** Boot and stop requests in flight, and the boots mmld wants a yes for. */
function useDeviceActions(refresh: () => void) {
  const [pending, setPending] = useState<Record<string, DeviceAction>>({});
  // mmld asks before a boot past comfortable: the question waits here for a yes or no.
  const [asks, setAsks] = useState<Record<string, string>>({});
  const drop = <T,>(from: Record<string, T>, avd: string) => {
    const { [avd]: _, ...rest } = from;
    return rest;
  };
  const cancel = (avd: string) => setAsks((a) => drop(a, avd));
  const act = async (avd: string, action: DeviceAction, confirm = false) => {
    setPending((p) => ({ ...p, [avd]: action }));
    cancel(avd);
    startedAt.set(avd, Date.now());
    const r = await deviceAction(avd, action, confirm);
    setPending((p) => drop(p, avd));
    if (!r.ok) {
      startedAt.delete(avd);
      if (r.confirm) setAsks((a) => ({ ...a, [avd]: r.text }));
      else notify(false, r.text);
    }
    refresh();
  };
  return { pending, asks, act, cancel };
}

type Actions = ReturnType<typeof useDeviceActions>;

/** A drawn outline by shape, not a preview: the list has no picture of a screen. */
function Glyph({ d }: { d: Device }) {
  const shape = d.postures ? "fold" : /iPad|Tablet/i.test(d.name) ? "tablet" : "phone";
  const width = shape === "phone" ? 24 : 40;
  const height = shape === "tablet" ? 48 : 44;
  return (
    <svg
      aria-hidden="true"
      className={isIos(d) ? b.glyphIos : b.glyphAndroid}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <rect x={1} y={1} width={width - 2} height={height - 2} rx={shape === "phone" ? 6 : 5} />
      {shape === "fold" ? (
        <path d="M20 4v36" strokeDasharray="3 3" />
      ) : (
        <path d={shape === "phone" ? "M9 5h6" : "M17 43h6"} />
      )}
    </svg>
  );
}

/** Short in a row, where the words would cost the device its name. */
function Tags({ d, short }: { d: Device; short?: boolean }) {
  return (
    <>
      {isUsb(d) && <span className={s.tagPlain}>{short ? "USB" : "USB PHONE"}</span>}
      {d.postures && <span className={s.tagPlain}>{short ? "FOLD" : "FOLDABLE"}</span>}
    </>
  );
}

function BenchCard({ d, mem, actions }: { d: Device; mem: string; actions: Actions }) {
  const [opening, setOpening] = useState(false);
  const st = stateOf(d);
  const running = d.state === "running";
  const pending = actions.pending[d.avd];
  const open = async () => {
    setOpening(true);
    await openDevice(d.avd);
    setOpening(false);
  };
  return (
    <li className={`${b.slot} ${running ? b.slotOn : ""}`}>
      <div className={b.slotHead}>
        <div className={b.glyphBox}>
          <Glyph d={d} />
        </div>
        <div className={b.slotFacts}>
          <b>{d.name}</b>
          <div className={b.slotSub}>
            <span className={isIos(d) ? s.tagIos : s.tagAndroid}>
              {isIos(d) ? "iOS" : "ANDROID"}
            </span>
            <Tags d={d} />
            {version(d)}
          </div>
          <div className={b.slotState}>
            <span className={st.tone}>
              <StatusIcon kind={st.icon} /> {st.label}
            </span>
            {mem && <span className={s.dim}>{mem}</span>}
          </div>
        </div>
      </div>
      {running ? (
        <div className={b.slotFoot}>
          <button
            type="button"
            className={`${s.primary} ${b.open}`}
            disabled={opening || pending !== undefined}
            aria-label={opening ? undefined : `Open ${d.name}`}
            onClick={open}
          >
            {opening ? (
              <>
                <Spinner /> Opening…
              </>
            ) : (
              "Open"
            )}
          </button>
          {!isUsb(d) && (
            <button
              type="button"
              className={`${s.button} ${s.btnBusy}`}
              disabled={opening || pending !== undefined}
              aria-label={`Stop ${d.name}`}
              onClick={() => actions.act(d.avd, "stop")}
            >
              {pending === "stop" ? (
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
        </div>
      ) : (
        <Progress d={d} />
      )}
    </li>
  );
}

function Row({ d, actions }: { d: Device; actions: Actions }) {
  const st = stateOf(d);
  const pending = actions.pending[d.avd];
  const ask = actions.asks[d.avd];
  const booting = pending === "boot" && d.state === "off";
  // The question can land under the install bar, where a Boot would seem to do nothing.
  const question = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ask) question.current?.scrollIntoView({ block: "nearest" });
  }, [ask]);
  return (
    <li className={b.row}>
      <div className={b.rowMain}>
        <span className={b.rowName} title={d.name}>
          {d.name}
        </span>
        <Tags d={d} short />
        <span className={b.rowVersion}>{version(d)}</span>
        {d.state === "off" && !isUsb(d) && !booting ? (
          <button
            type="button"
            className={b.boot}
            aria-label={`Boot ${d.name}`}
            onClick={() => actions.act(d.avd, "boot")}
          >
            <PlayIcon /> Boot
          </button>
        ) : (
          <span className={`${b.rowState} ${booting ? s.dim : st.tone}`}>
            <StatusIcon kind={booting ? "busy" : st.icon} /> {booting ? "booting" : st.label}
          </span>
        )}
      </div>
      {isUsb(d) && d.state === "off" && (
        <p className={`${s.hint} ${b.rowNote}`}>{d.detail ?? "Not available."}</p>
      )}
      {ask && (
        <div ref={question} className={`${s.confirm} ${b.rowAsk}`}>
          <span role="status">{ask}</span>
          <span>
            <button
              type="button"
              className={s.buttonAccent}
              onClick={() => actions.act(d.avd, "boot", true)}
            >
              Boot anyway
            </button>{" "}
            <button type="button" className={s.button} onClick={() => actions.cancel(d.avd)}>
              Cancel
            </button>
          </span>
        </div>
      )}
    </li>
  );
}

/** How many more fit, in words: the blocks beside it never carry this alone. */
export function roomText({ running, comfortable, max }: Capacity): string {
  const rest =
    running >= max
      ? "full"
      : running >= comfortable
        ? `${max - running} more only without a build`
        : `room for ${comfortable - running} more`;
  return `${running} running · ${rest}`;
}

function Meter({ c }: { c: Capacity }) {
  const blocks = Array.from({ length: Math.min(16, Math.max(c.max, c.running)) }, (_, i) =>
    i < c.running ? b.blockOn : i < c.comfortable ? b.block : b.blockOver,
  );
  return (
    <div className={b.meter}>
      <span className={b.blocks} aria-hidden="true">
        {blocks.map((cls, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical blocks, told apart by place
          <span key={i} className={cls} />
        ))}
      </span>
      <span>{roomText(c)}</span>
    </div>
  );
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

export function Bench({
  devices,
  refresh,
  capacity,
  memory,
  notice,
}: {
  devices: Device[];
  refresh: () => void;
  capacity: Capacity | null;
  memory: DeviceMemory[];
  notice: React.ReactNode;
}) {
  const actions = useDeviceActions(refresh);
  useBootOutcomes(devices);
  const [filter, setFilter] = useState<Family | "all">("all");
  const [query, setQuery] = useState("");

  const up = new Map(devices.filter((d) => d.state !== "off").map((d) => [d.avd, d]));
  benchOrder = [
    ...benchOrder.filter((avd) => up.has(avd)),
    ...[...up.keys()].filter((avd) => !benchOrder.includes(avd)),
  ];
  const live = benchOrder.flatMap((avd) => up.get(avd) ?? []);
  // Counted from this list, not the slower capacity poll, so the meter never contradicts the cards.
  const counted = live.filter((d) => !isUsb(d)).length;
  const room = capacity ? capacity.comfortable - counted : 0;
  const used = (avd: string) => {
    const bytes = memory.find((m) => m.avd === avd)?.usedBytes;
    return bytes ? gb(bytes) : "";
  };
  const wanted = query.trim().toLowerCase();
  const shown = devices.filter((d) => d.name.toLowerCase().includes(wanted));
  const groups = FAMILIES.filter(([id]) => filter === "all" || filter === id)
    .map(([id, , title]) => ({ id, title, items: shown.filter((d) => familyOf(d) === id) }))
    .filter((g) => g.items.length > 0);
  const chips: Array<[Family | "all", string, number]> = [
    ["all", "All", devices.length],
    ...FAMILIES.map(([id, label]): [Family, string, number] => [
      id,
      label,
      devices.filter((d) => familyOf(d) === id).length,
    ]).filter(([, , n]) => n > 0),
  ];

  return (
    <>
      <div className={b.head}>
        <h1 className={s.label}>ON THE BENCH</h1>
        <div className={b.notice}>{notice}</div>
        {capacity ? (
          <Meter c={{ ...capacity, running: counted }} />
        ) : (
          <span className={s.dim}>{counted} running</span>
        )}
      </div>
      {live.length === 0 ? (
        <p className={b.idle}>
          Nothing is running. A device stays off until you boot it below
          {capacity ? `; this rig runs ${capacity.comfortable} comfortably` : ""}.
        </p>
      ) : (
        <ul className={b.slots}>
          {live.map((d) => (
            <BenchCard key={d.avd} d={d} mem={used(d.avd)} actions={actions} />
          ))}
          {room > 0 && (
            <li className={b.free}>
              <b>Free slot</b>
              <span>Boot a device below</span>
            </li>
          )}
        </ul>
      )}

      <div className={`${s.titleRow} ${b.allHead}`}>
        <h2 className={s.label}>ALL DEVICES</h2>
        <div className={b.tools}>
          <fieldset className={b.chips}>
            <legend className={s.srOnly}>Filter by family</legend>
            {chips.map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                className={`${s.button} ${filter === id ? b.chipOn : b.chip}`}
                onClick={() => setFilter(id)}
              >
                {label} <span className={s.dim}>{n}</span>
              </button>
            ))}
          </fieldset>
          <input
            type="search"
            className={`${s.select} ${b.search}`}
            aria-label="Find a device"
            placeholder="Find a device"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {groups.length === 0 ? (
        <p className={s.dim}>No device matches.</p>
      ) : (
        <div className={b.groups}>
          {groups.map((g) => (
            <section key={g.id} className={b.group}>
              <h3 className={`${s.label} ${b.groupHead}`}>{g.title}</h3>
              <ul className={b.rows}>
                {g.items.map((d) => (
                  <Row key={d.avd} d={d} actions={actions} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
