import { type EncodedFrame, SCRCPY_VERSION, ScrcpyVideo } from "@localsim/stream";
import { adbRun } from "./adb.ts";

const DEVICE_JAR = "/data/local/tmp/lsim-scrcpy.jar";
const DEVICE_NAME_FIELD = 64;
const TOUCH = 2;
const KEYCODE = 0;
const TEXT = 1;
const MAX_TEXT = 300;
const KEY_HOLD_MS = 50;

/** scrcpy's control messages, big-endian. Exported for tests. */
export function touchMessage(
  action: "down" | "move" | "up",
  id: number,
  x: number,
  y: number,
  screen: { width: number; height: number },
): Uint8Array {
  const b = new DataView(new ArrayBuffer(32));
  b.setUint8(0, TOUCH);
  b.setUint8(1, { down: 0, up: 1, move: 2 }[action]);
  b.setBigInt64(2, BigInt(id));
  b.setInt32(10, x);
  b.setInt32(14, y);
  b.setUint16(18, screen.width);
  b.setUint16(20, screen.height);
  b.setUint16(22, action === "up" ? 0 : 0xffff); // pressure: 0xffff is 1.0
  // action button and buttons: none
  return new Uint8Array(b.buffer);
}

export function keycodeMessage(action: "down" | "up", keycode: number): Uint8Array {
  const b = new DataView(new ArrayBuffer(14));
  b.setUint8(0, KEYCODE);
  b.setUint8(1, action === "down" ? 0 : 1);
  b.setInt32(2, keycode);
  return new Uint8Array(b.buffer);
}

export function textMessage(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text.slice(0, MAX_TEXT));
  const out = new Uint8Array(5 + bytes.length);
  out[0] = TEXT;
  new DataView(out.buffer).setUint32(1, bytes.length);
  out.set(bytes, 5);
  return out;
}

/** Android keycodes for the viewer's named keys; anything else printable is typed as text. */
export const KEYCODES: Record<string, number> = {
  GoBack: 4,
  GoHome: 3,
  AppSwitch: 187,
  Enter: 66,
  Backspace: 67,
  Delete: 112,
  Tab: 61,
  Escape: 111,
  ArrowUp: 19,
  ArrowDown: 20,
  ArrowLeft: 21,
  ArrowRight: 22,
};

/** The shell line that starts the server on the phone. Every value here is ours, not a user's. */
export function serverCommand(scid: string, box: number): string {
  const opts = [
    `scid=${scid}`,
    "log_level=warn",
    "audio=false",
    "video_codec=h264",
    `max_size=${box}`,
    "video_bit_rate=8000000",
    "max_fps=60",
    "tunnel_forward=true",
    "stay_awake=true", // while on USB; scrcpy restores the setting when it exits
    "show_touches=false",
    "power_off_on_close=false",
  ];
  return `CLASSPATH=${DEVICE_JAR} app_process / com.genymobile.scrcpy.Server ${SCRCPY_VERSION} ${opts.join(" ")}`;
}

/** A TCP socket as an async byte stream plus a write. */
interface Pipe {
  chunks: AsyncGenerator<Uint8Array>;
  write(bytes: Uint8Array): void;
  close(): void;
}

