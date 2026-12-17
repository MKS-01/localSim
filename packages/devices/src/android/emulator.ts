import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

/** One raw RGB888 frame from the emulator's display. */
export interface RawFrame {
  width: number;
  height: number;
  rgb: Uint8Array;
  timestampUs: number;
  /** Set while a foldable is folded: where the shown screen sits on the full panel. */
  fold?: FoldRegion;
}

/** The folded screen's place on the unfolded panel, in device pixels. */
export interface FoldRegion {
  width: number;
  height: number;
  x: number;
  y: number;
}

// A frame is raw RGB: a near-square foldable in the box is ~7.4 MB, past gRPC's 4 MB default.
export const MAX_FRAME_MESSAGE_BYTES = 32 * 1024 * 1024;

export interface EmulatorGrpc {
  /** The emulator's own emulator_controller.proto, from the SDK it ships with. */
  protoPath: string;
  /** Always loopback: the emulator's gRPC must never be reachable from the network. */
  port: number;
  /** The console auth token (-grpc-use-token); read from _lsim's 600 token file. */
  token: string;
  /** Frames are scaled to fit this box, keeping the device's shape in either orientation. */
  box: number;
}

interface ImageMessage {
  format?: {
    width?: number;
    height?: number;
    foldedDisplay?: { width?: number; height?: number; xOffset?: number; yOffset?: number };
  };
  image?: Uint8Array;
  timestampUs?: string | number;
}

/**
 * Streams the emulator's screen over its gRPC API. The emulator pushes a frame only when
 * the picture changes, so an idle screen costs nothing.
 */
export async function* emulatorFrames(o: EmulatorGrpc): AsyncGenerator<RawFrame> {
  const def = protoLoader.loadSync(o.protoPath, { longs: String, enums: Number, defaults: true });
  const pkg = grpc.loadPackageDefinition(def) as unknown as {
    android: { emulation: { control: { EmulatorController: grpc.ServiceClientConstructor } } };
  };
  const client = new pkg.android.emulation.control.EmulatorController(
    `127.0.0.1:${o.port}`,
    grpc.credentials.createInsecure(), // loopback only; auth is the token below
    { "grpc.max_receive_message_length": MAX_FRAME_MESSAGE_BYTES },
  );
  const meta = new grpc.Metadata();
  meta.set("authorization", `Bearer ${o.token}`);
  type Stream = (req: unknown, m: grpc.Metadata) => grpc.ClientReadableStream<ImageMessage>;
  const stream = (client as unknown as { streamScreenshot?: Stream }).streamScreenshot;
  if (!stream) throw new Error("emulator_controller.proto has no streamScreenshot");
  const call = stream.call(client, { format: 2 /* RGB888 */, width: o.box, height: o.box }, meta);
  try {
    for await (const msg of call as AsyncIterable<ImageMessage>) {
      const width = msg.format?.width ?? 0;
      const height = msg.format?.height ?? 0;
      const rgb = msg.image;
      // Size follows the orientation; only a frame whose bytes don't match it is skipped.
      if (!rgb || width === 0 || height === 0 || rgb.length !== width * height * 3) continue;
      const f = msg.format?.foldedDisplay;
      const fold =
        f?.width && f.height
          ? { width: f.width, height: f.height, x: f.xOffset ?? 0, y: f.yOffset ?? 0 }
          : undefined;
      yield {
        width,
        height,
        rgb,
        timestampUs: Number(msg.timestampUs ?? 0),
        ...(fold ? { fold } : {}),
      };
    }
  } finally {
    call.cancel();
    client.close();
  }
}
