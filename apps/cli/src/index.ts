import { parseArgs } from "node:util";
import { doctorCommand } from "./commands/doctor.ts";
import { rigSetupCommand } from "./commands/rig.ts";

const USAGE = `lsim: drive a rig Mac's emulators and builds from this Mac

  lsim doctor     [--rig <ssh-alias>]   check the rig, change nothing
  lsim rig setup  [--rig <ssh-alias>]   install and configure what can be automated

  --rig defaults to $LSIM_RIG, then rig-alpha (an alias in ~/.ssh/config).
  First time? Run scripts/rig-bootstrap.sh at each Mac.`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { rig: { type: "string" }, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
  });
  const rig = values.rig ?? process.env.LSIM_RIG ?? "rig-alpha";
  const command = positionals.join(" ");

  if (values.help || command === "") {
    console.log(USAGE);
    return 0;
  }
  if (command === "doctor") return doctorCommand(rig);
  if (command === "rig setup") return rigSetupCommand(rig);
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  return 2;
}

process.exit(await main(process.argv.slice(2)));
