# mac-mobile-lab wire protocol

The contract between the `mml` proxy (a Mac) and `mmld` (rig). Source of truth:
`packages/protocol/src/index.ts`. Within a protocol version every change is additive-only.

**Version 1.**

## Overview

Three hops carry a device's screen to a browser tab. Only the middle one is this contract.

| Hop | Carries | Protection |
|---|---|---|
| Browser ↔ `mml` proxy, on `127.0.0.1` | The viewer's page and `/api/*`, `/ws/stream` | Host and Origin checks, a `SameSite=Strict` session cookie (see the last section) |
| **Proxy ↔ `mmld`, this document** | HTTPS requests and one WebSocket, `/v1/*` | Mutual TLS 1.3, both keys pinned, every message schema-checked with a size limit |
| `mmld` ↔ the device | adb, the emulator's gRPC and scrcpy-server on the rig's loopback; `simctl` and `mml-helper` as subprocesses for iOS | Never leaves the rig; runs as `_mml` |

Two kinds of traffic share the link. **Request and answer** (HTTP) lists devices, boots and stops
them, installs a build and reads the rig's state. **The stream** (one WebSocket per viewer)
carries video down and input, logs and notices both ways. Every viewer has its own stream and
its own device; see [One session, step by step](#one-session-step-by-step).

## Transport

- `mmld` listens on concrete IPs, never a wildcard: the bridge address, and only with
  `--lan` the rig's local-network addresses too (it refuses them otherwise). One listener
  per address, at most 4, all with the same TLS and the same pinned peers, so a Mac on the
  Thunderbolt and a Mac on the network can both connect. One bad address stops it before any
  listener opens.
- Every connection is mutual TLS 1.3. Each side trusts only the other's pinned certificate.
  `mml pin` swaps them over the SSH link that [pairing](#pairing) set up. Each Mac is pinned
  under its own callsign, so several can share one rig.
- A Mac sends `x-mml-from: <callsign>` on each request and on the stream upgrade, and
  the audit log records it as `by`. It is a label from a peer that already passed mutual
  TLS, not a second proof of identity; a name that is not a pinned peer's is dropped.
- A rig serves at most `--max-macs` pinned Macs (default 2); more pinned certificates
  stop `mmld`. With `--lan` it announces `_mml._tcp` over Bonjour with TXT `rig=<callsign>`
  and `v=1` and its port, nothing else. An announcement only says where to look.
- The browser never connects to `mmld`. It talks to the `mml` proxy on `127.0.0.1`,
  which holds the keys and forwards `/api/<path>` to `mmld`'s `/v1/<path>` and
  `/ws/stream` to `/v1/stream`. Request bodies are capped at 64 KiB, except a build on
  `/api/devices/:avd/install`, which is streamed through, never buffered. The proxy
  answers two paths itself, behind the same session: `GET /local/link` → `{ "via":
  "Thunderbolt" | "Wi-Fi" | "Ethernet" | "network" | null }`, and `GET /local/host` → `{ cpu,
  memory: HostMemory | null }` for the Mac's own CPU and memory.
- The rig's certificate names every address it is reached at (`subjectAltName`); `mml
  pin --lan` re-issues it from the same key to add its network addresses.

## Pairing

`mml pair --on-rig` opens a separate listener on port 7413, for 2 minutes. `mmld` is not
involved and never accepts an unpinned peer. It is TLS 1.3 with a throwaway certificate the Mac
cannot check; the typed code is what proves the two sides. One WebSocket, `/v1/pair`, JSON text,
at most 4096 bytes a message, one Mac at a time. A request with an `Origin`, an unknown or
out-of-order message, or a peer that stalls for 10 s before its code is refused.

| # | From | Message |
| --- | --- | --- |
| 1 | Mac | `{ type: "pair.hello", v: 1, name, sshKey }` |
| 2 | Rig | `{ type: "pair.offer", v: 1, rig, account, hostKey, commit }` |
| 3 | Mac | `{ type: "pair.nonce", nonce }` |
| 4 | Rig | `{ type: "pair.reveal", nonce }` |
| 5 | Rig | `{ type: "pair.result", ok, text }` |

Nonces are 32 random bytes in hex. Keys are public key lines without their comment. Each hash is
SHA-256 over a JSON array of strings, results in lowercase hex:

- `terms` = H(`"mml-pair-terms-1"`, name, sshKey, rig, account, hostKey)
- `commit` = H(`"mml-pair-commit-1"`, terms, rig nonce). The Mac checks it at step 4.
- code = the first 6 bytes of H(`"mml-pair-code-1"`, terms, Mac nonce, rig nonce) as a
  big-endian number, modulo 1,000,000, padded to 6 digits.

The Mac shows the code and the user types it on the rig. Three wrong codes, or three codes handed
out without a pairing, close the listener. `pair.result` is only a hint: the Mac saves nothing
until the user confirms that the rig's own screen says it paired. With `--lan` the rig announces
`_mml-pair._tcp` over Bonjour, with the same TXT as `_mml._tcp`, while the window is open.

## One session, step by step

What crosses the link when a Mac opens a device. `mml open` has already pinned the rig's
certificate, and the browser holds a session cookie for the proxy.

1. **Hello.** `GET /v1/hello` answers `{ "protocol": 1, "daemon": "mmld", ... }`. A proxy that
   sees another `protocol` stops. The header's "linked" state comes from this.
2. **List.** `GET /v1/devices` answers the devices and their `state`. Nothing runs until asked.
3. **Boot.** `POST /v1/devices/Pixel_8/boot`. Past comfortable the rig answers `409` with
   `{ "ok": false, "confirm": true, "text": "..." }`; the viewer asks, then repeats with
   `?confirm=1`. At the most it answers `409` and refuses, whatever is sent.
4. **Connect the stream.** The browser opens `/ws/stream`; the proxy opens `/v1/stream` to the
   rig with the same messages. The rig answers at once with a `device` message (where this
   Mac starts, `null` if nothing), then a key frame and recent logs if a device is shown.
5. **Choose a device.** The viewer sends `{ "type": "select", "avd": "Pixel_8" }`. Only this
   connection changes. The rig opens the device's session if no other Mac has, answers
   `{ "type": "device", "avd": "Pixel_8" }`, and sends a key frame, then video.
6. **Watch and drive.** Video frames arrive as binary messages. The viewer sends
   `{ "type": "touch", "id": 0, "x": 0.42, "y": 0.77, "down": true }`, `key`, `rotate`,
   `openUrl` and `app`. If a Mac on Thunderbolt is on the same device, this one is told
   `{ "type": "drive", "allowed": false }` and its input is dropped.
7. **Answers.** An action's result comes back to the viewer that asked, as
   `{ "type": "notice", "level": "info", "text": "..." }`, and is written to the audit log.
8. **Leave.** Closing the WebSocket takes the viewer off its device. When no viewer is left on
   a device, its session closes.

`ping` and `pong` run every second on each stream; a Mac that hears nothing for 5 s
reports the rig as not linked.

## Who may do what

Every pinned Mac is equal, except for one rule on a shared device.

| Action | Any pinned Mac | Only a Mac that may drive |
|---|---|---|
| `hello`, `devices`, `rig`, `activity`, watching a device | yes | |
| Boot, stop, install, `select` | yes (a boot is refused at the memory limit) | |
| `touch`, `key`, `rotate`, `posture`, `openUrl`, `app` | | yes |

A Mac may drive unless a Mac on Thunderbolt is on the same device and it is not. The rig
decides this per connection and says so with `drive`; the viewer's VIEW ONLY tag only
reflects it. An unpinned peer cannot connect at all: the TLS handshake fails.

## Compatibility

- Within version 1 a change only adds: a field, a message `type`, a route, an optional query
  parameter. Nothing is renamed, removed or made stricter.
- A message with an unknown `type` or an extra key is refused, and on the stream it closes the
  connection with `1008`. So a Mac and a rig on the same version always agree on every
  message either of them can send.
- A new message type is sent only to a peer that can have asked for it, or is safe to ignore.
  `drive` goes only to a connection on a shared device; `select` is sent only by the viewer.
- A change that cannot be additive makes version 2: `hello.protocol` says which, and a proxy
  refuses a rig whose `protocol` it does not know.
- One exception, before any release: on 2026-12-20 the project's rename changed `hello.daemon`,
  the `x-mml-from` header, the Bonjour services and the pairing labels, all from `lsim`. Nothing
  bridges the two: each side refuses the other at `hello`, so update both Macs together.
- `docs/PROTOCOL.md` changes in the same commit as `packages/protocol`.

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
{ "protocol": 1, "daemon": "mmld", "version": "0.0.0", "rig": "rig-alpha" }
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

The rig's devices. `avd` is a device's id, an AVD name for an emulator, and matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`;
`state` is `off`, `booting`, `running` or `stopping`. Nothing boots on its own: every
device is `off` until a `boot`. `active` is the device most recently shown, where a new
viewer starts, or `null`. Each viewer then picks its own over the stream (`select` below).
A foldable also carries `postures`: the ones its hinge sensor defines, from `closed`,
`half` and `open`. The field is absent on a device that does not fold.

A real phone on a USB cable also appears here, with `kind: "usb"` (absent means an
emulator) and an `avd` of `usb-` plus 8 hex digits, a hash of its serial: the serial
itself never leaves the rig. It is `running` when adb has it authorized and `off`
otherwise, and then `detail` says why in words. `boot` and `stop` on it are refused.

An iOS simulator has `platform: "ios"`, `kind: "simulator"`, `os` (such as `"iOS 27.0"`),
`api: null` and an `avd` of `ios-<name>-<version>`, such as `ios-iphone-17e-27.0`. Only a rig
with Xcode lists any. A viewer from before `"ios"` existed refuses the whole list, so update
mac-mobile-lab on every Mac before starting this `mmld` on a rig with Xcode.

### `POST /v1/devices/:avd/<action>`

No body, except `install`. Every answer is `{ "ok": boolean, "text": string ≤ 500 }`.

| Action | Does | Audited |
|---|---|---|
| `boot` | Starts the emulator or simulator headless, as `_mml`; answers at once, `state` shows `booting` until it is up | `device.boot` |
| `stop` | Stops it; if it was on the stream, the stream shows nothing | `device.stop` |
| `select` | The older way: shows a running device on every connected viewer, each getting a `device` message and a key frame. A viewer now chooses for itself with the stream's `select` message | no |
| `install` | Body: one APK, or for iOS a zip holding one simulator `.app`. `Content-Length` required, at most 512 MiB, streamed to a private file, checked for the zip signature, installed with `adb install -r -t` or `simctl install`, then deleted | `install` |

`boot` also checks the rig's memory (see `GET /v1/activity`). At the most the rig holds it
answers `409` and refuses, even with `?confirm=1`, and audits the refusal. Between
comfortable and the most it answers `409` with `"confirm": true` (an optional field on any
action answer) and does nothing until the request is repeated with `?confirm=1`.

Refusals: an unknown AVD → `404`; a device in the wrong state → `409`; `install` without
`Content-Length` → `411`, over the limit → `413`, not a zip → `415`.

An iOS zip is unpacked and checked first. These answer `409`: more than 2 GiB or 50,000
entries unpacked, a link that leaves the archive, not exactly one `.app`, or a build for a
real iPhone.

### `GET /v1/activity`

What the rig is doing now, for the Activity page, which polls it every 1, 2 or 5 s while
open. Nothing else polls it. `rig`, then:

- `hardware`: `chip`, `gpuCores`, `p` and `e` (`pct`, `mhz`, `cores`), `gpu` (`pct`,
  `mhz`), `power` (`cpuW`, `gpuW`, `mediaW`, `totalW`), `tempC`, `fansRpm`. From macmon, which
  mmld runs only while someone polls (it stops 6 s after the last request). `null` where
  macmon is not installed.
- `memory`: the same `HostMemory` as `/v1/rig`.
- `capacity`: `running`, `comfortable`, `max` devices (emulators and simulators), and the numbers behind them
  (`footprintBytes`, `baselineBytes`, `reserveBytes`, `devicesBytes`, `totalBytes`). The sum
  is in `docs/PLAN.md`.
- `workloads` (at most 32): `id`, `name`, `kind` (`emulator`, `simulator`, `usb`, `build`, `system`),
  `state`, `memBytes`, `cpuPct` (of one core), `gpuPct`, `stream` (`fps`, `mbps`, only
  for the device on the stream), `upS`. Only mac-mobile-lab's own workloads are named; everything
  else on the Mac is one `system` row. No serials, users, paths or process names.

### `GET /v1/rig`

The rig's callsign, `version`, key fingerprint (`key`, SHA-256 as colon-separated hex),
`uptimeS`, `source`, `cpu` (0–1, the 1-minute load average over all cores),
`memUsedBytes`, `memTotalBytes`, `peers` (`{ name, key }`: callsign and fingerprint
only), and `activity`: up to 50 audit entries `{ t, action, target, ok, by? }` (`by` is the pinned
the Mac's callsign, absent on older entries), newest first.

Added in M0 step 5, both optional (an older mmld leaves them out):

- `memory`: a `HostMemory`, `{ totalBytes, appBytes, wiredBytes, compressedBytes,
  cachedBytes, swapUsedBytes, pressure }`, split as Activity Monitor does (app = anonymous
  − purgeable, cached = file-backed + purgeable; used = app + wired + compressed).
  `pressure` is `"normal" | "warn" | "critical"`, the kernel's
  `kern.memorystatus_vm_pressure_level`. When present, `memUsedBytes` is that used total.
- `emulators`: up to 64 `{ avd, name, running, usedBytes, configuredBytes, expectedBytes? }`,
  simulators included. `usedBytes` is the emulator process's resident memory, or the summed
  footprint of a simulator's processes; null when off, and for a simulator's first minute.
  `configuredBytes` is the AVD's `hw.ramSize`, null if unset. `expectedBytes` is what a
  simulator, which has no configured size, is counted as until it is measured.

## WebSocket `/v1/stream`

Text messages are JSON control messages. Binary messages are video frames, rig → Mac.

### Video frame (binary)

| Bytes | Field |
|---|---|
| 0 | kind: `1` = video. Any other value is refused. |
| 1 | flags: bit 0 = key frame (decodable alone, carries SPS and PPS). Other bits must be 0. |
| 2–9 | capture time on the rig, microseconds since the Unix epoch, big-endian unsigned |
| 10– | one H.264 access unit, Annex-B (start-code delimited) |

- Baseline profile, no B-frames. The SPS carries a VUI with `max_num_reorder_frames = 0`,
  so a decoder shows each frame the moment it is decoded (VideoToolbox writes no VUI;
  `mmld` adds one).
- A new viewer's first frame is a key frame: `mmld` replays the frames since the last
  key frame on connect, so a still screen shows at once. While the source is idle,
  `mmld` repeats the last picture five times at 10 fps, then at 2 fps, with a key frame at
  least every 5 seconds or so. A viewer that falls behind (over 512 KiB
  unsent) has frames dropped, not queued, and resumes at the next key frame. The proxy
  applies the same rule on its hop to the browser and drops any frame that fails to parse.

| `type` | Direction | Fields |
|---|---|---|
| `ping` | Mac → rig | `id`: non-negative integer |
| `pong` | rig → Mac | `id`: the ping's `id` |
| `touch` | Mac → rig | `id`: finger 0–9; `x`, `y`: position as a fraction of the screen, 0–1; `down`: `true` while pressed, `false` on release |
| `key` | Mac → rig | `key`: a web key name (`"a"`, `"Enter"`, `"GoBack"`, `"GoHome"`, `"AppSwitch"`), 1–24 printable ASCII characters |
| `rotate` | Mac → rig | `to`: `"portrait"` or `"landscape"` |
| `posture` | Mac → rig | `to`: `"closed"`, `"half"` or `"open"`. Foldables only; any other device answers with an error `notice`. Audited |
| `openUrl` | Mac → rig | `url`: up to 2000 characters, a scheme then no whitespace, quotes, backslashes or backticks |
| `app` | Mac → rig | `action`: `launch`, `stop`, `clear` or `uninstall`; `package`: an Android application id or iOS bundle id (≤ 128 chars; the device's adapter applies its platform's own rule). iOS refuses `clear` |
| `notice` | rig → Mac | `level`: `info` or `error`; `text`: ≤ 500 characters. The answer to one `rotate`, `posture`, `openUrl` or `app`, sent to the viewer that asked; also sent to every viewer when the video source stops |
| `select` | Mac → rig | `avd`: a running device to show on this connection only, or `null` for none. Others are unaffected. The answer is a `device` message; if the device is not running or can't open, a `notice` with the reason, and the viewer stays where it was |
| `device` | rig → Mac | `avd`: the device this connection now shows, or `null`. Sent on connect (when the rig serves devices) and on every change |
| `drive` | rig → Mac | `allowed`: whether this connection may drive the device it shows. Sent only when it changes (a connection may drive until told otherwise). A Mac on Thunderbolt drives a device before a Mac on the network does: while one is watching it, the others get `false`, and their `touch`, `key`, `rotate`, `posture`, `openUrl` and `app` are dropped (the actions answer with an error `notice`) |
| `log` | rig → Mac | `lines`: up to 200 of `{ t, level, tag, pid, msg }`: `t` ms since the epoch (device clock), `level` one of `V D I W E F`, `tag` ≤ 64 chars, `msg` ≤ 1000 chars (the rig cuts longer ones) |

Touch coordinates are fractions so the viewer needs no device size; `mmld` scales them
to the device's pixels, following the picture's orientation. Input and actions go only
to the device this connection shows. Each device has one session however many viewers
watch it, and it closes when the last one leaves; a new viewer starts on the device shown
last. No message can carry a command or a file: `openUrl` and
`app` values are checked against the patterns above at the proxy and again in `mmld`
before they are single-quoted into the device's shell. `app` and `openUrl` are written to
the rig's audit log (time, action, target, result).

`mmld` sends `log` batches every 100 ms and replays its last 500 lines to a viewer that
connects. When the device rotates or folds, the picture changes shape and the stream restarts at
the new size with a key frame. A viewer that sends `log`, `notice`, `device` or `drive` is
closed with `1008`.

An unknown `type`, an extra key, non-JSON or an oversized message closes the socket with
code `1008` (policy violation). The proxy applies the same check before forwarding, so
junk never reaches the rig.

## Refusals

What a refusal looks like, so a client knows what it is looking at. The proxy answers `4xx`
before anything reaches the rig; the rig answers its own.

| Where | Code | Meaning |
|---|---|---|
| Proxy | `421` | The `Host` is not the proxy's own address |
| Proxy | `403` | Wrong or missing `Origin`, or a cross-site request |
| Proxy | `401` | No session cookie, or a launch link already used |
| Proxy | `411`, `413` | A body with no length, or over its limit (64 KiB, or 512 MiB for a build) |
| Proxy | `502` | The rig did not answer |
| Rig | `404` | No device by that name, or this rig has no device manager |
| Rig | `409` | The action cannot run: the device is not running, the rig is full, or `confirm` is needed |
| Rig | `415` | An install that is not an APK |
| Rig | `426` | `/v1/stream` without a WebSocket upgrade |
| Stream | close `1008` | A malformed or unknown message, a message in the wrong direction, or too large |
| Stream | close `1011` | The proxy could not reach the rig |
| TLS | handshake fails | The peer is not pinned, or the rig is reached at an address its certificate does not name |

Refusals of privileged actions (a boot at the limit, a bad install) are also written to the
rig's audit log.

## Browser ↔ proxy (not part of the wire contract)

Recorded here because it guards the wire. The proxy refuses, in order:

1. a `Host` other than `127.0.0.1:<port>` or `localhost:<port>` → `421` (DNS rebinding);
2. an `Origin` other than those, or a missing `Origin` on a WebSocket upgrade or a
   non-GET request → `403` (CSRF); `Sec-Fetch-Site: cross-site` → `403`;
3. no valid session cookie → `401`. The cookie (`HttpOnly; SameSite=Strict`) is set only
   by opening the single-use launch URL that `mml open` prints.
