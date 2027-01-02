import type { VideoSegment, VoiceoverClip } from "../types";
import { clipSpeed, sourceEnd, sourceStart, toSourceTime } from "./clipLayout";
import { extractAudioFromVideo } from "./extractAudioFromVideo";

const SAME_TIME = 0.02;
const SAMPLE_RATE = 48_000;
const CHUNK_SECONDS = 20;

/** The audio clips that line up with every video clip whose sound was taken out. */
export function detachedAudioClips(segments: VideoSegment[], audioDuration: number): VoiceoverClip[] {
  return segments.filter((segment) => segment.audioDetached).map((segment) => {
    const offset = sourceStart(segment);
    // Sound keeps its normal speed, so under a sped-up clip only its beginning fits.
    const duration = Math.min((segment.end - segment.start) * Math.min(1, clipSpeed(segment)), audioDuration - offset);
    return { id: `audio-${segment.id}`, start: segment.start, offset, duration };
  }).filter((clip) => clip.duration > SAME_TIME);
}

/** True while the extracted audio still sits exactly under its picture. */
export function isDetachedAudioInPlace(clips: VoiceoverClip[], segments: VideoSegment[], audioDuration: number): boolean {
  const expected = detachedAudioClips(segments, audioDuration).sort((first, second) => first.start - second.start);
  const ordered = [...clips].sort((first, second) => first.start - second.start);
  return ordered.length === expected.length && ordered.every((clip, index) => (
    Math.abs(clip.start - expected[index].start) < SAME_TIME
    && Math.abs(clip.offset - expected[index].offset) < SAME_TIME
    && Math.abs(clip.duration - expected[index].duration) < SAME_TIME
  ));
}

/**
 * Where the extracted audio belongs after the video clips changed. Audio that wasn't edited follows its picture;
 * returns null when it should stay as it is, for example because its video clip was deleted.
 */
export function followPicture(
  clips: VoiceoverClip[], before: VideoSegment[], after: VideoSegment[], audioDuration: number,
): VoiceoverClip[] | null {
  const kept = before.every((segment) => !segment.audioDetached || after.some((item) => item.id === segment.id));
  return kept && isDetachedAudioInPlace(clips, before, audioDuration) ? detachedAudioClips(after, audioDuration) : null;
}

/** True when some of the audio has no video clip above it, so merging can't keep it. */
export function hasLooseAudio(clips: VoiceoverClip[], segments: VideoSegment[]): boolean {
  return clips.some((clip) => {
    const covered = segments.reduce((sum, segment) => (
      sum + Math.max(0, Math.min(clip.start + clip.duration, segment.end) - Math.max(clip.start, segment.start))
    ), 0);
    return clip.duration - covered > SAME_TIME * 2;
  });
}

async function openEncoder() {
  const { AudioBufferSource, BufferTarget, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableAudioCodec } = await import("mediabunny");
  const codec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  if (!codec) throw new Error("This browser can't save audio. Try the latest Chrome or Edge.");
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const sound = new AudioBufferSource({ codec, bitrate: QUALITY_HIGH });
  output.addAudioTrack(sound);
  await output.start();
  return {
    add: (buffer: AudioBuffer) => sound.add(buffer),
    finish: async () => {
      await output.finalize();
      if (!output.target.buffer) throw new Error("The audio came out empty.");
      return new Blob([output.target.buffer], { type: "audio/mp4" });
    },
    cancel: async () => {
      if (output.state !== "finalized") await output.cancel().catch(() => undefined);
    },
  };
}

class NoSoundError extends Error {}

/** Reads a video's sound straight from the file, which takes a moment rather than the length of the video. */
export async function extractVideoSound(sourceUrl: string): Promise<Blob> {
  let encoder: Awaited<ReturnType<typeof openEncoder>> | null = null;
  try {
    const [{ ALL_FORMATS, BlobSource, Input }, { readAudio }] = await Promise.all([import("mediabunny"), import("./joinVideos")]);
    const file = await (await fetch(sourceUrl)).blob();
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const audio = await input.getPrimaryAudioTrack();
      if (!audio) throw new NoSoundError("This video has no sound to extract.");
      if (!await audio.canDecode()) throw new Error("This sound can't be read directly.");
      const duration = await input.computeDuration();
      encoder = await openEncoder();
      let audible = false;
      for (let at = 0; at < duration; at += CHUNK_SECONDS) {
        const buffer = await readAudio(audio, at, Math.min(CHUNK_SECONDS, duration - at), SAMPLE_RATE);
        audible ||= buffer.getChannelData(0).some((sample) => Math.abs(sample) > 1e-4)
          || buffer.getChannelData(1).some((sample) => Math.abs(sample) > 1e-4);
        await encoder.add(buffer);
      }
      if (!audible) throw new NoSoundError("This video is silent, so there is no sound to extract.");
      return await encoder.finish();
    } finally {
      input.dispose();
    }
  } catch (error) {
    await encoder?.cancel();
    if (error instanceof NoSoundError) throw error;
    // Formats that can't be read directly can still be recorded while they play.
    return extractAudioFromVideo(sourceUrl);
  }
}

