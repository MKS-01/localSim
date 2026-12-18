import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { isIP } from "node:net";
import {
  cpus,
  freemem,
  loadavg,
  type NetworkInterfaceInfo,
  networkInterfaces,
  totalmem,
} from "node:os";
import { join } from "node:path";
import {
  bootGuard,
  capacity as capacityOf,
  type DeviceManager,
  expectedBytes,
  looksLikeZip,
  OpenError,
  type RawFrame,
  type Sampler,
} from "@localsim/devices";
import { readHostMemory } from "@localsim/devices/host";
import {
  type ActionReply,
  type Activity,
  type AuditRecord,
  AvdName,
  type Device,
  type DeviceList,
  encodeVideoFrame,
  type Hello,
  type HostMemory,
  LIMITS,
  type LogLine,
  PROTOCOL_VERSION,
  parseControl,
  type RigStatus,
  type Workload,
} from "@localsim/protocol";
import {
  DEFAULT_MAX_MACS,
  fingerprint,
  type Identity,
  mtlsServerOptions,
} from "@localsim/security";
import type { EncodedFrame } from "@localsim/stream";
import type { Server, ServerWebSocket } from "bun";
import type { Audit } from "./audit/log.ts";

export interface DaemonOptions {
  /**
   * Concrete IPs to listen on: the bridge address (or loopback in tests), and with `lan` the
   * rig's network addresses too, so a Mac on Thunderbolt and one on the network both reach it.
   * Never a wildcard.
   */
  bind: string | readonly string[];
  /** Allow addresses on the local network (Wi-Fi, Ethernet), not only Thunderbolt. */
  lan?: boolean;
  port: number;
  identity: Identity;
  /** Certificates of paired Macs. */
  pinnedPeers: readonly string[];
  /** Callsign shown to the Mac, e.g. rig-alpha. Never the hostname. */
  rig: string;
  version: string;
  /** Encoded frames to send to every viewer on /v1/stream. */
  video?: AsyncIterable<EncodedFrame>;
  /** Device log lines, sent to every viewer in batches. */
  logs?: AsyncIterable<LogLine>;
  /** Where touch and key messages go; without it they are accepted and ignored. */
  input?: {
    touch(id: number, x: number, y: number, down: boolean): void;
    key(key: string): void;
  };
  /** Device actions; each answers the asking viewer with a notice. Without it they are refused. */
  actions?: DeviceActions;
  /** Where privileged actions are recorded. */
  audit?: Audit;
  /**
   * The rig's devices. With it, nothing is shown until a viewer selects a running device;
   * without it, video/input/actions above are the one fixed source.
   */
  /** Reads this Mac's memory; tests pass a fake. */
  hostMemory?: () => Promise<HostMemory | null>;
  /** CPU, GPU and power for the Activity page (macmon). Without it that part is left out. */
  sampler?: Sampler;
  devices?: {
    manager: DeviceManager;
    /** Turns a device's raw pictures into the stream's H.264. */
    encode(pictures: AsyncIterable<RawFrame>): AsyncIterable<EncodedFrame>;
    /** A private folder (0700) for uploads while they install. */
    uploads: string;
  };
  /** How a listener's address reaches the rig; tests set it, the default reads the interfaces. */
  linkOf?: (bind: string) => Link;
  /** Most Macs one rig serves (default 2). More pinned certificates than this stop the daemon. */
  maxMacs?: number;
  /** Names of pinnedPeers, by index (callsigns such as "mac-bravo"). Also the names a Mac may sign its requests with. */
  peerNames?: readonly string[];
  /** What the stream shows, for /v1/rig: "emulator", "test-pattern". */
  source?: string;
  /** Newest-first audit entries, for /v1/rig. */
  recentAudit?: (n: number) => AuditRecord[];
}

/** What the stream shows now: a device's session, or a fixed source. */
interface Live {
  avd: string | null;
  video?: AsyncIterable<EncodedFrame> | undefined;
  logs?: AsyncIterable<LogLine> | undefined;
  input?: DaemonOptions["input"];
  actions?: DeviceActions | undefined;
  close?: () => void;
}

