# localSim wire protocol

The contract between the `lsim` proxy (primary) and `lsimd` (rig). Source of truth:
`packages/protocol/src/index.ts`. Within a protocol version every change is additive-only.

**Version 1.**

## Transport

- `lsimd` listens on concrete IPs, never a wildcard: the bridge address, and only with
  `--lan` the rig's local-network addresses too (it refuses them otherwise). One listener
  per address, at most 4, all with the same TLS and the same pinned peers, so a Mac on the
  cable and a Mac on the network can both connect. One bad address stops it before any
  listener opens.
- Every connection is mutual TLS 1.3. Each side trusts only the other's pinned certificate.
  Pairing (M1) exchanges them; until then `lsim pin` swaps them. Each primary is pinned
  under its own callsign, so several can share one rig.
- A primary sends `x-lsim-from: <callsign>` on each request and on the stream upgrade, and
  the audit log records it as `by`. It is a label from a peer that already passed mutual
  TLS, not a second proof of identity; a name that is not a pinned peer's is dropped.
- A rig serves at most `--max-primaries` pinned Macs (default 2); more pinned certificates
  stop `lsimd`. With `--lan` it announces `_lsim._tcp` over Bonjour with TXT `rig=<callsign>`
  and `v=1` and its port, nothing else. An announcement only says where to look.
- The browser never connects to `lsimd`. It talks to the `lsim` proxy on `127.0.0.1`,
  which holds the keys and forwards `/api/<path>` to `lsimd`'s `/v1/<path>` and
  `/ws/stream` to `/v1/stream`. Request bodies are capped at 64 KiB, except a build on
  `/api/devices/:avd/install`, which is streamed through, never buffered. The proxy
  answers two paths itself, behind the same session: `GET /local/link` → `{ "via":
  "cable" | "Wi-Fi" | "Ethernet" | "network" | null }`, and `GET /local/host` → `{ cpu,
  memory: HostMemory | null }` for the primary's own CPU and memory.
- The rig's certificate names every address it is reached at (`subjectAltName`); `lsim
  pin --lan` re-issues it from the same key to add its network addresses.

## Limits

| Limit | Bytes |
|---|---|
| JSON control message, either direction | 65,536 |
| HTTP request body the proxy forwards | 65,536 |
| Binary video frame (header + one access unit) | 2,097,152 |
| Build upload, `POST /v1/devices/:avd/install` only | 536,870,912 |

A message over a limit is refused before it is parsed.

## HTTP

### `GET /v1/hello`

```json
{ "protocol": 1, "daemon": "lsimd", "version": "0.0.0", "rig": "rig-alpha" }
```

`rig` is a callsign (`^[a-z][a-z0-9-]{0,31}$`), never the hostname. Unknown keys are
refused.

### `GET /v1/devices`

```json
{
  "devices": [
    { "avd": "Pixel_8", "name": "Pixel 8", "platform": "android",
      "api": 36, "abi": "arm64-v8a", "state": "off" }
  ],
  "active": null
}
```

The rig's Android virtual devices. `avd` matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`;
`state` is `off`, `booting`, `running` or `stopping`. Nothing boots on its own: every
device is `off` until a `boot`. `active` is the device most recently shown, where a new
viewer starts, or `null`. Each viewer then picks its own over the stream (`select` below).
A foldable also carries `postures`: the ones its hinge sensor defines, from `closed`,
`half` and `open`. The field is absent on a device that does not fold.

A real phone on a USB cable also appears here, with `kind: "usb"` (absent means an
emulator) and an `avd` of `usb-` plus 8 hex digits, a hash of its serial: the serial
itself never leaves the rig. It is `running` when adb has it authorized and `off`
otherwise, and then `detail` says why in words. `boot` and `stop` on it are refused.

### `POST /v1/devices/:avd/<action>`

No body, except `install`. Every answer is `{ "ok": boolean, "text": string ≤ 500 }`.

| Action | Does | Audited |
|---|---|---|
| `boot` | Starts the emulator headless, as `_lsim`; answers at once, `state` shows `booting` until Android has booted | `device.boot` |
| `stop` | Stops it; if it was on the stream, the stream shows nothing | `device.stop` |
| `select` | The older way: shows a running device on every connected viewer, each getting a `device` message and a key frame. A viewer now chooses for itself with the stream's `select` message | no |
| `install` | Body: one APK, `Content-Length` required, at most 512 MiB, streamed to a private file, checked for the zip signature, installed with `adb install -r -t`, then deleted | `install` |

`boot` also checks the rig's memory (see `GET /v1/activity`). At the most the rig holds it
answers `409` and refuses, even with `?confirm=1`, and audits the refusal. Between
comfortable and the most it answers `409` with `"confirm": true` (an optional field on any
action answer) and does nothing until the request is repeated with `?confirm=1`.

Refusals: an unknown AVD → `404`; a device in the wrong state → `409`; `install` without
`Content-Length` → `411`, over the limit → `413`, not a zip → `415`.

### `GET /v1/activity`

What the rig is doing now, for the Activity page, which polls it every 1, 2 or 5 s while
open. Nothing else polls it. `rig`, then:

- `hardware`: `chip`, `gpuCores`, `p` and `e` (`pct`, `mhz`, `cores`), `gpu` (`pct`,
  `mhz`), `power` (`cpuW`, `gpuW`, `mediaW`, `totalW`), `tempC`, `fansRpm`. From macmon, which
  lsimd runs only while someone polls (it stops 6 s after the last request). `null` where
  macmon is not installed.
