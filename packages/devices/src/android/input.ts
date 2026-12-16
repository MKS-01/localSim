import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

export interface EmulatorInput {
  /** x and y are fractions of the screen (0..1). */
  touch(id: number, x: number, y: number, down: boolean): void;
  /** A web key name: "a", "Enter", "GoBack", "GoHome", "AppSwitch". */
  key(key: string): void;
  /** Turns the device; frames change shape a moment later. */
  rotate(to: "portrait" | "landscape"): Promise<void>;
  /** The shape of the latest frame, so touches map onto the turned screen. */
  setLandscape(landscape: boolean): void;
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

  const status = (await getStatus({})) as Status;
  const hw = new Map((status.hardwareConfig?.entry ?? []).map((e) => [e.key ?? "", e.value ?? ""]));
  const width = Number(hw.get("hw.lcd.width"));
  const height = Number(hw.get("hw.lcd.height"));
  if (!(width > 0 && height > 0)) throw new Error("emulator reported no screen size");

  // Input is fire-and-forget: a lost tap is better than a queue that replays late.
  const report = (e: unknown) => console.error(`emulator input failed: ${(e as Error).message}`);
  let landscape = false;
  return {
    touch(id, x, y, down) {
      const w = landscape ? height : width;
      const h = landscape ? width : height;
      const touch = {
        identifier: id,
        x: Math.round(x * (w - 1)),
        y: Math.round(y * (h - 1)),
        pressure: down ? 1 : 0,
      };
      sendTouch({ touches: [touch] }).catch(report);
    },
    key(key) {
      sendKey({ key, eventType: 2 /* keypress */ }).catch(report);
    },
    async rotate(to) {
      // ROTATION sensor, in degrees about z: what the emulator's own rotate buttons send.
      await setPhysicalModel({ target: 1, value: { data: [0, 0, to === "landscape" ? 90 : 0] } });
    },
    setLandscape(value) {
      landscape = value;
    },
    close() {
      client.close();
    },
  };
}
