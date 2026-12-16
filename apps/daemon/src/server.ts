import { isIP } from "node:net";
import {
  encodeVideoFrame,
  type Hello,
  LIMITS,
  type LogLine,
  PROTOCOL_VERSION,
  parseControl,
} from "@localsim/protocol";
import { type Identity, mtlsServerOptions } from "@localsim/security";
import type { EncodedFrame } from "@localsim/stream";
import type { Server, ServerWebSocket } from "bun";
import type { Audit } from "./audit/log.ts";

export interface DaemonOptions {
  /** One concrete IP: the bridge address (or loopback in tests). Never a wildcard. */
  bind: string;
  port: number;
  identity: Identity;
  /** Certificates of paired primaries. */
  pinnedPeers: readonly string[];
  /** Callsign shown to the primary, e.g. rig-alpha. Never the hostname. */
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
}

export interface ActionResult {
  ok: boolean;
  text: string;
}

export interface DeviceActions {
  rotate(to: "portrait" | "landscape"): Promise<ActionResult>;
  openUrl(url: string): Promise<ActionResult>;
  app(action: "launch" | "stop" | "clear" | "uninstall", pkg: string): Promise<ActionResult>;
}

const WILDCARDS = new Set(["0.0.0.0", "::", "::0", "0:0:0:0:0:0:0:0"]);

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

export function createDaemon(opts: DaemonOptions) {
  assertSingleInterface(opts.bind);
  const hello: Hello = {
    protocol: PROTOCOL_VERSION,
    daemon: "lsimd",
    version: opts.version,
    rig: opts.rig,
  };
  const viewers = new Set<ServerWebSocket<Viewer>>();
  // The frames since the last key frame. Screen-change sources (the emulator) send nothing
  // while the picture is still, so a new viewer is caught up from this instead of waiting.
  let gop: Uint8Array[] = [];

  const server = Bun.serve<Viewer>({
    hostname: opts.bind,
    port: opts.port,
    tls: mtlsServerOptions(opts.identity, opts.pinnedPeers),
    routes: {
      "/v1/hello": { GET: () => Response.json(hello) },
      "/v1/stream": (req: Request, srv: Server<Viewer>) =>
        srv.upgrade(req, { data: { needKey: true } })
          ? undefined
          : new Response("expected a WebSocket upgrade", { status: 426 }),
    },
    fetch: () => new Response("not found", { status: 404 }),
    websocket: {
      maxPayloadLength: LIMITS.controlMessageBytes,
      open(ws) {
        viewers.add(ws);
        for (const [i, bytes] of gop.entries()) sendFrame(ws, i === 0, bytes);
        for (const text of logBatches(history)) ws.send(text);
      },
      close(ws) {
        viewers.delete(ws);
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
        else if (m.type === "touch") opts.input?.touch(m.id, m.x, m.y, m.down);
        else if (m.type === "key") opts.input?.key(m.key);
        else if (m.type === "rotate" || m.type === "openUrl" || m.type === "app") {
          const notice = (level: "info" | "error", text: string) =>
            ws.send(JSON.stringify({ type: "notice", level, text: text.slice(0, 500) }));
          const actions = opts.actions;
          if (!actions) {
            notice("error", "This rig's source has no device actions.");
            return;
          }
          const [action, target, run] =
            m.type === "rotate"
              ? ["rotate", m.to, () => actions.rotate(m.to)]
              : m.type === "openUrl"
                ? ["openUrl", m.url, () => actions.openUrl(m.url)]
                : [`app.${m.action}`, m.package, () => actions.app(m.action, m.package)];
          run()
            .catch((e: unknown): ActionResult => ({ ok: false, text: (e as Error).message }))
            .then((r) => {
              opts.audit?.({ action, target, ok: r.ok });
              notice(r.ok ? "info" : "error", r.text);
            });
        } else if (m.type === "log" || m.type === "notice") {
          ws.close(1008, `${m.type} is rig -> primary only`);
        }
      },
    },
  });

  if (opts.video) {
    const video = opts.video;
    void (async () => {
      for await (const f of video) {
        const bytes = encodeVideoFrame({
          key: f.key,
          captureUs: Date.now() * 1000,
          data: f.annexb,
        });
        if (f.key) gop = [bytes];
        else if (gop.length > 0) gop.push(bytes);
        for (const ws of viewers) sendFrame(ws, f.key, bytes);
      }
    })().catch((e) => console.error(`lsimd: video source stopped: ${(e as Error).message}`));
  }

  // Logs: a bounded history for new viewers, and a 100 ms flush to everyone connected.
  const history: LogLine[] = [];
  let pending: LogLine[] = [];
  if (opts.logs) {
    const logs = opts.logs;
    void (async () => {
      for await (const line of logs) {
        history.push(line);
        if (history.length > LOG_HISTORY) history.splice(0, history.length - LOG_HISTORY);
        pending.push(line);
      }
    })().catch((e) => console.error(`lsimd: log source stopped: ${(e as Error).message}`));
    const flush = setInterval(() => {
      if (pending.length === 0) return;
      const batch = pending;
      pending = [];
      if (viewers.size === 0) return;
      for (const text of logBatches(batch)) for (const ws of viewers) ws.send(text);
    }, 100);
    flush.unref(); // never what keeps the process alive
  }

  return server;
}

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
