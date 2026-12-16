import { isIP } from "node:net";
import { type Hello, PROTOCOL_VERSION, parseControl } from "@localsim/protocol";
import { type Identity, mtlsServerOptions } from "@localsim/security";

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
}

const WILDCARDS = new Set(["0.0.0.0", "::", "::0", "0:0:0:0:0:0:0:0"]);

/** Refuses anything that would listen beyond one interface. */
export function assertSingleInterface(bind: string): void {
  if (WILDCARDS.has(bind))
    throw new Error(`lsimd: refusing to listen on every interface (${bind})`);
  if (isIP(bind) === 0) throw new Error(`lsimd: bind must be an IP address, got "${bind}"`);
}

export function createDaemon(opts: DaemonOptions) {
  assertSingleInterface(opts.bind);
  const hello: Hello = {
    protocol: PROTOCOL_VERSION,
    daemon: "lsimd",
    version: opts.version,
    rig: opts.rig,
  };

  return Bun.serve({
    hostname: opts.bind,
    port: opts.port,
    tls: mtlsServerOptions(opts.identity, opts.pinnedPeers),
    routes: {
      "/v1/hello": { GET: () => Response.json(hello) },
      "/v1/stream": (req, server) =>
        server.upgrade(req, { data: undefined })
          ? undefined
          : new Response("expected a WebSocket upgrade", { status: 426 }),
    },
    fetch: () => new Response("not found", { status: 404 }),
    websocket: {
      maxPayloadLength: 2 * 1024 * 1024,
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
}
