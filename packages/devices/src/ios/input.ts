import type { DeviceInput } from "../port.ts";

// USB HID keyboard usages (page 7) on a US layout, which is what a simulator expects.
const NAMED: Record<string, number> = {
  Enter: 40,
  Escape: 41,
  Backspace: 42,
  Tab: 43,
  Home: 74,
  PageUp: 75,
  Delete: 76,
  End: 77,
  PageDown: 78,
  ArrowRight: 79,
  ArrowLeft: 80,
  ArrowDown: 81,
  ArrowUp: 82,
};
// From usage 30 up: the plain and the shifted character of each key. 40 to 43 are named keys.
const ROW = "1234567890\0\0\0\0 -=[]\\\0;'`,./";
const SHIFTED = '!@#$%^&*()\0\0\0\0\0_+{}|\0:"~<>?';

/** A web key name as a usage and shift, or null when a simulator has no such key. */
export function hidKey(key: string): { usage: number; shift: boolean } | null {
  const named = NAMED[key];
  if (named !== undefined) return { usage: named, shift: false };
  if (key.length !== 1) return null;
  const letter = key.toLowerCase().charCodeAt(0) - 97;
  if (letter >= 0 && letter < 26) return { usage: 4 + letter, shift: key !== key.toLowerCase() };
  const plain = ROW.indexOf(key);
  if (plain >= 0) return { usage: 30 + plain, shift: false };
  const shifted = SHIFTED.indexOf(key);
  return shifted >= 0 ? { usage: 30 + shifted, shift: true } : null;
}

/** Touches and keys as the helper's one-line commands. */
export function simInput(send: (line: string) => void): DeviceInput {
  let down = false;
  return {
    touch(id, x, y, pressed) {
      if (id !== 0) return; // one finger: the helper has one pointer
      if (!pressed && !down) return;
      const phase = pressed ? (down ? "m" : "d") : "u";
      down = pressed;
      send(`t ${phase} ${x.toFixed(5)} ${y.toFixed(5)}`);
    },
    key(key) {
      if (key === "GoHome") return send("h");
      if (key === "AppSwitch") return send("s");
      const k = hidKey(key);
      if (k) send(`k ${k.usage} ${k.shift ? 1 : 0}`);
    },
  };
}
