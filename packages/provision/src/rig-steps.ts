import { SCRCPY_SHA256, SCRCPY_URL, SCRCPY_VERSION } from "@mml/stream";
import { must, type Step, succeeds } from "./step.ts";

export const LSIM_USER = "_lsim";
export const LSIM_HOME = "/var/lsim";
export const ANDROID_SDK = "/opt/homebrew/share/android-commandlinetools";
/** The pinned scrcpy-server for real phones; mmld pushes it to the phone it mirrors. */
export const SCRCPY_JAR = `/opt/homebrew/share/lsim/scrcpy-server-v${SCRCPY_VERSION}.jar`;
/** Xcode is the user's own download (it needs an Apple ID); only iOS simulators use it. */
export const XCODE_DEV = "/Applications/Xcode.app/Contents/Developer";
export const JAVA_HOME = "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home";
export const FORMULAE = ["bun", "rsync", "openjdk@21", "macmon"] as const;
const FORMULA_SOURCE: Record<(typeof FORMULAE)[number], string> = {
  bun: "oven-sh/bun/bun",
  rsync: "rsync",
  "openjdk@21": "openjdk@21",
  // Reads CPU, GPU and power without root, for the Activity page.
  macmon: "macmon",
};

export interface RigConfig {
  /** SSH alias of the rig, e.g. rig-alpha. Only used to print commands for the user. */
  host: string;
  /** sdkmanager path of the emulator system image. */
  systemImage: string;
}

// Play Store variant: no adb root, but matches what a Mac usually has, so it can be
// copied over the bridge in seconds instead of downloaded on the rig.
export const DEFAULT_SYSTEM_IMAGE = "system-images;android-36;google_apis_playstore;arm64-v8a";

const sdkmanager = (args: string) =>
  `JAVA_HOME=${JAVA_HOME} sdkmanager --sdk_root=${ANDROID_SDK} ${args}`;

/** "system-images;android-36;google_apis;arm64-v8a" -> its folder under the SDK. */
export const imageDir = (image: string) => `${ANDROID_SDK}/${image.split(";").join("/")}`;

/** Root-level setup the user runs once with sudo. Idempotent; reviewable on the rig. */
export function systemScript(): string {
  return `#!/bin/bash
# mac-mobile-lab rig system setup. Run once with: sudo bash ~/.lsim/sudo/system.sh
# Safe to run again. Creates the ${LSIM_USER} role account that runs emulators and builds,
# lets the owner start processes as ${LSIM_USER} (never as root), and keeps the rig awake
# on power with the lid closed.
set -euo pipefail
OWNER="\${SUDO_USER:?run this with sudo, from the owner account}"

if ! dscl . -read /Users/${LSIM_USER} >/dev/null 2>&1; then
  # Hidden role account: UID below 500, no password, no login shell.
  used=" $(dscl . -list /Users UniqueID | awk '{print $2}' | tr '\\n' ' ') $(dscl . -list /Groups PrimaryGroupID | awk '{print $2}' | tr '\\n' ' ') "
  id=""
  for i in $(seq 499 -1 400); do
    case "$used" in *" $i "*) ;; *) id=$i; break ;; esac
  done
  [ -n "$id" ] || { echo "no free id between 400 and 499"; exit 1; }
  dscl . -create /Groups/${LSIM_USER}
  dscl . -create /Groups/${LSIM_USER} PrimaryGroupID "$id"
  dscl . -create /Groups/${LSIM_USER} RealName "mac-mobile-lab"
  dscl . -create /Groups/${LSIM_USER} Password "*"
  dscl . -create /Users/${LSIM_USER}
  dscl . -create /Users/${LSIM_USER} UniqueID "$id"
  dscl . -create /Users/${LSIM_USER} PrimaryGroupID "$id"
  dscl . -create /Users/${LSIM_USER} UserShell /usr/bin/false
  dscl . -create /Users/${LSIM_USER} NFSHomeDirectory ${LSIM_HOME}
  dscl . -create /Users/${LSIM_USER} RealName "mac-mobile-lab"
  dscl . -create /Users/${LSIM_USER} Password "*"
  dscl . -create /Users/${LSIM_USER} IsHidden 1
  echo "created ${LSIM_USER} (id $id)"
fi
mkdir -p ${LSIM_HOME}
chown ${LSIM_USER}:${LSIM_USER} ${LSIM_HOME}
chmod 700 ${LSIM_HOME}

# The owner may run commands as ${LSIM_USER} without a password; nothing as root.
rule="$OWNER ALL=(${LSIM_USER}) NOPASSWD: ALL"
tmp=$(mktemp)
echo "$rule" >"$tmp"
visudo -cf "$tmp" >/dev/null
install -m 0440 -o root -g wheel "$tmp" /etc/sudoers.d/lsim
rm -f "$tmp"

# On power: never sleep, including with the lid closed (M0 acceptance 5).
pmset -c sleep 0
pmset -a disablesleep 1
echo "system setup done"
`;
}