export interface ActionResult {
  ok: boolean;
  text: string;
}

export interface DeviceActions {
  rotate(to: "portrait" | "landscape"): Promise<ActionResult>;
  /** Foldables only. */
  posture?(to: "closed" | "half" | "open"): Promise<ActionResult>;
  openUrl(url: string): Promise<ActionResult>;
  app(action: "launch" | "stop" | "clear" | "uninstall", pkg: string): Promise<ActionResult>;
}

const WILDCARDS = new Set(["0.0.0.0", "::", "::0", "0:0:0:0:0:0:0:0"]);

/**
 * Thunderbolt (a bridge, bridgeN) and loopback are always allowed. Any other
 * interface is the user's network: only with --lan, the explicit opt-in.
 */
export function assertLinkAllowed(
  bind: string,
  lan: boolean,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): void {
  const owner = Object.entries(interfaces).find(([, addrs]) =>
    (addrs ?? []).some((a) => a.address === bind),
  )?.[0];
  // Network addresses stay out of messages and logs; only the interface is named.
  if (!owner) throw new Error("lsimd: the bind address is not an address of this Mac");
  if (owner === "lo0" || owner.startsWith("bridge")) return;
  if (!lan) {
    throw new Error(
      `lsimd: the bind address is on ${owner}, the local network, not Thunderbolt; start with --lan to allow it`,
    );
  }
}

/** Past this much unsent data a viewer is lagging: drop, never queue (latency is a feature). */
export const MAX_BUFFERED_BYTES = 512 * 1024;

/** Refuses anything that would listen beyond one interface. */
export function assertSingleInterface(bind: string): void {
  if (WILDCARDS.has(bind)) {
    throw new Error(`lsimd: refusing to listen on every interface (${bind})`);
  }
  if (isIP(bind) === 0) throw new Error(`lsimd: bind must be an IP address, got "${bind}"`);
}

interface Viewer {
  /** True until this viewer gets a key frame: inter frames are useless without one. */
  needKey: boolean;
  /** Which pinned Mac opened this viewer, when it said (see peerOf). */
  by?: string | undefined;
  /** How this viewer reached the rig: a Mac on Thunderbolt drives before one on the network. */
  via?: Link | undefined;
  /** The feed this viewer watches: a device's name, or "" for the rig's fixed source. */
  feed?: string | undefined;
  /** What this viewer was last told about driving; unset means it may. */
  drive?: boolean | undefined;
}

export type Link = "Thunderbolt" | "network";

/** Thunderbolt (a bridge) and loopback count as Thunderbolt; anything else is the network. */
export function linkKind(
  bind: string,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): Link {
  const owner =
    Object.entries(interfaces).find(([, addrs]) =>
      (addrs ?? []).some((a) => a.address === bind),
    )?.[0] ?? "";
  return owner === "lo0" || owner.startsWith("bridge") ? "Thunderbolt" : "network";
}

/** One device's live session, shared by every viewer that chose it. */
interface Feed {
  /** The device, or null for the rig's fixed source. */
  avd: string | null;
  live: Live;
  viewers: Set<ServerWebSocket<Viewer>>;
  /** The frames since the last key frame: a new viewer is caught up from this, not made to wait. */
  gop: Uint8Array[];
  history: LogLine[];
  pending: LogLine[];
  /** Bytes and time of the frames sent in the last 2 s, for the Activity page's stream column. */
  sent: { t: number; n: number }[];
  /** False once closed: its loops end at their next item. */
  open: boolean;
}

/** Sends one frame to one viewer, or drops it. Returns whether it was sent. */
export function sendFrame(ws: ServerWebSocket<Viewer>, key: boolean, bytes: Uint8Array): boolean {
  if (ws.data.needKey && !key) return false;
  if (ws.getBufferedAmount() > MAX_BUFFERED_BYTES) {
    ws.data.needKey = true;
    return false;
  }
  // send() returns 0 when Bun dropped the message, -1 on backpressure (queued but full).
  if (ws.send(bytes) <= 0) {
    ws.data.needKey = true;
    return false;
  }
  ws.data.needKey = false;
  return true;
}

