# mac-mobile-lab

Open-source (Apache-2.0) tool that turns a spare Mac (**the rig**) into an emulator,
simulator and build machine, driven live from a browser on the main Mac
(**the Mac**). Decisions and the roadmap are in `docs/PLAN.md`. The plan
canvas (brief, architecture, wireframes) is at
https://claude.ai/artifact/RnzZK1eH5EbDKJEefmQTwa.

Status: **M0 in progress.** The emulator streams from the rig to Chrome and can be
driven from it. `README.md` is the pitch and the setup steps; what is still to come (the roadmap)
and the full stack table are in `docs/PLAN.md`.

## Machines

| Role | Machine                   | Runs                                                              |
| ---- | ------------------------- | ----------------------------------------------------------------- |
| Mac  | The Mac you work on       | `mml` CLI, the browser viewer, the user's dev server (Metro etc.) |
| Rig  | A spare Apple silicon Mac | `mmld`, emulators, simulators, builds                             |

- Link: Thunderbolt 4 or newer only (Thunderbolt Bridge, plain IP). Don't recommend Ethernet, or
  tune for Wi-Fi: it is an experiment, too laggy to work on. The local network is an opt-in
  (`--lan` on `mml pin` and `mml rig deploy`) on the same code path, so never
  write code that assumes Thunderbolt. `HostName` in `~/.ssh/config` picks the address.
- One rig serves two Macs by default (`--max-macs`, `MML_MAX_MACS`; one constant,
  `DEFAULT_MAX_MACS`). Each is pinned under its own name (`mml pin --as`, one
  `peers/<name>.crt` on the rig), and with `--lan` `mmld` opens one listener per address the
  rig's certificate names and announces itself over Bonjour. `mml pin` only ever adds addresses
  to that certificate. Each viewer picks its own device; on a shared one the Mac on Thunderbolt
  drives and the rest watch (`mmld` enforces it). Whatever `mml scan` hears is untrusted:
  it finds an address, and the pinned keys decide who gets in.
