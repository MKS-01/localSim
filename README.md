<p align="center">
  <img src="apps/viewer/src/icon.svg" alt="mac-mobile-lab" width="96" height="96">
</p>

<h1 align="center">mac-mobile-lab</h1>

<h3 align="center">Turn a spare Mac into your mobile device lab.</h3>

<p align="center">Run Android emulators, Android phones and iOS simulators on it, and use them from your browser.</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--alpha-0a0a0a?style=flat-square" alt="Pre-alpha">
  <img src="https://img.shields.io/badge/macOS-Apple_silicon-0a0a0a?style=flat-square&logo=apple&logoColor=white" alt="macOS on Apple silicon">
  <img src="https://img.shields.io/badge/Bun-0a0a0a?style=flat-square&logo=bun&logoColor=white" alt="Bun">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0a0a0a?style=flat-square" alt="Apache-2.0 License"></a>
</p>

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#security">Security</a>
</p>

## What it does

Emulators and simulators take a lot of memory: a single iOS simulator can hold 8 to 12 GB.
mac-mobile-lab moves them to a second Mac and shows their screens in a browser tab on yours.

- **Frees up your Mac.** Devices use the other machine's memory and CPU.
- **All your devices in one place.** Switch between emulators, simulators and an Android phone on
  USB. Tap, type, rotate, record, take screenshots and read logs.
- **Works with any framework.** Build as you do now, then drop the `.apk` or zipped `.app` on the
  page to install it.
- **Stays local.** No cloud and no account. The two Macs talk over Thunderbolt, about 1 ms apart.
- **Watches its memory.** It shows how many devices fit, and refuses to start one too many.

## Get started

You need two Apple silicon Macs, a Thunderbolt 4 (or newer) cable and [Bun](https://bun.sh) on
both. For iOS simulators, the spare Mac also needs Xcode.

**1. On both Macs**, install it. On the spare one, also turn on Remote Login (System Settings ›
General › Sharing).

```bash
git clone https://github.com/MKS-01/mac-mobile-lab && cd mac-mobile-lab
make install                        # adds `mml` to ~/.local/bin
```

**Using an AI coding agent?** After cloning, open the folder in Claude Code and say "set up my rig".
The [setup skill](.claude/skills/mac-mobile-lab-setup/SKILL.md) has it run what it can and ask you
for the steps that need a person: pairing, passwords and licences. With another agent, point it at
that file.

**2. Pair them.** Start on the spare Mac, then run `mml pair` on yours within 2 minutes. Yours shows
6 digits: type them on the spare one, then confirm on yours. Run each in a
terminal on that Mac itself, not over SSH.

```bash
mml pair --on-rig                   # on the spare Mac, first
mml pair                            # on your Mac
```

**3. From your Mac**, set it up and open the dashboard.

```bash
mml rig setup                       # repeat until it says "Rig ready"
mml rig deploy                      # starts it
mml open                            # opens the dashboard
```

`mml rig setup` installs most things itself. It stops when a step needs you, such as Homebrew, the
Android licences or your password, and tells you what to run. With no devices yet, the dashboard
shows how to create your first emulator.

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
mml rig deploy --lan                          # on your Mac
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
