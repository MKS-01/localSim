import type { InputMessage } from "./messages.ts";

/** Where the page's control messages go: the stream worker, once the screen has started it. */
let sender: ((message: InputMessage["message"]) => void) | null = null;

export const setSender = (fn: typeof sender) => {
  sender = fn;
};

/** Sends a control message to the rig; false when the stream has not started. */
export function sendControl(message: InputMessage["message"]): boolean {
  if (!sender) return false;
  sender(message);
  return true;
}
