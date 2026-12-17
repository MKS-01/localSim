# localSim plan

Decision log and dated plan, newest first. Canvas with the reasoning, architecture
and wireframes: https://claude.ai/artifact/RnzZK1eH5EbDKJEefmQTwa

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

## 2026-12-17 · M0 step 4: the rig without the cable (opt-in)

### Decided

- **The local network is an opt-in link, pulled forward from M4.** `--lan` on `lsim pin`
  and `lsim rig deploy`; lsimd itself refuses a non-bridge, non-loopback address without
  it (checked against its own interfaces, tested). Same mutual TLS, pinned keys, audit;
  adb and emulators stay on the rig's loopback. The cable stays the default.
- **The rig's cert names every address it is reached at.** `pin --lan` re-issues it from
  the same key with the bridge and network addresses; a fixed address (DHCP reservation)
  is recommended. Rejected: checking the pin instead of the name, since Bun's WebSocket
  client ignores `checkServerIdentity` (fetch honours it), and the stream is a WebSocket.
- **`HostName` in `~/.ssh/config` picks the link**, as a name or an IP; the primary's
  route to it says cable, Wi-Fi or Ethernet, shown in `lsim open` and the page header
  with the live round trip. Network IPs stay out of lsimd's logs and errors.
- **Measured:** cable 0.97/1.2/1.4 ms (min/avg/max); Wi-Fi to the same rig 5.6/52/93 ms,
  and in a 40-ping run every other ping took 60–300 ms (AWDL hopping the radio, both
  Macs on channel 44). Ethernet is the cable-free recommendation.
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
  | Video | Swift helper: emulator gRPC frames → VideoToolbox → Unix socket → `lsimd` → WebSocket → WebCodecs in a worker. M0 may use ffmpeg `h264_videotoolbox` for the first pixels |
  | Keychain, Bonjour | Swift helper (Security and Network frameworks) |
  | Crypto | Bun WebCrypto / `node:crypto` only |
  | Sync | Homebrew GNU rsync (macOS ships openrsync) |
  | Quality | Biome (lint + format, not markdown), `bun test`; browser end-to-end tests in M1 |
  | Later | GitHub Actions on macOS runners; codesigned, notarised arm64 releases; Homebrew tap |

## 2026-12-16 · Planning

### Decided

- **Name:** localSim, with the `lsim` CLI and the `lsimd` rig daemon. Rejected: Deskfarm,
  Simrig, Pitwall.
- **Hardware:** the rig is a MacBook Pro M1 Pro (32 GB) and the primary is an M5 Pro
  (48 GB). Apple silicon on both, so arm64 emulator images run natively and iOS is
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

- **M0 · spike:** pixels across the cable (below).
- **M1 · the Android loop:** rig setup, pair, doctor, devices, boot, open; a viewer with input and
  logcat; remote adb; replace ffmpeg with the Swift encoder.
- **M2 · builds:** lsim.toml recipes, rsync, warm Gradle, .apk/.aab, install and QR; a
  dev-server tunnel; the NitroUI sample running on the rig.
- **M3 · iOS:** the Swift helper for simulator frames and HID; xcodebuild archive and .ipa.
- **M4 · reach:** LAN rigs, several rigs, MCP for agents, USB phones on the rig, WebRTC,
  a React Native sample.

### M0 acceptance

1. One command on the primary starts a headless Pixel emulator on the rig.
2. Its screen shows in Chrome and Safari on the primary at 30 fps or more (aim for 60).
3. A click lands within 2 px of where you pointed.
4. Glass-to-glass latency is measured and recorded (stopwatch overlay + slow-motion
   phone video). Target ≤ 50 ms over Thunderbolt.
5. It keeps running with the rig's lid closed, on power.
6. An unpaired machine, and a request with a wrong Origin, are both refused (shown by a
   test). The spike may use a hard-coded pinned key pair, but never plain HTTP.
