import { createFrameTicker } from "./screenCapture";

export interface VoiceSegment {
  start: number;
  end: number;
}

export interface VoiceActivityTracker {
  /** Voiced stretches (seconds on the recording clock), oldest first. */
  segments: VoiceSegment[];
  stop: () => void;
}

/** Silence shorter than this is treated as part of the same spoken stretch. */
const MERGE_GAP_SECONDS = 0.35;

/**
 * Measures the microphone level ~50×/s and records when speech actually happens, so captions can be
 * timed to the audio instead of to the (late) moment the speech recognizer reports words.
 */
export function createVoiceActivityTracker(stream: MediaStream, now: () => number): VoiceActivityTracker | null {
  const track = stream.getAudioTracks()[0];
  const AudioContextClass = window.AudioContext
    ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!track || !AudioContextClass) return null;
  try {
    const context = new AudioContextClass();
    void context.resume().catch(() => undefined);
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const segments: VoiceSegment[] = [];
    let noiseFloor = 0.005;

    const sample = () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
      const rms = Math.sqrt(sum / samples.length);
      // Track background noise: drop quickly to quiet levels, rise slowly so speech doesn't become "noise".
      noiseFloor = rms < noiseFloor ? noiseFloor * 0.9 + rms * 0.1 : noiseFloor * 0.998 + rms * 0.002;
      if (rms <= Math.max(0.012, noiseFloor * 2.5)) return;
      const time = now();
      const last = segments[segments.length - 1];
      if (last && time - last.end <= MERGE_GAP_SECONDS) last.end = time;
      else segments.push({ start: time, end: time });
    };

    const stopTicker = createFrameTicker(50, sample);
    return {
      segments,
      stop: () => {
        stopTicker();
        source.disconnect();
        void context.close().catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
}

/** Earliest speech onset at or after `cursor` that could belong to words reported at `observedAt`. */
export function findSpeechStart(segments: VoiceSegment[], cursor: number, observedAt: number, maxLag = 2.5): number | null {
  const floor = Math.max(cursor, observedAt - maxLag);
  for (const segment of segments) {
    if (segment.end < floor) continue;
    if (segment.start > observedAt) break;
    return Math.max(segment.start, floor);
  }
  return null;
}

/** Last moment speech was heard between `start` and `observedAt`. */
export function findSpeechEnd(segments: VoiceSegment[], start: number, observedAt: number): number | null {
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    if (segment.start > observedAt) continue;
    if (segment.end < start) return null;
    return Math.min(segment.end, observedAt);
  }
  return null;
}
