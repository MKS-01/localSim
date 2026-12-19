import type { Activity, Capacity, Workload } from "@mml/protocol";
import { useCallback, useRef, useState } from "react";
import { getActivity, usePoll } from "../api.ts";
import { useViewer } from "../store.ts";
import a from "./activity.module.css";
import { StatusIcon, type StatusKind } from "./art.tsx";
import { PressureBadge } from "./memory.tsx";
import { ActivitySkeleton } from "./progress.tsx";
import s from "./screens.module.css";

const GB = 1024 ** 3;
const gb = (b: number) => (b / GB).toFixed(1);
const KEEP = 48;
const clock = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
};

export type RigTab = "activity" | "details";

export function RigTabs({ tab, onTab }: { tab: RigTab; onTab: (t: RigTab) => void }) {
  return (
    <div className={a.tabs} role="tablist" aria-label="Rig views">
      {(["activity", "details"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          className={a.tab}
          aria-selected={tab === t}
          onClick={() => onTab(t)}
        >
          {t === "activity" ? "Activity" : "Details"}
        </button>
      ))}
    </div>
  );
}

function Tile({
  name,
  value,
  sub,
  values,
  max,
  small,
}: {
  name: string;
  value: string;
  sub: string;
  values: number[];
  max: number;
  small?: boolean;
}) {
  return (
    <section className={a.tile} aria-label={name}>
      <div className={a.tileHead}>
        <span>
          <b>{name}</b> <span className={a.value}>{value}</span>
        </span>
        <span className={a.sub}>{sub}</span>
      </div>
      <div className={small ? `${a.bars} ${a.barsSmall}` : a.bars} aria-hidden="true">
        {values.map((v, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: samples have no id and only append
            key={i}
            className={a.bar}
            style={{ height: `${Math.max(4, Math.round(Math.min(1, v / max) * 100))}%` }}
          />
        ))}
      </div>
    </section>
  );
}

function Slots({ c, devices }: { c: Capacity; devices: Workload[] }) {
  const n = Math.min(c.max + 1, 8);
  return (
    <div className={a.slots}>
      {Array.from({ length: n }, (_, i) => {
        const [cls, kind, note]: [string, StatusKind, string] =
          i < c.running
            ? [a.slotRun ?? "", "ok", devices[i]?.name ?? "running"]
            : i < c.comfortable
              ? ["", "off", "comfortable"]
              : i < c.max
                ? [a.slotWarn ?? "", "warn", "only without a build"]
                : [a.slotNo ?? "", "bad", "refused"];
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a slot is its position
          <div key={i} className={`${a.slot} ${cls}`}>
            <StatusIcon kind={kind} /> Slot {i + 1}
            <span>{note}</span>
          </div>
        );
      })}
    </div>
  );
}

function CapacityPanel({ c, workloads }: { c: Capacity; workloads: Workload[] }) {
  const devices = workloads.filter((w) => w.kind === "emulator" || w.kind === "simulator");
  const part = (n: number) => ({ width: `${Math.min(100, (n / c.totalBytes) * 100)}%` });
  const free = Math.max(0, c.totalBytes - c.baselineBytes - c.devicesBytes - c.reserveBytes);
  const room =
    c.running < c.comfortable
      ? `Room for ${c.comfortable - c.running} more with builds running.`
      : c.running < c.max
        ? `Room for ${c.max - c.running} more, but only while no build runs.`
        : "Full: stop a device before booting another.";
  return (
    <section className={`${a.box} ${a.capacity}`} aria-labelledby="cap-h">
      <div className={s.section}>
        <h2 id="cap-h" className={s.label}>
          DEVICE CAPACITY
        </h2>
        <div className={a.nums}>
          <div>
            <div className={`${a.num} ${a.numRun}`}>{c.running}</div>
            <div className={a.sub}>running</div>
          </div>
          <div>
            <div className={a.num}>{c.comfortable}</div>
            <div className={a.sub}>comfortable</div>
          </div>
          <div>
            <div className={a.num}>{c.max}</div>
            <div className={a.sub}>max</div>
          </div>
        </div>
        <p className={a.sub}>
          {room} Estimated from memory: about {gb(c.footprintBytes)} GB for the next device. USB
          phones never take a slot.
        </p>
      </div>
      <div className={s.section}>
        <div className={a.stack}>
          <div className={a.segOs} style={part(c.baselineBytes)}>
            macOS {gb(c.baselineBytes)}
          </div>
          <div className={a.segDev} style={part(c.devicesBytes)}>
            devices {gb(c.devicesBytes)}
          </div>
          <div className={a.segFree} style={part(free)}>
            free {gb(free)}
          </div>
          <div className={a.segReserve} style={part(c.reserveBytes)}>
            build reserve {gb(c.reserveBytes)}
          </div>
        </div>
        <Slots c={c} devices={devices} />
        <p className={a.sub}>GB of {gb(c.totalBytes)}.</p>
      </div>
    </section>
  );
}

