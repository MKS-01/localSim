<p align="center">
  <img src="docs/media/localsim-mark.svg" alt="localSim" width="96" height="96">
</p>

<h1 align="center">localSim</h1>

<h3 align="center">Turn a spare Mac into your emulator, simulator and build machine.</h3>

<p align="center">Android emulators and real phones, driven live from a browser tab · Any mobile framework</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--alpha-0a0a0a?style=flat-square" alt="Pre-alpha">
  <img src="https://img.shields.io/badge/macOS-Apple_silicon-0a0a0a?style=flat-square&logo=apple&logoColor=white" alt="macOS on Apple silicon">
  <img src="https://img.shields.io/badge/Bun-0a0a0a?style=flat-square&logo=bun&logoColor=white" alt="Bun">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0a0a0a?style=flat-square" alt="Apache-2.0 License"></a>
</p>

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#commands">Commands</a> ·
  <a href="#the-dashboard">Dashboard</a> ·
  <a href="#two-macs-one-rig">Two Macs</a> ·
  <a href="#security">Security</a> ·
  <a href="docs/PLAN.md">Plan</a> ·
  <a href="docs/PROTOCOL.md">Protocol</a>
</p>

<p align="center">
  <img src="docs/media/how-it-works.svg" alt="Two Macs reach one rig. The Thunderbolt Mac and the network Mac each run a browser tab and an lsim proxy on 127.0.0.1 that holds that Mac's key. Each proxy reaches lsimd on the rig over mutual TLS with pinned keys: one over Thunderbolt 4, one over Wi-Fi or Ethernet, found with lsim scan. lsimd runs as _lsim, listens once per address, gives each Mac its own device and records which Mac acted. The rig runs Android emulators and a real phone on USB, shows activity from macmon, and guards memory.">
</p>

```bash
lsim        # a menu: doctor, rig setup, scan, pin, rig deploy, open
```

> [!NOTE]
> **Pre-alpha.** Today it runs Android emulators and USB phones on the rig. The iOS simulator
> and builds are not in yet, and latency and device capacity are not yet measured on real
> hardware. Commands may change.

## What it does

Emulators, simulators and Gradle or Xcode builds eat the laptop you are working on. localSim
moves them to a second Mac and shows you the result in a browser tab, so the machine in front
of you stays quiet and fast.

- *Where do the emulators run?* On the **rig**, a spare Mac, headless. You watch and drive them
  live from a browser tab on your Mac: taps, swipes, typing, logs.
- *Can I use a real phone?* Plug it into the rig's USB and it appears as a device, mirrored
  with scrcpy, and you can watch and drive it like an emulator. Checked on a real Android phone.
- *Will the rig run out of memory?* The Rigs page shows CPU, GPU, RAM and power, and how many
  emulators the rig holds. Past comfortable it asks before booting; at the most it refuses.
