import type { SpokenTiming } from "./captionTiming";
import { encodeSpeech } from "./detachedAudio";
import { hearWords, readSpeech, type HeardWord } from "./transcribe";
import { generateVoiceover, type CaptionSpeechSegment } from "./voiceApi";

/**
 * Keeps AI speech and captions together. The voice reads whole sentences at one steady speed and only ever waits where it
 * is silent anyway, because speech that is cut or stretched to fit caption times sounds broken. Each sentence starts when
 * the person in the video starts it, and the captions are then moved to when their words are really spoken.
 */

const RATE = 48_000;
/** A pause in the captions that counts as the end of a sentence when the captions have no punctuation. */
const SENTENCE_GAP = 0.6;
/** With punctuation, only a pause this long in the middle of a sentence is kept. */
const LONG_GAP = 1.5;
/** Limits for the speed of the whole voiceover. */
const SLOWEST = 0.85;
const FASTEST = 1.35;
/** The shortest pause kept between sentences, and the shortest silence in the speech that counts as one. */
const MIN_PAUSE = 0.12;
const MIN_CAPTION_SECONDS = 0.2;

export type SpeechPart = CaptionSpeechSegment & {
  /** Whether a new sentence, or speech after a long pause, starts here. */
  startsPhrase: boolean;
};
export type HeardPart = { start: number; end: number };

