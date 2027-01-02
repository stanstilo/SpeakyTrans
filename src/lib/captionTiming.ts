import type { Caption } from "../types";

/** A stretch of the recording's own captions (`from`–`to`) and when the AI voice says it (`start`–`end`). */
export type SpokenTiming = { from: number; to: number; start: number; end: number };
export type CaptionShifts = Map<number, { start: number; end: number }>;

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** The caption at the time the person in the video says it, whether or not an AI voice moved it. */
export function atRecordedTime(caption: Caption): Caption {
  const { voiceShift, ...item } = caption;
  return { ...item, start: round(item.start - (voiceShift?.start ?? 0)), end: round(item.end - (voiceShift?.end ?? 0)) };
}

/** How far each caption has to move to appear when the AI voice says it. */
export function getCaptionShifts(captions: Caption[], spoken: SpokenTiming[]): CaptionShifts {
  const shifts: CaptionShifts = new Map();
  captions.map(atRecordedTime).forEach((item) => {
    const timing = spoken.filter((part) => part.from <= item.start + 0.002).pop();
    if (!timing || item.start > timing.to) return;
    // Long transcripts are spoken with several captions in one stretch, which then share its time.
    const scale = (timing.end - timing.start) / Math.max(0.001, timing.to - timing.from);
    const start = timing.start + (item.start - timing.from) * scale;
    const end = Math.max(start + 0.05, Math.min(timing.end, timing.start + (item.end - timing.from) * scale));
    shifts.set(item.id, { start: round(start - item.start), end: round(end - item.end) });
  });
  return shifts;
}

/** Moves captions to the AI voice, or back to the recording when there are no shifts. */
export function followVoice(captions: Caption[], shifts: CaptionShifts | null): Caption[] {
  return captions.map((caption) => {
    const shift = shifts?.get(caption.id);
    if (!shift && !caption.voiceShift) return caption;
    const item = atRecordedTime(caption);
    return shift ? { ...item, start: item.start + shift.start, end: item.end + shift.end, voiceShift: shift } : item;
  });
}
