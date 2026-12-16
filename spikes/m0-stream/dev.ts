// M0 spike, primary only: ffmpeg test pattern -> lsimd -> lsim proxy -> browser.
// Exercises the real stream path with throwaway keys, before the rig is in the loop.
//   bun spikes/m0-stream/dev.ts            (LSIM_PORT to change the proxy port)

import { mtlsClientOptions } from "@localsim/security";
import { testIdentities } from "@localsim/security/testing";
import { encoderArgs, ffmpegFrames, testPatternInput } from "@localsim/stream";
import { createProxy } from "../../apps/cli/src/proxy/server.ts";
import { buildViewer } from "../../apps/cli/src/viewer-assets.ts";
import { createDaemon } from "../../apps/daemon/src/server.ts";

const ids = testIdentities();
const rig = ids.make("rig-alpha");
const primary = ids.make("alpha");

const daemon = createDaemon({
  bind: "127.0.0.1",
  port: 0,
  identity: rig,
  pinnedPeers: [primary.cert],
  rig: "rig-alpha",
  version: "0.0.0-m0",
  video: ffmpegFrames(encoderArgs(testPatternInput())),
});

const proxy = createProxy({
  port: Number(process.env.LSIM_PORT ?? 7410),
  rig: { url: `https://127.0.0.1:${daemon.port}`, tls: mtlsClientOptions(primary, rig.cert) },
  assets: await buildViewer(),
});

console.log(`lsimd  https://127.0.0.1:${daemon.port} (mTLS, throwaway keys)`);
console.log(`proxy  http://127.0.0.1:${proxy.server.port}`);
console.log(`\nOpen this once (single use):\n  ${proxy.launchUrl()}\n`);

function stop() {
  proxy.stop();
  daemon.stop(true);
  ids.cleanup();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
