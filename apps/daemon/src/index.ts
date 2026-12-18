// lsimd entry point. Runs on the rig as _lsim.
//   bun apps/daemon/src/index.ts --bind 10.0.0.1 [--port 7412] [--source test-pattern]
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  androidDevices,
  combineDevices,
  iosDevices,
  macmonSampler,
  type RawFrame,
  usbDevices,
} from "@localsim/devices";
import { advertise } from "@localsim/link";
import { DEFAULT_MAX_MACS } from "@localsim/security";
import {
  encoderArgs,
  encodeSized,
  ffmpegFrames,
  rawRgbInput,
  repeatWhenIdle,
  testPatternInput,
} from "@localsim/stream";
import { fileAudit, recentAudit } from "./audit/log.ts";
import { createDaemon } from "./server.ts";

const { values } = parseArgs({
  options: {
    // Repeat for each address: Thunderbolt's, and with --lan the rig's network ones.
    bind: { type: "string", multiple: true },
    // One rig and two Macs by default; raise it to serve more.
    "max-macs": { type: "string", default: String(DEFAULT_MAX_MACS) },
    // The old name for --max-macs, still accepted.
    "max-primaries": { type: "string" },
    // Opt-in: listen on local-network addresses (Wi-Fi, Ethernet), not only Thunderbolt.
    lan: { type: "boolean", default: false },
    port: { type: "string", default: "7412" },
    home: { type: "string", default: join(homedir(), ".lsim") },
    rig: { type: "string", default: "rig-alpha" },
    source: { type: "string", default: "test-pattern" },
    ffmpeg: { type: "string", default: "/opt/homebrew/bin/ffmpeg" },
    sdk: { type: "string", default: "/opt/homebrew/share/android-commandlinetools" },
    // macmon feeds the Activity page's CPU, GPU and power; absent means those parts stay empty.
    macmon: { type: "string", default: "/opt/homebrew/bin/macmon" },
    // iOS simulators need Xcode and the Swift helper `lsim rig deploy` builds; without Xcode
    // the rig lists none.
    "developer-dir": { type: "string", default: "/Applications/Xcode.app/Contents/Developer" },
    helper: {
      type: "string",
      default: join(import.meta.dir, "../../../native/lsim-helper/.build/release/lsim-helper"),
    },
    // The pinned scrcpy-server that `lsim rig setup` installs, for real phones over USB.
    scrcpy: { type: "string", default: "/opt/homebrew/share/lsim/scrcpy-server-v5.1.jar" },
  },
});

if (!values.bind?.length) {
  console.error("lsimd: --bind <bridge address> is required (never a wildcard)");
  process.exit(2);
}

const peersDir = join(values.home, "peers");
const peerFiles = readdirSync(peersDir).filter((f) => f.endsWith(".crt"));
const pinnedPeers = peerFiles.map((f) => readFileSync(join(peersDir, f), "utf8"));

// The emulator renders 1080x2400; fitting it in a 1600 box keeps the shape (720x1600, or
// 1600x720 turned) at under half the pixels.
const EMU_BOX = 1600;

/** Raw device pictures to H.264, repeating a still one: fast to flush the encoder, then at 2 fps. */
const encode = (pictures: AsyncIterable<RawFrame>) =>
  encodeSized(repeatWhenIdle(pictures, 100, 500), (w, h, raw) =>
    ffmpegFrames(encoderArgs(rawRgbInput(w, h)), values.ffmpeg, raw),
  );

// "emulator" means the rig's devices: AVDs, USB phones and, with Xcode, iOS simulators.
// None runs until a viewer boots one.
const devices =
  values.source === "emulator"
    ? {
        manager: combineDevices(
          androidDevices({ home: homedir(), sdk: values.sdk, box: EMU_BOX }),
          {
            "usb-": usbDevices({ sdk: values.sdk, jar: values.scrcpy, box: EMU_BOX }),
            "ios-": iosDevices({
              developerDir: values["developer-dir"],
              helper: values.helper,
              box: EMU_BOX,
            }),
          },
        ),
        encode,
        uploads: join(values.home, "uploads"),
      }
    : undefined;

const auditPath = join(values.home, "audit.log");
const server = createDaemon({
  bind: values.bind,
  lan: values.lan,
  port: Number(values.port),
  identity: {
    key: readFileSync(join(values.home, "identity.key"), "utf8"),
    cert: readFileSync(join(values.home, "identity.crt"), "utf8"),
  },
  pinnedPeers,
  maxMacs: Number(values["max-primaries"] ?? values["max-macs"]),
  peerNames: peerFiles.map((f) => f.slice(0, -".crt".length)),
  rig: values.rig,
  version: "0.0.0-m0",
  source: values.source,
  ...(values.source === "test-pattern"
    ? { video: ffmpegFrames(encoderArgs(testPatternInput()), values.ffmpeg) }
    : {}),
  ...(devices ? { devices, sampler: macmonSampler(values.macmon) } : {}),
  audit: fileAudit(auditPath),
  recentAudit: (n) => recentAudit(auditPath, n),
});

// Only a rig opted onto the network announces itself, as a callsign and a port.
if (values.lan) {
  const announce = advertise(values.rig, server.port);
  process.on("exit", () => announce.stop());
}

// Callsign and counts only: no usernames, hostnames or paths in logs.
console.log(
  `lsimd ${values.rig}: ${server.ports.length} listener(s)${values.lan ? " (Thunderbolt and local network)" : ""}, port ${server.port}, ${pinnedPeers.length} pinned peer(s), source ${values.source}`,
);
