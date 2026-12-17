import { interactive } from "../theme.ts";
import { Help, plainUsage } from "./home.tsx";
import { Card, printOnce } from "./kit.tsx";

export function printHelp() {
  if (interactive()) printOnce(<Help />);
  else console.log(plainUsage());
}

/** An error as a danger card in a terminal, plain text on stderr otherwise. */
export function printError(title: string, detail: string) {
  if (interactive())
    printOnce(<Card tone="danger" title={title} lines={detail.split("\n")} />, "err");
  else console.error(`${title}\n${detail}`);
}
