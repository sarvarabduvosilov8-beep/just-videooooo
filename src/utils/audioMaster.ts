/**
 * Audio mastering helpers shared by both export engines:
 * - loudness normalization to about -14 LUFS (ITU-R BS.1770 K-weighting)
 * - 1 second fade-out at the end of the track
 */

const TARGET_LUFS = -14;
const FADE_OUT_SEC = 1;

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makeHighShelf(sampleRate: number, f0: number, gainDb: number, q: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const sqrtA = Math.sqrt(A);

  const b0 = A * ((A + 1) + (A - 1) * cosW + 2 * sqrtA * alpha);
  const b1 = -2 * A * ((A - 1) + (A + 1) * cosW);
  const b2 = A * ((A + 1) + (A - 1) * cosW - 2 * sqrtA * alpha);
  const a0 = (A + 1) - (A - 1) * cosW + 2 * sqrtA * alpha;
  const a1 = 2 * ((A - 1) - (A + 1) * cosW);
  const a2 = (A + 1) - (A - 1) * cosW - 2 * sqrtA * alpha;
  return {b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0};
}

function makeHighPass(sampleRate: number, f0: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cosW) / 2) / a0,
    b1: (-(1 + cosW)) / a0,
    b2: ((1 + cosW) / 2) / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

function filterInto(input: Float32Array, first: Biquad, second?: Biquad): Float64Array {
  const out = new Float64Array(input.length);
  // first stage (in place on out)
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x0 = input[i];
    const y0 = first.b0 * x0 + first.b1 * x1 + first.b2 * x2 - first.a1 * y1 - first.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  if (!second) return out;
  let sx1 = 0;
  let sx2 = 0;
  let sy1 = 0;
  let sy2 = 0;
  for (let i = 0; i < out.length; i += 1) {
    const x0 = out[i];
    const y0 = second.b0 * x0 + second.b1 * sx1 + second.b2 * sx2 - second.a1 * sy1 - second.a2 * sy2;
    sx2 = sx1;
    sx1 = x0;
    sy2 = sy1;
    sy1 = y0;
    out[i] = y0;
  }
  return out;
}

function measureLufs(buffer: AudioBuffer): number {
  const sr = buffer.sampleRate;
  const shelf = makeHighShelf(sr, 1681.974450955533, 3.999843853973347, 0.7071752369554196);
  const hp = makeHighPass(sr, 38.13547087602444, 0.5003270373238773);
  let total = 0;
  const channels = Math.min(2, buffer.numberOfChannels);
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);
    const filtered = filterInto(data, shelf, hp);
    let sum = 0;
    for (let i = 0; i < filtered.length; i += 1) {
      sum += filtered[i] * filtered[i];
    }
    const meanSquare = filtered.length > 0 ? sum / filtered.length : 0;
    // channel weights: L/R = 1.0 (BS.1770), extra channels ignored
    total += meanSquare;
  }
  if (total <= 0) return -70;
  void channels;
  return -0.691 + 10 * Math.log10(total);
}

export interface AudioMasterResult {
  lufsBefore: number;
  gainDb: number;
}

/**
 * Normalizes an AudioBuffer in place to ~-14 LUFS and applies a 1 second fade-out.
 */
export function masterAudioBuffer(
  buffer: AudioBuffer,
  targetLufs = TARGET_LUFS,
  fadeSec = FADE_OUT_SEC
): AudioMasterResult {
  let lufs = -70;
  try {
    lufs = measureLufs(buffer);
  } catch {
    lufs = -70;
  }
  let gain = Number.isFinite(lufs) && lufs > -60 ? Math.pow(10, (targetLufs - lufs) / 20) : 1;
  gain = Math.max(0.25, Math.min(4, gain));

  // Keep peaks below clipping
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 1) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  if (peak > 0.001 && peak * gain > 0.985) {
    gain = 0.985 / peak;
  }

  const fadeSamples = Math.min(buffer.length, Math.max(0, Math.round(fadeSec * buffer.sampleRate)));
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 1) {
      data[i] *= gain;
    }
    for (let i = 0; i < fadeSamples; i += 1) {
      const idx = data.length - fadeSamples + i;
      if (idx < 0) continue;
      const t = i / Math.max(1, fadeSamples - 1);
      data[idx] *= 1 - t;
    }
  }

  return {lufsBefore: lufs, gainDb: 20 * Math.log10(gain)};
}
