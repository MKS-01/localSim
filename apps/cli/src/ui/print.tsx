import { interactive } from "../theme.ts";
import { Help, plainUsage } from "./home.tsx";
import { Card, printOnce } from "./kit.tsx";
import type { Summary } from "./tasks.tsx";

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

/** One finished card, for commands that talk with the user instead of running a task list. */
export function printCard(card: Summary) {
  if (interactive()) printOnce(<Card {...card} />);
  else console.log([card.title, ...(card.lines ?? []).map((l) => `  ${l}`)].join("\n"));
}
