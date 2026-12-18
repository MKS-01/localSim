import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { decodeVideoFrame, encodeVideoFrame, LIMITS } from "@localsim/protocol";
import { mtlsClientOptions, mtlsServerOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { createProxy } from "../src/proxy/server.ts";

const ids = testIdentities();
const rigId = ids.make("rig-alpha");
const alpha = ids.make("alpha");

// A stand-in rig with real pinned mTLS: hello, and a stream that answers pings.
let rig: ReturnType<typeof Bun.serve>;
let proxy: ReturnType<typeof createProxy>;
let base: string;
let host: string;
let origin: string;
let cookie: string;
let streamFrom: string | null = null;

beforeAll(async () => {
  rig = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: mtlsServerOptions(rigId, [alpha.cert]),
    routes: {
      "/v1/hello": (req) =>
        Response.json({ rig: "rig-alpha", from: req.headers.get("x-lsim-from") }),
      "/v1/devices/:avd/install": async (req) =>
        Response.json({ bytes: (await req.arrayBuffer()).byteLength }),
      "/v1/stream": (req, srv) => {
        streamFrom = req.headers.get("x-lsim-from");
        return srv.upgrade(req, { data: undefined }) ? undefined : new Response();
      },
    },
    websocket: {
      open(ws) {
        // What a new viewer gets: junk, a frame with no key frame before it, then a key frame.
        ws.send(new Uint8Array([9, 9, 9]));
        ws.send(
          encodeVideoFrame({ key: false, captureUs: 1, data: new Uint8Array([0, 0, 0, 1, 0x41]) }),
        );
        ws.send(
          encodeVideoFrame({ key: true, captureUs: 2, data: new Uint8Array([0, 0, 0, 1, 0x65]) }),
        );
      },
      message(ws, raw) {
        const m = JSON.parse(String(raw));
        if (m.type === "ping") ws.send(JSON.stringify({ type: "pong", id: m.id }));
      },
    },
  });
  proxy = createProxy({
    port: 0,
    rig: { url: `https://127.0.0.1:${rig.port}`, tls: mtlsClientOptions(alpha, rigId.cert) },
    as: "primary-bravo",
    assets: (path) =>
      path === "/"
        ? new Response("<!doctype html><title>viewer</title>", {
            headers: { "content-type": "text/html" },
          })
        : path === "/main.js"
          ? new Response("console.log(1)", { headers: { "content-type": "text/javascript" } })
          : null,
  });
  base = `http://127.0.0.1:${proxy.server.port}`;
  host = `127.0.0.1:${proxy.server.port}`;
  origin = `http://${host}`;
  cookie = await login();
});

afterAll(() => {
  proxy?.stop();
  rig?.stop(true);
  ids.cleanup();
});

async function login(): Promise<string> {
  const res = await fetch(proxy.launchUrl(), { redirect: "manual" });
  const set = res.headers.get("set-cookie") ?? "";
  return set.split(";")[0] ?? "";
}

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { headers: { cookie, ...headers }, redirect: "manual" });

