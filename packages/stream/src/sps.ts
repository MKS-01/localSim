// Adds a VUI with "no reordering" to an H.264 SPS that has none. Without it a decoder
// must assume the worst and holds several frames before showing the first; VideoToolbox
// writes no VUI. Same idea as WebRTC's SpsVuiRewriter.

/** RBSP <-> NAL: remove / insert emulation-prevention bytes (00 00 03). */
export function unescapeRbsp(nal: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const b of nal) {
    if (zeros >= 2 && b === 3) {
      zeros = 0;
      continue;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return new Uint8Array(out);
}

export function escapeRbsp(rbsp: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const b of rbsp) {
    if (zeros >= 2 && b <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return new Uint8Array(out);
}

class BitReader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}
  bit(): number {
    const byte = this.bytes[this.pos >> 3];
    if (byte === undefined) throw new Error("SPS ended early");
    const b = (byte >> (7 - (this.pos & 7))) & 1;
    this.pos++;
    return b;
  }
  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 2 + this.bit();
    return v;
  }
  ue(): number {
    let zeros = 0;
    while (this.bit() === 0) {
      zeros++;
      if (zeros > 31) throw new Error("bad exp-Golomb code");
    }
    return 2 ** zeros - 1 + this.bits(zeros);
  }
  se(): number {
    const k = this.ue();
    return k % 2 === 1 ? (k + 1) / 2 : -(k / 2);
  }
  get position(): number {
    return this.pos;
  }
}

class BitWriter {
  private readonly out: number[] = [];
  private cur = 0;
  private n = 0;
  bit(b: number): void {
    this.cur = (this.cur << 1) | (b & 1);
    if (++this.n === 8) {
      this.out.push(this.cur);
      this.cur = 0;
      this.n = 0;
    }
  }
  bits(v: number, n: number): void {
    for (let i = n - 1; i >= 0; i--) this.bit(Math.floor(v / 2 ** i) & 1);
  }
  ue(v: number): void {
    const len = Math.floor(Math.log2(v + 1));
    this.bits(0, len);
    this.bits(v + 1, len + 1);
  }
  /** rbsp_trailing_bits: a 1, then zeros to the byte boundary. */
  finish(): Uint8Array {
    this.bit(1);
    while (this.n !== 0) this.bit(0);
    return new Uint8Array(this.out);
  }
}

// Profiles whose SPS carries chroma and bit-depth fields (spec 7.3.2.1.1).
const HIGH_PROFILES = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/**
 * Returns the SPS NAL (header byte included, no start code) with a VUI that declares
 * zero reordering. An SPS that already has a VUI, or uses a profile this does not parse,
 * is returned unchanged.
 */
export function withLowLatencyVui(sps: Uint8Array): Uint8Array {
  try {
    return rewrite(sps);
  } catch {
    return sps; // an SPS we cannot parse still plays, just with the decoder's default delay
  }
}

function rewrite(sps: Uint8Array): Uint8Array {
  const profile = sps[1] ?? 0;
  if (HIGH_PROFILES.has(profile)) return sps;
  const rbsp = unescapeRbsp(sps.subarray(1));
  const r = new BitReader(rbsp);
  r.bits(24); // profile_idc, constraint flags, level_idc
  r.ue(); // seq_parameter_set_id
  r.ue(); // log2_max_frame_num_minus4
  const pocType = r.ue();
  if (pocType === 0) {
    r.ue();
  } else if (pocType === 1) {
    r.bit();
    r.se();
    r.se();
    const n = r.ue();
    for (let i = 0; i < n; i++) r.se();
  }
  const maxRefFrames = r.ue();
  r.bit(); // gaps_in_frame_num_value_allowed_flag
  r.ue(); // pic_width_in_mbs_minus1
  r.ue(); // pic_height_in_map_units_minus1
  if (r.bit() === 0) r.bit(); // frame_mbs_only_flag, else mb_adaptive_frame_field_flag
  r.bit(); // direct_8x8_inference_flag
  if (r.bit() === 1) {
    for (let i = 0; i < 4; i++) r.ue(); // frame cropping offsets
  }
  const vuiFlagAt = r.position;
  if (r.bit() === 1) return sps; // already has a VUI: leave it alone

  // Copy every bit before vui_parameters_present_flag, then write our VUI.
  const copy = new BitReader(rbsp);
  const w = new BitWriter();
  for (let i = 0; i < vuiFlagAt; i++) w.bit(copy.bit());
  w.bit(1); // vui_parameters_present_flag
  w.bit(0); // aspect_ratio_info_present_flag
  w.bit(0); // overscan_info_present_flag
  w.bit(0); // video_signal_type_present_flag
  w.bit(0); // chroma_loc_info_present_flag
  w.bit(0); // timing_info_present_flag
  w.bit(0); // nal_hrd_parameters_present_flag
  w.bit(0); // vcl_hrd_parameters_present_flag
  w.bit(0); // pic_struct_present_flag
  w.bit(1); // bitstream_restriction_flag
  w.bit(1); // motion_vectors_over_pic_boundaries_flag
  w.ue(2); // max_bytes_per_pic_denom (spec default)
  w.ue(1); // max_bits_per_mb_denom (spec default)
  w.ue(16); // log2_max_mv_length_horizontal (spec default)
  w.ue(16); // log2_max_mv_length_vertical (spec default)
  w.ue(0); // max_num_reorder_frames: show each frame as soon as it decodes
  w.ue(Math.max(1, maxRefFrames)); // max_dec_frame_buffering
  const out = escapeRbsp(w.finish());
  const nal = new Uint8Array(out.byteLength + 1);
  nal[0] = sps[0] ?? 0x67;
  nal.set(out, 1);
  return nal;
}
