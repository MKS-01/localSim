import { randomBytes, timingSafeEqual } from "node:crypto";
import { decodeVideoFrame, LIMITS, parseControl } from "@localsim/protocol";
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
  /**
   * The viewer's files by path ("/" is the page), served only to a browser holding the
   * session cookie. Returns null for an unknown path.
   */
  assets: (path: string) => Response | null | Promise<Response | null>;
  /** How this Mac reaches the rig ("Thunderbolt", "Wi-Fi", …), shown on the page. */
  via?: string;
  /** This Mac's CPU and memory, for the Rigs page. */
  host?: () => Promise<unknown>;
  /** This Mac's callsign, sent to the rig so its audit log can say which Mac acted. */
  as?: string;
}

const COOKIE = "lsim_session";

interface WsData {
  upstream: WebSocket | null;
  queue: string[];
  /** True until the browser gets a key frame, and again after a dropped frame. */
  needKey: boolean;
}

/** Past this much unsent data the browser is lagging: drop frames, never queue them. */
export const MAX_BUFFERED_BYTES = 512 * 1024;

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

/** The one path allowed a body over the 64 KiB limit. */
const INSTALL_PATH = /^\/api\/devices\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/install$/;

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
    // Builds are the one large body, and only on the install path; forward() checks it.
    maxRequestBodySize: LIMITS.installBytes,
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
        if (authed) return asset(url.pathname, srv.port ?? opts.port);
        // Chrome prefetches typed URLs; a prefetch must not spend the single-use token.
        const prefetch = /prefetch|prerender/i.test(
          `${req.headers.get("sec-purpose") ?? ""} ${req.headers.get("purpose") ?? ""}`,
        );
        if (prefetch) return deny(503, "prefetch ignored");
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
        return srv.upgrade(req, { data: { upstream: null, queue: [], needKey: true } })
          ? undefined
          : deny(426, "expected a WebSocket upgrade");
      }

      // Answered here, not by the rig: only this Mac knows which link it is using.
      if (url.pathname === "/local/link" && req.method === "GET") {
        return Response.json({ via: opts.via ?? null });
      }
      if (url.pathname === "/local/host" && req.method === "GET") {
        return Response.json((await opts.host?.()) ?? null);
      }
      if (url.pathname.startsWith("/api/")) return forward(req, url);
      if (req.method === "GET") return asset(url.pathname, srv.port ?? opts.port);
      return deny(404, "not found");
    },
    websocket: {
      maxPayloadLength: LIMITS.controlMessageBytes,
      open(ws) {
        const up = new WebSocket(wsUrl, { tls: opts.rig.tls, headers: fromHeader() });
        up.binaryType = "arraybuffer";
        ws.data.upstream = up;
        up.onopen = () => {
          for (const m of ws.data.queue) up.send(m);
          ws.data.queue = [];
        };
        up.onmessage = (e) => relayDown(ws, e.data as string | ArrayBuffer);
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

  function fromHeader(): Record<string, string> {
    return opts.as ? { "x-lsim-from": opts.as } : {};
  }

  async function asset(path: string, port: number): Promise<Response> {
    const res = await opts.assets(path);
    return res ? withPageHeaders(res, port) : deny(404, "not found");
  }

  async function forward(req: Request, url: URL): Promise<Response> {
    const length = Number(req.headers.get("content-length") ?? 0);
    if (req.method === "POST" && INSTALL_PATH.test(url.pathname)) return upload(req, url, length);
    if (length > LIMITS.requestBodyBytes) return deny(413, "body too large");
    const hasBody = !["GET", "HEAD"].includes(req.method);
    // A body with no length could run to the server's 512 MiB cap before the check below.
    if (hasBody && req.headers.get("transfer-encoding")) return deny(411, "length required");
    const body = hasBody ? await req.arrayBuffer() : undefined;
    if (body && body.byteLength > LIMITS.requestBodyBytes) return deny(413, "body too large");
    const target = `${opts.rig.url}/v1/${url.pathname.slice("/api/".length)}${url.search}`;
    try {
      // Only method, body and content type go upstream: never the browser's cookies.
      const res = await fetch(target, {
        method: req.method,
        ...(body ? { body } : {}),
        headers: {
          "content-type": req.headers.get("content-type") ?? "application/json",
          ...fromHeader(),
        },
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

  /** A build, streamed to the rig as it arrives: never held whole in memory here. */
  async function upload(req: Request, url: URL, length: number): Promise<Response> {
    if (!Number.isInteger(length) || length <= 0) return deny(411, "length required");
    if (length > LIMITS.installBytes) return deny(413, "build too large");
    const target = `${opts.rig.url}/v1/${url.pathname.slice("/api/".length)}`;
    try {
      const res = await fetch(target, {
        method: "POST",
        body: req.body,
        headers: {
          "content-type": "application/vnd.android.package-archive",
          "content-length": String(length),
          ...fromHeader(),
        },
        tls: opts.rig.tls,
      });
      return new Response(res.body, {
        status: res.status,
        headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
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

/**
 * Rig -> browser. Text is a control message; binary must be a valid video frame. A
 * lagging browser drops frames and resumes at the next key frame, so the picture is
 * never stale.
 */
function relayDown(ws: ServerWebSocket<WsData>, data: string | ArrayBuffer): void {
  if (typeof data === "string") {
    if (parseControl(data).ok) ws.send(data);
    return;
  }
  const frame = decodeVideoFrame(data);
  if (!frame.ok) return;
  const { key } = frame.value;
  if (ws.data.needKey && !key) return;
  if (ws.getBufferedAmount() > MAX_BUFFERED_BYTES || ws.send(data) <= 0) {
    ws.data.needKey = true;
    return;
  }
  ws.data.needKey = false;
}
