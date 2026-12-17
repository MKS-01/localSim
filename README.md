# localSim

Turn a spare Mac into an Android emulator, iOS simulator and build machine, and use it
from a browser on your main Mac as if it were local.

Plug the spare Mac (the **rig**) into your main Mac (the **primary**) with a Thunderbolt
cable. The rig runs the devices and the builds; you watch and drive the devices live in a
browser tab, and builds come back as `.apk`, `.aab` or `.ipa`. It works with any mobile
framework: the rig only runs devices and the build commands you give it.

> **Status: pre-alpha, M0 in progress.** A headless Android emulator on the rig streams
> to Chrome on the primary and can be driven from it. There is no pairing UI or build
> support yet; see [What works today](#what-works-today).

## How it works

- `lsim`: a CLI on the primary that links to the rig, deploys `lsimd` and opens the
  viewer.
- `lsimd`: a daemon on the rig that runs the emulator and streams it.
- The viewer: a browser page that shows the device screen live and sends taps, keys and
  device actions back.
- Security first: the two Macs pin each other's keys, every connection is mutually
  authenticated TLS, and devices run as a separate unprivileged macOS user (`_lsim`).

## What works today

### Linking the two Macs

| Command | What it does |
| --- | --- |
| `lsim` | Open a menu of the commands below (arrow keys and Enter); piped or in CI it prints the help |
| `lsim rig setup`, `lsim doctor` | Set up the rig (Homebrew, Bun, JDK, Android SDK, the `_lsim` user, sleep settings) and check it |
| `lsim pin [--lan]` | Give each Mac its own identity key and swap certificates; the rig's private key never leaves the rig. `--lan` also names the rig's network addresses |
| `lsim rig deploy [--source emulator] [--lan]` | Copy the code to the rig and restart `lsimd` as `_lsim`. `--lan` lets it listen on your network instead of the cable |
| `lsim open` | Start the local proxy, open the dashboard in Chrome, and show the rig link, device and viewers live (`o` reopens Chrome, `c` copies a sign-in URL, `q` stops) |

### The dashboard

**Devices** (the page it opens on) lists the rig's Android virtual devices. Nothing
starts on its own: each device stays off until you press **Boot**, and **Stop** shuts
it down. **Open** shows a running device's live screen; a switcher next to its name
jumps between running devices. **Install a build**: drop an `.apk` on the page or
choose one (up to 512 MB), pick a running device, and it installs on the rig as
`_lsim`. Boots, stops and installs go to the rig's audit log.

**Rigs** shows the rig's link, key fingerprint, lsimd version and uptime, CPU and
memory, the paired machines and recent audit-log entries.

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

When the rig can't be reached, Devices and Rigs say "No rig connected" with the reason
and what to try, next to a setup checklist that ticks off what the dashboard can see.
- Layout follows the plan canvas, and adapts: three columns from 1200 px, two from
  860 px, one below that.

### Security (each control has a test that proves the refusal)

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
  paths).

### Not ready yet

| Item | Status |
| --- | --- |
| Creating AVDs | By hand on the rig (`avdmanager`), as `_lsim` |
| Installing an `.aab` | Needs bundletool, M2; `.apk` works today |
| Pairing by six-digit comparison | M1 (`lsim pin` stands in) |
| Inspect tab, tunnels | Shown as "not yet" in the dashboard |
| Builds from `lsim.toml`, the Builds page | M2 |
| iOS simulator streaming | M3 |
| Safari | Not tested |
| Idle frame rate | About 3 fps against a 10 fps floor |
| Glass-to-glass latency | Not measured yet |

The full roadmap and the M0 acceptance list are in [docs/PLAN.md](docs/PLAN.md); the
wire contract is in [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Requirements (planned)

- Two Apple silicon Macs connected by a Thunderbolt cable, or on the same network (opt-in,
  below).

### Without the cable (opt-in)

The cable is the default: about 1 ms and steady. On the same network the rig works over
Wi-Fi or Ethernet with the same mutual TLS and pinned keys; Wi-Fi adds delay that comes
and goes (we measured 5–300 ms), so the screen lags more. Ethernet is close to the cable.

1. With the cable still in, run `lsim pin --lan`: the rig's certificate now names its
   network address too (same key).
2. Give the rig a fixed address on your router (a DHCP reservation), and set `HostName`
   for the rig in `~/.ssh/config` to it. Run `ssh <rig>` once to accept its key there.
3. `lsim rig deploy --lan --source emulator`, then `lsim open`. The header shows the
   link and its live round trip, e.g. `rig-alpha · linked · Wi-Fi · 6 ms`.

To go back to the cable, set `HostName` to the bridge address and deploy without
`--lan`.
- [Bun](https://bun.sh) on the primary.

## Develop

```bash
make setup   # bun install
make install # make setup, then put `lsim` in ~/.local/bin (runs this checkout; rerun after moving the repo)
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # build the Swift helper
```

## Licence

[Apache-2.0](LICENSE)
