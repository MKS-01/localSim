import { z } from "zod";

/** Bumped only for a breaking change; within a version the contract is additive-only. */
export const PROTOCOL_VERSION = 1;

export const LIMITS = {
  /** Largest JSON control message, in bytes, either direction. */
  controlMessageBytes: 64 * 1024,
  /** Largest HTTP request body the proxy forwards to the rig. */
  requestBodyBytes: 64 * 1024,
} as const;

/** GET /v1/hello: who the daemon is. Machines are named by callsign, never hostname. */
export const Hello = z.strictObject({
  protocol: z.literal(PROTOCOL_VERSION),
  daemon: z.literal("lsimd"),
  version: z.string().max(32),
  rig: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
});
export type Hello = z.infer<typeof Hello>;

const Ping = z.strictObject({ type: z.literal("ping"), id: z.number().int().nonnegative() });
const Pong = z.strictObject({ type: z.literal("pong"), id: z.number().int().nonnegative() });

/** JSON messages on the /v1/stream WebSocket. Video frames will travel as binary messages. */
export const ControlMessage = z.discriminatedUnion("type", [Ping, Pong]);
export type ControlMessage = z.infer<typeof ControlMessage>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Size-check, then JSON-parse, then schema-check. Unknown types and extra keys are refused. */
export function parseControl(raw: string | ArrayBuffer | Uint8Array): ParseResult<ControlMessage> {
  if (typeof raw !== "string") return { ok: false, reason: "control messages are text" };
  if (new TextEncoder().encode(raw).byteLength > LIMITS.controlMessageBytes) {
    return { ok: false, reason: "message too large" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "not JSON" };
  }
  const r = ControlMessage.safeParse(json);
  return r.success ? { ok: true, value: r.data } : { ok: false, reason: "unknown or malformed" };
}
