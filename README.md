<p align="center">
  <img src="docs/media/localsim-mark.svg" alt="localSim" width="96" height="96">
</p>

<h1 align="center">localSim</h1>

<h3 align="center">Turn a spare Mac into your emulator, simulator and build machine.</h3>

<p align="center">Drive it live from a browser tab on your main Mac · Any mobile framework</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--alpha-0a0a0a?style=flat-square" alt="Pre-alpha">
  <img src="https://img.shields.io/badge/macOS-Apple_silicon-0a0a0a?style=flat-square&logo=apple&logoColor=white" alt="macOS on Apple silicon">
  <img src="https://img.shields.io/badge/Bun-0a0a0a?style=flat-square&logo=bun&logoColor=white" alt="Bun">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0a0a0a?style=flat-square" alt="Apache-2.0 License"></a>
</p>

<p align="center">
  <a href="#how-it-works">How it works</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#what-works-today">What works today</a> ·
  <a href="#security">Security</a> ·
  <a href="#without-thunderbolt-4-opt-in">Without Thunderbolt 4</a> ·
  <a href="#develop">Develop</a> ·
  <a href="docs/PLAN.md">Plan</a> ·
  <a href="docs/PROTOCOL.md">Protocol</a>
</p>

<p align="center">
  <img src="docs/media/how-it-works.svg" alt="The browser tab on your main Mac talks to the lsim proxy on 127.0.0.1. The proxy reaches lsimd on the rig over mutual TLS. lsimd runs the Android emulator today, with the iOS simulator and builds planned.">
</p>

```bash
lsim        # a menu: doctor, rig setup, pin, rig deploy, open
```

