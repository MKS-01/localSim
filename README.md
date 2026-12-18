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
  <a href="#two-macs-one-rig">Two Macs, one rig</a> ·
  <a href="#roadmap">Roadmap</a> ·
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
| `lsim scan [--write] [--user <name>]` | Find the rig on your network (Wi-Fi or Ethernet) and, with `--write`, add it to `~/.ssh/config`. Shows callsigns only, never addresses |
| `lsim pin [--lan] [--as <name>] [--max-primaries <n>]` | Give each Mac its own identity key and swap certificates; the rig's private key never leaves the rig. `--lan` also names the rig's network addresses; `--as` names a second Mac (default `primary`); a rig serves 2 Macs unless `--max-primaries` says more |
| `lsim rig deploy [--source emulator] [--lan]` | Copy the code to the rig and restart `lsimd` as `_lsim`. `--lan` makes it listen on your network as well as Thunderbolt 4 |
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
- Real Android phones plugged into the rig's USB appear as devices and are mirrored with
  scrcpy (early: input is still being checked on hardware).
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
- The layout adapts: three columns from 1200 px, two from 860 px, one below that.

## Security

Each control has a test that proves the refusal.

- `lsimd` listens on the Thunderbolt Bridge address only, never on every interface. With
  `--lan` it adds the rig's own network addresses, one listener each, still never a wildcard.
- Every connection is mutual TLS 1.3 with pinned keys; there is no unauthenticated
  endpoint.
- The browser never holds the rig's keys. It talks to the `lsim` proxy on 127.0.0.1,
  which checks Host and Origin and opens with a single-use launch link.
- The emulator and `lsimd` run as `_lsim`. The emulator's control port and adb are
  reachable from the rig itself only.
- Every message is schema-checked with size limits. Links and package names are
  checked again in `lsimd` before they reach the device.
- The rig announces itself on the network only with `--lan`, as a callsign and a port. What
  `lsim scan` hears is checked and used only to find an address; trust comes from the pinned
  keys, never from an announcement.
- Device actions go to the rig's audit log (readable by `_lsim` only; no usernames or
  paths). A boot the rig has no memory for is refused by `lsimd` itself and audited.
- The Activity page names only localSim's own workloads, and a phone's serial number
  never leaves the rig (the page sees `usb-` plus a short hash).
- scrcpy-server, the helper that mirrors a real phone, is pinned by version and SHA-256.

## Roadmap

localSim is pre-alpha. Today it runs Android emulators and USB phones on the rig; next
come pairing by six-digit comparison (`lsim pin` stands in for now), builds from
`lsim.toml`, `.aab` installs and the iOS simulator. Glass-to-glass latency and device
capacity are not yet measured on real hardware. The milestones and acceptance lists are in
[docs/PLAN.md](docs/PLAN.md); the wire contract is in [docs/PROTOCOL.md](docs/PROTOCOL.md).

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

## Two Macs, one rig

A rig serves two Macs by default (one rig and two Macs, three machines): one on the cable
and one on the network, or two on the network. Each Mac is pinned under its own name and
picks its own device, so they can watch different emulators at once. If both are on the same
device, the Mac on the cable drives it (touch, keys, rotate, app actions) and the other
watches, with a VIEW ONLY tag; with no Mac on the cable, both may drive.

1. On the first Mac, `lsim pin --lan` (so the rig's certificate names its network address) and
   `lsim rig deploy --lan --source emulator`. The daemon now listens on the cable and on the
   network, each address on its own, and announces itself on the network as a callsign and a port.
2. On the second Mac, install localSim as in [Get started](#get-started), then
   `lsim scan --write`. It looks for the rig on your network (a few seconds), checks it
   answers, and adds it to `~/.ssh/config` (`--user <name>` if your account on the rig is
   named differently).
3. Give the second Mac SSH access: on the rig, run `scripts/rig-bootstrap.sh rig "<its public
   key line>"` again, with that Mac's key. `lsim scan` tells you whether this is still needed.
4. `lsim pin --lan --as primary-bravo`, then `lsim open`.

Pinning only ever adds addresses to the rig's certificate. If a pin does change it, `lsim pin`
says so, and each other Mac runs `lsim pin` once to take the new certificate. `lsim pin`
refuses to overwrite a name another Mac holds, and refuses a third Mac. To serve more, raise
the limit on both ends: `lsim pin --max-primaries 3` and `lsim rig deploy --max-primaries 3`
(or set `LSIM_MAX_PRIMARIES`). The Rigs page lists every pinned Mac, and the audit log says
which one did each action. The Wi-Fi Mac sees Wi-Fi delay; the cable Mac still sees about 1 ms.

## Develop

```bash
make setup   # bun install
make install # make setup, then put `lsim` in ~/.local/bin (runs this checkout; rerun after moving the repo)
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # build the Swift helper
```

## Contributing

Issues and pull requests are welcome. Run `make check` and `make test` before sending one.
Use Bun, not npm. The design rules are in [docs/PLAN.md](docs/PLAN.md), and every security
control needs a test that proves its refusal.

## License

Open source under the [Apache License 2.0](LICENSE).
