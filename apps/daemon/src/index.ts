// lsimd entry point. Runs on the rig as _lsim.
//   bun apps/daemon/src/index.ts --bind 10.0.0.1 [--port 7412] [--source test-pattern]
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  adbRun,
  appArgs,
  emulatorFrames,
  emulatorInput,
  logcatLines,
  openUrlArgs,
  runningEmulators,
} from "@localsim/devices";
import {
  encoderArgs,
  encodeSized,
  ffmpegFrames,
  rawRgbInput,
  repeatWhenIdle,
  testPatternInput,
} from "@localsim/stream";
import { fileAudit } from "./audit/log.ts";
import { createDaemon, type DeviceActions } from "./server.ts";

const { values } = parseArgs({
  options: {
    bind: { type: "string" },
    port: { type: "string", default: "7412" },
    home: { type: "string", default: join(homedir(), ".lsim") },
    rig: { type: "string", default: "rig-alpha" },
    source: { type: "string", default: "test-pattern" },
    ffmpeg: { type: "string", default: "/opt/homebrew/bin/ffmpeg" },
    sdk: { type: "string", default: "/opt/homebrew/share/android-commandlinetools" },
    "grpc-port": { type: "string", default: "8554" },
  },
});

if (!values.bind) {
  console.error("lsimd: --bind <bridge address> is required (never a wildcard)");
  process.exit(2);
}

const peersDir = join(values.home, "peers");
const pinnedPeers = readdirSync(peersDir)
  .filter((f) => f.endsWith(".crt"))
  .map((f) => readFileSync(join(peersDir, f), "utf8"));

// The emulator renders 1080x2400; fitting it in a 1600 box keeps the shape (720x1600, or
// 1600x720 turned) at under half the pixels.
const EMU_BOX = 1600;
const SERIAL = "emulator-5554";

const protoPath = join(values.sdk, "emulator/lib/emulator_controller.proto");

// The per-boot token from the emulator's discovery file; never logged.
function findEmulator() {
  const emu = runningEmulators(homedir()).find((e) => e.grpcPort === Number(values["grpc-port"]));
  if (!emu) throw new Error(`no running emulator with gRPC on port ${values["grpc-port"]}`);
  return emu;
}

const input =
  values.source === "emulator"
    ? await emulatorInput({
        protoPath,
        port: findEmulator().grpcPort,
        token: findEmulator().grpcToken,
      })
    : undefined;

async function* emulatorPictures() {
  const emu = findEmulator();
  for await (const f of emulatorFrames({
    protoPath,
    port: emu.grpcPort,
    token: emu.grpcToken,
    box: EMU_BOX,
  })) {
    input?.setLandscape(f.width > f.height); // touches follow the picture's shape
    yield f;
  }
}

const video =
  values.source === "test-pattern"
    ? ffmpegFrames(encoderArgs(testPatternInput()), values.ffmpeg)
    : values.source === "emulator"
      ? encodeSized(
          // 10 fps floor while idle: flushes the encoder and keeps key frames coming.
          repeatWhenIdle(emulatorPictures(), 100),
          (w, h, pictures) => ffmpegFrames(encoderArgs(rawRgbInput(w, h)), values.ffmpeg, pictures),
        )
      : undefined;

const adb = join(values.sdk, "platform-tools/adb");
const done = (text: string) => ({ ok: true, text });
const actions: DeviceActions | undefined = input
  ? {
      async rotate(to) {
        await input.rotate(to);
        return done(`Rotated to ${to}.`);
      },
      async openUrl(url) {
        const args = openUrlArgs(url);
        if (!args) return { ok: false, text: "That URL is not allowed." };
        const r = await adbRun(adb, SERIAL, args);
        return r.ok ? done(`Opened ${url}`) : r;
      },
      async app(action, pkg) {
        const args = appArgs(action, pkg);
        if (!args) return { ok: false, text: "That package name is not allowed." };
        const r = await adbRun(adb, SERIAL, args);
        const verb = {
          launch: "Launched",
          stop: "Stopped",
          clear: "Cleared data for",
          uninstall: "Uninstalled",
        };
        if (r.ok) return done(`${verb[action]} ${pkg}.`);
        // monkey and pm print internals when the app is missing; say it plainly instead.
        const missing =
          /No activities found|Unknown package|not installed|DELETE_FAILED_INTERNAL|LAUNCHER/i;
        return missing.test(r.text)
          ? { ok: false, text: `${pkg} is not installed on this device.` }
          : r;
      },
    }
  : undefined;

const server = createDaemon({
  bind: values.bind,
  port: Number(values.port),
  identity: {
    key: readFileSync(join(values.home, "identity.key"), "utf8"),
    cert: readFileSync(join(values.home, "identity.crt"), "utf8"),
  },
  pinnedPeers,
  rig: values.rig,
  version: "0.0.0-m0",
  ...(video ? { video } : {}),
  ...(input ? { input } : {}),
  ...(actions ? { actions } : {}),
  audit: fileAudit(join(values.home, "audit.log")),
  ...(values.source === "emulator" ? { logs: logcatLines(adb, SERIAL) } : {}),
});

// Callsign and counts only: no usernames, hostnames or paths in logs.
console.log(
  `lsimd ${values.rig}: listening on ${values.bind}:${server.port}, ${pinnedPeers.length} pinned peer(s), source ${values.source}`,
);