export function rigSteps(cfg: RigConfig): Step[] {
  const ssh = (cmd: string) => `ssh -t ${cfg.host} '${cmd}'`;
  return [
    {
      id: "homebrew",
      title: "Homebrew",
      async check(sh) {
        const ok = await succeeds(sh, "command -v brew");
        return { ok, detail: ok ? "installed" : "not installed" };
      },
      fix: {
        kind: "manual",
        instructions: [
          "Homebrew's installer needs the rig owner's password. At the rig, run the",
          "install command from https://brew.sh, then run mml rig setup again.",
        ],
      },
    },
    {
      id: "formulae",
      title: "Bun, GNU rsync, JDK 21, macmon",
      async check(sh) {
        const r = await sh.run(`brew list --versions ${FORMULAE.join(" ")}`);
        const have = new Set(r.stdout.split("\n").map((l) => l.split(" ")[0]));
        const missing = FORMULAE.filter((f) => !have.has(f));
        return missing.length === 0
          ? { ok: true, detail: "installed" }
          : { ok: false, detail: `missing: ${missing.join(", ")}` };
      },
      fix: {
        kind: "auto",
        describe: "brew install",
        async apply(sh) {
          const names = FORMULAE.map((f) => FORMULA_SOURCE[f]).join(" ");
          await must(sh, `HOMEBREW_NO_AUTO_UPDATE=1 NONINTERACTIVE=1 brew install ${names}`);
        },
      },
    },
    {
      id: "android-cmdline-tools",
      title: "Android command-line tools",
      async check(sh) {
        const ok = await succeeds(sh, "brew list --cask android-commandlinetools");
        return { ok, detail: ok ? "installed" : "not installed" };
      },
      fix: {
        kind: "auto",
        describe: "brew install --cask android-commandlinetools",
        async apply(sh) {
          await must(
            sh,
            "HOMEBREW_NO_AUTO_UPDATE=1 NONINTERACTIVE=1 brew install --cask android-commandlinetools",
          );
        },
      },
    },
    {
      id: "android-licences",
      title: "Android SDK licences",
      async check(sh) {
        const ok = await succeeds(sh, `test -s ${ANDROID_SDK}/licenses/android-sdk-license`);
        return { ok, detail: ok ? "accepted" : "not accepted" };
      },
      fix: {
        kind: "manual",
        instructions: [
          "The licences are legal terms, so you accept them yourself. From your Mac:",
          `  ${ssh(sdkmanager("--licenses"))}`,
          "Read each one and answer y.",
        ],
      },
    },
    {
      id: "android-packages",
      title: "Android platform-tools, emulator, system image",
      async check(sh) {
        const paths = {
          "platform-tools": `${ANDROID_SDK}/platform-tools/adb`,
          emulator: `${ANDROID_SDK}/emulator/emulator`,
          [cfg.systemImage]: `${imageDir(cfg.systemImage)}/system.img`,
        };
        const missing: string[] = [];
        for (const [name, path] of Object.entries(paths)) {
          if (!(await succeeds(sh, `test -e ${path}`))) missing.push(name);
        }
        return missing.length === 0
          ? { ok: true, detail: "installed" }
          : { ok: false, detail: `missing: ${missing.join(", ")}` };
      },
      fix: {
        kind: "auto",
        describe: "sdkmanager install",
        async apply(sh) {
          await must(sh, sdkmanager(`"platform-tools" "emulator" "${cfg.systemImage}"`));
        },
      },
    },
    {
      id: "scrcpy-server",
      title: `scrcpy-server ${SCRCPY_VERSION} (for real phones)`,
      async check(sh) {
        const ok = await succeeds(
          sh,
          `test "$(shasum -a 256 ${SCRCPY_JAR} | cut -d' ' -f1)" = ${SCRCPY_SHA256}`,
        );
        return ok
          ? { ok: true, detail: "installed, checksum matches" }
          : { ok: false, detail: "missing or not the pinned file" };
      },
      fix: {
        kind: "auto",
        describe: "download, check the SHA-256, install",
        async apply(sh) {
          // The checksum is compared before the file moves into place: no other bytes get in.
          await must(
            sh,
            `mkdir -p ${SCRCPY_JAR.replace(/\/[^/]+$/, "")} && t=$(mktemp) && ` +
              `curl -fsSL -o "$t" ${SCRCPY_URL} && ` +
              `test "$(shasum -a 256 "$t" | cut -d' ' -f1)" = ${SCRCPY_SHA256} && ` +
              `mv "$t" ${SCRCPY_JAR} && chmod 644 ${SCRCPY_JAR}`,
          );
        },
      },
    },
    {
      id: "system",
      title: `${LSIM_USER} user, sudo rule, no sleep on power`,
      async check(sh) {
        const missing: string[] = [];
        if (!(await succeeds(sh, `dscl . -read /Users/${LSIM_USER} UniqueID`))) {
          missing.push(`${LSIM_USER} user`);
        } else if (!(await succeeds(sh, `sudo -n -u ${LSIM_USER} /usr/bin/true`))) {
          missing.push(`sudo rule for ${LSIM_USER}`);
        }
        const custom = (await sh.run("pmset -g custom")).stdout;
        const ac = custom.split("AC Power:")[1] ?? "";
        if (!/^\s*sleep\s+0\b/m.test(ac)) missing.push("sleep 0 on power");
        if (!/SleepDisabled\s+1/.test((await sh.run("pmset -g")).stdout)) {
          missing.push("disablesleep");
        }
        return missing.length === 0
          ? { ok: true, detail: "done" }
          : { ok: false, detail: `missing: ${missing.join(", ")}` };
      },
      fix: {
        kind: "manual",
        async prepare(sh) {
          const b64 = Buffer.from(systemScript()).toString("base64");
          await must(
            sh,
            `mkdir -p ~/.lsim/sudo && echo ${b64} | base64 -d > ~/.lsim/sudo/system.sh && chmod 600 ~/.lsim/sudo/system.sh`,
          );
        },
        instructions: [
          "Needs your rig password once. mml rig setup puts the script on the rig; read it:",
          `  ssh ${cfg.host} cat .lsim/sudo/system.sh`,
          "then run it:",
          `  ${ssh("sudo bash ~/.lsim/sudo/system.sh")}`,
        ],
      },
    },
    {
      id: "xcode",
      title: "Xcode (for iOS simulators, optional)",
      async check(sh) {
        // Android needs none of this, so a rig without Xcode is still ready.
        if (!(await succeeds(sh, `test -d ${XCODE_DEV}`))) {
          return { ok: true, detail: "not installed: Android only" };
        }
        const xcode = `DEVELOPER_DIR=${XCODE_DEV} xcrun`;
        if (!(await succeeds(sh, `${xcode} xcodebuild -checkFirstLaunchStatus`))) {
          return { ok: false, detail: "first launch not finished" };
        }
        const runtimes = (await sh.run(`${xcode} simctl list runtimes`)).stdout;
        const ios = [...runtimes.matchAll(/^iOS ([\d.]+)/gm)].map((m) => m[1]);
        return ios.length > 0
          ? { ok: true, detail: `iOS ${ios.join(", ")}` }
          : { ok: false, detail: "no iOS runtime" };
      },
      fix: {
        kind: "manual",
        instructions: [
          "Accept Xcode's licence and finish its first launch, then add the iOS runtime:",
          `  ${ssh(`sudo ${XCODE_DEV}/usr/bin/xcodebuild -license accept`)}`,
          `  ${ssh(`sudo ${XCODE_DEV}/usr/bin/xcodebuild -runFirstLaunch`)}`,
          `  ${ssh(`${XCODE_DEV}/usr/bin/xcodebuild -downloadPlatform iOS`)}`,
        ],
      },
    },
    {
      id: "filevault",
      title: "FileVault",
      async check(sh) {
        const out = (await sh.run("fdesetup status")).stdout;
        const ok = /FileVault is On/.test(out);
        return { ok, detail: ok ? "on" : "off" };
      },
      fix: {
        kind: "manual",
        instructions: ["At the rig: System Settings > Privacy & Security > FileVault > Turn On."],
      },
    },
  ];
}
