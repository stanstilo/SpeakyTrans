import type { AudioTrackKind, Caption, VideoSegment, VideoTransition, VoiceoverClip } from "../types";
import { getTransitionDurationForJoin } from "./videoTransitions";

export const MIN_CAPTION_DURATION = 0.2;
export const MIN_SEGMENT_DURATION = 0.1;
export const MIN_VOICE_CLIP_DURATION = 0.1;
export const FRAME_STEP = 1 / 30;

export const AUDIO_TRACK_NAMES: Record<AudioTrackKind, { track: string; clip: string; short: string }> = {
  music: { track: "Background music", clip: "Music", short: "MUS" },
  effects: { track: "Sound effects", clip: "Sound effect", short: "SFX" },
  source: { track: "Video audio", clip: "Video audio", short: "AUD" },
};

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Formats seconds as `mm:ss.cc` (hundredths), or `h:mm:ss.cc` past an hour. */
export function formatTimecode(seconds: number, decimals = 2): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const factor = 10 ** decimals;
  const total = Math.round(safe * factor) / factor;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const secText = decimals > 0
    ? secs.toFixed(decimals).padStart(decimals + 3, "0")
    : String(Math.floor(secs)).padStart(2, "0");
  const base = `${String(minutes).padStart(2, "0")}:${secText}`;
  return hours > 0 ? `${hours}:${base}` : base;
}

/** Accepts `12.5`, `0:12.5`, `00:12.50` or `1:02:03.4`. Returns null for invalid input. */
export function parseTimecode(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!text) return null;
  const parts = text.split(":");
  if (parts.length > 3 || parts.some((part) => !/^\d*\.?\d+$|^\d+\.?$/.test(part))) return null;
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

export function sortCaptions(captions: Caption[]): Caption[] {
  return [...captions].sort((first, second) => first.start - second.start || first.end - second.end);
}

/** Returns the caption visible at `time`; when ranges touch, the later-starting one wins. */
export function findCaptionAt(captions: Caption[], time: number): Caption | undefined {
  let match: Caption | undefined;
  for (const item of captions) {
    if (time >= item.start && time < item.end && (!match || item.start >= match.start)) match = item;
  }
  return match;
}

export function findSegmentAt(segments: VideoSegment[], time: number): VideoSegment | undefined {
  return segments.find((segment) => time >= segment.start - 1e-3 && time < segment.end - 1e-3);
}

export function findVoiceClipAt(clips: VoiceoverClip[], time: number): VoiceoverClip | undefined {
  return clips.find((clip) => time >= clip.start && time < clip.start + clip.duration);
}

/** Where playback should continue from `time`: inside a segment returns `time`, inside a cut jumps to the next segment, after the last returns null. */
export function resolvePlayableTime(segments: VideoSegment[], time: number, transitions: VideoTransition[] = []): number | null {
  if (segments.length === 0) return time;
  if (findSegmentAt(segments, time)) return time;
  const ordered = [...segments].sort((first, second) => first.start - second.start);
  const nextIndex = ordered.findIndex((segment) => segment.start >= time - 1e-3);
  if (nextIndex < 0) return null;
  const next = ordered[nextIndex];
  const previous = ordered[nextIndex - 1];
  const overlap = previous ? getTransitionDurationForJoin(transitions, previous, next) : 0;
  return Math.min(next.end, next.start + overlap);
}

export function outputDuration(segments: VideoSegment[]): number {
  return segments.reduce((total, segment) => total + Math.max(0, segment.end - segment.start), 0);
}

/** Maps captions from source time onto the cut/trimmed output timeline (used for SRT export). */
export function mapCaptionsToOutput(captions: Caption[], segments: VideoSegment[], transitions: VideoTransition[] = []): Caption[] {
  if (segments.length === 0) return sortCaptions(captions);
  const ordered = [...segments].sort((first, second) => first.start - second.start);
  const mapped: Caption[] = [];
  sortCaptions(captions).forEach((caption) => {
    let outputCursor = 0;
    let mappedStart: number | null = null;
    let mappedEnd: number | null = null;
    ordered.forEach((segment, index) => {
      const overlapStart = Math.max(caption.start, segment.start);
      const overlapEnd = Math.min(caption.end, segment.end);
      if (overlapEnd - overlapStart > 0.01) {
        const startInOutput = outputCursor + (overlapStart - segment.start);
        const endInOutput = outputCursor + (overlapEnd - segment.start);
        mappedStart = mappedStart === null ? startInOutput : mappedStart;
        mappedEnd = endInOutput;
      }
      const next = ordered[index + 1];
      const overlap = next ? getTransitionDurationForJoin(transitions, segment, next) : 0;
      outputCursor += segment.end - segment.start - overlap;
    });
    if (mappedStart !== null && mappedEnd !== null) mapped.push({ ...caption, start: mappedStart, end: mappedEnd });
  });
  return mapped;
}

/**
 * Finds the nearest snap point within `threshold` seconds of `value`.
 * Returns the snapped value, or the original value when nothing is close.
 */
export function snapTime(value: number, points: number[], threshold: number): number {
  let best = value;
  let bestDistance = threshold;
  points.forEach((point) => {
    const distance = Math.abs(point - value);
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  });
  return best;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Picks a ruler step so labelled ticks are at least `minPixels` apart. */
export function pickRulerStep(pixelsPerSecond: number, minPixels = 64): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((step) => step * pixelsPerSecond >= minPixels) ?? steps[steps.length - 1];
}
