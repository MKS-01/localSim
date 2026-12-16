# localSim

Turn a spare Mac into an Android emulator, iOS simulator and build machine, and use it
from a browser on your main Mac as if it were local.

Plug the spare Mac (the **rig**) into your main Mac (the **primary**) with a Thunderbolt
cable. The rig runs the devices and the builds; you watch and drive the devices live in a
browser tab, and builds come back as `.apk`, `.aab` or `.ipa`. It works with any mobile
framework: the rig only runs devices and the build commands you give it.

> **Status: pre-alpha.** The plan and workspace exist; the first milestone (streaming a
> headless Android emulator from the rig to the browser) is in progress. Nothing here is
> usable yet.

## How it will work

- `lsim`: a CLI on the primary that pairs with the rig, boots devices, runs builds and
  opens the viewer.
- `lsimd`: a daemon on the rig that runs emulators, simulators and builds.
- The viewer: a browser page that shows the device screen live and sends taps and keys
  back.
- Security first: the two Macs pin each other's keys at pairing, every connection is
  mutually authenticated TLS, and builds run as a separate unprivileged macOS user.

## Requirements (planned)

- Two Apple silicon Macs connected by a Thunderbolt cable (LAN support later).
- [Bun](https://bun.sh) on the primary.

## Develop

```bash
make setup   # bun install
make check   # type-check every workspace + Biome
make test    # bun test
make helper  # build the Swift helper
```

## Licence

[Apache-2.0](LICENSE)
