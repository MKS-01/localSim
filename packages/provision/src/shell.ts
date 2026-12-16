/** The port every provisioning step talks through: run one shell command on the rig. */
export interface RigShell {
  run(command: string): Promise<ShellResult>;
}

export interface ShellResult {
  code: number;
  stdout: string;
  stderr: string;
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
      return { code, stdout, stderr };
    },
  };
}