- `memory`: the same `HostMemory` as `/v1/rig`.
- `capacity`: `running`, `comfortable`, `max` emulators, and the numbers behind them
  (`footprintBytes`, `baselineBytes`, `reserveBytes`, `devicesBytes`, `totalBytes`). The sum
  is in `docs/PLAN.md`.
- `workloads` (at most 32): `id`, `name`, `kind` (`emulator`, `usb`, `build`, `system`),
  `state`, `memBytes`, `cpuPct` (of one core), `gpuPct`, `stream` (`fps`, `mbps`, only
  for the device on the stream), `upS`. Only localSim's own workloads are named; everything
  else on the Mac is one `system` row. No serials, users, paths or process names.

### `GET /v1/rig`

The rig's callsign, `version`, key fingerprint (`key`, SHA-256 as colon-separated hex),
`uptimeS`, `source`, `cpu` (0–1, the 1-minute load average over all cores),
`memUsedBytes`, `memTotalBytes`, `peers` (`{ name, key }`: callsign and fingerprint
only), and `activity`: up to 50 audit entries `{ t, action, target, ok, by? }` (`by` is the pinned
primary's callsign, absent on older entries), newest first.

Added in M0 step 5, both optional (an older lsimd leaves them out):

- `memory`: a `HostMemory`, `{ totalBytes, appBytes, wiredBytes, compressedBytes,
  cachedBytes, swapUsedBytes, pressure }`, split as Activity Monitor does (app = anonymous
  − purgeable, cached = file-backed + purgeable; used = app + wired + compressed).
  `pressure` is `"normal" | "warn" | "critical"`, the kernel's
  `kern.memorystatus_vm_pressure_level`. When present, `memUsedBytes` is that used total.
- `emulators`: up to 64 `{ avd, name, running, usedBytes, configuredBytes }`.
  `usedBytes` is the emulator process's resident memory, null when off;
  `configuredBytes` is the AVD's `hw.ramSize`, null if unset.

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
- A new viewer's first frame is a key frame: `lsimd` replays the frames since the last
  key frame on connect, so a still screen shows at once. While the source is idle,
  `lsimd` repeats the last picture at 10 fps. A viewer that falls behind (over 512 KiB
  unsent) has frames dropped, not queued, and resumes at the next key frame. The proxy
  applies the same rule on its hop to the browser and drops any frame that fails to parse.

| `type` | Direction | Fields |
|---|---|---|
| `ping` | primary → rig | `id`: non-negative integer |
| `pong` | rig → primary | `id`: the ping's `id` |
| `touch` | primary → rig | `id`: finger 0–9; `x`, `y`: position as a fraction of the screen, 0–1; `down`: `true` while pressed, `false` on release |
| `key` | primary → rig | `key`: a web key name (`"a"`, `"Enter"`, `"GoBack"`, `"GoHome"`, `"AppSwitch"`), 1–24 printable ASCII characters |
| `rotate` | primary → rig | `to`: `"portrait"` or `"landscape"` |
| `posture` | primary → rig | `to`: `"closed"`, `"half"` or `"open"`. Foldables only; any other device answers with an error `notice`. Audited |
| `openUrl` | primary → rig | `url`: up to 2000 characters, a scheme then no whitespace, quotes, backslashes or backticks |
| `app` | primary → rig | `action`: `launch`, `stop`, `clear` or `uninstall`; `package`: an Android application id (dot-separated identifiers, ≤ 128 chars) |
| `notice` | rig → primary | `level`: `info` or `error`; `text`: ≤ 500 characters. The answer to one `rotate`, `posture`, `openUrl` or `app`, sent to the viewer that asked; also sent to every viewer when the video source stops |
| `select` | primary → rig | `avd`: a running device to show on this connection only, or `null` for none. Others are unaffected. The answer is a `device` message; if the device is not running or can't open, a `notice` with the reason, and the viewer stays where it was |
| `device` | rig → primary | `avd`: the device this connection now shows, or `null`. Sent on connect (when the rig serves devices) and on every change |
| `drive` | rig → primary | `allowed`: whether this connection may drive the device it shows. Sent only when it changes (a connection may drive until told otherwise). A Mac on the cable drives a device before a Mac on the network does: while one is watching it, the others get `false`, and their `touch`, `key`, `rotate`, `posture`, `openUrl` and `app` are dropped (the actions answer with an error `notice`) |
| `log` | rig → primary | `lines`: up to 200 of `{ t, level, tag, pid, msg }`: `t` ms since the epoch (device clock), `level` one of `V D I W E F`, `tag` ≤ 64 chars, `msg` ≤ 1000 chars (the rig cuts longer ones) |

Touch coordinates are fractions so the viewer needs no device size; `lsimd` scales them
to the device's pixels, following the picture's orientation. Input and actions go only
to the device this connection shows. Each device has one session however many viewers
watch it, and it closes when the last one leaves; a new viewer starts on the device shown
last. No message can carry a command or a file: `openUrl` and
`app` values are checked against the patterns above at the proxy and again in `lsimd`
before they are single-quoted into the device's shell. `app` and `openUrl` are written to
the rig's audit log (time, action, target, result).

`lsimd` sends `log` batches every 100 ms and replays its last 500 lines to a viewer that
connects. When the device rotates or folds, the picture changes shape and the stream restarts at
the new size with a key frame. A viewer that sends `log`, `notice`, `device` or `drive` is
closed with `1008`.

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
