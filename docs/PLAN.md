# mac-mobile-lab plan

Decision log and dated plan, newest first. Canvas with the reasoning, architecture
and wireframes: https://claude.ai/artifact/RnzZK1eH5EbDKJEefmQTwa

## 2026-12-20 · Devices page: a bench for what is running

### Decided

- **Running devices are cards on top; every device is a compact row below**, grouped as Android,
  iPhone and iPad (the user's pick from canvas boards 20 to 22). A rig with 14 devices showed 14
  equal cards and 14 Boot buttons. The room meter moved to the header of the bench, and the
  install bar stays at the bottom of the window and takes a drop anywhere on the page.
- Rejected for now: one table with a side rail, and a device list with a detail pane (scales
  furthest, but booting takes an extra click).
- **Running devices are one row that scrolls sideways past four**, in the order they were booted,
  so a boot never moves the list or a button under the cursor. Supersedes the wrapping grid.
- **One install at a time:** the whole page takes a drop, so a drop during an upload is ignored.
- **The user checked the layout on the rig**, before the fixes from the design review.

### Not yet

- The review fixes were checked against a fake rig only.
- Installing a real build from the new bar has not been checked.

## 2026-12-20 · The rig moved to the new name, paired with a code

- **Done on hardware** (the user ran the pairing and sudo steps): `mml pair` on a rig that
  rejected the Mac's SSH key, the move from `_lsim` to `_mml` (adb key backed up, `.android`
  copied), `mml rig setup`, `mml rig deploy` and the dashboard connecting.
- **Not checked yet:** a device boot and stream, the USB phone, iOS simulators (to be created
  again), and a new rig from start to finish. The old `_lsim` files are still on the rig.
