export { DEFAULT_MAX_MACS, fingerprint, identityScript } from "./identity.ts";
export { type Identity, mtlsClientOptions, mtlsServerOptions } from "./mtls.ts";
export {
  openPairing,
  type PairingOptions,
  type PairingOutcome,
  PairingUnreachable,
  pairingCode,
  startPairing,
} from "./pairing.ts";