function openWs(headers: Record<string, string>): Promise<{ ws: WebSocket; opened: boolean }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${host}/ws/stream`, { headers });
    ws.onopen = () => resolve({ ws, opened: true });
    ws.onerror = () => resolve({ ws, opened: false });
  });
}

describe("session", () => {
  test("the launch URL sets a HttpOnly SameSite=Strict cookie and is single-use", async () => {
    const url = proxy.launchUrl();
    const first = await fetch(url, { redirect: "manual" });
    expect(first.status).toBe(303);
    const set = first.headers.get("set-cookie") ?? "";
    expect(set).toContain("HttpOnly");
    expect(set).toContain("SameSite=Strict");
    const again = await fetch(url, { redirect: "manual" });
    expect(again.status).toBe(401);
  });

  test("a browser prefetch does not spend the launch token", async () => {
    const url = proxy.launchUrl();
    const pre = await fetch(url, { redirect: "manual", headers: { "sec-purpose": "prefetch" } });
    expect(pre.status).toBe(503);
    expect(pre.headers.get("set-cookie")).toBeNull();
    const real = await fetch(url, { redirect: "manual" });
    expect(real.status).toBe(303);
  });

  test("refuses the page without a session or with a guessed token", async () => {
    expect((await fetch(`${base}/`)).status).toBe(401);
    expect((await fetch(`${base}/?t=guess`)).status).toBe(401);
  });

  test("serves the page with the session, behind a strict CSP", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  test("refuses the API and this Mac's own answers without a session", async () => {
    expect((await fetch(`${base}/api/hello`)).status).toBe(401);
    expect((await fetch(`${base}/local/host`)).status).toBe(401);
    expect((await fetch(`${base}/local/link`)).status).toBe(401);
  });

  test("refuses a forged cookie", async () => {
    expect((await get("/api/hello", { cookie: "lsim_session=forged" })).status).toBe(401);
  });
});

describe("Host and Origin", () => {
  test("refuses a wrong Host even with a valid session (DNS rebinding)", async () => {
    const res = await get("/api/hello", { host: `attacker.example:${proxy.server.port}` });
    expect(res.status).toBe(421);
  });

  test("refuses a request from another Origin", async () => {
    const res = await get("/api/hello", { origin: "http://attacker.example" });
    expect(res.status).toBe(403);
  });

  test("refuses a state-changing request with no Origin", async () => {
    const res = await fetch(`${base}/api/anything`, { method: "POST", headers: { cookie } });
    expect(res.status).toBe(403);
  });

  test("refuses a cross-site fetch", async () => {
    expect((await get("/api/hello", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  test("only listens on loopback", () => {
    expect(proxy.server.hostname).toBe("127.0.0.1");
  });
});

describe("forwarding to the rig", () => {
  test("a same-origin API call reaches the rig over mTLS", async () => {
    const res = await get("/api/hello", { origin });
    expect(res.status).toBe(200);
    // The rig is told which Mac is asking, on a request and on the stream.
    expect(await res.json()).toEqual({ rig: "rig-alpha", from: "primary-bravo" });
  });

  test("refuses an oversized body, except a build on the install path", async () => {
    const post = (path: string) =>
      fetch(`${base}${path}`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "x".repeat(70 * 1024),
      });
    expect((await post("/api/x")).status).toBe(413);
    expect((await post("/api/devices/x/boot")).status).toBe(413);
    const build = await post("/api/devices/Pixel_8/install");
    expect(await build.json()).toEqual({ bytes: 70 * 1024 });
    // fetch rewrites Content-Length, so the over-limit claim goes over a raw socket.
    const sock = await Bun.connect({
      hostname: "127.0.0.1",
      port: Number(new URL(base).port),
      socket: {
        data(_s, d) {
          reply += d;
        },
      },
    });
    let reply = "";
    sock.write(
      `POST /api/devices/Pixel_8/install HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${origin}\r\nCookie: ${cookie}\r\nContent-Length: ${LIMITS.installBytes + 1}\r\n\r\nPK`,
    );
    await Bun.sleep(100);
    expect(reply).toMatch(/^HTTP\/1\.1 413/);
    sock.end();
  });
});

describe("stream WebSocket", () => {
  test("refuses an upgrade from another Origin", async () => {
    const { opened } = await openWs({ cookie, origin: "http://attacker.example" });
    expect(opened).toBe(false);
  });

  test("refuses an upgrade without a session", async () => {
    const { opened } = await openWs({ origin });
    expect(opened).toBe(false);
  });

  test("relays a ping to the rig and the pong back", async () => {
    const { ws, opened } = await openWs({ cookie, origin });
    expect(opened).toBe(true);
    const reply = new Promise<string>((r) => {
      ws.onmessage = (e) => {
        if (typeof e.data === "string") r(e.data);
      };
    });
    ws.send(JSON.stringify({ type: "ping", id: 42 }));
    expect(JSON.parse(await reply)).toEqual({ type: "pong", id: 42 });
    expect(streamFrom).toBe("primary-bravo");
    ws.close();
  });

  test("closes on an unknown message type before it reaches the rig", async () => {
    const { ws } = await openWs({ cookie, origin });
    const code = new Promise<number>((r) => {
      ws.onclose = (e) => r(e.code);
    });
    ws.send(JSON.stringify({ type: "shell", cmd: "id" }));
    expect(await code).toBe(1008);
  });
});

describe("viewer assets", () => {
  test("are served only with a session", async () => {
    expect((await fetch(`${base}/main.js`)).status).toBe(401);
    const res = await get("/main.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("an unknown path is a 404", async () => {
    expect((await get("/nope.js")).status).toBe(404);
  });
});

describe("video relay", () => {
  test("the browser gets only valid frames, starting at a key frame", async () => {
    const { ws } = await openWs({ cookie, origin });
    ws.binaryType = "arraybuffer";
    const frames: boolean[] = [];
    await new Promise<void>((resolve) => {
      ws.onmessage = (e) => {
        if (typeof e.data === "string") return;
        const f = decodeVideoFrame(e.data as ArrayBuffer);
        frames.push(f.ok && f.value.key);
        resolve();
      };
    });
    await Bun.sleep(30); // anything else that was going to arrive
    expect(frames).toEqual([true]);
    ws.close();
  });
});
