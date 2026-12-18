/**
 * Pairing by a typed code: Bluetooth's numeric comparison, with the code typed on the rig
 * instead of compared by eye. Keys cross first, the rig commits to its nonce, the Mac sends
 * its own, then the rig reveals. Because neither side can pick a nonce after seeing the
 * other's, a machine in the middle has one blind guess in a million per exchange.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  PAIR_LIMITS,
  PAIR_VERSION,
  PairHello,
  PairNonce,
  PairOffer,
  PairResult,
  PairReveal,
} from "@localsim/protocol";
import type { ServerWebSocket } from "bun";
import { type Identity, pairingServerOptions } from "./mtls.ts";

type Terms = Pick<PairHello, "name" | "sshKey"> & Pick<PairOffer, "rig" | "account" | "hostKey">;

// JSON arrays keep field boundaries, so no two different inputs hash the same bytes.
const sha256 = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest();
const terms = (t: Terms) =>
  sha256("lsim-pair-terms-1", t.name, t.sshKey, t.rig, t.account, t.hostKey).toString("hex");
const commitment = (t: Terms, rigNonce: string) =>
  sha256("lsim-pair-commit-1", terms(t), rigNonce).toString("hex");

/** The 6 digits: they change if any key, name or nonce differs between the two sides. */
export function pairingCode(t: Terms, macNonce: string, rigNonce: string): string {
  const n = sha256("lsim-pair-code-1", terms(t), macNonce, rigNonce).readUIntBE(0, 6);
  return String(n % 1_000_000).padStart(6, "0");
}

