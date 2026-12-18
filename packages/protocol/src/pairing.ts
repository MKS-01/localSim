import { z } from "zod";

/** Where `lsim pair --on-rig` listens, for its two minutes. lsimd's own port is never unpinned. */
export const PAIR_PORT = 7413;
export const PAIR_VERSION = 1;

export const PAIR_LIMITS = {
  /** Largest pairing message, in bytes. An RSA-4096 public key is the biggest part. */
  messageBytes: 4096,
  /** How long the rig keeps pairing open. */
  windowMs: 120_000,
  /** Wrong codes typed, and separately codes handed out, before the window closes. */
  tries: 3,
} as const;

const Callsign = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
/** A public key line without its comment, so no name or email crosses. */
export const SshKey = z
  .string()
  .regex(/^(ssh-ed25519|ecdsa-sha2-nistp256|ssh-rsa) [A-Za-z0-9+/]{40,1000}={0,2}$/);
const Hex32 = z.string().regex(/^[0-9a-f]{64}$/);

/** Mac → rig, first: who is asking, and the SSH key it wants let in. */
export const PairHello = z.strictObject({
  type: z.literal("pair.hello"),
  v: z.literal(PAIR_VERSION),
  name: Callsign,
  sshKey: SshKey,
});
export type PairHello = z.infer<typeof PairHello>;

/** Rig → Mac: who the rig is, and a commitment to the nonce it will reveal. */
export const PairOffer = z.strictObject({
  type: z.literal("pair.offer"),
  v: z.literal(PAIR_VERSION),
  rig: Callsign,
  /** The account on the rig that SSH logs in as. */
  account: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,31}$/),
  /** The rig's SSH host key, so the Mac never has to trust a first connection. */
  hostKey: SshKey,
  commit: Hex32,
});
export type PairOffer = z.infer<typeof PairOffer>;

/** Mac → rig: the Mac's nonce, sent only once it holds the rig's commitment. */
export const PairNonce = z.strictObject({ type: z.literal("pair.nonce"), nonce: Hex32 });
/** Rig → Mac: the nonce it committed to. Both sides can now work out the code. */
export const PairReveal = z.strictObject({ type: z.literal("pair.reveal"), nonce: Hex32 });
/** Rig → Mac: how it ended. A label only: the user confirms on the Mac as well. */
export const PairResult = z.strictObject({
  type: z.literal("pair.result"),
  ok: z.boolean(),
  /** Printable only: it reaches a terminal before anyone has vouched for the sender. */
  text: z.string().regex(/^[ -~]{0,200}$/),
});
export type PairResult = z.infer<typeof PairResult>;
