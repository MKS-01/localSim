# localSim wire protocol

The contract between the `lsim` proxy (primary) and `lsimd` (rig). Source of truth:
`packages/protocol/src/index.ts`. Within a protocol version every change is additive-only.

**Version 1.**

## Transport

- `lsimd` listens on one concrete IP (the bridge address), never a wildcard.
- Every connection is mutual TLS 1.3. Each side trusts only the other's pinned certificate.
  Pairing (M1) exchanges them; until then the spike pins them by hand.
- The browser never connects to `lsimd`. It talks to the `lsim` proxy on `127.0.0.1`,
  which holds the keys and forwards `/api/<path>` to `lsimd`'s `/v1/<path>` and
  `/ws/stream` to `/v1/stream`.

## Limits

| Limit | Bytes |
|---|---|
| JSON control message, either direction | 65,536 |
| HTTP request body the proxy forwards | 65,536 |
| Binary video frame (header + one access unit) | 2,097,152 |

A message over a limit is refused before it is parsed.

## HTTP

### `GET /v1/hello`

```json
{ "protocol": 1, "daemon": "lsimd", "version": "0.0.0", "rig": "rig-alpha" }
```

`rig` is a callsign (`^[a-z][a-z0-9-]{0,31}$`), never the hostname. Unknown keys are
refused.

## WebSocket `/v1/stream`

Text messages are JSON control messages. Binary messages are video frames, rig → primary.

### Video frame (binary)

| Bytes | Field |
|---|---|
| 0 | kind: `1` = video. Any other value is refused. |
| 1 | flags: bit 0 = key frame (decodable alone, carries SPS and PPS). Other bits must be 0. |
| 2–9 | capture time on the rig, microseconds since the Unix epoch, big-endian unsigned |
| 10– | one H.264 access unit, Annex-B (start-code delimited) |

- Baseline profile, no B-frames. The SPS carries a VUI with `max_num_reorder_frames = 0`,
  so a decoder shows each frame the moment it is decoded (VideoToolbox writes no VUI;
  `lsimd` adds one).
- A new viewer's first frame is a key frame. A viewer that falls behind (over 512 KiB
  unsent) has frames dropped, not queued, and resumes at the next key frame. The proxy
  applies the same rule on its hop to the browser and drops any frame that fails to parse.

| `type` | Direction | Fields |
|---|---|---|
| `ping` | primary → rig | `id`: non-negative integer |
| `pong` | rig → primary | `id`: the ping's `id` |

An unknown `type`, an extra key, non-JSON or an oversized message closes the socket with
code `1008` (policy violation). The proxy applies the same check before forwarding, so
junk never reaches the rig.

## Browser ↔ proxy (not part of the wire contract)

Recorded here because it guards the wire. The proxy refuses, in order:

1. a `Host` other than `127.0.0.1:<port>` or `localhost:<port>` → `421` (DNS rebinding);
2. an `Origin` other than those, or a missing `Origin` on a WebSocket upgrade or a
   non-GET request → `403` (CSRF); `Sec-Fetch-Site: cross-site` → `403`;
3. no valid session cookie → `401`. The cookie (`HttpOnly; SameSite=Strict`) is set only
   by opening the single-use launch URL that `lsim open` prints.
