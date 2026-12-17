import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import type { Posture } from "@localsim/protocol";
import { POSTURE_VALUE } from "./avd.ts";
import type { FoldRegion } from "./emulator.ts";

/** A frame's shape, and where it sits on the panel when a foldable is folded. */
export interface FrameShape {
  width: number;
  height: number;
  fold?: FoldRegion;
}

/**
 * A touch at screen fractions to device pixels. The shown screen is the fold region when
 * folded, else the panel; it counts as turned when the frame's shape disagrees with it.
 */
export function touchPoint(
  x: number,
  y: number,
  frame: FrameShape,
  panel: { width: number; height: number },
): { x: number; y: number } {
  const screen = frame.fold ?? { ...panel, x: 0, y: 0 };
  const turned = frame.width > frame.height !== screen.width > screen.height;
  const w = turned ? screen.height : screen.width;
  const h = turned ? screen.width : screen.height;
  return { x: screen.x + Math.round(x * (w - 1)), y: screen.y + Math.round(y * (h - 1)) };
}

export interface EmulatorInput {
  /** x and y are fractions of the screen (0..1). */
  touch(id: number, x: number, y: number, down: boolean): void;
  /** A web key name: "a", "Enter", "GoBack", "GoHome", "AppSwitch". */
  key(key: string): void;
  /** Turns the device; frames change shape a moment later. */
  rotate(to: "portrait" | "landscape"): Promise<void>;
  /** Folds or unfolds a foldable; frames change shape a moment later. */
  posture(to: Posture): Promise<void>;
  /** The latest frame's shape, so touches land on the screen as it is shown. */
  setFrame(frame: FrameShape): void;
  close(): void;
}

type Unary = (
  req: unknown,
  meta: grpc.Metadata,
  cb: (err: grpc.ServiceError | null, res: unknown) => void,
) => void;

interface Status {
  hardwareConfig?: { entry?: { key?: string; value?: string }[] };
}

/**
 * Sends touches and keys to the emulator over its loopback gRPC. Touches are scaled from
 * screen fractions to the device's pixels, read once from its hardware config.
 */
export async function emulatorInput(o: {
  protoPath: string;
  port: number;
  token: string;
}): Promise<EmulatorInput> {
  const def = protoLoader.loadSync(o.protoPath, { longs: String, enums: Number, defaults: true });
  const pkg = grpc.loadPackageDefinition(def) as unknown as {
    android: { emulation: { control: { EmulatorController: grpc.ServiceClientConstructor } } };
  };
  const client = new pkg.android.emulation.control.EmulatorController(
    `127.0.0.1:${o.port}`,
    grpc.credentials.createInsecure(), // loopback only; auth is the token
  );
  const meta = new grpc.Metadata();
  meta.set("authorization", `Bearer ${o.token}`);
  const rpc = (name: string) => {
    const fn = (client as unknown as Record<string, Unary | undefined>)[name];
    if (!fn) throw new Error(`emulator_controller.proto has no ${name}`);
    return (req: unknown) =>
      new Promise<unknown>((resolve, reject) =>
        fn.call(client, req, meta, (err, res) => (err ? reject(err) : resolve(res))),
      );
  };
  const getStatus = rpc("getStatus");
  const sendTouch = rpc("sendTouch");
  const sendKey = rpc("sendKey");
  const setPhysicalModel = rpc("setPhysicalModel");
  const setPosture = rpc("setPosture");

  const status = (await getStatus({})) as Status;
  const hw = new Map((status.hardwareConfig?.entry ?? []).map((e) => [e.key ?? "", e.value ?? ""]));
  const width = Number(hw.get("hw.lcd.width"));
  const height = Number(hw.get("hw.lcd.height"));
  if (!(width > 0 && height > 0)) throw new Error("emulator reported no screen size");

  // Input is fire-and-forget: a lost tap is better than a queue that replays late.
  const report = (e: unknown) => console.error(`emulator input failed: ${(e as Error).message}`);
  const panel = { width, height };
  let frame: FrameShape = panel;
  return {
    touch(id, x, y, down) {
      const touch = { identifier: id, ...touchPoint(x, y, frame, panel), pressure: down ? 1 : 0 };
      sendTouch({ touches: [touch] }).catch(report);
    },
    key(key) {
      sendKey({ key, eventType: 2 /* keypress */ }).catch(report);
    },
    async rotate(to) {
      // ROTATION sensor, in degrees about z: what the emulator's own rotate buttons send.
      await setPhysicalModel({ target: 1, value: { data: [0, 0, to === "landscape" ? 90 : 0] } });
    },
    async posture(to) {
      await setPosture({ value: POSTURE_VALUE[to] });
    },
    setFrame(value) {
      frame = value;
    },
    close() {
      client.close();
    },
  };
}
