import { type EncodedFrame, FlvToAnnexB } from "./flv.ts";

export interface EncoderOptions {
  fps: number;
  bitrateMbps: number;
  /** Frames between key frames: how long a new or lagging viewer waits for a picture. */
  keyInterval: number;
}

/** The longest gap between key frames, however few frames are sent. lsim-helper uses the same. */
const KEY_SECONDS = 5;

export const DEFAULT_ENCODER: EncoderOptions = { fps: 60, bitrateMbps: 8, keyInterval: 60 };

/**
 * ffmpeg arguments for the M0 encoder: VideoToolbox H.264, tuned for latency over size.
 * Baseline-style (no B-frames) so each frame decodes the moment it arrives.
 */
export function encoderArgs(input: string[], o: EncoderOptions = DEFAULT_ENCODER): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-fflags",
    "nobuffer",
    ...input,
    "-an",
    "-c:v",
    "h264_videotoolbox",
    "-allow_sw",
    "0",
    "-realtime",
    "1",
    "-prio_speed",
    "1",
    "-profile:v",
    "baseline",
    "-bf",
    "0",
    "-g",
    String(o.keyInterval),
    // A still screen sends few frames, so time must bound the wait for a key frame too.
    "-force_key_frames",
    `expr:isnan(prev_forced_t)+gte(t,prev_forced_t+${KEY_SECONDS})`,
    "-b:v",
    `${o.bitrateMbps}M`,
    "-pix_fmt",
    "yuv420p",
    "-f",
    "flv",
    "-flvflags",
    "no_duration_filesize",
    "-flush_packets",
    "1",
    "pipe:1",
  ];
}

/** A synthetic moving test pattern, for working on the stream without an emulator. */
export function testPatternInput(width = 720, height = 1600, fps = 60): string[] {
  // No initial read burst: frames must arrive at the real rate for fps and latency to mean anything.
  return [
    "-re",
    "-readrate_initial_burst",
    "0",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${width}x${height}:rate=${fps}`,
  ];
}

/**
 * Raw RGB frames on stdin, one per write. Wall-clock timestamps and passthrough timing:
 * frames arrive only when the screen changes, and each must be encoded the moment it does.
 */
export function rawRgbInput(width: number, height: number): string[] {
  return [
    "-use_wallclock_as_timestamps",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "-video_size",
    `${width}x${height}`,
    "-i",
    "pipe:0",
    "-fps_mode",
    "passthrough",
  ];
}

/**
 * Runs ffmpeg and yields encoded frames as they are written. Stops ffmpeg on return.
 * `input` feeds stdin (raw frames); omit it for sources ffmpeg reads itself.
 */
export async function* ffmpegFrames(
  args: string[],
  ffmpeg = "ffmpeg",
  input?: AsyncIterable<Uint8Array>,
): AsyncGenerator<EncodedFrame> {
  const proc = Bun.spawn([ffmpeg, ...args], {
    stdout: "pipe",
    stderr: "inherit",
    stdin: input ? "pipe" : "ignore",
  });
  if (input && proc.stdin) {
    const sink = proc.stdin;
    void (async () => {
      try {
        for await (const chunk of input) {
          sink.write(chunk);
          await sink.flush();
        }
      } catch (e) {
        // Say why, or the stream just stops: closing stdin makes ffmpeg exit cleanly.
        console.error(`ffmpeg input failed: ${(e as Error).message}`);
      } finally {
        try {
          await sink.end();
        } catch {}
      }
    })();
  }
  const flv = new FlvToAnnexB();
  try {
    for await (const chunk of proc.stdout) {
      for (const f of flv.push(chunk)) yield f;
    }
    const code = await proc.exited;
    if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  } finally {
    proc.kill();
  }
}