const KIND: Record<Workload["kind"], string> = {
  emulator: "EMULATOR",
  simulator: "SIMULATOR",
  usb: "USB PHONE",
  build: "BUILD",
  system: "SYSTEM",
};
const TAG: Record<Workload["kind"], string> = {
  emulator: s.tagAndroid ?? "",
  simulator: s.tagIos ?? "",
  usb: s.tagPlain ?? "",
  build: s.tagPlain ?? "",
  system: s.tagPlain ?? "",
};

function Workloads({ rows }: { rows: Workload[] }) {
  const sorted = [...rows].sort((x, y) => y.memBytes - x.memBytes);
  return (
    <section className={a.box} aria-labelledby="wl-h">
      <h2 id="wl-h" className={s.label}>
        WORKLOADS · {rows.length}
      </h2>
      <div className={a.head}>
        <span>NAME</span>
        <span>KIND</span>
        <span>STATE</span>
        <span>MEM</span>
        <span>CPU</span>
        <span>GPU</span>
        <span>STREAM</span>
        <span>UP</span>
      </div>
      {sorted.map((w) => (
        <div key={w.id} className={a.row}>
          <span className={a.name}>
            {w.name} {w.kind !== "system" && <span className={s.dim}>{w.id}</span>}
          </span>
          <span>
            <span className={TAG[w.kind]}>{KIND[w.kind]}</span>
          </span>
          <span className={s.ok}>
            <StatusIcon kind="ok" /> {w.state}
          </span>
          <span>{w.kind === "usb" ? "—" : `${gb(w.memBytes)} GB`}</span>
          <span>{w.cpuPct === null ? "—" : `${w.cpuPct}%`}</span>
          <span>{w.gpuPct === null ? "—" : `${w.gpuPct}%`}</span>
          <span>{w.stream ? `${w.stream.fps} fps · ${w.stream.mbps} Mbit/s` : ""}</span>
          <span className={s.dim}>{w.upS === null ? "" : clock(w.upS)}</span>
        </div>
      ))}
      <p className={s.dim}>
        Only mac-mobile-lab's own workloads are named. The rest of the Mac is one row, so no process
        names, users or paths leave the rig. GPU shows — where macOS will not attribute it.
      </p>
    </section>
  );
}

type Series = Record<string, number[]>;

