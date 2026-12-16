import { randomBytes, timingSafeEqual } from "node:crypto";
import { LIMITS, parseControl } from "@localsim/protocol";
import type { ServerWebSocket, TLSOptions } from "bun";

export interface ProxyOptions {
  /** Loopback port; 0 picks a free one. */
  port: number;
  rig: {
    /** e.g. https://10.0.0.1:7412 */
    url: string;
    /** mTLS client options from @localsim/security: our identity + the pinned rig. */
    tls: TLSOptions;
  };
  /** The viewer page, served only to a browser holding the session cookie. */
  page: () => Response | Promise<Response>;
}

const COOKIE = "lsim_session";

interface WsData {
  upstream: WebSocket | null;
  queue: string[];
}

function sameSecret(given: string | null | undefined, expected: string | null): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

const deny = (status: number, why: string) => new Response(why, { status });

/**
 * The browser's only door to the rig. It listens on 127.0.0.1 only and holds the rig
 * keys itself, so the browser never does. Defences, in order: Host (DNS rebinding),
 * Origin and Sec-Fetch-Site (CSRF), then a SameSite=Strict session cookie minted from
 * a single-use launch token printed by `lsim open`.
 */
export function createProxy(opts: ProxyOptions) {
  const session = randomBytes(32).toString("base64url");
  let launch: string | null = null;
  let hosts = new Set<string>();
  let origins = new Set<string>();
  const wsUrl = `${opts.rig.url.replace(/^https:/, "wss:")}/v1/stream`;

  const server = Bun.serve<WsData>({
    hostname: "127.0.0.1",
    port: opts.port,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (!hosts.has(req.headers.get("host") ?? "")) return deny(421, "wrong Host");

      const origin = req.headers.get("origin");
      const isUpgrade = req.headers.get("upgrade")?.toLowerCase() === "websocket";
      const unsafe = isUpgrade || !["GET", "HEAD"].includes(req.method);
      if (origin !== null ? !origins.has(origin) : unsafe) return deny(403, "wrong Origin");
      if (req.headers.get("sec-fetch-site") === "cross-site") return deny(403, "cross-site");

      const authed = sameSecret(cookieValue(req, COOKIE), session);

      if (url.pathname === "/" && req.method === "GET") {
        if (authed) return withPageHeaders(await opts.page(), srv.port ?? opts.port);
        if (sameSecret(url.searchParams.get("t"), launch)) {
          launch = null; // single use: a leaked URL is worthless once opened
          return new Response(null, {
            status: 303,
            headers: {
              location: "/",
              "set-cookie": `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`,
              "referrer-policy": "no-referrer",
            },
          });
        }
        return deny(401, "Open the viewer with `lsim open`.");
      }

      if (!authed) return deny(401, "no session");

      if (url.pathname === "/ws/stream") {
        return srv.upgrade(req, { data: { upstream: null, queue: [] } })
          ? undefined
          : deny(426, "expected a WebSocket upgrade");
      }

      if (url.pathname.startsWith("/api/")) return forward(req, url);
      return deny(404, "not found");
    },
    websocket: {
      maxPayloadLength: LIMITS.controlMessageBytes,
      open(ws) {
        const up = new WebSocket(wsUrl, { tls: opts.rig.tls });
        up.binaryType = "arraybuffer";
        ws.data.upstream = up;
        up.onopen = () => {
          for (const m of ws.data.queue) up.send(m);
          ws.data.queue = [];
        };
        up.onmessage = (e) => ws.send(e.data as string | ArrayBuffer);
        up.onclose = (e) => ws.close(e.code === 1005 ? 1000 : e.code, e.reason);
        up.onerror = () => ws.close(1011, "rig unreachable");
      },
      message(ws: ServerWebSocket<WsData>, raw) {
        // Validate here too, so junk never reaches the rig.
        const msg = parseControl(raw);
        if (!msg.ok) {
          ws.close(1008, msg.reason);
          return;
        }
        const text = JSON.stringify(msg.value);
        const up = ws.data.upstream;
        if (up?.readyState === WebSocket.OPEN) up.send(text);
        else ws.data.queue.push(text);
      },
      close(ws) {
        ws.data.upstream?.close();
      },
    },
  });

  const base = [`127.0.0.1:${server.port}`, `localhost:${server.port}`];
  hosts = new Set(base);
  origins = new Set(base.map((h) => `http://${h}`));

  async function forward(req: Request, url: URL): Promise<Response> {
    const length = Number(req.headers.get("content-length") ?? 0);
    if (length > LIMITS.requestBodyBytes) return deny(413, "body too large");
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer();
    if (body && body.byteLength > LIMITS.requestBodyBytes) return deny(413, "body too large");
    const target = `${opts.rig.url}/v1/${url.pathname.slice("/api/".length)}${url.search}`;
    try {
      // Only method, body and content type go upstream: never the browser's cookies.
      const res = await fetch(target, {
        method: req.method,
        ...(body ? { body } : {}),
        headers: { "content-type": req.headers.get("content-type") ?? "application/json" },
        tls: opts.rig.tls,
      });
      return new Response(res.body, {
        status: res.status,
        headers: { "content-type": res.headers.get("content-type") ?? "application/octet-stream" },
      });
    } catch {
      return deny(502, "rig unreachable");
    }
  }

  return {
    server,
    /** A fresh single-use URL that logs a browser in. */
    launchUrl(): string {
      launch = randomBytes(24).toString("base64url");
      return `http://127.0.0.1:${server.port}/?t=${launch}`;
    },
    stop: () => server.stop(true),
  };
}

function withPageHeaders(res: Response, port: number): Response {
  const headers = new Headers(res.headers);
  headers.set(
    "content-security-policy",
    `default-src 'self'; connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}; frame-ancestors 'none'; base-uri 'none'`,
  );
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  return new Response(res.body, { status: res.status, headers });
}