async function connect(port: number): Promise<Pipe> {
  const queue: Uint8Array[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  const end = () => {
    ended = true;
    wake?.();
  };
  const socket = await Bun.connect({
    hostname: "127.0.0.1", // adb forward listens on loopback only
    port,
    socket: {
      data(_s, d) {
        queue.push(new Uint8Array(d));
        wake?.();
      },
      close: end,
      error: end,
      connectError: end,
    },
  });
  async function* chunks() {
    while (true) {
      const next = queue.shift();
      if (next) yield next;
      else if (ended) return;
      else await new Promise<void>((r) => (wake = r));
    }
  }
  return {
    chunks: chunks(),
    write: (bytes) => void socket.write(bytes),
    close: () => socket.end(),
  };
}

export interface ScrcpyOptions {
  adb: string;
  serial: string;
  /** The pinned scrcpy-server file on the rig. */
  jar: string;
  /** The picture is scaled to fit this box. */
  box: number;
}

export interface ScrcpySession {
  video: AsyncIterable<EncodedFrame>;
  touch(id: number, x: number, y: number, down: boolean): void;
  key(key: string): void;
  close(): void;
}

/**
 * Starts scrcpy-server on the phone and talks to it through an adb forward on the rig's
 * loopback. Nothing here listens on a network interface.
 */
export async function startScrcpy(o: ScrcpyOptions): Promise<ScrcpySession> {
  const scid = Math.floor(Math.random() * 0x7fffffff)
    .toString(16)
    .padStart(8, "0");
  const pushed = await adbRun(o.adb, o.serial, ["push", o.jar, DEVICE_JAR]);
  if (!pushed.ok) throw new Error("could not copy the video helper to the phone");
  const fwd = await adbRun(o.adb, o.serial, ["forward", "tcp:0", `localabstract:scrcpy_${scid}`]);
  const port = Number(fwd.text.trim());
  if (!Number.isInteger(port) || port <= 0) throw new Error("adb could not forward a port");
  const unforward = () => void adbRun(o.adb, o.serial, ["forward", "--remove", `tcp:${port}`]);

  const server = Bun.spawn([o.adb, "-s", o.serial, "shell", serverCommand(scid, o.box)], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const pipes: Pipe[] = [];
  const close = () => {
    for (const p of pipes) p.close();
    server.kill();
    unforward();
  };

  try {
    // The forward accepts at once, even before the phone listens: a socket that closes
    // without the dummy byte means "not ready yet", so try again.
    let video: Pipe | null = null;
    let pending: Uint8Array = new Uint8Array(0);
    for (let i = 0; i < 40 && !video; i++) {
      const p = await connect(port);
      const first = await p.chunks.next();
      if (!first.done && first.value.length > 0) {
        video = p;
        pending = first.value.subarray(1); // past the dummy byte
      } else {
        p.close();
        await Bun.sleep(250);
      }
    }
    if (!video) throw new Error("the phone's video helper did not start");
    pipes.push(video);
    const control = await connect(port);
    pipes.push(control);

    const parser = new ScrcpyVideo();
    let screen = { width: 1, height: 1 };
    parser.onSession = (s) => {
      screen = s;
    };
    const source = video;
    async function* frames(): AsyncGenerator<EncodedFrame> {
      let skip = DEVICE_NAME_FIELD;
      try {
        let chunk: Uint8Array | undefined = pending;
        while (true) {
          if (chunk && chunk.length > 0) {
            const cut = Math.min(skip, chunk.length);
            skip -= cut;
            for (const f of parser.push(chunk.subarray(cut))) yield f;
          }
          const n = await source.chunks.next();
          if (n.done) return;
          chunk = n.value;
        }
      } finally {
        close();
      }
    }

    const down = new Set<number>();
    return {
      video: frames(),
      touch(id, x, y, isDown) {
        const px = Math.round(x * (screen.width - 1));
        const py = Math.round(y * (screen.height - 1));
        const action = !isDown ? "up" : down.has(id) ? "move" : "down";
        if (isDown) down.add(id);
        else down.delete(id);
        control.write(touchMessage(action, id, px, py, screen));
      },
      key(key) {
        const code = KEYCODES[key];
        if (code !== undefined) {
          // Samsung's nav layer can drop a down/up pair with one timestamp: hold ~50 ms.
          control.write(keycodeMessage("down", code));
          setTimeout(() => control.write(keycodeMessage("up", code)), KEY_HOLD_MS);
        } else if (key.length === 1) {
          control.write(textMessage(key));
        }
      },
      close,
    };
  } catch (e) {
    close();
    throw e;
  }
}
