// Device actions through the SDK's adb, whose server listens on the rig's loopback only.
// `adb shell` joins its arguments into one device shell command line, so every value is
// checked against a strict pattern here (again: the wire schema checks first) and then
// single-quoted.

const PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const URL = /^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s'"`\\]+$/;

export type AppAction = "launch" | "stop" | "clear" | "uninstall";

export interface ActionResult {
  ok: boolean;
  text: string;
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The argv for one action, or null if a value fails its pattern. Exported for tests. */
export function appArgs(action: AppAction, pkg: string): string[] | null {
  if (!PACKAGE.test(pkg)) return null;
  switch (action) {
    case "launch":
      return ["shell", `monkey -p ${quote(pkg)} -c android.intent.category.LAUNCHER 1`];
    case "stop":
      return ["shell", `am force-stop ${quote(pkg)}`];
    case "clear":
      return ["shell", `pm clear ${quote(pkg)}`];
    case "uninstall":
      return ["uninstall", pkg];
  }
}

export function openUrlArgs(url: string): string[] | null {
  if (url.length > 2000 || !URL.test(url)) return null;
  return ["shell", `am start -a android.intent.action.VIEW -d ${quote(url)}`];
}

/** Runs adb for one device and reports success in a line the user can read. */
export async function adbRun(adb: string, serial: string, args: string[]): Promise<ActionResult> {
  const proc = Bun.spawn([adb, "-s", serial, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const text = `${out}\n${err}`.trim();
  // am, pm and monkey often exit 0 on failure; their output says what happened.
  const failed =
    code !== 0 ||
    /Error|Exception|No activities found|Unknown package|Failure|not found/i.test(text);
  return { ok: !failed, text: text.split("\n").slice(-1)[0]?.slice(0, 300) ?? "" };
}
