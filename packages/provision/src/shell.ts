/** The port every provisioning step talks through: run one shell command on the rig. */
export interface RigShell {
  run(command: string): Promise<ShellResult>;
}

export interface ShellResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** ssh could not reach or log in to the rig, so no check or fix ever ran there. */
export class RigUnreachable extends Error {
  constructor(host: string, reason: string) {
    super(
      `${host} is unreachable over SSH (${reason}).\n` +
        "Check Thunderbolt or Wi-Fi, and HostName for the alias in ~/.ssh/config.",
    );
    this.name = "RigUnreachable";
  }
}

// A non-interactive SSH session gets a minimal PATH without Homebrew.
const RIG_PATH = "export PATH=/opt/homebrew/bin:/opt/homebrew/sbin:$PATH;";

/**
 * SSH adapter. `host` is an alias from the user's ~/.ssh/config (e.g. rig-alpha).
 * BatchMode: never prompt; anything needing a password is a manual step instead.
 */
export function sshShell(host: string): RigShell {
  return {
    async run(command) {
      const proc = Bun.spawn(
        [
          "ssh",
          "-T",
          "-o",
          "BatchMode=yes",
          "-o",
          "ConnectTimeout=5",
          host,
          `${RIG_PATH} ${command}`,
        ],
        { stdout: "pipe", stderr: "pipe", stdin: "ignore" },
      );
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      // 255 is ssh's own failure (connect, auth); a remote command exiting 255 is rare enough to ignore.
      if (code === 255) throw new RigUnreachable(host, sshReason(stderr));
      return { code, stdout, stderr };
    },
  };
}

/** The last line of ssh's complaint, with network addresses redacted (they stay out of output). */
function sshReason(stderr: string): string {
  const last = stderr.trim().split("\n").pop() ?? "";
  const reason = last.replace(/\d{1,3}(\.\d{1,3}){3}/g, "<address>").replace(/^.*?port \d+: /, "");
  return reason || "no reason given";
}

/** Throws RigUnreachable when ssh cannot get a session; resolves quietly otherwise. */
export async function assertReachable(sh: RigShell): Promise<void> {
  await sh.run("true");
}
