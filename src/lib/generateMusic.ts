import { encodeWav } from "./generateSoundEffect";
import { MUSIC_BPM } from "./templates";

export type MusicStyle = "upbeat" | "energetic" | "chill" | "soft" | "cinematic";

type Recipe = {
  /** One chord per bar, as MIDI notes. */
  chords: number[][];
  pad: OscillatorType;
  padLevel: number;
  /** Steps are sixteenth notes in a bar. */
  kick: number[];
  snare: number[];
  hat: number[];
  bass: number[];
  /** Which steps play a chord note, moving up through the chord. */
  melody: number[];
  melodyWave: OscillatorType;
};

const RECIPES: Record<MusicStyle, Recipe> = {
  upbeat: {
    chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], pad: "triangle", padLevel: 0.05,
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [0, 6, 8, 14], melody: [0, 3, 6, 8, 11, 14], melodyWave: "triangle",
  },
  energetic: {
    chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]], pad: "sawtooth", padLevel: 0.025,
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15], bass: [2, 6, 10, 14], melody: [0, 2, 3, 6, 8, 10, 11, 14], melodyWave: "square",
  },
  chill: {
    chords: [[57, 60, 64, 67], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 65]], pad: "triangle", padLevel: 0.07,
    kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bass: [0, 7, 10], melody: [2, 6, 11], melodyWave: "sine",
  },
  soft: {
    chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], pad: "sine", padLevel: 0.09,
    kick: [], snare: [], hat: [], bass: [0], melody: [0, 2, 4, 6, 8, 10, 12, 14], melodyWave: "triangle",
  },
  cinematic: {
    chords: [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]], pad: "sawtooth", padLevel: 0.045,
    kick: [0], snare: [], hat: [], bass: [0, 8], melody: [0, 6, 12], melodyWave: "sine",
  },
};

const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Whole bars that fit in about `seconds`, so the music can repeat without a stumble. */
export function getLoopSeconds(style: MusicStyle, seconds: number): number {
  const phrase = 4 * 4 * 60 / MUSIC_BPM[style];
  return Math.max(1, Math.round(seconds / phrase)) * phrase;
}

/** Makes original backing music on this device, so there is nothing to license. */
export async function generateMusic(style: MusicStyle, seconds: number, fadeOut = 0): Promise<Blob> {
  if (!window.OfflineAudioContext) throw new Error("This browser can't create the template's music.");
  const recipe = RECIPES[style];
  const rate = 44_100;
  const step = 60 / MUSIC_BPM[style] / 4;
  const context = new OfflineAudioContext(1, Math.ceil(rate * seconds), rate);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  const master = context.createGain();
  master.gain.value = 0.8;
  if (fadeOut > 0) {
    master.gain.setValueAtTime(0.8, Math.max(0, seconds - fadeOut));
    master.gain.linearRampToValueAtTime(0, seconds);
  }
  master.connect(limiter).connect(context.destination);

  const noise = context.createBuffer(1, rate, rate);
  const samples = noise.getChannelData(0);
  let seed = 1;
  for (let index = 0; index < samples.length; index += 1) {
    seed = (seed * 16807) % 2147483647;
    samples[index] = seed / 1073741823.5 - 1;
  }

  const envelope = (at: number, level: number, attack: number, length: number) => {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(master);
    return gain;
  };
  const tone = (wave: OscillatorType, pitch: number, at: number, level: number, attack: number, length: number, cutoff?: number) => {
    const oscillator = context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(pitch, at);
    const gain = envelope(at, level, attack, length);
    if (cutoff) {
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      oscillator.connect(filter).connect(gain);
    } else oscillator.connect(gain);
    oscillator.start(at);
    oscillator.stop(at + length);
    return oscillator;
  };
  const hiss = (at: number, level: number, length: number, cutoff: number) => {
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = cutoff;
    source.connect(filter).connect(envelope(at, level, 0.002, length));
    source.start(at, 0, length);
  };

  for (let bar = 0; bar * step * 16 < seconds; bar += 1) {
    const chord = recipe.chords[bar % recipe.chords.length];
    const barStart = bar * step * 16;
    chord.forEach((note) => tone(recipe.pad, frequency(note), barStart, recipe.padLevel, step * 2, step * 17, 1400));
    const each = (steps: number[], play: (at: number, index: number) => void) => steps.forEach((position, index) => {
      const at = barStart + position * step;
      if (at < seconds) play(at, index);
    });
    each(recipe.kick, (at) => tone("sine", 130, at, 0.55, 0.004, 0.28).frequency.exponentialRampToValueAtTime(42, at + 0.12));
    each(recipe.snare, (at) => hiss(at, 0.2, 0.16, 1400));
    each(recipe.hat, (at) => hiss(at, 0.06, 0.05, 7000));
    each(recipe.bass, (at) => tone("triangle", frequency(chord[0] - (chord[0] > 50 ? 24 : 12)), at, 0.26, 0.01, step * 3));
    each(recipe.melody, (at, index) => tone(recipe.melodyWave, frequency(chord[(index + bar) % chord.length] + 12), at, recipe.melodyWave === "square" ? 0.04 : 0.1, 0.008, step * 3.5, 3200));
  }
  return new Blob([encodeWav(await context.startRendering())], { type: "audio/wav" });
}
