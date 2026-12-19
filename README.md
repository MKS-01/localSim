<p align="center">
  <img src="apps/viewer/src/icon.svg" alt="mac-mobile-lab" width="96" height="96">
</p>

<h1 align="center">mac-mobile-lab</h1>

<h3 align="center">Your emulators are eating your Mac. Run them on the spare one.</h3>

<p align="center">Android emulators, real Android phones and iOS simulators on a second Mac,<br>live in a browser tab on yours.</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--alpha-0a0a0a?style=flat-square" alt="Pre-alpha">
  <img src="https://img.shields.io/badge/macOS-Apple_silicon-0a0a0a?style=flat-square&logo=apple&logoColor=white" alt="macOS on Apple silicon">
  <img src="https://img.shields.io/badge/Bun-0a0a0a?style=flat-square&logo=bun&logoColor=white" alt="Bun">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0a0a0a?style=flat-square" alt="Apache-2.0 License"></a>
</p>

<p align="center">
  <a href="#why-use-it">Why use it</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#security">Security</a>
</p>

## Why use it

One iOS simulator can hold 8 to 12 GB of memory. Add an Android emulator, an IDE and a build, and
the laptop you work on slows to a crawl. Meanwhile, your old Mac sits in a drawer.

Plug it in. It runs the devices, and you use them from Chrome.

- **Get your Mac back.** The memory, the heat and the fan noise move to the other machine.
- **Every device in one tab.** Switch between emulators, simulators and an Android phone on
  USB. Tap, type, rotate, record, take screenshots and read logs.
- **Keep your workflow.** Build the way you do now, then drop the `.apk` or zipped `.app` on the
  page to install it. React Native, Flutter, Kotlin, Swift: it doesn't care which.
- **Your hardware, your desk.** No cloud, no account, no per-minute bill. One Thunderbolt cable,
  about 1 ms between the two Macs.
- **It knows its limits.** The spare Mac knows how many devices fit in its memory, and refuses to
  start one too many.

## Get started

You need two Apple silicon Macs, a Thunderbolt 4 (or newer) cable and [Bun](https://bun.sh) on
both. For iOS simulators, the spare Mac also needs Xcode.

**1. On both Macs**, install it. On the spare one, also turn on Remote Login (System Settings ›
General › Sharing).

```bash
git clone https://github.com/MKS-01/mac-mobile-lab && cd mac-mobile-lab
make install
```

**2. Pair them.** Your Mac shows 6 digits; type them on the spare one.

```bash
mml pair --on-rig                   # on the spare Mac
mml pair                            # on your Mac
```

**3. From your Mac**, set it up and open the dashboard.

```bash
mml rig setup                       # installs what the spare Mac needs
mml rig deploy --source emulator    # starts it
mml open                            # opens the dashboard
```

Stuck? `mml doctor` says what is missing, and `mml` on its own opens a menu of every command.

## How it works

The spare Mac is called **the rig**. It runs the devices and sends their screens to your browser as
video; your taps and keys go back the other way.

<p align="center">
  <img src="docs/media/how-it-works.svg" alt="Two Macs reach one rig. The Thunderbolt Mac and the Wi-Fi Mac each run a browser tab and an mml proxy on 127.0.0.1 that holds that Mac's key. Each proxy reaches mmld on the rig over mutual TLS with pinned keys: one over Thunderbolt 4, one over Wi-Fi as an experiment, found with mml scan. mmld runs as _mml, listens once per address, gives each Mac its own device and records which Mac acted. The rig runs Android emulators, a real phone on USB and iOS simulators, shows activity from macmon, and guards memory.">
</p>

<details>
<summary><b>Share one rig between two Macs, over Wi-Fi (experiment)</b></summary>

<br>

A second Mac can join over Wi-Fi and use its own device. Expect lag: the delay jumps between 5 and
300 ms, so Thunderbolt is the way to do real work.

```bash
mml pin --lan                                 # on your Mac
mml pair --on-rig --lan                       # on the rig
mml pair --lan --as mac-bravo                 # on the second Mac
mml rig deploy --lan --source emulator        # on your Mac
mml open                                      # on the second Mac
```

</details>

## Security

Only Macs you pair can connect, and pairing takes someone at both keyboards.

- Everything between the Macs is encrypted, with each Mac's key pinned on the other (mutual TLS 1.3).
- The rig listens on the Thunderbolt link only, unless you turn on Wi-Fi yourself.
- Devices run as a separate user with no admin rights, and device actions are logged.

The details are in the [protocol](docs/PROTOCOL.md) and the [decision log](docs/PLAN.md).

## Contributing

Issues and pull requests are welcome. Run `make check` and `make test` first, and use Bun, not npm.

## License

[Apache License 2.0](LICENSE)
