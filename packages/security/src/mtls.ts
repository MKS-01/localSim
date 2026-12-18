import { constants } from "node:crypto";
import type { TLSOptions } from "bun";

/** PEM-encoded identity: a private key and its self-signed certificate. */
export interface Identity {
  key: string;
  cert: string;
}

// Bun's typed `secureOptions` is the only way to refuse TLS < 1.3 without casts;
// its untyped `minVersion` also works but must be the number 0x0304.
const NO_TLS_BELOW_1_3 =
  constants.SSL_OP_NO_TLSv1 | constants.SSL_OP_NO_TLSv1_1 | constants.SSL_OP_NO_TLSv1_2;

/**
 * Server TLS options for lsimd: mutual TLS 1.3, and only the pinned peers' certificates
 * are trusted. Passing `ca` replaces the public root store, so a cert from a public CA
 * is refused too.
 */
export function mtlsServerOptions(self: Identity, pinnedPeers: readonly string[]): TLSOptions {
  if (pinnedPeers.length === 0) {
    // An empty `ca` may fall back to the public roots; refuse to start instead.
    throw new Error("mtlsServerOptions: no pinned peers; refusing to start an open server");
  }
  return {
    key: self.key,
    cert: self.cert,
    ca: [...pinnedPeers],
    requestCert: true,
    rejectUnauthorized: true,
    secureOptions: NO_TLS_BELOW_1_3,
  };
}

/** Client TLS options for a Mac: present our identity, trust only the pinned rig. */
export function mtlsClientOptions(self: Identity, pinnedRig: string): TLSOptions {
  return {
    key: self.key,
    cert: self.cert,
    ca: pinnedRig,
    rejectUnauthorized: true,
    secureOptions: NO_TLS_BELOW_1_3,
  };
}

/**
 * Server TLS options for the pairing listener only: TLS 1.3 with a throwaway certificate and no
 * client certificate, since no key is trusted yet. The typed code is what proves the peer.
 */
export function pairingServerOptions(throwaway: Identity): TLSOptions {
  return { key: throwaway.key, cert: throwaway.cert, secureOptions: NO_TLS_BELOW_1_3 };
}