const nonce = () => randomBytes(32).toString("hex");
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A message as JSON, or null when it is too big, not text or not JSON. */
function decode(data: unknown): unknown {
  if (typeof data !== "string" || Buffer.byteLength(data) > PAIR_LIMITS.messageBytes) return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

export interface PairingOptions {
  /** Concrete addresses to listen on; never a wildcard. */
  binds: readonly string[];
  port: number;
  /** A certificate made for this window and thrown away after it. */
  throwaway: Identity;
  rig: string;
  account: string;
  hostKey: string;
  /** Asks the person at the rig for the code the Mac shows. Rejects or is ignored once aborted. */
  askCode(name: string, triesLeft: number, signal: AbortSignal): Promise<string>;
  /** Lets the Mac in. Called only after the right code, at most once. */
  accept(mac: PairHello): Promise<void>;
  /** Called for every wrong code. */
  refused?(name: string): void;
  windowMs?: number;
}

export type PairingOutcome =
  | { ok: true; name: string }
  | { ok: false; why: "expired" | "tries" | "failed" | "stopped"; error?: string };

interface Session {
  abort: AbortController;
  hello?: PairHello;
  rigNonce: string;
  revealed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** Opens pairing on the rig: one Mac at a time, until one is paired or the window closes. */
export function openPairing(o: PairingOptions) {
  for (const bind of o.binds) {
    if (bind === "0.0.0.0" || bind.includes(":")) throw new Error("pairing: bind one IPv4 address");
  }
  if (o.binds.length === 0) throw new Error("pairing: no address to listen on");

  const { promise: done, resolve } = Promise.withResolvers<PairingOutcome>();
  let current: ServerWebSocket<Session> | null = null;
  let revealed = 0;
  let wrong = 0;
  let over = false;
  let accepting = false;

  const finish = async (outcome: PairingOutcome) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    current?.data.abort.abort();
    // Long enough for the last message to leave before the port closes.
    await Bun.sleep(150);
    for (const s of servers) s.stop(true);
    resolve(outcome);
  };
  const timer = setTimeout(() => {
    if (current) say(current, false, "The two minutes are up.");
    void finish({ ok: false, why: "expired" });
  }, o.windowMs ?? PAIR_LIMITS.windowMs);

  const say = (ws: ServerWebSocket<Session>, ok: boolean, text: string) =>
    ws.send(JSON.stringify({ type: "pair.result", ok, text } satisfies PairResult));

  async function confirm(ws: ServerWebSocket<Session>, mac: PairHello, code: string) {
    const { signal } = ws.data.abort;
    while (!signal.aborted && !over) {
      const typed = await o.askCode(mac.name, PAIR_LIMITS.tries - wrong, signal);
      if (signal.aborted || over) return;
      if (same(typed.replace(/\s/g, ""), code)) {
        // The window must not close halfway through letting the Mac in.
        clearTimeout(timer);
        accepting = true;
        await o.accept(mac);
        say(ws, true, "Paired.");
        return finish({ ok: true, name: mac.name });
      }
      wrong += 1;
      o.refused?.(mac.name);
      if (wrong >= PAIR_LIMITS.tries) {
        say(ws, false, "Too many wrong codes.");
        return finish({ ok: false, why: "tries" });
      }
    }
  }

  function onMessage(ws: ServerWebSocket<Session>, raw: unknown) {
    const s = ws.data;
    if (over || ws !== current) return ws.close();
    const msg = decode(raw);
    if (!s.hello) {
      const hello = PairHello.safeParse(msg);
      if (!hello.success) return ws.close(1008, "unexpected message");
      s.hello = hello.data;
      const t = { ...hello.data, rig: o.rig, account: o.account, hostKey: o.hostKey };
      ws.send(
        JSON.stringify({
          type: "pair.offer",
          v: PAIR_VERSION,
          rig: o.rig,
          account: o.account,
          hostKey: o.hostKey,
          commit: commitment(t, s.rigNonce),
        } satisfies PairOffer),
      );
      return;
    }
    const mine = PairNonce.safeParse(msg);
    if (!mine.success || s.revealed) return ws.close(1008, "unexpected message");
    s.revealed = true;
    revealed += 1;
    clearTimeout(s.timer);
    ws.send(JSON.stringify({ type: "pair.reveal", nonce: s.rigNonce }));
    const t = { ...s.hello, rig: o.rig, account: o.account, hostKey: o.hostKey };
    confirm(ws, s.hello, pairingCode(t, mine.data.nonce, s.rigNonce)).catch((e: Error) => {
      // A prompt cut short is not a failure; a failed accept always is.
      if (s.abort.signal.aborted && !accepting) return;
      say(ws, false, "The rig could not finish pairing.");
      void finish({ ok: false, why: "failed", error: e.message });
    });
  }

  const servers: ReturnType<typeof Bun.serve>[] = [];
  try {
    for (const hostname of o.binds) {
      servers.push(
        Bun.serve<Session>({
          hostname,
          port: o.port,
          tls: pairingServerOptions(o.throwaway),
          maxRequestBodySize: 1024,
          fetch(req, server) {
            // lsim never sends an Origin; a web page always does.
            if (req.headers.has("origin")) return new Response("refused", { status: 403 });
            if (new URL(req.url).pathname !== "/v1/pair")
              return new Response(null, { status: 404 });
            // One Mac at a time; the others keep trying until the slot is free.
            if (current || over) return new Response("busy", { status: 503 });
            const data = { abort: new AbortController(), rigNonce: nonce(), revealed: false };
            return server.upgrade(req, { data })
              ? undefined
              : new Response("refused", { status: 400 });
          },
          websocket: {
            maxPayloadLength: PAIR_LIMITS.messageBytes,
            open(ws) {
              if (current || over) return ws.close(1013, "busy");
              current = ws;
              // A peer that stalls before its code must not hold the window.
              ws.data.timer = setTimeout(() => ws.close(1008, "too slow"), 10_000);
            },
            message: onMessage,
            close(ws) {
              clearTimeout(ws.data.timer);
              ws.data.abort.abort();
              if (ws !== current) return;
              current = null;
              // Reconnecting buys a fresh guess at the code, so exchanges are counted too.
              if (revealed >= PAIR_LIMITS.tries && !accepting)
                void finish({ ok: false, why: "tries" });
            },
          },
        }),
      );
    }
  } catch (e) {
    clearTimeout(timer);
    for (const s of servers) s.stop(true);
    throw e;
  }

  return {
    port: servers[0]?.port ?? o.port,
    done,
    stop: () => finish({ ok: false, why: "stopped" }),
  };
}

/**
 * The Mac's side: runs the exchange once and returns the code to show. Nothing here is
 * trusted until the user has typed the code on the rig and confirmed on this Mac.
 */
export async function startPairing(
  url: string,
  self: Pick<PairHello, "name" | "sshKey">,
): Promise<{ offer: PairOffer; code: string; result: Promise<PairResult>; close(): void }> {
  // No certificate check: no key is pinned yet, and the code covers every key exchanged.
  const ws = new WebSocket(url, { tls: { rejectUnauthorized: false } });
  const inbox: unknown[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  ws.onmessage = (e) => {
    if (inbox.length < 8) inbox.push(decode(e.data));
    wake?.();
  };
  ws.onerror = () => {};
  ws.onclose = () => {
    closed = true;
    wake?.();
  };
  const next = async (ms: number) => {
    const timer = setTimeout(() => ws.close(), ms);
    try {
      while (inbox.length === 0) {
        if (closed) throw new Error("The rig closed the connection.");
        await new Promise<void>((r) => {
          wake = r;
        });
      }
      return inbox.shift();
    } finally {
      clearTimeout(timer);
    }
  };
  const unexpected = () => new Error("The rig sent something unexpected; pairing stopped.");

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new PairingUnreachable()), 3000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      wake = () => {
        clearTimeout(timer);
        if (closed) reject(new PairingUnreachable());
      };
    });
    ws.send(JSON.stringify({ type: "pair.hello", v: PAIR_VERSION, ...self } satisfies PairHello));
    const offer = PairOffer.safeParse(await next(10_000));
    if (!offer.success) throw unexpected();
    const macNonce = nonce();
    ws.send(JSON.stringify({ type: "pair.nonce", nonce: macNonce }));
    const reveal = PairReveal.safeParse(await next(10_000));
    if (!reveal.success) throw unexpected();
    const t = { ...self, ...offer.data };
    if (!same(commitment(t, reveal.data.nonce), offer.data.commit)) {
      throw new Error("The rig changed its answer partway through; pairing stopped.");
    }
    const result = next(PAIR_LIMITS.windowMs + 10_000).then((m) => {
      const r = PairResult.safeParse(m);
      if (!r.success) throw unexpected();
      return r.data;
    });
    return {
      offer: offer.data,
      code: pairingCode(t, macNonce, reveal.data.nonce),
      result,
      close: () => ws.close(),
    };
  } catch (e) {
    ws.close();
    throw e;
  }
}

/** Nothing is listening yet: worth another try while the user opens pairing on the rig. */
export class PairingUnreachable extends Error {
  constructor() {
    super("The rig is not open for pairing.");
    this.name = "PairingUnreachable";
  }
}