- This session runs on the Mac. Anything for the rig goes there by rsync/ssh (the
  rig's hostname gets fixed in M0). Never assume a command ran on the rig because it
  ran here.

## Layout (target)

```
apps/cli/              mml: Bun + Ink, compiled to ~/.local/bin/mml (the Mac)
  src/commands/        one file per command: pair, scan, doctor, rig, devices, open, run, build, tunnel, adb, logs
  src/proxy/           loopback proxy for the viewer: holds the rig keys, Host/Origin checks, session cookie
apps/daemon/           mmld: Bun.serve, mTLS-only (rig)
  src/routes/ src/ws/  REST + WebSocket handlers, scope-checked
  src/registry/        devices and paired machines
  src/jobs/            build queue (runs recipes as _mml)
  src/audit/           append-only audit log of privileged actions
apps/viewer/           React 19 on Bun's bundler, served through the proxy; desktop browsers only
  src/screens/         Devices, Rigs (Activity, Details), the setup guide; Pair and Builds come later
  src/stream/          worker + WebCodecs decode, outside React's render path
packages/protocol/     the wire contract: message schemas, versions, size limits; depends on nothing
packages/security/     identity keys (Keychain), mTLS pinning, numeric-comparison pairing, scopes, Origin checks
packages/link/         Bonjour discovery and announcement (_mml._tcp); bridge detection, tunnels and remote adb to come, all inside the TLS channel
packages/devices/      DeviceAdapter port; android/ (emulator gRPC + adb, USB phones via scrcpy), ios/ (simulators: simctl + mml-helper), combine, capacity, macmon sampler
packages/stream/       encoder bridge, H.264 Annex-B framing, scrcpy packet parser (holds the pinned scrcpy-server version and SHA-256)
packages/builds/       mml.toml parser, rsync sync, recipe runner, artifact store
packages/provision/    mml rig setup + doctor checks: idempotent steps (brew, Bun, JDK, macmon, Android SDK, scrcpy-server, _mml user, pmset)
packages/design-tokens/  platform pair: UI blue #4da3ff, Android green #3ddc84 (Android only), success teal #2fc7c7
native/mml-helper/     Swift package: simulator screen, H.264 encoder, HID input, memory use. Private Apple APIs live only in its SimBridge target
tests/e2e/            end-to-end tests: the one place both apps meet (proxy -> mmld on loopback)
samples/nitro-sample/  NitroUI sample app + its mml.toml: the test fixture, not part of the tool
scripts/               one-off helpers (bridge check, iperf3)
docs/                  PLAN.md (decision log), PROTOCOL.md (wire contract), ARCHITECTURE.md (once code exists)
.claude/skills/        project skills (below)
```

Dependencies point one way: `apps/*` → `packages/*` → `packages/protocol`. Packages never
import apps; the Swift helper is called as a subprocess, never linked. Tests live next to
their code (`<package>/tests/`); security refusal tests live in `packages/security/tests/`.
Open-source files (README, LICENSE, SECURITY.md, CONTRIBUTING.md) are added before the
first public push.

## Rules

- **Framework-blind.** The rig runs devices and shell recipes from `mml.toml`. No code
  path may branch on React Native, NitroUI, Flutter or any other framework. NitroUI is
  only the sample app.
- **Ports and adapters.** The device contract lives in `packages/devices`. Private Apple
  APIs (CoreSimulator, SimulatorKit, IndigoHID) live **only** in `native/mml-helper`,
  never in TypeScript.
- **The wire contract is additive-only** within a protocol version. Every change to
  `packages/protocol` updates `docs/PROTOCOL.md` in the same commit.
- **Latency is a feature.** A change to the stream path reports glass-to-glass latency
  before and after, measured, not estimated. No buffering added "to be safe".
- **Security is a hard invariant** (model in `docs/PLAN.md` and the canvas's Security
  board). Recipes are shell commands, so controlling `mmld` means a shell on the rig.
  Never weaken any of these, even temporarily or behind a debug flag:
  - `mmld` binds to the bridge interface only (LAN only when the user enables it),
    never `0.0.0.0`.
  - Every connection is mutual TLS 1.3 with keys pinned at pairing. No unauthenticated
    endpoint exists, health checks included. The one exception is the pairing listener below.
  - Pairing opens only at the rig (`mml pair --on-rig`, its own port, never `mmld`), for 2
    minutes. The Mac shows 6 digits derived from both SSH keys and fresh nonces; the user types
    them on the rig, then confirms on the Mac. At most 3 tries, and reconnects count as tries.
    The rig commits to its nonce before seeing the Mac's: never reorder those messages. No
    home-made crypto: only primitives from Bun's WebCrypto/`node:crypto`.
  - The browser never holds rig keys: it talks to the `mml` proxy on 127.0.0.1, which
    checks the Host and Origin headers (WebSocket upgrades too) and uses a SameSite=Strict
    session cookie.
  - Builds and emulators run as the `_mml` standard user, never as the owner or root.
  - adb and tunnels never listen on a network interface; they ride the TLS channel to
    loopback.
  - Every message is schema-validated with size limits; unknown types are rejected.
  - Signing keys live only in `_mml`'s keychain, are redacted from logs, and are never
    synced or committed.
  - Every privileged action (build, install, pair, unpair, secrets) is written to the
    rig's audit log.
  - Memory is the device limit, enforced in `mmld` (warn past comfortable, refuse at the
    max), never by the viewer alone. `/v1/activity` names only mac-mobile-lab's own workloads.
- **No personal details in logs or the repo.** Logs, the audit log, error messages and
  test output identify machines by callsign and key fingerprint (devices by AVD name or
  `usb-<hash>`) only: never a phone serial, a username,
  real hostname, email, home-folder path or IP outside the bridge. Commits use the
  GitHub noreply address. `scripts/check-private.sh` (run by `make check` and the local
  pre-commit hook) blocks emails, home paths and keys; personal strings to block go in
  the gitignored `.mml/private-patterns`.
- Every security control gets a test that proves the refusal (unpaired peer, wrong
  Origin, oversized frame, out-of-scope action).
- Keep tests lean: one test per behaviour or refusal, in the file that already covers
  that area. No case matrices, no tests of what the type checker or a schema already
  proves, no test per helper. Merge assertions into an existing test before adding one.
- **Real iOS devices are out of scope**: simulators only. Don't propose `.ipa` or device signing.
- Sample names use NATO callsigns (`rig-alpha`, `rig-bravo`), never real names.
- Viewer UI follows Ghost (`/mks:ghost-design`) through `packages/design-tokens` only:
  no raw hex in components.
- No git tags, releases or npm publishes until asked.

## Commands

```bash
make setup    # bun install
make install  # make setup, then put an mml wrapper in ~/.local/bin that runs this checkout
make check    # tsc --noEmit in every workspace, then biome check
make format   # biome check --write (markdown is excluded: Biome breaks skill frontmatter)
make test     # bun test
make helper   # swift build in native/mml-helper
```

Bun only (`bun install`, `bun run`, `bun --bun x`), never npm/npx. Add a command here when
the code it runs lands, and keep every line here runnable.

## Skills (`.claude/skills/`)

- `mac-mobile-lab-setup`: first-time setup as an AI assistant runs it, and which steps only the person can do
- `mac-mobile-lab-verify`: the verify recipe in tiers, including the security refusal tests and the latency handoff
- `mac-mobile-lab-design-system`: tokens and the platform-pair colour rules
- `mac-mobile-lab-docs`: which file owns which fact, the README's house style, and the checks after a change
- `rig-ops`: reaching the rig, automated vs manual setup, deploys, macOS traps (openrsync, `_mml`)

## Verification

- Anything that touches a device or the link is a **manual handoff**: deploy to the rig,
  start it, then say exactly what the user should see in the browser and how to measure.
- The M0 acceptance list is in `docs/PLAN.md`; grade M0 against exactly that.
- Keep emulator boots and cold Gradle/Xcode builds to the minimum needed. They are slow
  on the rig too.