> [!NOTE]
> **Pre-alpha, M0 in progress.** A headless Android emulator on the rig streams to Chrome on
> the primary and can be driven from it. There is no pairing UI or build support yet; see
> [What works today](#what-works-today).

## How it works

Connect the spare Mac (the **rig**) to your main Mac (the **primary**) with Thunderbolt 4,
or put both on the same network. The rig runs the devices and the builds; you watch
and drive the devices live in a browser tab, and builds come back as `.apk`, `.aab` or
`.ipa`. The rig only runs devices and the build commands you give it, so it works with any
mobile framework.

- `lsim`: a CLI on the primary that links to the rig, deploys `lsimd` and opens the
  viewer.
- `lsimd`: a daemon on the rig that runs the emulator and streams it.
- The viewer: a browser page that shows the device screen live and sends taps, keys and
  device actions back.
- Security first: the two Macs pin each other's keys, every connection is mutually
  authenticated TLS, and devices run as a separate unprivileged macOS user (`_lsim`).

## Get started

You need two Apple silicon Macs (Thunderbolt 4 between them, or the same network,
see [below](#without-thunderbolt-4-opt-in)) and [Bun](https://bun.sh) on the primary.

```bash
git clone https://github.com/MKS-01/localSim && cd localSim
make install   # puts `lsim` in ~/.local/bin, running this checkout
```

1. **Bootstrap each Mac, once.** On the primary, run `bash scripts/rig-bootstrap.sh
   primary`. Then on the rig, run the same script with the primary's public key line
   (`cat ~/.ssh/id_ed25519.pub`):
   ```bash
   bash scripts/rig-bootstrap.sh rig "<the primary's public key line>"
   ```
   It sets the Thunderbolt 4 link's address, trusts that key, and checks that Remote Login is on. It
   ends by printing the `Host rig-alpha` block to add to `~/.ssh/config` on the primary.
2. **Check and set up the rig.** `lsim doctor` checks it and changes nothing. `lsim rig
   setup` installs what can be automated and prints the exact command for each step that
   needs you (a password, the Android licences).
3. **Pin the two Macs to each other.** `lsim pin`.
4. **Start the daemon.** `lsim rig deploy --source emulator`.
5. **Open the dashboard.** `lsim open`.

Or just run `lsim` and pick each step from the menu. It shows whether the rig is
connected, and what to run next if it is not. `--rig` defaults to `$LSIM_RIG`, then
`rig-alpha`, an alias in `~/.ssh/config`.

## What works today

### Linking the two Macs

| Command | What it does |
| --- | --- |
| `lsim` | Open a menu of the commands below (arrow keys and Enter), with the rig's connection status on top; piped or in CI it prints the help |
| `lsim rig setup`, `lsim doctor` | Set up the rig (Homebrew, Bun, JDK, macmon, Android SDK, the pinned scrcpy-server, the `_lsim` user, sleep settings) and check it |
| `lsim pin [--lan]` | Give each Mac its own identity key and swap certificates; the rig's private key never leaves the rig. `--lan` also names the rig's network addresses |
| `lsim rig deploy [--source emulator] [--lan]` | Copy the code to the rig and restart `lsimd` as `_lsim`. `--lan` lets it listen on your network instead of Thunderbolt 4 |
| `lsim open` | Start the local proxy, open the dashboard in Chrome, and show the rig link, device and viewers live (`o` reopens Chrome, `c` copies a sign-in URL, `q` stops) |

In a terminal these commands show a live panel; piped or in CI they print plain text, so
`lsim doctor` stays scriptable.

### The dashboard

**Devices** (the page it opens on) lists the rig's Android virtual devices. Nothing
starts on its own: each device stays off until you press **Boot**, and **Stop** shuts
it down. **Open** shows a running device's live screen; a switcher next to its name
jumps between running devices. **Install a build**: drop an `.apk` on the page or
choose one (up to 512 MB), pick a running device, and it installs on the rig as
`_lsim`. Boots, stops and installs go to the rig's audit log.

**Rigs** opens on **Activity**: live CPU, GPU, RAM, power and temperature for the rig
(macmon, installed by `lsim rig setup`), then how many emulators its memory holds
(running, comfortable with a build running, and the most), then localSim's own workloads
with their memory, CPU and stream rate. Booting past comfortable asks first; at the most,
it refuses. **Details** has the rig's link, key fingerprint, lsimd version and uptime;
memory for this Mac and the rig side by side, split as Activity Monitor does and coloured by
macOS memory pressure (teal normal, yellow high, red critical); the paired machines and
recent audit-log entries.

On a device's screen:

- Live screen of the rig's Android emulator, decoded in the browser (H.264, WebCodecs).
  A still screen shows the moment you connect.
- Taps, swipes and typing on the device; Back, Home and Recents.
- Rotate between portrait and landscape; the picture changes shape to match.
- Foldables (tagged FOLDABLE): Closed, Half open and Open. The rig confirms the posture
  Android reports; half open marks the hinge on the screen.
- Screenshot (full-resolution PNG) and Record (video), saved to Downloads.
- Open URL: a web link or deep link opens on the device.
- App tab: Launch, Force stop, Clear data and Uninstall by package name. Clear data
  and Uninstall need a second click.
- Logs tab: live logcat with a text filter, a level filter (V D I W E) and auto-scroll;
  the last 500 lines appear on connect.
- Stats under the screen: fps, decode time, round-trip time, size, codec, and
  **Reload stream** for a picture that looks frozen.
- Empty states when there is no picture: "Rig not linked" (with the reason and what to
  check), "No device shown" (rig linked, nothing open), or "Opening <device>", which
  reconnects on its own up to three times before saying the rig sent nothing.
- The side panels resize: drag their inner edge (or focus it and use the arrow keys);
  double-click resets. Sizes are saved and follow the window width until you drag.

Around it:

- When the rig can't be reached, Devices and Rigs say "No rig connected" with the reason
  and what to try, next to a setup checklist that ticks off what the dashboard can see.
- The layout follows the plan canvas, and adapts: three columns from 1200 px, two from
  860 px, one below that.

## Security

Each control has a test that proves the refusal.

- `lsimd` listens on the Thunderbolt Bridge address only, never on every interface.
- Every connection is mutual TLS 1.3 with pinned keys; there is no unauthenticated
  endpoint.
- The browser never holds the rig's keys. It talks to the `lsim` proxy on 127.0.0.1,
  which checks Host and Origin and opens with a single-use launch link.
- The emulator and `lsimd` run as `_lsim`. The emulator's control port and adb are
  reachable from the rig itself only.
- Every message is schema-checked with size limits. Links and package names are
  checked again in `lsimd` before they reach the device.
- Device actions go to the rig's audit log (readable by `_lsim` only; no usernames or
  paths). A boot the rig has no memory for is refused by `lsimd` itself and audited.
- The Activity page names only localSim's own workloads, and a phone's serial number
  never leaves the rig (the page sees `usb-` plus a short hash).
- scrcpy-server, the helper that mirrors a real phone, is pinned by version and SHA-256.

## Not ready yet

| Item | Status |
| --- | --- |
| Creating AVDs | By hand on the rig (`avdmanager`), as `_lsim` |
| Installing an `.aab` | Needs bundletool, M2; `.apk` works today |
| Pairing by six-digit comparison | M1 (`lsim pin` stands in) |
| Inspect tab, tunnels | Shown as "not yet" in the dashboard |
| Builds from `lsim.toml`, the Builds page | M2 |
| iOS simulator streaming | M3 |
| Safari | Not tested |
| Real phones on the rig's USB (scrcpy) | Built and unit-tested; streaming and touch not yet checked on a phone |
| Device capacity numbers | Estimated from memory (baseline, per-emulator overhead, build reserve), not yet measured on the rig |
| `lsim top`, a terminal view of Activity | Designed, not built |
| Idle frame rate | About 3 fps against a 10 fps floor |
| Glass-to-glass latency | Not measured yet |

The full roadmap and the M0 acceptance list are in [docs/PLAN.md](docs/PLAN.md); the
wire contract is in [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Without Thunderbolt 4 (opt-in)

Thunderbolt 4 is the default: about 1 ms and steady. On the same network the rig works over
Wi-Fi or Ethernet with the same mutual TLS and pinned keys; Wi-Fi adds delay that comes
and goes (we measured 5–300 ms), so the screen lags more. Ethernet is close to Thunderbolt 4.

1. With Thunderbolt 4 still connected, run `lsim pin --lan`: the rig's certificate now names its
   network address too (same key).
2. Give the rig a fixed address on your router (a DHCP reservation), and set `HostName`
   for the rig in `~/.ssh/config` to it. Run `ssh <rig>` once to accept its key there.
3. `lsim rig deploy --lan --source emulator`, then `lsim open`. The header shows the
   link and its live round trip, e.g. `rig-alpha · linked · Wi-Fi · 6 ms`.

To go back to Thunderbolt 4, set `HostName` to the bridge address and deploy without
`--lan`.

## Develop

```bash
make setup   # bun install
make install # make setup, then put `lsim` in ~/.local/bin (runs this checkout; rerun after moving the repo)
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # build the Swift helper
```

## License

Open source under the [Apache License 2.0](LICENSE).
