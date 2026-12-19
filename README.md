<p align="center">
  <img src="docs/media/mac-mobile-lab-mark.svg" alt="localSim" width="96" height="96">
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
  <a href="#a-second-mac-over-wi-fi-experiment">Wi-Fi experiment</a> ·
  <a href="#security">Security</a> ·
  <a href="docs/PLAN.md">Plan</a> ·
  <a href="docs/PROTOCOL.md">Protocol</a>
</p>

<p align="center">
  <img src="docs/media/how-it-works.svg" alt="Two Macs reach one rig. The Thunderbolt Mac and the Wi-Fi Mac each run a browser tab and an lsim proxy on 127.0.0.1 that holds that Mac's key. Each proxy reaches lsimd on the rig over mutual TLS with pinned keys: one over Thunderbolt 4, one over Wi-Fi as an experiment, found with lsim scan. lsimd runs as _lsim, listens once per address, gives each Mac its own device and records which Mac acted. The rig runs Android emulators, a real phone on USB and iOS simulators, shows activity from macmon, and guards memory.">
</p>

```bash
lsim        # a menu: pair, doctor, rig setup, scan, pin, rig deploy, open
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
- **iOS simulators**, if the rig has Xcode.
- **No framework assumptions.** The rig runs devices and shell commands, so React Native,
  Flutter, Kotlin and Swift all look the same to it.
- **Thunderbolt 4 or newer** between the two Macs, about 1 ms away.
- **A rig that protects itself.** The Rigs page shows CPU, GPU, RAM and power, and the rig
  asks before booting past what its memory holds, then refuses.

## Get started

You need two Apple silicon Macs, joined by Thunderbolt 4 or newer, with
[Bun](https://bun.sh) on both.

```bash
git clone https://github.com/MKS-01/localSim && cd localSim
make install                         # puts `lsim` in ~/.local/bin
```

Do the same on the rig, and turn on Remote Login there (System Settings › General › Sharing).
Then pair the two Macs:

```bash
lsim pair --on-rig                   # on the rig: opens pairing for 2 minutes
lsim pair                            # on your Mac: shows 6 digits to type on the rig
```

That sets up Thunderbolt and SSH, so nothing needs copying by hand. Then, from your Mac:

```bash
lsim doctor                          # check the rig; changes nothing
lsim rig setup                       # install what can be automated, then swap certificates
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
| `lsim pair [--on-rig]` | Pair the two Macs with a 6-digit code; `--on-rig` on the rig |
| `lsim pin` | Swap certificates again, for example to add an address |
| `lsim rig deploy [--source emulator]` | Copy the code to the rig and restart `lsimd` as `_lsim` |
| `lsim open` | Start the local proxy and open the dashboard in Chrome |

In a terminal these show a live panel; piped or in CI they print plain text.

## The dashboard

**Devices** lists the rig's emulators, simulators and phones. A device stays off until you press **Boot**.
**Open** shows its live screen with taps, keys, rotate, screenshot, record, logs and app
actions (launch, force stop, clear data, uninstall). Drop an `.apk`, or a zipped simulator
`.app`, on the page to install it on a running device.

**Rigs** shows live load and how many devices the rig can hold (a simulator takes about 10 GB), plus the rig's link, key
fingerprint, paired Macs and recent audit log.

## A second Mac over Wi-Fi (experiment)

> [!WARNING]
> **Wi-Fi is only an experiment.** It is too slow and laggy for real work: its delay jumps
> between 5 and 300 ms, so the picture stutters and taps land late.

A rig can serve a second Mac over Wi-Fi, with the same mutual TLS. Each Mac picks its own
device; on a shared one the Mac on Thunderbolt drives and the other watches, shown as VIEW ONLY.

```bash
lsim pin --lan                                 # on your Mac
lsim pair --on-rig --lan                       # on the rig
lsim pair --lan --as mac-bravo                 # on the second Mac
lsim rig deploy --lan --source emulator        # on your Mac: restarts lsimd, which lets it in
lsim open                                      # on the second Mac
```

## Security

A shell recipe on the rig is a shell on the rig, so access is tight. Each control has a test
that proves the refusal.

- Mutual TLS 1.3 with keys pinned on both Macs. The one listener without a pinned key is
  pairing: opened by hand at the rig, for 2 minutes and 3 tries, and it grants nothing until the
  6 digits your Mac shows are typed there.
- `lsimd` listens on the Thunderbolt address only, unless you opt in to the Wi-Fi experiment with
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
