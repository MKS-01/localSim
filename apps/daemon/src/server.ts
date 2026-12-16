import { isIP } from "node:net";
import {
  encodeVideoFrame,
  type Hello,
  LIMITS,
  PROTOCOL_VERSION,
  parseControl,
} from "@localsim/protocol";
import { type Identity, mtlsServerOptions } from "@localsim/security";
import type { EncodedFrame } from "@localsim/stream";
import type { Server, ServerWebSocket } from "bun";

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
        if (msg.value.type === "ping") ws.send(JSON.stringify({ type: "pong", id: msg.value.id }));
      },
    },
  });

  if (opts.video) {
    const video = opts.video;
    void (async () => {
      for await (const f of video) {
        if (viewers.size === 0) continue;
        const bytes = encodeVideoFrame({
          key: f.key,
          captureUs: Date.now() * 1000,
          data: f.annexb,
        });
        for (const ws of viewers) sendFrame(ws, f.key, bytes);
      }
    })().catch((e) => console.error(`lsimd: video source stopped: ${(e as Error).message}`));
  }

  return server;
}