type Placement = { buffer: AudioBuffer; at: number; offset: number; duration: number; gain?: number };

async function renderAudio(
  duration: number,
  build: (context: OfflineAudioContext, place: (item: Placement) => void) => Promise<void>,
): Promise<Blob> {
  const context = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * SAMPLE_RATE)), SAMPLE_RATE);
  await build(context, ({ buffer, at, offset, duration: length, gain = 1 }) => {
    if (length <= 0) return;
    const source = context.createBufferSource();
    const level = context.createGain();
    level.gain.value = gain;
    source.buffer = buffer;
    source.connect(level).connect(context.destination);
    source.start(Math.max(0, at), Math.max(0, offset), length);
  });
  const encoder = await openEncoder();
  try {
    await encoder.add(await context.startRendering());
    return await encoder.finish();
  } catch (error) {
    await encoder.cancel();
    throw error;
  }
}

/** Saves one channel of speech as an audio file. */
export function encodeSpeech(samples: Float32Array, rate: number): Promise<Blob> {
  return renderAudio(samples.length / rate, async (_context, place) => {
    const buffer = new AudioBuffer({ length: samples.length, numberOfChannels: 1, sampleRate: rate });
    buffer.getChannelData(0).set(samples);
    place({ buffer, at: 0, offset: 0, duration: buffer.duration });
  });
}

const decode = async (context: OfflineAudioContext, audio: Blob) => context.decodeAudioData(await audio.arrayBuffer());

/** The extracted audio as it is cut on the timeline, starting at its first clip. */
export function renderAudioClips(audio: Blob, clips: VoiceoverClip[]): Promise<Blob> {
  const from = Math.min(...clips.map((clip) => clip.start));
  const to = Math.max(...clips.map((clip) => clip.start + clip.duration));
  return renderAudio(to - from, async (context, place) => {
    const buffer = await decode(context, audio);
    clips.forEach((clip) => place({ buffer, at: clip.start - from, offset: clip.offset, duration: clip.duration }));
  });
}

/** Keeps the first `at` seconds of `first` and continues with `second` from the same moment. */
export function continueAudio(first: Blob, second: Blob, at: number, duration: number): Promise<Blob> {
  return renderAudio(duration, async (context, place) => {
    place({ buffer: await decode(context, first), at: 0, offset: 0, duration: at });
    place({ buffer: await decode(context, second), at, offset: at, duration: duration - at });
  });
}

/**
 * Writes the edited audio clips back into a soundtrack that runs in step with the video file.
 * `base` is the file's current sound, kept for clips whose sound was never taken out.
 */
export function renderMergedAudio(
  base: Blob, audio: Blob, clips: VoiceoverClip[], segments: VideoSegment[], fileDuration: number, gain: number,
): Promise<Blob> {
  return renderAudio(fileDuration, async (context, place) => {
    const original = context.createBufferSource();
    const level = context.createGain();
    original.buffer = await decode(context, base);
    original.connect(level).connect(context.destination);
    segments.filter((segment) => segment.audioDetached).sort((first, second) => sourceStart(first) - sourceStart(second)).forEach((segment) => {
      level.gain.setValueAtTime(0, sourceStart(segment));
      level.gain.setValueAtTime(1, sourceEnd(segment));
    });
    original.start();
    const buffer = await decode(context, audio);
    clips.forEach((clip) => segments.forEach((segment) => {
      // Put each stretch of sound where the footage above it sits in the file.
      const from = Math.max(clip.start, segment.start);
      const to = Math.min(clip.start + clip.duration, segment.end);
      place({ buffer, at: toSourceTime(segment, from), offset: clip.offset + from - clip.start, duration: to - from, gain });
    }));
  });
}
