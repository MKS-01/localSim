<p align="center">
  <img src="docs/media/localsim-mark.svg" alt="localSim" width="96" height="96">
</p>

<h1 align="center">localSim</h1>

<h3 align="center">Turn a spare Mac into your emulator, simulator and build machine.</h3>

<p align="center">Android emulators, real Android phones and iOS simulators, driven live from a browser tab · Any mobile framework</p>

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
  <img src="docs/media/how-it-works.svg" alt="Two Macs reach one rig. The Thunderbolt Mac and the network Mac each run a browser tab and an lsim proxy on 127.0.0.1 that holds that Mac's key. Each proxy reaches lsimd on the rig over mutual TLS with pinned keys: one over Thunderbolt 4, one over Wi-Fi or Ethernet, found with lsim scan. lsimd runs as _lsim, listens once per address, gives each Mac its own device and records which Mac acted. The rig runs Android emulators, a real phone on USB and iOS simulators, shows activity from macmon, and guards memory.">
</p>

```bash
lsim        # a menu: doctor, rig setup, scan, pin, rig deploy, open
```

> [!NOTE]
> **Pre-alpha.** It runs Android emulators, USB phones and iOS simulators today. Builds are
> not in yet, and latency and device capacity are not measured on real hardware.

## What it does

Emulators and builds eat the laptop you work on. localSim runs them on a second Mac, the
**rig**, and shows the screen in a browser tab on your Mac. You tap, swipe, type and read logs
as if the device were local, and your own machine stays quiet.

- **Android emulators and real phones.** A phone plugged into the rig's USB shows up as a
  device, like an emulator.
- **iOS simulators**, if the rig has Xcode. *Early: not yet used day to day.*
- **No framework assumptions.** The rig runs devices and shell commands, so React Native,
  Flutter, Kotlin and Swift all look the same to it.
- **Thunderbolt 4 by default** (about 1 ms). Ethernet works too. Wi-Fi is an
  experiment: it connects, but it is slow and laggy.
- **Two Macs on one rig**, each on its own device.
- **A rig that protects itself.** The Rigs page shows CPU, GPU, RAM and power, and the rig
  asks before booting past what its memory holds, then refuses.

## Get started

You need two Apple silicon Macs, joined by Thunderbolt 4 or the same network, and
[Bun](https://bun.sh) on yours.

```bash
git clone https://github.com/MKS-01/localSim && cd localSim
make install                         # puts `lsim` in ~/.local/bin
bash scripts/rig-bootstrap.sh mac    # once, on your Mac
```

On the rig, run `bash scripts/rig-bootstrap.sh rig "<your Mac's public key line>"` once. Then,
from your Mac:

```bash
lsim doctor                          # check the rig; changes nothing
lsim rig setup                       # install what can be automated
lsim pin                             # swap keys between the two Macs
lsim rig deploy --source emulator    # start lsimd on the rig
lsim open                            # open the dashboard
```

For iOS, also install Xcode on the rig and open it once. Real iPhones are not supported.

`lsim` on its own opens a menu of these and shows what to run next. `--rig` defaults to
`$LSIM_RIG`, then `rig-alpha`, an alias in `~/.ssh/config`.

## Commands

| Command | What it does |
| --- | --- |
| `lsim doctor` | Check the rig and change nothing |
| `lsim rig setup` | Install Homebrew, Bun, JDK, macmon, the Android SDK, scrcpy-server and the `_lsim` user |
| `lsim scan [--write]` | Find the rig on your network; with `--write`, add it to `~/.ssh/config` |
| `lsim pin [--lan] [--as <name>]` | Swap certificates with the rig. `--lan` adds its network addresses; `--as` names a second Mac |
| `lsim rig deploy [--source emulator] [--lan]` | Copy the code to the rig and restart `lsimd` as `_lsim` |
| `lsim open` | Start the local proxy and open the dashboard in Chrome |

In a terminal these show a live panel; piped or in CI they print plain text.

## The dashboard

**Devices** lists the rig's emulators, simulators and phones. A device stays off until you press **Boot**.
**Open** shows its live screen with taps, keys, rotate, screenshot, record, logs and app
actions (launch, force stop, clear data, uninstall). Drop an `.apk`, or a zipped simulator
`.app`, on the page to install it on a running device.

**Rigs** shows live load and how many devices the rig can hold (a simulator takes about 10 GB), plus the rig's link, key
fingerprint, paired Macs and recent audit log.

## Without Thunderbolt 4

> [!WARNING]
> **Wi-Fi mode is only an experiment.** It is too slow and laggy for real work: its delay jumps
> between 5 and 300 ms, so the picture stutters and taps land late. Use Thunderbolt 4 to work.

On the same network the rig works over Ethernet or Wi-Fi with the same mutual TLS. If you can't
use Thunderbolt 4, prefer Ethernet.

```bash
lsim pin --lan                           # with Thunderbolt still connected
lsim scan --write                        # or set HostName in ~/.ssh/config yourself
lsim rig deploy --lan --source emulator
```

The header then shows the link and its round trip, for example `rig-alpha · linked · Wi-Fi · 6 ms`.

## Two Macs, one rig

A rig serves two Macs by default. Each is pinned under its own name and picks its own device.
On a shared device the Mac on Thunderbolt drives and the other watches, shown as VIEW ONLY.
*Early: built and tested, not yet tried on two real Macs.*

On the second Mac, install localSim, run `lsim scan --write`, then `lsim pin --lan --as mac-bravo`
and `lsim open`. If `lsim scan` says SSH isn't set up, run the rig bootstrap once more on the
rig with that Mac's key. To serve more than two, raise `--max-macs` (or `LSIM_MAX_MACS`) on
`lsim pin` and `lsim rig deploy`.

## Security

A shell recipe on the rig is a shell on the rig, so access is tight. Each control has a test
that proves the refusal.

- Mutual TLS 1.3 with keys pinned on both Macs; no unauthenticated endpoint.
- `lsimd` listens on the Thunderbolt address only, plus the rig's network addresses with
  `--lan`; never on every interface.
- The browser never holds the rig's keys: it talks to a local proxy that checks Host and
  Origin.
- Emulators, simulators and `lsimd` run as the unprivileged `_lsim` user. Every message is schema-checked
  with size limits.
- Device actions go to an audit log that names which Mac asked.

The full list is in [docs/PLAN.md](docs/PLAN.md) and the wire contract in
[docs/PROTOCOL.md](docs/PROTOCOL.md).

## Develop

```bash
make setup   # bun install
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # the Swift helper for iOS simulators
```

Issues and pull requests are welcome. Use Bun, not npm, and run `make check` and `make test`
first.

## License

Open source under the [Apache License 2.0](LICENSE).