/** The most addresses one lsimd listens on: Thunderbolt plus a few network ports. */
export const MAX_LISTENERS = 4;

export function createDaemon(opts: DaemonOptions) {
  const binds = [...new Set(typeof opts.bind === "string" ? [opts.bind] : opts.bind)];
  if (binds.length === 0 || binds.length > MAX_LISTENERS) {
    throw new Error(`lsimd: between 1 and ${MAX_LISTENERS} bind addresses, got ${binds.length}`);
  }
  for (const bind of binds) {
    assertSingleInterface(bind);
    assertLinkAllowed(bind, opts.lan ?? false);
  }
  const maxMacs = opts.maxMacs ?? DEFAULT_MAX_MACS;
  if (opts.pinnedPeers.length > maxMacs) {
    throw new Error(
      `lsimd: ${opts.pinnedPeers.length} Macs are pinned but this rig serves ${maxMacs}; raise it with --max-macs or unpin one`,
    );
  }
  // A Mac names itself so the audit log can say which Mac acted. It is a label from a
  // peer that already passed mutual TLS, not a second proof of who it is.
  const peerNames = new Set(opts.peerNames ?? []);
  const peerOf = (req: Request) => {
    const from = req.headers.get("x-lsim-from");
    return from && peerNames.has(from) ? from : null;
  };
  const byOf = (req: Request) => {
    const by = peerOf(req);
    return by ? { by } : {};
  };
  const hello: Hello = {
    protocol: PROTOCOL_VERSION,
    daemon: "lsimd",
    version: opts.version,
    rig: opts.rig,
  };
  const started = Date.now();
  const viewers = new Set<ServerWebSocket<Viewer>>();
  // One feed per device somebody is watching; each viewer picks its own.
  const feeds = new Map<string, Feed>();
  const opening = new Map<string, Promise<Feed | string>>();
  // The device most recently shown: where a new viewer starts, and what /v1/devices calls active.
  let lastAvd: string | null = null;
  const WINDOW_MS = 2000;

  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const reply = (r: ActionReply, status?: number) =>
    json(
      { ok: r.ok, text: r.text.slice(0, 500), ...(r.confirm ? { confirm: true } : {}) },
      status ?? (r.ok ? 200 : 409),
    );
  const say = (ws: ServerWebSocket<Viewer>, level: "info" | "error", text: string) =>
    ws.send(JSON.stringify({ type: "notice", level, text: text.slice(0, 500) }));

  const feedOf = (ws: ServerWebSocket<Viewer>) =>
    ws.data.feed === undefined ? undefined : feeds.get(ws.data.feed);

  /** A Mac on Thunderbolt drives a shared device; with none on it, every viewer may. */
  function tellDrive(feed: Feed) {
    const thunderbolt = [...feed.viewers].some((w) => w.data.via === "Thunderbolt");
    for (const ws of feed.viewers) {
      const allowed = ws.data.via === "Thunderbolt" || !thunderbolt;
      if ((ws.data.drive ?? true) !== allowed) {
        ws.data.drive = allowed;
        ws.send(JSON.stringify({ type: "drive", allowed }));
      }
    }
  }
  const mayDrive = (ws: ServerWebSocket<Viewer>) => ws.data.drive ?? true;

  /** Starts a feed's loops; they end when it closes. */
  function startFeed(live: Live): Feed {
    const feed: Feed = {
      avd: live.avd,
      live,
      viewers: new Set(),
      gop: [],
      history: [],
      pending: [],
      sent: [],
      open: true,
    };
    feeds.set(live.avd ?? "", feed);
    const video = live.video;
    if (video) {
      void (async () => {
        for await (const f of video) {
          if (!feed.open) break;
          const bytes = encodeVideoFrame({
            key: f.key,
            captureUs: Date.now() * 1000,
            data: f.annexb,
          });
          const now = Date.now();
          feed.sent.push({ t: now, n: f.annexb.byteLength });
          while (feed.sent[0] && now - feed.sent[0].t > WINDOW_MS) feed.sent.shift();
          if (f.key) feed.gop = [bytes];
          else if (feed.gop.length > 0) feed.gop.push(bytes);
          for (const ws of feed.viewers) sendFrame(ws, f.key, bytes);
        }
      })().catch((e) => {
        const why = (e as Error).message;
        console.error(`lsimd: video source stopped: ${why}`);
        // Say so on the page too: a stream that just goes quiet looks like a hang.
        if (!feed.open) return;
        const text = `The rig stopped sending video${live.avd ? ` for ${live.avd}` : ""}: ${why}`;
        for (const ws of feed.viewers) say(ws, "error", text);
      });
    }
    const logs = live.logs;
    if (logs) {
      void (async () => {
        for await (const line of logs) {
          if (!feed.open) break;
          feed.history.push(line);
          if (feed.history.length > LOG_HISTORY) {
            feed.history.splice(0, feed.history.length - LOG_HISTORY);
          }
          feed.pending.push(line);
        }
      })().catch((e) => console.error(`lsimd: log source stopped: ${(e as Error).message}`));
    }
    return feed;
  }

  function tellDevice(ws: ServerWebSocket<Viewer>, avd: string | null) {
    if (opts.devices) ws.send(JSON.stringify({ type: "device", avd }));
  }

  /** Puts a viewer on a feed and catches it up. */
  function watch(ws: ServerWebSocket<Viewer>, feed: Feed) {
    feed.viewers.add(ws);
    ws.data.feed = feed.avd ?? "";
    ws.data.needKey = true;
    if (feed.avd) lastAvd = feed.avd;
    tellDevice(ws, feed.avd);
    for (const [i, bytes] of feed.gop.entries()) sendFrame(ws, i === 0, bytes);
    for (const text of logBatches(feed.history)) ws.send(text);
    tellDrive(feed);
  }

  /** Takes a viewer off its feed. A device nobody watches is closed, freeing the rig. */
  function unwatch(ws: ServerWebSocket<Viewer>) {
    const feed = feedOf(ws);
    ws.data.feed = undefined;
    if (!feed) return;
    feed.viewers.delete(ws);
    if (feed.viewers.size === 0 && feed.avd !== null) closeFeed(feed);
    else tellDrive(feed);
  }

  /** Ends a feed; whoever still watches it is shown nothing. */
  function closeFeed(feed: Feed) {
    if (!feed.open) return;
    feed.open = false;
    feed.live.close?.();
    feeds.delete(feed.avd ?? "");
    if (lastAvd === feed.avd) lastAvd = null;
    for (const ws of [...feed.viewers]) {
      feed.viewers.delete(ws);
      ws.data.feed = undefined;
      ws.data.drive = undefined;
      tellDevice(ws, null);
    }
  }

  /** The feed for a running device, opening its session on first use; or the reason it can't. */
  function feedFor(avd: string): Promise<Feed | string> {
    const have = feeds.get(avd);
    if (have) return Promise.resolve(have);
    const pending = opening.get(avd);
    if (pending) return pending;
    const mgr = opts.devices?.manager;
    const started = (async (): Promise<Feed | string> => {
      if (!mgr) return "This rig has no device manager.";
      const device = (await mgr.list()).find((d) => d.avd === avd);
      if (!device) return `No device named ${avd} on this rig.`;
      let why = "";
      const session = await mgr.open(avd).catch((e) => {
        why = e instanceof OpenError ? e.message : "";
        return null;
      });
      if (!session) return why || `${device.name} is not running.`;
      return startFeed({
        avd,
        video:
          session.video ?? (session.pictures ? opts.devices?.encode(session.pictures) : undefined),
        logs: session.logs,
        input: session.input,
        actions: session.actions,
        close: session.close,
      });
    })().finally(() => opening.delete(avd));
    opening.set(avd, started);
    return started;
  }

  /** Shows a device (or none) to one viewer. A failure leaves it where it was, and says why. */
  async function show(ws: ServerWebSocket<Viewer>, avd: string | null) {
    if (avd === null) {
      unwatch(ws);
      tellDevice(ws, null);
      return;
    }
    if (feedOf(ws)?.avd === avd) return tellDevice(ws, avd);
    const feed = await feedFor(avd);
    if (typeof feed === "string") {
      say(ws, "error", feed);
      tellDevice(ws, feedOf(ws)?.avd ?? null);
      return;
    }
    // The viewer may have gone, or moved on, while the session opened.
    if (ws.readyState !== 1) {
      if (feed.viewers.size === 0) closeFeed(feed);
      return;
    }
    unwatch(ws);
    watch(ws, feed);
  }

  const streamOf = (feed: Feed | undefined) => {
    const cutoff = Date.now() - WINDOW_MS;
    const recent = (feed?.sent ?? []).filter((f) => f.t >= cutoff);
    return {
      fps: Math.round((recent.length / (WINDOW_MS / 1000)) * 10) / 10,
      mbps:
        Math.round(((recent.reduce((a, f) => a + f.n, 0) * 8) / (WINDOW_MS / 1000) / 1e6) * 10) /
        10,
    };
  };

  /** The rig's memory and how many devices it holds; `avd` sizes the next one. */
  async function capacityNow(avd?: string) {
    const mgr = opts.devices?.manager;
    if (!mgr?.memory) return null;
    const [memory, mems] = await Promise.all([
      (opts.hostMemory ?? readHostMemory)(),
      mgr.memory().catch(() => []),
    ]);
    const running = mems.filter((m) => m.running);
    const runningBytes = running.map((m) => m.usedBytes ?? expectedBytes(m));
    const next = avd
      ? expectedBytes(mems.find((m) => m.avd === avd))
      : runningBytes.length > 0
        ? Math.round(runningBytes.reduce((a, b) => a + b, 0) / runningBytes.length)
        : expectedBytes(mems[0]);
    return {
      memory,
      capacity: capacityOf({
        totalBytes: memory?.totalBytes ?? totalmem(),
        runningBytes,
        nextBytes: next,
        pressure: memory?.pressure ?? "normal",
      }),
    };
  }

  async function activity(): Promise<Activity> {
    const mgr = opts.devices?.manager;
    const [hardware, cap, rows] = await Promise.all([
      opts.sampler?.latest().catch(() => null) ?? null,
      capacityNow(),
      mgr?.workloads?.().catch(() => []) ?? [],
    ]);
    const workloads: Workload[] = rows.map((r) => ({
      ...r,
      stream: feeds.has(r.id) ? streamOf(feeds.get(r.id)) : null,
    }));
    // Everything that is not a device: macOS, lsimd, adb. One row, so no process is named.
    const used = cap?.memory
      ? cap.memory.appBytes + cap.memory.wiredBytes + cap.memory.compressedBytes
      : null;
    const devicesMem = rows.reduce((a, r) => a + r.memBytes, 0);
    const cpuTotal = hardware
      ? hardware.p.pct * hardware.p.cores + hardware.e.pct * hardware.e.cores
      : null;
    const devicesCpu = rows.reduce((a, r) => a + (r.cpuPct ?? 0), 0);
    workloads.push({
      id: "system",
      name: "everything else",
      kind: "system",
      state: "running",
      memBytes: used === null ? 0 : Math.max(0, used - devicesMem),
      cpuPct: cpuTotal === null ? null : Math.round(Math.max(0, cpuTotal - devicesCpu)),
      gpuPct: hardware ? Math.round(hardware.gpu.pct) : null,
      stream: null,
      upS: null,
    });
    return {
      rig: opts.rig,
      hardware,
      memory: cap?.memory ?? null,
      capacity: cap?.capacity ?? null,
      workloads: workloads.slice(0, 32),
    };
  }

  async function deviceAction(req: Request & { params: { avd: string; action: string } }) {
    const mgr = opts.devices?.manager;
    if (!mgr) return json({ ok: false, text: "This rig has no device manager." }, 404);
    const { avd, action } = req.params;
    if (!AvdName.safeParse(avd).success) return json({ ok: false, text: "bad device name" }, 400);
    const devices = await mgr.list();
    const device = devices.find((d) => d.avd === avd);
    if (!device) return json({ ok: false, text: `No device named ${avd} on this rig.` }, 404);

    if (action === "boot") {
      // Memory is the limit that hangs a rig, so the guard lives here, not in the viewer.
      const cap = device.kind === "usb" ? null : (await capacityNow(avd))?.capacity;
      const guard = cap ? bootGuard(cap) : "ok";
      if (cap && guard === "refuse") {
        opts.audit?.({
          action: "device.boot",
          target: `${avd} (refused: full)`,
          ok: false,
          ...byOf(req),
        });
        return reply({
          ok: false,
          text: `${opts.rig} is full: ${cap.running} of ${cap.max}. Stop a device first, or pick a smaller one.`,
        });
      }
      if (cap && guard === "warn" && new URL(req.url).searchParams.get("confirm") !== "1") {
        return reply({
          ok: false,
          confirm: true,
          text: `${cap.running} running, ${cap.comfortable} is comfortable and ${cap.max} is the most. Booting ${device.name} leaves less than a build needs. Boot anyway?`,
        });
      }
      const r = await mgr.boot(avd);
      opts.audit?.({ action: "device.boot", target: avd, ok: r.ok, ...byOf(req) });
      return reply(r);
    }
    if (action === "stop") {
      const watched = feeds.get(avd);
      if (watched) closeFeed(watched);
      const r = await mgr.stop(avd);
      opts.audit?.({ action: "device.stop", target: avd, ok: r.ok, ...byOf(req) });
      return reply(r);
    }
    if (action === "select") {
      // The older way: show it on every connected viewer. A viewer now picks its own over the stream.
      if (device.state !== "running") {
        return reply({ ok: false, text: `${device.name} is not running.` });
      }
      const feed = viewers.size > 0 ? await feedFor(avd) : null;
      if (typeof feed === "string") return reply({ ok: false, text: feed });
      lastAvd = avd;
      if (feed) {
        for (const ws of viewers) {
          if (feedOf(ws) === feed) continue;
          unwatch(ws);
          watch(ws, feed);
        }
      }
      return reply({ ok: true, text: `Showing ${device.name}.` });
    }
    if (action === "install") return install(req, device);
    return json({ ok: false, text: "unknown action" }, 404);
  }

  async function install(req: Request, device: Device) {
    const { avd, name, state } = device;
    // An iOS build is a folder, so it travels zipped; an APK is already a zip.
    const ios = device.platform === "ios";
    const mgr = opts.devices?.manager;
    const uploads = opts.devices?.uploads;
    if (!mgr || !uploads) return json({ ok: false, text: "no device manager" }, 404);
    const declared = Number(req.headers.get("content-length") ?? Number.NaN);
    if (!Number.isInteger(declared) || declared <= 0) {
      return json({ ok: false, text: "Content-Length is required." }, 411);
    }
    if (declared > LIMITS.installBytes) return json({ ok: false, text: "Build too large." }, 413);
    if (state !== "running") return reply({ ok: false, text: `${name} is not running.` });
    if (!req.body) return json({ ok: false, text: "empty body" }, 400);

    mkdirSync(uploads, { recursive: true, mode: 0o700 });
    const path = join(uploads, `${randomBytes(12).toString("hex")}.${ios ? "zip" : "apk"}`);
    const audit = (ok: boolean) =>
      opts.audit?.({ action: "install", target: `${avd} (${mb(declared)})`, ok, ...byOf(req) });
    try {
      // Streamed to a private file and counted as it comes: never held whole in memory.
      const file = Bun.file(path).writer();
      let size = 0;
      let head: Uint8Array | null = null;
      for await (const chunk of req.body) {
        size += chunk.byteLength;
        if (size > declared || size > LIMITS.installBytes) {
          file.end();
          audit(false);
          return json({ ok: false, text: "Build larger than declared." }, 413);
        }
        if (!head) head = chunk.subarray(0, 4);
        file.write(chunk);
      }
      await file.end();
      if (!head || !looksLikeZip(head)) {
        audit(false);
        return json(
          { ok: false, text: ios ? "That file is not a zipped .app." : "That file is not an APK." },
          415,
        );
      }
      const r = await mgr.install(avd, path);
      audit(r.ok);
      return reply(r.ok ? { ok: true, text: `Installed on ${name}.` } : r);
    } finally {
      rmSync(path, { force: true });
    }
  }

  async function rigStatus(): Promise<RigStatus> {
    const names = opts.peerNames ?? [];
    const peers = await Promise.all(
      opts.pinnedPeers.map(async (cert, i) => ({
        name: /^[a-z][a-z0-9-]{0,31}$/.test(names[i] ?? "")
          ? (names[i] as string)
          : `peer-${i + 1}`,
        key: await fingerprint(cert),
      })),
    );
    const total = totalmem();
    const [memory, emulators] = await Promise.all([
      (opts.hostMemory ?? readHostMemory)(),
      opts.devices?.manager.memory?.().catch(() => undefined),
    ]);
    return {
      rig: opts.rig,
      version: opts.version,
      key: await fingerprint(opts.identity.cert),
      uptimeS: Math.floor((Date.now() - started) / 1000),
      source: (opts.source ?? "none").slice(0, 32),
      cpu: Math.min(1, Math.max(0, (loadavg()[0] ?? 0) / Math.max(1, cpus().length))),
      memUsedBytes: memory
        ? memory.appBytes + memory.wiredBytes + memory.compressedBytes
        : total - freemem(),
      memTotalBytes: total,
      ...(memory ? { memory } : {}),
      ...(emulators ? { emulators: emulators.slice(0, 64) } : {}),
      peers: peers.slice(0, 32),
      activity: (opts.recentAudit?.(20) ?? []).slice(0, 50),
    };
  }

  const listen = (hostname: string) => {
    const via = (opts.linkOf ?? linkKind)(hostname);
    return Bun.serve<Viewer>({
      hostname,
      port: opts.port,
      tls: mtlsServerOptions(opts.identity, opts.pinnedPeers),
      // Builds are the one large body; every handler checks its own limit.
      maxRequestBodySize: LIMITS.installBytes,
      routes: {
        "/v1/hello": { GET: () => Response.json(hello) },
        "/v1/rig": { GET: async () => json(await rigStatus()) },
        "/v1/activity": { GET: async () => json(await activity()) },
        "/v1/devices": {
          GET: async () => {
            const devices = (await opts.devices?.manager.list()) ?? [];
            // A device that stopped under us is no longer shown.
            for (const feed of [...feeds.values()]) {
              const gone = !devices.some((d) => d.avd === feed.avd && d.state === "running");
              if (feed.avd !== null && gone) closeFeed(feed);
            }
            return json({ devices, active: lastAvd } satisfies DeviceList);
          },
        },
        "/v1/devices/:avd/:action": { POST: deviceAction },
        "/v1/stream": (req: Request, srv: Server<Viewer>) =>
          srv.upgrade(req, { data: { needKey: true, by: peerOf(req) ?? undefined, via } })
            ? undefined
            : new Response("expected a WebSocket upgrade", { status: 426 }),
      },
      fetch: () => new Response("not found", { status: 404 }),
      websocket: {
        maxPayloadLength: LIMITS.controlMessageBytes,
        open(ws) {
          viewers.add(ws);
          // A new viewer starts on what was shown last, and can pick another.
          const start = (lastAvd !== null ? feeds.get(lastAvd) : undefined) ?? feeds.get("");
          if (start) watch(ws, start);
          else {
            tellDevice(ws, null);
            if (lastAvd !== null) void show(ws, lastAvd);
          }
        },
        close(ws) {
          viewers.delete(ws);
          unwatch(ws);
        },
        message(ws, raw) {
          const msg = parseControl(raw);
          if (!msg.ok) {
            // 1008 = policy violation: one bad message ends the session.
            ws.close(1008, msg.reason);
            return;
          }
          const m = msg.value;
          if (m.type === "ping") ws.send(JSON.stringify({ type: "pong", id: m.id }));
          else if (m.type === "select") void show(ws, m.avd);
          else if (m.type === "touch") {
            if (mayDrive(ws)) feedOf(ws)?.live.input?.touch(m.id, m.x, m.y, m.down);
          } else if (m.type === "key") {
            if (mayDrive(ws)) feedOf(ws)?.live.input?.key(m.key);
          } else if (
            m.type === "rotate" ||
            m.type === "posture" ||
            m.type === "openUrl" ||
            m.type === "app"
          ) {
            const notice = (level: "info" | "error", text: string) => say(ws, level, text);
            if (!mayDrive(ws)) {
              notice("error", "A Mac on Thunderbolt is driving this device. You can watch.");
              return;
            }
            const actions = feedOf(ws)?.live.actions;
            if (!actions) {
              notice(
                "error",
                opts.devices
                  ? "Open a running device first."
                  : "This rig's source has no device actions.",
              );
              return;
            }
            const fold = actions.posture?.bind(actions);
            const [action, target, run] =
              m.type === "rotate"
                ? ["rotate", m.to, () => actions.rotate(m.to)]
                : m.type === "posture"
                  ? [
                      "posture",
                      m.to,
                      async (): Promise<ActionResult> =>
                        fold ? fold(m.to) : { ok: false, text: "This device does not fold." },
                    ]
                  : m.type === "openUrl"
                    ? ["openUrl", m.url, () => actions.openUrl(m.url)]
                    : [`app.${m.action}`, m.package, () => actions.app(m.action, m.package)];
            run()
              .catch((e: unknown): ActionResult => ({ ok: false, text: (e as Error).message }))
              .then((r) => {
                opts.audit?.({
                  action,
                  target,
                  ok: r.ok,
                  ...(ws.data.by ? { by: ws.data.by } : {}),
                });
                notice(r.ok ? "info" : "error", r.text);
              });
          } else if (
            m.type === "log" ||
            m.type === "notice" ||
            m.type === "device" ||
            m.type === "drive"
          ) {
            ws.close(1008, `${m.type} is rig -> Mac only`);
          }
        },
      },
    });
  };

  // A fixed source (the test pattern, tests) is shown from the start.
  if (opts.video || opts.logs || opts.input || opts.actions) {
    startFeed({
      avd: null,
      video: opts.video,
      logs: opts.logs,
      input: opts.input,
      actions: opts.actions,
    });
  }

  const flush = setInterval(() => {
    for (const feed of feeds.values()) {
      if (feed.pending.length === 0) continue;
      const batch = feed.pending;
      feed.pending = [];
      for (const text of logBatches(batch)) for (const ws of feed.viewers) ws.send(text);
    }
  }, 100);
  flush.unref(); // never what keeps the process alive

  const servers: Server<Viewer>[] = [];
  try {
    for (const bind of binds) servers.push(listen(bind));
  } catch (e) {
    // One address that can't be bound must not leave the others listening.
    for (const s of servers) s.stop(true);
    clearInterval(flush);
    throw e;
  }
  return {
    /** The first listener's port; with port 0 each listener gets its own, see `ports`. */
    port: servers[0]?.port ?? opts.port,
    ports: servers.map((s) => s.port ?? opts.port),
    stop: (force?: boolean) => {
      clearInterval(flush);
      for (const s of servers) s.stop(force);
    },
  };
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const LOG_HISTORY = 500;
// Headroom under the control limit for the envelope and JSON escaping.
const LOG_BATCH_BYTES = LIMITS.controlMessageBytes - 4096;

/** Splits lines into `log` messages that each fit the wire's size and count limits. */
export function logBatches(lines: readonly LogLine[]): string[] {
  const out: string[] = [];
  let batch: LogLine[] = [];
  let bytes = 0;
  const emit = () => {
    if (batch.length) out.push(JSON.stringify({ type: "log", lines: batch }));
    batch = [];
    bytes = 0;
  };
  for (const line of lines) {
    const size = new TextEncoder().encode(JSON.stringify(line)).byteLength + 1;
    if (batch.length >= LIMITS.logLinesPerMessage || bytes + size > LOG_BATCH_BYTES) emit();
    batch.push(line);
    bytes += size;
  }
  emit();
  return out;
}
