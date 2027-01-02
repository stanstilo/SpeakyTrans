/**
 * Reads mouth shapes from speech. Loudness says how far the jaw drops, and where the energy sits in the spectrum says
 * whether the lips are spread ("ee"), rounded ("oo") or closed ("m"). Works for any language and needs no transcript.
 */
export const MOUTH_RATE = 100;
const SPEECH_RATE = 16_000;
const WINDOW = 512;

export type MouthTrack = {
  /** How far the jaw is open, from 0 to 1, a hundred times a second. */
  open: Float32Array;
  /** From -1 for rounded lips to 1 for spread lips. */
  wide: Float32Array;
  /** How strongly the speaker stresses the words, from 0 to 1, changing slowly. */
  stress: Float32Array;
};

/** The energy of each frequency in one window of sound. */
function spectrum(real: Float32Array, imaginary: Float32Array, power: Float32Array) {
  for (let index = 1, other = 0; index < WINDOW; index += 1) {
    let bit = WINDOW >> 1;
    for (; other & bit; bit >>= 1) other ^= bit;
    other ^= bit;
    if (index < other) [real[index], real[other]] = [real[other], real[index]];
  }
  for (let length = 2; length <= WINDOW; length <<= 1) {
    const angle = -2 * Math.PI / length;
    for (let step = 0; step < length / 2; step += 1) {
      const cos = Math.cos(angle * step);
      const sin = Math.sin(angle * step);
      for (let start = step; start < WINDOW; start += length) {
        const pair = start + length / 2;
        const r = real[pair] * cos - imaginary[pair] * sin;
        const i = real[pair] * sin + imaginary[pair] * cos;
        real[pair] = real[start] - r;
        imaginary[pair] = imaginary[start] - i;
        real[start] += r;
        imaginary[start] += i;
      }
    }
  }
  for (let index = 0; index < WINDOW / 2; index += 1) power[index] = real[index] ** 2 + imaginary[index] ** 2;
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const ramp = (from: number, to: number, value: number) => clamp((value - from) / (to - from));

function blur(values: Float32Array, seconds: number): Float32Array {
  const reach = Math.max(1, Math.round(seconds * MOUTH_RATE * 2));
  const weights = Array.from({ length: reach * 2 + 1 }, (_, index) => Math.exp(-(((index - reach) / (seconds * MOUTH_RATE)) ** 2) / 2));
  return values.map((_, index) => {
    let sum = 0;
    let total = 0;
    weights.forEach((weight, offset) => {
      const value = values[index + offset - reach];
      if (value === undefined) return;
      sum += value * weight;
      total += weight;
    });
    return sum / total;
  });
}

/** `samples` is one channel at 16 kHz. */
export function readMouth(samples: Float32Array): MouthTrack {
  const length = Math.max(1, Math.ceil(samples.length / SPEECH_RATE * MOUTH_RATE));
  const levels = new Float32Array(length);
  const voiced = new Float32Array(length);
  const open = new Float32Array(length);
  const wide = new Float32Array(length);
  const shape = Float32Array.from({ length: WINDOW }, (_, index) => 0.5 - 0.5 * Math.cos(2 * Math.PI * index / WINDOW));
  const real = new Float32Array(WINDOW);
  const imaginary = new Float32Array(WINDOW);
  const power = new Float32Array(WINDOW / 2);
  const band = (from: number, to: number) => {
    let sum = 1e-9;
    for (let index = Math.round(from / SPEECH_RATE * WINDOW); index < to / SPEECH_RATE * WINDOW; index += 1) sum += power[index];
    return sum;
  };
  const bands: number[][] = [];
  for (let frame = 0; frame < length; frame += 1) {
    const from = Math.round(frame / MOUTH_RATE * SPEECH_RATE) - WINDOW / 2;
    for (let index = 0; index < WINDOW; index += 1) real[index] = (samples[from + index] ?? 0) * shape[index];
    imaginary.fill(0);
    spectrum(real, imaginary, power);
    bands.push([band(90, 450), band(450, 1000), band(1000, 1700), band(1700, 3200), band(3800, 7600)]);
    levels[frame] = Math.sqrt(band(90, 3200));
  }
  // The loudest moments of the whole recording set the scale, so quiet and loud speakers open their mouths alike.
  const sorted = [...levels].sort((first, second) => first - second);
  const loud = sorted[Math.floor(length * 0.95)] || 0;
  const floor = Math.max(1e-4, loud * 0.03, Math.min(loud * 0.2, (sorted[Math.floor(length * 0.1)] ?? 0) * 2));
  for (let frame = 0; frame < length; frame += 1) {
    const [low, first, middle, high, hiss] = bands[frame];
    const speech = low + first + middle + high;
    const loudness = loud > floor ? ramp(Math.log(floor), Math.log(loud), Math.log(levels[frame] + 1e-9)) : 0;
    // A dropped jaw raises the first resonance: "ah" has far more energy above 450 Hz than "ee", "oo" or "m".
    const jaw = ramp(-1.3, 0.5, Math.log10((first + middle * 0.8) / low));
    const hissing = ramp(0, 1, Math.log10(hiss / speech) + 0.5);
    open[frame] = loudness ** 1.5 * (0.25 + 0.75 * jaw) * (1 - hissing * 0.75);
    voiced[frame] = loudness * (1 - hissing);
    const spread = ramp(-1.6, 0.2, Math.log10(high / (first + middle)));
    const dull = ramp(-1.2, -2.6, Math.log10((middle + high) / (low + first)));
    wide[frame] = loudness * clamp(Math.max(spread, hissing * 0.7) - dull * 1.2, -1, 1);
  }
  const smoothOpen = blur(open, 0.022);
  const smoothWide = blur(wide, 0.045);
  const slow = blur(voiced, 0.16);
  const base = blur(voiced, 0.9);
  return { open: smoothOpen, wide: smoothWide, stress: slow.map((value, index) => clamp((value - base[index]) * 2.5)) };
}
