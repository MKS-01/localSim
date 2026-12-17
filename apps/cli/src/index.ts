import { parseArgs } from "node:util";
import { doctorCommand } from "./commands/doctor.ts";
import { checkRig, deployCommand, isPinned, openCommand, pinCommand } from "./commands/link.ts";
import { rigSetupCommand } from "./commands/rig.ts";
import { interactive } from "./theme.ts";
import { type CommandName, showHome } from "./ui/home.tsx";
import { printError, printHelp } from "./ui/print.tsx";

interface Opts {
  rig: string;
  source: string;
  port: number;
  /** Opt-in: reach the rig over the local network (Wi-Fi, Ethernet), not only the cable. */
  lan: boolean;
}

function run(command: CommandName, o: Opts): Promise<number> {
  switch (command) {
    case "doctor":
      return doctorCommand(o.rig);
    case "rig setup":
      return rigSetupCommand(o.rig);
    case "pin":
      return pinCommand(o.rig, o.lan);
    case "rig deploy":
      return deployCommand(o.rig, o.source, o.lan);
    case "open":
      return openCommand(o.rig, o.port);
  }
}

/** Runs one command; a thrown error becomes a message and exit code 1, never a stack. */
async function guarded(command: CommandName, o: Opts): Promise<number> {
  try {
    return await run(command, o);
  } catch (e) {
    printError(`lsim ${command} failed`, (e as Error).message);
    return 1;
  }
}

const isCommand = (s: string): s is CommandName =>
  ["open", "doctor", "rig setup", "pin", "rig deploy"].includes(s);

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      rig: { type: "string" },
      source: { type: "string", default: "test-pattern" },
      port: { type: "string", default: "7410" },
      lan: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  const o: Opts = {
    rig: values.rig ?? process.env.LSIM_RIG ?? "rig-alpha",
    source: values.source,
    port: Number(values.port),
    lan: values.lan,
  };
  const command = positionals.join(" ");

  if (values.help || (command === "" && !interactive())) {
    printHelp();
    return 0;
  }
  if (command === "") {
    // The menu comes back after each command, until the user quits.
    for (;;) {
      const picked = await showHome({
        rig: o.rig,
        pinned: isPinned(o.rig),
        source: o.source,
        check: () => checkRig(o.rig),
      });
      if (!picked) return 0;
      await guarded(picked, o);
    }
  }
  if (isCommand(command)) return guarded(command, o);
  printError(
    `unknown command: ${command}`,
    "lsim --help lists the commands; lsim alone opens a menu.",
  );
  return 2;
}

process.exit(await main(process.argv.slice(2)));
