import { parseArgs } from "node:util";
import { doctorCommand } from "./commands/doctor.ts";
import { checkRig, deployCommand, isPinned, openCommand, pinCommand } from "./commands/link.ts";
import { pairCommand, pairOnRigCommand } from "./commands/pair.ts";
import { rigSetupCommand } from "./commands/rig.ts";
import { scanCommand } from "./commands/scan.ts";
import { interactive } from "./theme.ts";
import { type CommandName, showHome } from "./ui/home.tsx";
import { printError, printHelp } from "./ui/print.tsx";

interface Opts {
  rig: string;
  source: string;
  port: number;
  /** Opt-in: reach the rig over the local network (Wi-Fi, Ethernet), not only Thunderbolt. */
  lan: boolean;
  /** This Mac's name to the rig, for a second Mac pinned to the same one. */
  as?: string;
  /** How many Macs the rig serves; default 2 (MML_MAX_MACS overrides). */
  maxMacs?: number;
  /** scan: write the rig into ~/.ssh/config, as this account on the rig. */
  write: boolean;
  user?: string;
  /** pair: this Mac is the rig. */
  onRig: boolean;
}

function run(command: CommandName, o: Opts): Promise<number> {
  switch (command) {
    case "pair":
      return o.onRig ? pairOnRigCommand(o.rig, o.lan) : pairCommand(o.rig, o.lan, o.as);
    case "pair --on-rig":
      return pairOnRigCommand(o.rig, o.lan);
    case "doctor":
      return doctorCommand(o.rig);
    case "rig setup":
      return rigSetupCommand(o.rig);
    case "pin":
      return pinCommand(o.rig, o.lan, o.as, o.maxMacs);
    case "rig deploy":
      return deployCommand(o.rig, o.source, o.lan, o.maxMacs);
    case "scan":
      return scanCommand(o.rig, o.write, o.user);
    case "open":
      return openCommand(o.rig, o.port);
  }
}

/** Runs one command; a thrown error becomes a message and exit code 1, never a stack. */
async function guarded(command: CommandName, o: Opts): Promise<number> {
  try {
    return await run(command, o);
  } catch (e) {
    printError(`mml ${command} failed`, (e as Error).message);
    return 1;
  }
}

const isCommand = (s: string): s is CommandName =>
  ["open", "pair", "doctor", "rig setup", "scan", "pin", "rig deploy"].includes(s);

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      rig: { type: "string" },
      source: { type: "string", default: "emulator" },
      port: { type: "string", default: "7410" },
      lan: { type: "boolean", default: false },
      as: { type: "string" },
      "max-macs": { type: "string" },
      // The old name for --max-macs, still accepted.
      "max-primaries": { type: "string" },
      write: { type: "boolean", default: false },
      user: { type: "string" },
      "on-rig": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  const o: Opts = {
    rig: values.rig ?? process.env.MML_RIG ?? "rig-alpha",
    source: values.source,
    port: Number(values.port),
    lan: values.lan,
    write: values.write,
    onRig: values["on-rig"],
    ...(values.user ? { user: values.user } : {}),
    ...(values.as ? { as: values.as } : {}),
    ...((values["max-macs"] ?? values["max-primaries"])
      ? { maxMacs: Number(values["max-macs"] ?? values["max-primaries"]) }
      : {}),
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
    "mml --help lists the commands; mml alone opens a menu.",
  );
  return 2;
}

process.exit(await main(process.argv.slice(2)));