- *Can two Macs share one rig?* Yes: one on Thunderbolt and one on Wi-Fi, each on its own
  device. See [Two Macs, one rig](#two-macs-one-rig).
- *How is it connected?* Thunderbolt 4 by default (about 1 ms), or the same network.
  `lsim scan` finds the rig for you.
- *Does it care about my framework?* No. The rig runs devices and the shell commands you give
  it, so React Native, Flutter, Kotlin and Swift all look the same to it.

The pieces: `lsim`, a CLI on your Mac that links to the rig, deploys and opens the viewer;
`lsimd`, a daemon on the rig that runs the devices and streams them; and the viewer, a browser
page that shows the screen live and sends input back. The two Macs pin each other's keys,
every connection is mutually authenticated TLS, and devices run as a separate unprivileged
macOS user (`_lsim`).

## Get started

You need two Apple silicon Macs (Thunderbolt 4 between them, or the same network) and
[Bun](https://bun.sh) on your Mac.

```bash
git clone https://github.com/MKS-01/localSim && cd localSim
make install   # puts `lsim` in ~/.local/bin, running this checkout
```

1. **Bootstrap each Mac, once.** On your Mac, run `bash scripts/rig-bootstrap.sh
   mac`. Then on the rig, run the same script with your Mac's public key line
   (`cat ~/.ssh/id_ed25519.pub`):
   ```bash
   bash scripts/rig-bootstrap.sh rig "<your Mac's public key line>"
   ```
   It sets the Thunderbolt 4 link's address, trusts that key, and checks that Remote Login is
   on. It ends by printing the `Host rig-alpha` block to add to `~/.ssh/config` on your Mac.
2. **Check and set up the rig.** `lsim doctor` checks it and changes nothing. `lsim rig
   setup` installs what can be automated and prints the exact command for each step that
   needs you (a password, the Android licences).
3. **Pin the two Macs to each other.** `lsim pin`.
4. **Start the daemon.** `lsim rig deploy --source emulator`.
5. **Open the dashboard.** `lsim open`.

Or run `lsim` and pick each step from the menu. It shows whether the rig is connected, and
what to run next if it is not. `--rig` defaults to `$LSIM_RIG`, then `rig-alpha`, an alias in
`~/.ssh/config`.

## Commands

| Command | What it does |
| --- | --- |
| `lsim` | A menu of the commands below, with the rig's connection status on top; piped or in CI it prints the help |
| `lsim doctor` | Check the rig and change nothing |
| `lsim rig setup` | Install what can be automated: Homebrew, Bun, JDK, macmon, the Android SDK, the pinned scrcpy-server, the `_lsim` user, sleep settings |
| `lsim scan [--write] [--user <name>]` | Find the rig on your network and, with `--write`, add it to `~/.ssh/config`. Shows callsigns only, never addresses |
| `lsim pin [--lan] [--as <name>] [--max-macs <n>]` | Give each Mac its own identity key and swap certificates; the rig's private key never leaves the rig. `--lan` also names the rig's network addresses; `--as` names a second Mac |
| `lsim rig deploy [--source emulator] [--lan] [--max-macs <n>]` | Copy the code to the rig and restart `lsimd` as `_lsim`. `--lan` makes it listen on your network as well as Thunderbolt |
| `lsim open` | Start the local proxy, open the dashboard in Chrome, and show the rig link, device and viewers live (`o` reopens Chrome, `c` copies a sign-in URL, `q` stops) |

In a terminal these show a live panel; piped or in CI they print plain text, so `lsim doctor`
stays scriptable.

## The dashboard

**Devices** lists the rig's Android virtual devices and any phone on its USB. Nothing starts
on its own: a device stays off until you press **Boot**, and **Stop** shuts it down. **Open**
shows a running device's live screen, and a switcher next to its name jumps between running
devices. **Install a build** by dropping an `.apk` on the page (up to 512 MB), picking a
running device, and it installs on the rig as `_lsim`.

**Rigs** opens on **Activity**: live CPU, GPU, RAM, power and temperature (macmon, installed
by `lsim rig setup`), how many emulators the rig's memory holds (running, comfortable with a
build running, and the most), and localSim's own workloads with their memory, CPU and stream
rate. **Details** has the rig's link, key fingerprint, version and uptime, memory for both
Macs coloured by macOS memory pressure, the paired Macs and recent audit-log entries.

On a device's screen:

- The live screen, decoded in the browser (H.264, WebCodecs); a still screen shows the moment
  you connect.
- Taps, swipes and typing; Back, Home and Recents; rotate between portrait and landscape.
- Foldables (tagged FOLDABLE): Closed, Half open and Open, confirmed by what Android reports.
- Screenshot (full-resolution PNG) and Record (video), saved to Downloads.
- Open URL: a web link or deep link opens on the device.
- App tab: Launch, Force stop, Clear data and Uninstall by package name; Clear data and
  Uninstall need a second click.
- Logs tab: live logcat with a text filter, a level filter (V D I W E) and auto-scroll.
- Stats under the screen (fps, decode time, round trip, size, codec) and **Reload stream**
  for a picture that looks frozen.
- Side panels you can resize; the layout runs three columns from 1200 px, two from 860 px,
  one below that.

When the rig can't be reached, Devices and Rigs say "No rig connected" with the reason and
what to try, next to a setup checklist.

## Without Thunderbolt 4

Thunderbolt 4 is the default: about 1 ms and steady. On the same network the rig works over
Wi-Fi or Ethernet with the same mutual TLS and pinned keys. Wi-Fi adds delay that comes and
goes (we measured 5–300 ms), so the screen lags more; Ethernet is close to Thunderbolt 4.

1. With Thunderbolt 4 still connected, run `lsim pin --lan`: the rig's certificate now names its
   network address too (same key).
2. Give the rig a fixed address on your router (a DHCP reservation). Run `lsim scan --write` to
   add it to `~/.ssh/config`, or set `HostName` there yourself, then `ssh <rig>` once to
   accept its key.
3. `lsim rig deploy --lan --source emulator`, then `lsim open`. The header shows the link and
   its live round trip, e.g. `rig-alpha · linked · Wi-Fi · 6 ms`.

To go back to Thunderbolt 4, set `HostName` to the bridge address and deploy without `--lan`.

## Two Macs, one rig

A rig serves two Macs by default (one rig and two Macs, three machines): one on Thunderbolt and
one on the network, or two on the network. Each Mac is pinned under its own name and picks its
own device, so they can watch different emulators at once. If both are on the same device, the
Mac on Thunderbolt drives it (touch, keys, rotate, app actions) and the other watches, with a
VIEW ONLY tag; with no Mac on Thunderbolt, both may drive. Early: built and tested, not yet tried
on two real Macs.

1. On the first Mac, `lsim pin --lan` and `lsim rig deploy --lan --source emulator`. The daemon
   now listens on Thunderbolt and on the network, each address on its own, and announces itself
   on the network as a callsign and a port.
2. On the second Mac, install localSim as in [Get started](#get-started), then
   `lsim scan --write`. It looks for the rig (a few seconds), checks it answers, and adds it to
   `~/.ssh/config` (`--user <name>` if your account on the rig is named differently).
3. Give the second Mac SSH access: on the rig, run `scripts/rig-bootstrap.sh rig "<its public
   key line>"` again, with that Mac's key. `lsim scan` tells you whether this is still needed.
4. `lsim pin --lan --as mac-bravo`, then `lsim open`.

Pinning only ever adds addresses to the rig's certificate. If a pin does change it, `lsim pin`
says so, and each other Mac runs `lsim pin` once to take the new certificate. `lsim pin`
refuses to overwrite a name another Mac holds, and refuses a third Mac. To serve more, raise
the limit on both ends: `lsim pin --max-macs 3` and `lsim rig deploy --max-macs 3`
(or set `LSIM_MAX_MACS`). The Rigs page lists every pinned Mac, and the audit log says
which one did each action.

## Security

Each control has a test that proves the refusal.

- `lsimd` listens on the Thunderbolt Bridge address only, never on every interface. With
  `--lan` it adds the rig's own network addresses, one listener each, still never a wildcard.
- Every connection is mutual TLS 1.3 with pinned keys; there is no unauthenticated endpoint.
- The browser never holds the rig's keys. It talks to the `lsim` proxy on 127.0.0.1, which
  checks Host and Origin and opens with a single-use launch link.
- The emulator and `lsimd` run as `_lsim`. The emulator's control port and adb are reachable
  from the rig itself only.
- Every message is schema-checked with size limits. Links and package names are checked again
  in `lsimd` before they reach the device.
- The rig announces itself on the network only with `--lan`, as a callsign and a port. What
  `lsim scan` hears is checked and used only to find an address; trust comes from the pinned
  keys, never from an announcement.
- Device actions go to the rig's audit log (readable by `_lsim` only; no usernames or paths),
  with which Mac asked. A boot the rig has no memory for is refused by `lsimd` itself and
  audited.
- The Activity page names only localSim's own workloads, and a phone's serial number never
  leaves the rig (the page sees `usb-` plus a short hash).
- scrcpy-server, the helper that mirrors a real phone, is pinned by version and SHA-256.

## Develop

```bash
make setup   # bun install
make install # make setup, then put `lsim` in ~/.local/bin (runs this checkout; rerun after moving the repo)
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # build the Swift helper
```

Issues and pull requests are welcome. Run `make check` and `make test` before sending one. Use
Bun, not npm. The decisions and design rules are in [docs/PLAN.md](docs/PLAN.md), the wire
contract is in [docs/PROTOCOL.md](docs/PROTOCOL.md), and every security control needs a test
that proves its refusal.

## License

Open source under the [Apache License 2.0](LICENSE).