const endsSentence = (text: string) => /[.!?。！？…]["')\]”’]?$/.test(text.trim());

/** Marks where the voice may wait for the video. */
export function markPhrases(segments: CaptionSpeechSegment[]): SpeechPart[] {
  const punctuated = segments.filter((segment) => endsSentence(segment.text)).length >= segments.length / 15;
  return segments.map((segment, index) => {
    const before = segments[index - 1];
    return { ...segment, startsPhrase: !before || endsSentence(before.text) || segment.start - before.end >= (punctuated ? LONG_GAP : SENTENCE_GAP) };
  });
}

/** Whole sentences to send to the voice service. Spoken a few words at a time, a voice sounds chopped up. */
export function groupPhrases(parts: SpeechPart[]): CaptionSpeechSegment[] {
  const phrases: CaptionSpeechSegment[] = [];
  parts.forEach(({ text, start, end, startsPhrase }) => {
    const last = phrases[phrases.length - 1];
    if (!last || startsPhrase) phrases.push({ text: text.trim(), start, end });
    else {
      last.text = `${last.text} ${text.trim()}`;
      last.end = Math.max(last.end, end);
    }
  });
  return phrases;
}

const letters = (text: string) => [...text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")];

/** Loudness of every 10 ms of sound, and the level above which someone is speaking. */
export function measureLoudness(samples: Float32Array, rate: number) {
  const size = Math.round(rate / 100);
  const levels = new Float32Array(Math.ceil(samples.length / size));
  for (let index = 0; index < levels.length; index += 1) {
    let sum = 0;
    const end = Math.min(samples.length, (index + 1) * size);
    for (let at = index * size; at < end; at += 1) sum += samples[at] * samples[at];
    levels[index] = Math.sqrt(sum / size);
  }
  const loud = [...levels].sort((first, second) => first - second)[Math.floor(levels.length * 0.9)] ?? 0;
  return { levels, threshold: Math.max(0.002, loud * 0.08) };
}

/** When each letter of the script is spoken, found by matching the script to the words that were heard. */
function matchLetters(script: string[], words: HeardWord[]): (number | undefined)[] | null {
  const heard: string[] = [];
  const times: number[] = [];
  words.forEach((word) => {
    const spelled = letters(word.text);
    spelled.forEach((letter, index) => {
      heard.push(letter);
      times.push(word.start + (word.end - word.start) * index / spelled.length);
    });
  });
  if (!heard.length || script.length * heard.length > 60_000_000) return null;
  const width = heard.length + 1;
  // 1: letters match, 2: skip a script letter, 3: skip a heard letter.
  const steps = new Uint8Array((script.length + 1) * width);
  let previous = new Int32Array(width);
  for (let row = 1; row <= script.length; row += 1) {
    const current = new Int32Array(width);
    for (let column = 1; column < width; column += 1) {
      const match = script[row - 1] === heard[column - 1] ? previous[column - 1] + 1 : -1;
      const best = Math.max(match, previous[column], current[column - 1]);
      current[column] = best;
      steps[row * width + column] = match === best ? 1 : previous[column] === best ? 2 : 3;
    }
    previous = current;
  }
  if (previous[width - 1] < script.length * 0.55) return null;
  const found = new Array<number | undefined>(script.length);
  let row = script.length;
  let column = heard.length;
  while (row > 0 && column > 0) {
    const step = steps[row * width + column];
    if (step === 1) found[row - 1] = times[column - 1];
    if (step !== 3) row -= 1;
    if (step !== 2) column -= 1;
  }
  return found;
}

/** Without usable words, assumes an even speed wherever there is sound. */
function guessLetters(count: number, { levels, threshold }: ReturnType<typeof measureLoudness>) {
  const speaking: number[] = [];
  levels.forEach((level, index) => { if (level > threshold) speaking.push(index / 100); });
  return Array.from({ length: count }, (_, index) => speaking[Math.floor(index / count * speaking.length)] ?? 0);
}

/** Finds where each part is spoken in the generated sound. */
export function locateParts(parts: SpeechPart[], words: HeardWord[], samples: Float32Array, rate: number): HeardPart[] {
  const loudness = measureLoudness(samples, rate);
  const { levels, threshold } = loudness;
  const spelled = parts.map((part) => letters(part.text));
  const script = spelled.flat();
  const times = matchLetters(script, words) ?? guessLetters(script.length, loudness);
  const length = samples.length / rate;
  /** The time of a letter; for one that wasn't heard, a time in between its neighbours. */
  const timeAt = (index: number) => {
    let before = index;
    let after = index;
    while (before >= 0 && times[before] === undefined) before -= 1;
    while (after < times.length && times[after] === undefined) after += 1;
    const from = times[before] ?? 0;
    const to = times[after] ?? length;
    return after > before ? from + (to - from) * (index - before) / (after - before) : from;
  };
  const isLoud = (frame: number) => (levels[frame] ?? 0) > threshold;
  let letter = 0;
  const starts = spelled.map((item, index) => {
    const first = letter;
    const start = timeAt(Math.min(letter, Math.max(0, script.length - 1)));
    letter += item.length;
    // Word times are rough. Where there is a silence nearby, the sound itself shows where the speech starts.
    const middle = Math.round(start * 100);
    const isQuiet = (at: number) => at < 0 || (!isLoud(at) && !isLoud(at + 1) && !isLoud(at + 2) && !isLoud(at + 3));
    // Only after a pause or a sentence can the start be further off: a little late, or in the last bit of the word before.
    const rested = parts[index].startsPhrase || /[.!?,;:。！？，…]["')\]”’]?$/.test(parts[index - 1].text);
    const startedQuiet = isQuiet(middle);
    const reach = rested || startedQuiet ? 45 : 15;
    let back = 0;
    while (back <= reach && isQuiet(middle - back)) back += 1;
    while (back <= reach && !isQuiet(middle - back)) back += 1;
    let frame = middle;
    // Sound that came after the last word before this part was already the start of it.
    if (back <= reach && (!startedQuiet || (first > 0 && middle - back >= timeAt(first - 1) * 100))) frame = middle - back;
    else if (!startedQuiet) {
      let ahead = 1;
      while (ahead <= 12 && !isQuiet(middle + ahead)) ahead += 1;
      if (!rested || ahead > 12) {
        // The voice speaks straight on. The quietest moment nearby is the best guess for where one word ends and the next starts.
        let quietest = middle;
        const level = (at: number) => (levels[at - 1] ?? 0) + (levels[at] ?? 0) + (levels[at + 1] ?? 0);
        for (let at = Math.max(1, middle - 14); at <= middle + 6; at += 1) if (level(at) < level(quietest)) quietest = at;
        return quietest / 100;
      }
      frame = middle + ahead;
    }
    frame = Math.max(0, frame);
    const silence = frame;
    while (frame < levels.length && !isLoud(frame)) frame += 1;
    // The last word of a sentence, heard late. What follows the silence is the next sentence, not this word.
    if (!rested && frame - silence > 20) return Math.max(0, start - 0.15);
    return frame < levels.length ? Math.max(0, frame / 100 - 0.02) : start;
  });
  for (let index = 1; index < starts.length; index += 1) starts[index] = Math.max(starts[index], starts[index - 1] + 0.05);
  return starts.map((start, index) => {
    const limit = starts[index + 1] ?? length;
    let frame = Math.min(levels.length, Math.floor(limit * 100)) - 1;
    while (frame > start * 100 + 5 && !isLoud(frame)) frame -= 1;
    return { start, end: Math.min(limit, Math.max(start + 0.05, (frame + 1) / 100 + 0.03)) };
  });
}

type Placed = { at: number; length: number; from: number; to: number };

/** Chooses when each sentence plays, in seconds after the first caption starts, and one speed for all of them. */
export function placeParts(parts: SpeechPart[], heard: HeardPart[]): Placed[] {
  const origin = parts[0].start;
  // Sentences the voice reads without a break in between stay together, so no word is ever cut.
  const phrases: { first: number; last: number }[] = [];
  parts.forEach((part, index) => {
    if (index === 0 || (part.startsPhrase && heard[index].start - heard[index - 1].end >= MIN_PAUSE)) phrases.push({ first: index, last: index });
    else phrases[phrases.length - 1].last = index;
  });
  const arrange = (speed: number) => {
    let free = 0;
    let missed = 0;
    const placed = phrases.map(({ first, last }, index) => {
      const from = heard[first].start;
      const next = phrases[index + 1];
      // Lets the last sound fade out into the silence after it.
      const to = Math.min(heard[last].end + 0.08, next ? heard[next.first].start : Infinity);
      const due = parts[first].start - origin;
      const at = Math.max(due, free);
      const length = (to - from) / speed;
      missed += (at - due) ** 2 + (at + length - (parts[last].end - origin)) ** 2 / 4;
      free = at + length + MIN_PAUSE / 2;
      return { at, length, from, to };
    });
    // Between speeds that fit about equally well, the voice's own speed sounds best.
    return { placed, cost: missed / phrases.length + 2 * Math.log(speed) ** 2 };
  };
  let best = arrange(1);
  for (let speed = SLOWEST; speed <= FASTEST + 1e-9; speed += 0.01) {
    const option = arrange(speed);
    if (option.cost < best.cost) best = option;
  }
  return best.placed;
}

/** When each caption is spoken in the finished voiceover. */
export function timeCaptions(parts: SpeechPart[], heard: HeardPart[], placed: Placed[]): SpokenTiming[] {
  const origin = parts[0].start;
  const play = (time: number) => {
    const phrase = placed.reduce((found, item) => item.from <= time + 1e-6 ? item : found, placed[0]);
    return origin + phrase.at + Math.min(phrase.length, (time - phrase.from) * phrase.length / (phrase.to - phrase.from));
  };
  const starts = heard.map((item) => play(item.start));
  return parts.map((part, index) => {
    const next = starts[index + 1] ?? Infinity;
    const spokenUntil = Math.max(starts[index] + MIN_CAPTION_SECONDS, play(heard[index].end));
    // Within a sentence the caption stays until the next one, so it doesn't flicker.
    return { from: part.start, to: part.end, start: starts[index], end: next - spokenUntil < 0.3 ? next : spokenUntil + 0.1 };
  });
}

/** Plays each phrase at its new time and speed without changing the pitch of the voice (WSOLA). */
export function retimeSpeech(samples: Float32Array, placed: Placed[], rate: number): Float32Array {
  const hop = Math.round(rate * 0.015);
  const size = hop * 2;
  const reach = Math.round(rate * 0.01);
  const fade = Float32Array.from({ length: size }, (_, index) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (index + 0.5) / size));
  const last = placed[placed.length - 1];
  const output = new Float32Array(Math.ceil((last.at + last.length + 0.1) * rate));
  const read = (index: number) => samples[index] ?? 0;
  let part = 0;
  let previous = Number.NaN;
  for (let at = -hop; at < output.length; at += hop) {
    const time = (at + hop) / rate;
    while (part + 1 < placed.length && time >= placed[part + 1].at) part += 1;
    const current = placed[part];
    if (time < current.at - 1e-6 || time > current.at + current.length + 0.01) {
      previous = Number.NaN;
      continue;
    }
    const wanted = Math.round((current.from + (time - current.at) * (current.to - current.from) / current.length) * rate) - hop;
    let source = wanted;
    if (!Number.isNaN(previous)) {
      const natural = previous + hop;
      if (Math.abs(natural - wanted) <= reach / 4) source = natural;
      else {
        // Of the nearby positions, take the one whose sound wave best continues what is already playing.
        let best = -Infinity;
        for (let shift = -reach; shift <= reach; shift += 4) {
          let match = 0;
          let energy = 1e-9;
          for (let index = 0; index < size; index += 6) {
            const value = read(wanted + shift + index);
            match += value * read(natural + index);
            energy += value * value;
          }
          const score = match / Math.sqrt(energy);
          if (score > best) {
            best = score;
            source = wanted + shift;
          }
        }
      }
    }
    for (let index = 0; index < size; index += 1) {
      if (at + index >= 0 && at + index < output.length) output[at + index] += read(source + index) * fade[index];
    }
    previous = source;
  }
  return output;
}

/** Lines finished AI speech up with the video. The result starts with the first caption. */
export async function syncSpeech(audio: Blob, segments: CaptionSpeechSegment[], language: string) {
  const parts = markPhrases(segments);
  const samples = await readSpeech(audio, RATE);
  const words = await hearWords(audio, language).catch((error: unknown) => {
    console.warn("The AI voice could not be checked word by word, so its timing is estimated from the sound:", error);
    return [];
  });
  const heard = locateParts(parts, words, samples, RATE);
  const placed = placeParts(parts, heard);
  return { audio: await encodeSpeech(retimeSpeech(samples, placed, RATE), RATE), spoken: timeCaptions(parts, heard, placed) };
}

/**
 * Gives every phrase as much time as it normally takes to say. From the real caption times, the voice service would
 * work out another speed for each phrase. It assumes 14 characters a second.
 */
function evenTiming(phrases: CaptionSpeechSegment[]): CaptionSpeechSegment[] {
  let start = 0;
  return phrases.map(({ text }) => {
    const end = start + Math.max(0.35, text.trim().length / 14);
    const phrase = { text, start, end };
    start = end + 0.3;
    return phrase;
  });
}

/** Characters a second that voices usually speak at pace 1. */
const USUAL_SPEED = 15.5;

/** One pace for the whole voiceover that suits the captions: a voice asked to speak slower sounds better than one slowed down. */
export function fittingPace(phrases: CaptionSpeechSegment[], pace: number): number {
  const text = phrases.map((phrase) => phrase.text).join("");
  // This speed doesn't hold for scripts that write a syllable or word per character.
  const fit = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text) ? 1
    : phrases.reduce((sum, phrase) => sum + phrase.text.length / USUAL_SPEED, 0) / phrases.reduce((sum, phrase) => sum + phrase.end - phrase.start, 0);
  return Math.round(Math.max(0.7, Math.min(1.2, pace * Math.max(0.8, Math.min(1.2, fit)))) * 100) / 100;
}

/**
 * Creates AI speech for captions. Place it where the first caption starts, and move the captions to `spoken`.
 * The segments must have the times of the recording itself.
 */
export async function generateSyncedVoiceover(options: Parameters<typeof generateVoiceover>[0]) {
  const phrases = groupPhrases(markPhrases(options.segments));
  const result = await generateVoiceover({ ...options, segments: evenTiming(phrases), pace: fittingPace(phrases, options.pace) });
  return { ...result, ...await syncSpeech(result.audio, options.segments, options.language) };
}