export function ActivityPanel({ visible }: { visible: boolean }) {
  const rig = useViewer((st) => st.rig) ?? "the rig";
  const [data, setData] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  const [every, setEvery] = useState(1);
  const [paused, setPaused] = useState(false);
  const series = useRef<Series>({});
  const poll = useCallback(
    () =>
      getActivity()
        .then((d) => {
          const push = (k: string, v: number) => {
            series.current[k] = [...(series.current[k] ?? []), v].slice(-KEEP);
          };
          if (d.hardware) {
            push("p", d.hardware.p.pct);
            push("e", d.hardware.e.pct);
            push("gpu", d.hardware.gpu.pct);
            push("cpuW", d.hardware.power.cpuW);
            push("gpuW", d.hardware.power.gpuW);
            push("mediaW", d.hardware.power.mediaW ?? 0);
            push("totalW", d.hardware.power.totalW);
          }
          if (d.memory) {
            push("ram", d.memory.appBytes + d.memory.wiredBytes + d.memory.compressedBytes);
          }
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  usePoll(poll, every * 1000, visible && !paused);

  const v = (k: string) => series.current[k] ?? [];
  const last = (k: string) => v(k).at(-1) ?? 0;
  const h = data?.hardware;
  const mem = data?.memory;
  const usedRam = mem ? mem.appBytes + mem.wiredBytes + mem.compressedBytes : 0;
  const peak = (k: string) => Math.max(1, ...v(k));

  return (
    <>
      <div className={a.controls}>
        <fieldset className={a.seg} aria-label="Refresh every">
          {[1, 2, 5].map((n) => (
            <button key={n} type="button" aria-pressed={every === n} onClick={() => setEvery(n)}>
              {n} s
            </button>
          ))}
        </fieldset>
        <button type="button" className={a.pause} onClick={() => setPaused((p) => !p)}>
          {paused ? "Resume" : "Pause"}
        </button>
        {mem && <PressureBadge pressure={mem.pressure} />}
        {failed && (
          <span className={s.bad}>
            <StatusIcon kind="bad" /> no answer from the rig
          </span>
        )}
      </div>

      {!data && !failed && <ActivitySkeleton rig={rig} />}

      {data && !h && (
        <p className={s.dim}>
          CPU, GPU and power need macmon on the rig: run <code>mml rig setup</code>. Memory,
          capacity and workloads below do not.
        </p>
      )}

      {h && (
        <>
          <div className={a.grid4}>
            <Tile
              name="P-CPU"
              value={`${Math.round(h.p.pct)}%`}
              sub={`${h.p.cores} cores · ${h.p.mhz} MHz`}
              values={v("p")}
              max={100}
            />
            <Tile
              name="E-CPU"
              value={`${Math.round(h.e.pct)}%`}
              sub={`${h.e.cores} cores · ${h.e.mhz} MHz`}
              values={v("e")}
              max={100}
            />
            <Tile
              name="GPU"
              value={`${Math.round(h.gpu.pct)}%`}
              sub={`${h.gpuCores ? `${h.gpuCores} cores · ` : ""}${h.gpu.mhz} MHz`}
              values={v("gpu")}
              max={100}
            />
            <Tile
              name="RAM"
              value={`${gb(usedRam)} GB`}
              sub={mem ? `of ${gb(mem.totalBytes)} GB` : ""}
              values={v("ram")}
              max={mem?.totalBytes ?? 1}
            />
          </div>
          <div className={a.grid4}>
            <Tile
              small
              name="CPU"
              value={`${last("cpuW").toFixed(1)} W`}
              sub={h.tempC.cpu === null ? "" : `${h.tempC.cpu} °C`}
              values={v("cpuW")}
              max={peak("cpuW")}
            />
            <Tile
              small
              name="GPU"
              value={`${last("gpuW").toFixed(1)} W`}
              sub={h.tempC.gpu === null ? "" : `${h.tempC.gpu} °C`}
              values={v("gpuW")}
              max={peak("gpuW")}
            />
            <Tile
              small
              name="Media engine"
              value={h.power.mediaW === null ? "n/a" : `${h.power.mediaW.toFixed(1)} W`}
              sub="video encode"
              values={v("mediaW")}
              max={peak("mediaW")}
            />
            <Tile
              small
              name="Total"
              value={`${last("totalW").toFixed(1)} W`}
              sub={h.fansRpm === null ? "" : `fans ${h.fansRpm} rpm`}
              values={v("totalW")}
              max={peak("totalW")}
            />
          </div>
        </>
      )}

      {data?.capacity && <CapacityPanel c={data.capacity} workloads={data.workloads} />}
      {data && <Workloads rows={data.workloads} />}
    </>
  );
}
