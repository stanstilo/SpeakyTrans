import type { CharacterMovement, VideoSegment, VoiceoverClip } from "../types";
import { sourceEnd, sourceStart, toSourceTime } from "./clipLayout";
import { characterPortrait, type CharacterMode } from "./characters";
import { fetchAiMediaAsset, mediaApiRequest, pollAiMediaGeneration, type AiMediaJob } from "./mediaGeneration";

export type SwapProgress = (label: string, percentage: number | null) => void;

/** An AI voice on the timeline, and the clips it plays over. */
export type TimelineVoice = { blob: Blob; clips: Pick<VoiceoverClip, "start" | "offset" | "duration">[]; segments: VideoSegment[] };

const POLL_SECONDS = 6;
const MAX_WAIT_MINUTES = 40;

function wait(seconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, seconds * 1000);
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function createRealisticVideo(source: Blob, characterId: string, resolution: "480p" | "720p", signal: AbortSignal, onProgress: SwapProgress) {
  const { prepareRealisticClip, restoreOriginalSound } = await import("./characterVideo");
  onProgress("Preparing your video…", 0);
  const clip = await prepareRealisticClip(source, resolution === "720p" ? 720 : 480, { signal, onProgress: (value) => onProgress("Preparing your video…", value) });
  const portrait = await fetch(characterPortrait(characterId), { signal });
  if (!portrait.ok) throw new Error("The character's picture could not be loaded. Check your connection and try again.");
  const form = new FormData();
  form.append("video", new File([clip.blob], "video.mp4", { type: "video/mp4" }));
  form.append("portrait", new File([await portrait.blob()], "portrait.jpg", { type: "image/jpeg" }));
  form.append("character", characterId);
  form.append("resolution", resolution);
  onProgress("Sending your video…", null);
  let job = await (await mediaApiRequest("/api/v1/media/character-swaps", { method: "POST", body: form, signal })).json() as AiMediaJob;
  const deadline = Date.now() + MAX_WAIT_MINUTES * 60_000;
  let failures = 0;
  while (job.status === "pending") {
    if (Date.now() > deadline) throw new Error("The realistic swap took too long. Please try again later.");
    onProgress("Creating your character. This can take several minutes…", null);
    await wait(POLL_SECONDS, signal);
    try {
      job = await pollAiMediaGeneration(job.id);
      failures = 0;
    } catch (error) {
      // One dropped connection shouldn't throw away a video that is already being made.
      failures += 1;
      if (failures >= 5) throw error;
    }
  }
  if (job.status === "failed") throw new Error(job.error ?? "The realistic swap failed. Please try again later.");
  onProgress("Adding your voice…", 0);
  const result = await fetchAiMediaAsset(job);
  signal.throwIfAborted();
  return restoreOriginalSound(result, source, { signal, onProgress: (value) => onProgress("Adding your voice…", value) });
}

/** The AI voice as it sounds at each moment of the video file, which differs from the timeline once clips are cut or moved. */
export function voiceInFootage(samples: Float32Array, rate: number, { clips, segments }: Omit<TimelineVoice, "blob">, duration: number): Float32Array {
  const speech = new Float32Array(Math.ceil(duration * rate));
  const shown = segments.length ? segments : [{ id: "", start: 0, end: duration }];
  shown.forEach((segment) => clips.forEach((clip) => {
    const from = Math.max(segment.start, clip.start);
    const to = Math.min(segment.end, clip.start + clip.duration);
    if (to <= from) return;
    const first = Math.max(0, Math.round(Math.max(sourceStart(segment), toSourceTime(segment, from)) * rate));
    const last = Math.min(speech.length, Math.round(Math.min(sourceEnd(segment), toSourceTime(segment, to)) * rate));
    const step = (to - from) / Math.max(1, last - first);
    for (let index = first; index < last; index += 1) {
      speech[index] = samples[Math.round((from + (index - first) * step - clip.start + clip.offset) * rate)] ?? 0;
    }
  }));
  return speech;
}

/** Lets the character speak from sound: the AI voice when given, otherwise the sound of the video itself. */
export async function createVoiceCharacterVideo(
  source: Blob, characterId: string, duration: number, signal: AbortSignal, onProgress: (percentage: number) => void,
  { voice, allowSilence, shape }: { voice?: TimelineVoice; allowSilence?: boolean; shape?: number } = {},
) {
  const [{ createSpeakingCharacterVideo }, { readSpeech }] = await Promise.all([import("./characterVideo"), import("./transcribe")]);
  const samples = await readSpeech(voice?.blob ?? source).catch((error: unknown) => {
    if (voice) throw error;
    return new Float32Array(1); // The video has no sound of its own.
  });
  signal.throwIfAborted();
  const speech = voice ? voiceInFootage(samples, 16_000, voice, duration) : samples;
  return createSpeakingCharacterVideo(source, characterId, speech, { signal, onProgress, allowSilence: allowSilence || Boolean(voice), shape });
}

/** Makes a copy of the video with the character in place of the person. The sound and length stay the same. */
export async function createCharacterVideo(
  source: Blob,
  { characterId, mode, movement, resolution }: { characterId: string; mode: CharacterMode; movement: CharacterMovement; resolution: "480p" | "720p" },
  signal: AbortSignal,
  onProgress: SwapProgress,
  duration: number,
  /** True when an AI voice will speak instead, so the video's own sound may be silent. */
  allowSilence: boolean,
  /** Width divided by height of the finished video. */
  shape: number,
) {
  if (mode === "realistic") return createRealisticVideo(source, characterId, resolution, signal, onProgress);
  if (movement === "voice") {
    return createVoiceCharacterVideo(source, characterId, duration, signal, (value) => onProgress("Drawing your character…", value), { allowSilence, shape });
  }
  const { createAnimatedCharacterVideo } = await import("./characterVideo");
  onProgress("Getting ready…", 0);
  return createAnimatedCharacterVideo(source, characterId, {
    signal, onProgress: (value) => onProgress(value < 35 ? "Following your movements…" : "Drawing your character…", value),
  });
}