- **A setup skill for AI assistants** (`mac-mobile-lab-setup`, the user's ask). Pairing stays
  with the person: the assistant never runs it.
- **`mml rig deploy` serves the emulators by default** (the user's call): from the menu it streamed
  the test pattern, so a new rig showed no devices. `--source test-pattern` still gives that.
- **`pair --on-rig` has its own menu row**: the menu could only start the Mac's half.

## 2026-12-20 · Renamed from localSim to mac-mobile-lab

### Decided

- **The project is mac-mobile-lab** (the user's call). `localSim` undersold it: the devices are not
  on the local Mac, and it runs emulators, phones and builds as well as simulators. The name
  says what it is and sits beside mac-mlx-cluster. Supersedes the name in the 2026-12-16 entry.
- **Everything is renamed, not only the title**: `mml`, `mmld`, `mml-helper`, `@mml/*`, `MML_*`,
  `mml.toml`, `~/.mml`, the `_mml` user and `/var/mml`, `_mml._tcp`, `x-mml-from` and the pairing
  labels. Entries below keep the old names (`lsim` is now `mml`), as history.
- **The wire names changed inside protocol 1**, a one-time exception to additive-only while
  nothing is released. Both Macs update together.
- **No compatibility code for the old names.** One rig exists, so the move is a list of steps in
  the `rig-ops` skill. `LSIM_MAX_PRIMARIES` and `LSIM_PRIMARY_IP` are dropped with it.
- Rejected: sparerig, devicehost, farboot, tugalong and other coined names (hard to remember, or
  the user disliked them); mac-device-lab ("device" could be any hardware); sparemac and simcast
  (existing products do something close).

- **The icon is a phone in a viewfinder** (the user's pick from six on canvas board 19): the
  device's screen, live in your browser. One file, `apps/viewer/src/icon.svg`, used by the README
  and the dashboard. The rules are in the design-system skill.

### Not yet

- The move had not been run on the rig (it has since: see the entry above).
- Parts of the plan canvas still have the old name. The GitHub repo and the local folder are renamed.
- npm, domains and trademarks were not checked. "Mac" is Apple's trademark.

## 2026-12-19 · Pairing with a typed code

### Decided

- **`lsim pair` replaces carrying keys and scripts between the Macs.** `lsim pair --on-rig` opens
  it at the rig; `lsim pair` on the Mac shows 6 digits. Supersedes the copied SSH key and the
  hand-written `~/.ssh/config` entry. The messages are in `docs/PROTOCOL.md`.
- **The digits are typed on the rig, not compared** (the user's call). Amends "both Macs show 6
  digits" in the 2026-12-17 entry: the maths is the same, but a typed code can't be approved
  without looking at the other Mac.
- **The Mac confirms too.** With a machine in the middle the rig refuses, but the Mac could
  still be told "paired". So the Mac saves nothing until the user says the rig's screen agrees.
- **The rig commits to its nonce first, and reconnects count as tries.** Without the first, keys
  could be searched for a matching code; without the second, a machine in the middle could
  reconnect until the codes matched.
- **Pairing carries SSH keys; certificates still cross with `lsim pin`**, which pairing (or `rig
  setup`, on a rig with no `_lsim` yet) runs itself over that SSH link. A new rig has no
  `_lsim` to hold a TLS identity, and SSH is needed for setup anyway. Rejected: a second
  way to swap certificates inside pairing.
- **The pairing listener is the one endpoint without a pinned key**, so it is a separate process
  and port that exists only while open, and `lsimd`'s TLS is untouched.
- **Pairing's ssh settings live in lsim's own file**, included at the top of `~/.ssh/config`, so
  the proven host key wins over an older entry or a lax `Host *`. `HostName` stays in the user's
  entry, since it picks the link. Rejected: editing the user's entry.
- **Only a person in a terminal can pair**, and the rig side refuses to open over SSH.
- **Not built:** unpairing with one command, and scopes per Mac.
- **Not checked on hardware yet:** a new rig from start to finish, and `--lan`.

## 2026-12-19 · Thunderbolt 4 or newer only, and iOS checked by hand

- **localSim supports Thunderbolt 4 and newer only, for now** (the user's call). Ethernet is no
  longer offered as a fallback, which supersedes the recommendation in the entries below. Wi-Fi
  stays in the README only as an experiment. `--lan` is unchanged in the code, so either can
  come back without a rewrite; nothing checks the Thunderbolt version.
- **iOS simulators verified by the user** in the browser, so the README no longer calls them
  early. Still not measured: glass-to-glass latency.

## 2026-12-18 · Wi-Fi tried from a second Mac: too slow and laggy

- **The user connected a second Mac over Wi-Fi and found it too slow and laggy to work with.**
  The README now warns against it. **Wi-Fi mode is an experiment**, not a supported way to
  work (the user's call): it stays opt-in behind `--lan`. Thunderbolt is the way to work, Ethernet
  the fallback. The link's measured delay is in the LAN entry below.
- **Cause, in part:** the radio's delay spikes (AWDL, in that entry). Not measured: how much our
  stream adds. Video goes over TCP, so one lost packet holds up every frame behind it. WebRTC (M4) is the candidate fix.

## 2026-12-18 · iOS simulators on the rig

### Decided

- **Simulators only. Real iPhones and iPads are out of scope** (the user's call): no device
  signing, no `.ipa`, no USB iOS mirroring. This supersedes ".ipa" in the M3 roadmap line.
- **Simulators run as `_lsim`, in its own device set**, with no login session. The owner's
  simulators are separate and never listed.
- **The screen comes from CoreSimulator's framebuffer surface**, pushed on every change, so
  **Screen Recording is not needed** and that manual step is gone. Rejected: ScreenCaptureKit
  on Simulator.app (needs a login session and the permission) and `simctl io recordVideo`
  (no input, and it writes a movie container).
- **`lsim-helper` encodes the picture itself** (VideoToolbox, surface to H.264 with no trip
  through `lsimd`), and speaks scrcpy's framing so one tested parser reads phones and
  simulators. Android emulators stay on ffmpeg for now.
- **All private API is in one Objective-C target, `SimBridge`**, loaded at run time with each
  lookup checked: an Xcode that changed it gives an error message, not a crash. Read from and
  checked against Xcode 27.1.
- **A simulator counts as 10 GiB until it has run for a minute**, then as measured. Measured on
  the rig with iOS 27.0 on an iPhone 17e: 14 GB of system memory came back on shutdown after a
  first boot, and 8 to 12 GB is held once settled, over some 280 processes. 32 GB of memory holds two.
- **Logs show installed apps only**, plus Apple's own lines inside them when they are errors.
  iOS logs about 900 lines a second on its own. `print()` does not reach the system log.
- **Installs take a zipped `.app`**, unpacked and checked before `simctl` sees it. `file:` URLs
  are refused, since a simulator shares the rig's file system.
- **Xcode is optional.** Without it the rig lists no simulators and `lsim doctor` still says ready.

### Acceptance

1. The rig's simulators are listed beside the Android devices, tagged iOS.
2. Boot and Stop work from the viewer, under the same memory guard and audit log.
3. Live screen, touch, typing, Home, app switcher and rotate.
4. Open URL, launch, stop, uninstall, and the app's logs.
5. A zipped simulator `.app` installs; device builds and hostile archives are refused.
6. Everything runs as `_lsim`; a rig without Xcode behaves as before.
7. `lsim doctor` checks Xcode, and `lsim rig deploy` builds the helper.

Checked on the rig from a script and headless Chrome: boot 34 s the first time and 4 s after,
taps landing on the exact point in both orientations, and every action and refusal above.
**Still to do by hand:** using one in the browser, and glass-to-glass latency, which is not
measured. **Not built:** pinch, the iPhone Duo's fold, and recipes that run `xcodebuild` (M2's
builds).

## 2026-12-18 · Loading, progress and icon states in the viewer

- **Four patterns, one icon set** (plan canvas board 18): a skeleton for a page's first
  load, a bar with a number where bytes are known (upload), a moving stripe where length is
  unknown (install on the rig, boot), and a busy button that keeps its width. Status is an
  icon plus a word plus a colour; the text glyphs (✓ ✕ ○ …) are gone from the viewer.
- **No bar fills on a guess.** The boot bar that climbed to 90% is now the stripe; the
  words and the clock carry the information. The skeleton line "Asking <rig>" shows only
  after 400 ms. Reduced motion stops the pulse, stripe and spinner.
- **Devices page gained two read-only sections** under Install a build: room on the rig
  (running, comfortable, only-without-a-build, memory in use) and the last five audit
  entries, both from data the rig already sends and both linking to Rigs.
- **Not built:** boot phases as a checklist (the rig reports no real phase, only elapsed
  time, so the words stay time-based), a cancel button for uploads.

## 2026-12-18 · A real Android phone over USB, checked on hardware

- **Verified by the user on a real Android phone** plugged into the rig: it appears as a
  device and works like an emulator. This closes the hardware handoff from the USB phone
  entry below. Not measured: glass-to-glass latency on the phone.

## 2026-12-18 · Two Macs on one rig, one on Thunderbolt and one on the network

### Decided

- **One listener per address, not a wildcard.** With `--lan`, `lsimd` binds the bridge
  address and each network address the rig's certificate names (at most 4), as separate
  servers with the same TLS, routes and viewers. Rejected: `0.0.0.0`, which would also listen
  where the user never opted in.
- **One certificate per primary, named by callsign** (`peers/<name>.crt`, `lsim pin --as`,
  default `primary` so a single-Mac rig is unchanged). `lsim pin` refuses to overwrite a name
  another Mac holds, and checks that before changing anything on the rig.
- **The rig's certificate only gains addresses.** Pinning merges what it names already with
  what is wanted. Otherwise a Mac pinned without `--lan` would shrink the certificate and
  break the Mac pinned with it. When a pin does change it, `lsim pin` says to re-pin the others.
- **The audit log says which Mac acted** (`by`, additive), from an `x-lsim-from` header the
  proxy sends. It is a label from a peer that passed mutual TLS, not proof: every pinned
  peer already has the same scope. Rejected: reading the peer certificate in `lsimd`,
  which Bun's server does not expose.

- **Each Mac picks its own device.** A device has one session and one encoder however many
  viewers watch it, closed when the last leaves; a new viewer starts on the device shown
  last. The older HTTP `select` still shows a device on every viewer. Rejected: one stream
  per viewer of the same device, which would encode it twice for nothing.
- **The Mac on Thunderbolt drives a shared device; the others watch.** "For now", as the user
  put it: no Mac on Thunderbolt means everyone may drive. It covers touch, keys and device
  actions; boot, stop and install stay open to every pinned Mac. `lsimd` enforces it (the
  viewer only hides what would be refused). Rejected for now: a setting for who drives.
- **One rig and two Macs by default, one constant to change.** `DEFAULT_MAX_MACS = 2`,
  overridable with `--max-macs` on `lsim pin`, `lsim rig deploy` and `lsimd`, or
  `LSIM_MAX_MACS`. `lsim pin` refuses a third Mac before changing the rig; `lsimd`
  refuses to start with more certificates than that.
  Renamed from `--max-primaries` / `LSIM_MAX_PRIMARIES` / `DEFAULT_MAX_PRIMARIES`: "primary" named
  both Macs. The old flag and variable still work; `rig-bootstrap.sh` takes `mac` or `primary`.
- **`lsim scan` finds the rig over Bonjour** (`_lsim._tcp`, TXT `rig` and `v=1`), announced
  only with `--lan`. Everything it hears is untrusted: callsign, port and address are
  validated, `dns-sd` gets arguments and never a shell, and the output shows callsigns, not
  hostnames or addresses. It only finds where to look: the pinned keys decide who gets in.
  `--write` appends the `Host` entry to `~/.ssh/config`; it never edits an existing one.
  Rejected: scanning the subnet for open ports, which is noisier and finds nothing Bonjour
  would not.

### Not yet

- Measured behaviour with two real Macs: latency on the Wi-Fi Mac, and what two encoders
  cost the rig's CPU.
- A per-device setting for who drives, instead of the Thunderbolt rule.

## 2026-12-18 · Rig activity center and device capacity

Canvas (page, the sum, data sources, terminal view): https://claude.ai/artifact/MAGDXY6PqnCQJUcVS9ofso

### Decided

- **An Activity tab on the Rigs page**, shaped like macmon: CPU, GPU, RAM, power and
  heat tiles, then a capacity panel, then localSim's own workloads. Polled `GET /v1/activity`
  (1, 2 or 5 s), not a pushed WebSocket message: simpler, same proxy and checks, and lsimd
  samples only while a page polls. Rejected: a WebSocket `activity` message (subscription
  state to manage for no gain).
- **macmon is the hardware source**, installed by `lsim rig setup`, started by lsimd as a
  subprocess. No root, and the private IOReport API stays out of our TypeScript, the same
  rule as the Swift helper. Rejected: `powermetrics` (needs root), our own IOReport reader
  (private API to maintain; revisit if macmon breaks).
- **Only localSim's workloads are named.** Everything else is one "everything else" row, so
  no process names, users or paths leave the rig. Rejected: a full process list like macmon's.
- **Capacity is a sum of memory, not a count.** Budget = total − 4 GiB baseline. An emulator's
  footprint = its AVD RAM + 1.3 GiB (measured resident memory once it runs). Max =
  running + floor((budget − used) ÷ footprint). Comfortable is the same with an 8 GiB build
  reserve set aside. The kernel's memory pressure overrides: high caps comfortable at what
  runs now, critical caps max too. USB phones cost the rig almost nothing and never take a
  slot. The three constants are **assumed**, not measured yet.
- **Boot warns past comfortable and refuses at max**, in lsimd (not only the viewer), and the
  refusal is audited. Rejected: refuse already at comfortable (a build is not always
  running), and an override at max (a critical-pressure rig drops frames and can hang a
  stream, which defeats a spare Mac).

### Open

- Measure the baseline, overhead and build reserve on rig-alpha, then replace the assumptions.
- Confirmed on rig-alpha: macmon runs as `_lsim` and reports chip, GPU cores, load and
  temperatures. It reports no media-engine power on the rig's chip, so that tile reads "n/a".
- The terminal view (`lsim top`) from the canvas is designed, not built.

## 2026-12-18 · Real Android phones on the rig's USB, pulled forward from M4

### Decided

- **A USB phone is a device like an emulator**, behind the same `DeviceManager` port
  (`packages/devices/src/android/usb.ts`). No branch on what runs on it. Plugged into the
  **rig**, not the primary: the rig already has adb, `_lsim` and the TLS channel. Mirroring
  and touch must work with nothing visible on the phone itself, since its screen may be broken.
- **Video and touch from scrcpy-server v5.1**, pinned by version and SHA-256 in
  `packages/stream/src/scrcpy.ts`; `lsim rig setup` downloads it and refuses other bytes.
  It gives hardware H.264 straight from the phone, so there is no ffmpeg re-encode, and a
  control socket for touch and keys. Pushed to the phone over adb, reached through an
  `adb forward` on the rig's loopback; nothing listens on a network interface.
- **The phone's serial never leaves the rig.** The wire carries `usb-` plus 8 hex digits
  of its hash. Additive protocol fields: `kind` and `detail` on `Device`.
- **`_lsim`'s adb key is the phone's trust.** The rig's adb server runs as `_lsim` and
  has been authorized once. A broken screen can't accept a new "Allow USB debugging"
  prompt, so wiping `~_lsim/.android` locks the phone out.
- **Stays awake while plugged in** (scrcpy's `stay_awake`, restored on exit): a phone that
  sleeps and locks can't be woken by hand.
- Rejected: `adb screenrecord` + `input tap` as the source (3-minute cap, slower, laggier;
  kept in mind as a fallback). Rejected: plugging into the primary (a second adb server
  and key to trust, and it breaks the "builds and devices live on the rig" shape).

### Open

- Glass-to-glass latency on a real phone is not measured yet.
- Samsung may refuse hardware-encoder options at some sizes; `max_size` is the same box as
  the emulator's (1600).

## 2026-12-18 · M0 step 5: memory on the Rigs page

### Decided

- **Memory as Activity Monitor splits it**, for both Macs: App (anonymous − purgeable),
  Wired, Compressed, Cached (file-backed + purgeable), from `vm_stat`. Used = the first
  three; cached files are freed on demand. Rejected: total − free, which counted cache as
  used and showed the rig as nearly full when it wasn't.
- **Colour follows the kernel's memory pressure** (`kern.memorystatus_vm_pressure_level`),
  not a percentage threshold of ours: teal normal, yellow high, red critical, always with
  ✓ / ! / ✕ and a word. The bar's parts are shades of that one tone.
- **Per emulator: resident memory of its process** (pid from the discovery file) against
  the AVD's `hw.ramSize`. Rejected for now: `footprint`, slower and needs more parsing for
  a number within a few percent.
- **This Mac's numbers come from the proxy** (`/local/host`, same session check), never
  from the rig. The rig fields are optional, so an older lsimd still shows its single
  meter.

### Superseded

The per-emulator table, the "room to boot another" message and the single-meter fallback
were removed on 2026-12-18. The Activity tab's capacity panel and workloads list carry
those numbers, and `lsimd`'s boot guard does the check. The fields stay on `/v1/rig`
(additive-only). The memory split and kernel-pressure colour above still stand.

## 2026-12-17 · M0 step 4: the rig without Thunderbolt (opt-in)

### Decided

- **The local network is an opt-in link, pulled forward from M4.** `--lan` on `lsim pin`
  and `lsim rig deploy`; lsimd itself refuses a non-bridge, non-loopback address without
  it (checked against its own interfaces, tested). Same mutual TLS, pinned keys, audit;
  adb and emulators stay on the rig's loopback. Thunderbolt stays the default.
- **The rig's cert names every address it is reached at.** `pin --lan` re-issues it from
  the same key with the bridge and network addresses; a fixed address (DHCP reservation)
  is recommended. Rejected: checking the pin instead of the name, since Bun's WebSocket
  client ignores `checkServerIdentity` (fetch honours it), and the stream is a WebSocket.
- **`HostName` in `~/.ssh/config` picks the link**, as a name or an IP; the primary's
  route to it says Thunderbolt, Wi-Fi or Ethernet, shown in `lsim open` and the page header
  with the live round trip. Network IPs stay out of lsimd's logs and errors.
- **Measured:** Thunderbolt 0.97/1.2/1.4 ms (min/avg/max); Wi-Fi to the same rig 5.6/52/93 ms,
  and in a 40-ping run every other ping took 60–300 ms (AWDL hopping the radio, both
  Macs on channel 44). Ethernet is the non-Thunderbolt recommendation.
- **Rejected for now: an AWDL (peer-to-peer Wi-Fi) relay.** With the rig staying on the
  network it shares the radio with infra Wi-Fi, so the spikes remain; 2–4 days plus a
  new radio-range listener for little gain. WebRTC (UDP, no head-of-line blocking) stays
  M4 for Wi-Fi.

## 2026-12-17 · M0 step 3: devices home, boot on demand, install from the browser

### Decided

- **The device list is the dashboard's default page; nothing boots on its own.** Every
  AVD starts `off` until the user presses Boot. lsimd lists `_lsim`'s AVDs, boots them
  headless on demand (console from 5554, gRPC from 8554, token required) and shows only
  the device a viewer selects. Reason: a spare Mac should not spend 4–6 GB per emulator
  nobody asked for. Replaces starting the emulator by hand before lsimd, and covers M0
  acceptance item 1 from the dashboard instead of a CLI command.
- **Switching devices restarts the stream, not the socket.** The rig sends a `device`
  message and the next frame is a key frame; the viewer never shows the old picture.
- **APK install from the browser, pulled forward from M2.** Upload streams through the
  proxy (64 KiB cap lifted on that one path only, 512 MiB there) to a private file on
  the rig, is checked for the zip signature, installed as `_lsim` and audited.
  Rejected for now: `.aab` (needs bundletool, lands with M2 builds).
- **Rigs page is read-only**: identity, health, peers by callsign and fingerprint, recent
  audit entries. Pairing stays M1.
- **Tests stay lean**: one test per behaviour or refusal (now in `CLAUDE.md` and the
  verify skill).
- **A silent stream recovers on its own.** An idle emulator sends no new frames, so a
  lost key frame froze the picture until a page reload. The worker now decodes frames
  strictly in order and, after 4 s without a picture (or 1.5 s of undecodable frames),
  reconnects so lsimd replays its latest key frame, up to 3 times; then it says so, with
  a Reload stream button. lsimd tells viewers when its video source stops.
- **Foldables are supported.** Frames now take up to 32 MiB over the emulator's gRPC
  (a near-square inner screen is ~7.4 MB raw, past the 4 MiB default, which had
  stopped the stream). Touches map onto the folded screen's region. Postures (`closed`,
  `half`, `open`) come from the AVD's hinge config and go through `setPosture`; the
  answer quotes Android's committed device state, since half and open look alike.
  Open question: an unfolded frame has about twice the pixels of a phone's, so its
  latency needs measuring.

## 2026-12-17 · M0 step 2: reaching the rig

### Decided

- **Static bridge addresses:** rig `10.0.0.1/24`, primary `10.0.0.2/24`, no router.
  Rejected: automatic `169.254.x.x` link-local, which can change across reboots and
  left the two Macs on different subnets when only one side was set by hand.
- **Rig setup in two parts, pulled forward from M1.** `scripts/rig-bootstrap.sh` runs
  once by hand at each Mac (bridge address; on the rig, the primary's SSH key and a
  Remote Login check), because nothing can reach the rig over SSH before it.
  Everything else becomes idempotent steps in `packages/provision` behind
  `lsim rig setup`, written as each step is first done on the rig in M0.

## 2026-12-17 · M0 step 1: mutual TLS confirmed

### Decided

- **Bun's TLS server enforces client certificates**, so the Noise fallback is dropped.
  `mtlsServerOptions` in `packages/security` sets `requestCert`, `rejectUnauthorized`
  and `ca` = the pinned peers' certificates only (this replaces the public root store).
  The tests in `packages/security/tests/mtls.test.ts` prove the refusals: an unpaired
  peer, no certificate, TLS 1.2 and plain HTTP. Each one was checked to fail when its
  control is removed.
- **TLS 1.3 only** through the typed `secureOptions` (`SSL_OP_NO_TLSv1*`). Bun accepts
  TLS 1.2 by default. Its untyped `minVersion` works only as the number `0x0304`; the
  Node-style string `"TLSv1.3"` throws.
- Traps found: in TLS 1.3 the server checks the client certificate after the handshake,
  so a refused client sees the connection close, not a handshake error. Bun also asks
  for a certificate whenever `ca` and `rejectUnauthorized` are set, even with
  `requestCert` off, contrary to its type docs. An empty pinned list throws rather than
  risk falling back to the public roots.

## 2026-12-17 · Stack and pairing

### Decided

- **Pairing by numeric comparison**, replacing SPAKE2. The user opens pairing at the rig.
  The two Macs exchange public keys over TLS, and each shows 6 digits derived from both
  keys and fresh nonces. The user confirms the match on the rig. An attacker in the
  middle holds different keys, so the digits differ. The method is Bluetooth's numeric
  comparison. Rejected: SPAKE2, which has no well-tested JavaScript library, so we would
  be writing our own crypto.
- **Stack approved:**

  | Layer | Choice |
  |---|---|
  | Runtime / language | Bun 1.4, TypeScript 7 (strict) |
  | Daemon | `Bun.serve` with its built-in router, TLS and WebSocket; no web framework |
  | API | JSON over HTTPS for commands; a WebSocket for the stream (binary) and events (JSON) |
  | Message checking | Zod 4; `docs/PROTOCOL.md` generated from its JSON Schema |
  | CLI | Ink + `util.parseArgs`, compiled with `bun build --compile` |
  | Viewer | React 19 on Bun's bundler, Zustand, no router, CSS Modules + `tokens.css`, inline SVG icons |
  | Video | Swift helper: emulator gRPC frames → VideoToolbox → Unix socket → `lsimd` → WebSocket → WebCodecs in a worker. M0 may use ffmpeg `h264_videotoolbox` for the first pixels. A USB phone skips this: scrcpy-server's own hardware H.264 passes straight through |
  | Keychain, Bonjour | Swift helper (Security and Network frameworks) |
  | Crypto | Bun WebCrypto / `node:crypto` only |
  | Sync | Homebrew GNU rsync (macOS ships openrsync) |
  | Quality | Biome (lint + format, not markdown), `bun test`; browser end-to-end tests in M1 |
  | Later | GitHub Actions on macOS runners; codesigned, notarised arm64 releases; Homebrew tap |

## 2026-12-16 · Planning

### Decided

- **Name:** localSim, with the `lsim` CLI and the `lsimd` rig daemon. Rejected: Deskfarm,
  Simrig, Pitwall.
- **Hardware:** Apple silicon on both Macs, so arm64 emulator images run natively and iOS is
  possible on the rig.
- **Link:** a Thunderbolt Bridge carrying plain IP. LAN later on the same code path.
  Rejected: a custom Thunderbolt protocol (no gain, and it locks out LAN).
- **Video:** VideoToolbox H.264 on the rig → binary WebSocket → WebCodecs in the browser.
  Rejected for now: WebRTC (built for lossy internet paths, adds a jitter buffer;
  revisit for use away from the desk). MJPEG (bandwidth, no inter-frame coding).
- **Rig daemon:** Bun, plus one Swift helper where Apple frameworks demand it.
- **CLI:** Bun + Ink, a compiled binary.
- **Viewer:** React 19 on Bun's built-in server and bundler, desktop browsers only for
  now. The video canvas runs outside React's render path. Rejected: Vue (fine, but
  wants Vite beside Bun) and a native viewer app.
- **Sample app:** NitroUI, used only as the test fixture. A React Native sample comes in
  M4 to prove the tool ignores the framework.
- **Android tools:** expose the rig's adb through the link so Studio, Maestro and
  appscreenmap see the emulator as local.
- **Build sync:** rsync over the link, .gitignore-aware, with dependencies installed on
  the rig. Rejected: git push (needs a commit), NFS/SMB (Gradle and Metro dislike
  network file systems).
- **Licence and openness:** Apache-2.0. The plan is to open-source it on GitHub (MKS-01)
  once M0–M1 prove out, so nothing personal, no secrets and no real names in the repo from
  day one.
- **Palette: "platform pair".** Ghost's dark base with Xcode blue `#4da3ff` as the UI accent.
  Android green `#3ddc84` marks Android devices and jobs only; iOS items use the blue.
  Success moves from green to teal `#2fc7c7` and always carries a ✓ so it never relies on
  colour alone. This is a deliberate exception to Ghost's one-accent rule, because the colour
  carries information (which platform). Rejected: violet, magenta, ember, lime, amber, mono.
- **Security model** (canvas board 10). Recipes are shell commands, so `lsimd` is
  treated as remote shell access and defended in layers:
  1. Reach: bind to the bridge only.
  2. Identity: mutual TLS 1.3 with keys pinned at pairing. Pairing opens only at the rig,
     for 2 minutes, by numeric comparison (see below), with 3 tries.
  3. Scope: view, control, install, build and admin, granted per paired machine.
  4. Containment: builds and emulators run as the `_lsim` standard user, and signing keys
     sit in its keychain.
  5. Trace: an audit log and one-command unpair.

  The browser reaches the rig only through the CLI's loopback proxy, with Host and Origin
  checks, against CSRF and DNS rebinding. adb and tunnels never touch a network interface.
  Doctor requires FileVault and a screen lock on the rig. Rejected: a bearer token over
  plain HTTP (one leak equals a shell), and the browser connecting to the rig directly
  (it can't pin keys and is open to DNS rebinding). Open: M0 must confirm that Bun's TLS
  server enforces client certificates; the fallback is a Noise handshake over the
  WebSocket. Limits: this does not defend against a compromised primary or someone who
  knows the rig's login password.
- **Rig setup:** `lsim rig setup` runs from the primary over SSH and installs everything that
  can be scripted: Homebrew, Bun, a JDK, the Android SDK, emulator, system images and AVDs, and
  turns sleep off. It is idempotent and `lsim doctor` verifies it. Manual, once, at the rig:
  turn on Remote Login, accept the SDK licences and give sudo, sign in with an Apple ID to
  download Xcode (M3), and grant Screen Recording (M3; macOS allows only a person to grant
  it). It is a CLI command, not a Claude skill, so open-source users get it too; a thin
  project skill can wrap it for agent use. Lands in M1.

### Pending the user's confirmation

- **Android first** (M0–M2), iOS in M3. Reason: the emulator is headless with a
  documented gRPC API for frames and input. iOS needs private CoreSimulator APIs and
  signing.
- **Builds in M2:** debug only, or release-signed too?

### Roadmap

- **M0 · spike:** pixels across Thunderbolt (below).
- **M1 · the Android loop:** rig setup, pair, doctor, devices, boot, open; a viewer with input and
  logcat; remote adb; replace ffmpeg with the Swift encoder.
- **M2 · builds:** lsim.toml recipes, rsync, warm Gradle, .apk/.aab, install and QR; a
  dev-server tunnel; the NitroUI sample running on the rig.
- **M3 · iOS simulators:** the Swift helper for simulator frames and HID (built, 2026-12-18);
  `xcodebuild` recipes follow builds. Real iOS devices are out of scope.
- **M4 · reach:** LAN rigs, several rigs, MCP for agents, WebRTC,
  a React Native sample.

### M0 acceptance

1. One command on the primary starts a headless Pixel emulator on the rig.
2. Its screen shows in Chrome and Safari on the primary at 30 fps or more (aim for 60).
3. A click lands within 2 px of where you pointed.
4. Glass-to-glass latency is measured and recorded (stopwatch overlay + slow-motion
   phone video). Target ≤ 50 ms over Thunderbolt.
5. It keeps running with the rig's lid closed, on power.
6. An unpaired machine, and a request with a wrong Origin, are both refused (shown by a
   test). Keys may be pinned by hand before pairing exists, but never plain HTTP.
