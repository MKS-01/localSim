// lsimd entry point. Runs on the rig as _lsim.
//   bun apps/daemon/src/index.ts --bind 10.0.0.1 [--port 7412] [--source test-pattern]
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { encoderArgs, ffmpegFrames, testPatternInput } from "@localsim/stream";
import { createDaemon } from "./server.ts";

const { values } = parseArgs({
  options: {
    bind: { type: "string" },
    port: { type: "string", default: "7412" },
    home: { type: "string", default: join(homedir(), ".lsim") },
    rig: { type: "string", default: "rig-alpha" },
    source: { type: "string", default: "test-pattern" },
    ffmpeg: { type: "string", default: "/opt/homebrew/bin/ffmpeg" },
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

const video =
  values.source === "test-pattern"
    ? ffmpegFrames(encoderArgs(testPatternInput()), values.ffmpeg)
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
});

// Callsign and counts only: no usernames, hostnames or paths in logs.
console.log(
  `lsimd ${values.rig}: listening on ${values.bind}:${server.port}, ${pinnedPeers.length} pinned peer(s), source ${values.source}`,
);
