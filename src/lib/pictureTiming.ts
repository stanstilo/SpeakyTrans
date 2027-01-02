import type { Caption, VideoSegment } from "../types";
import { atRecordedTime, followVoice, type CaptionShifts } from "./captionTiming";
import { sourceEnd, sourceStart, toSourceTime } from "./clipLayout";

/** At `at` seconds, show the picture that belongs at `from` seconds. In between, the picture runs at an even speed. */
export type PicturePoint = { at: number; from: number };
export type QuietRange = { start: number; end: number };

/** Captions this close together are spoken in one go. */
const PAUSE = 0.25;
/** Following every word would make the movement jerky. */
const MIN_STEP = 0.5;
const SLOWEST = 0.4;
const FASTEST = 2.5;

type Spoken = { at: number; atEnd: number; from: number; fromEnd: number };

/** Lines up the moments a mouth starts and stops, and the words in between where the speed stays natural. */
function matchSpeech(spoken: Spoken[], first: number, last: number, quiet: QuietRange[]): PicturePoint[] {
  const runs: Spoken[][] = [];
  spoken.forEach((item, index) => {
    if (index && item.at - spoken[index - 1].atEnd < PAUSE) runs[runs.length - 1].push(item);
    else runs.push([item]);
  });
  const spans = runs.map((run) => ({ run, from: run[0].from, to: run[run.length - 1].fromEnd }));
  // Caption times are rough. The silence in the recording shows when the mouth really rested.
  for (let index = 0; index <= spans.length; index += 1) {
    const before = spans[index - 1];
    const after = spans[index];
    const from = before ? before.to - 0.4 : first;
    const to = after ? after.from + 0.25 : last;
    const rest = quiet.filter((item) => item.end > from && item.start < to)
      .sort((one, two) => (two.end - two.start) - (one.end - one.start))[0];
    if (!rest) continue;
    if (before && rest.start > before.from + 0.1) before.to = rest.start + 0.06;
    if (after && rest.end < after.to - 0.1) after.from = Math.max(before ? before.to : first, rest.end - 0.06);
  }
  const points: PicturePoint[] = [{ at: first, from: first }];
  const add = (at: number, from: number) => {
    const previous = points[points.length - 1];
    if (at > previous.at + 0.02 && from > previous.from + 0.005 && at < last - 0.02 && from < last - 0.005) points.push({ at, from });
  };
  spans.forEach(({ run, from, to }) => {
    add(run[0].at, from);
    const end = run[run.length - 1].atEnd;
    run.slice(1).forEach((item) => {
      const previous = points[points.length - 1];
      const speed = (item.from - previous.from) / (item.at - previous.at);
      const rest = (to - item.from) / (end - item.at);
      const natural = [speed, rest].every((value) => value > SLOWEST && value < FASTEST);
      if (item.at - previous.at >= MIN_STEP && end - item.at >= MIN_STEP && natural) add(item.at, item.from);
    });
    add(end, to);
  });
  points.push({ at: last, from: last });
  return points;
}

const byStart = <T extends { start: number }>(items: T[]) => [...items].sort((first, second) => first.start - second.start);

/**
 * How to re-time the video file so the person's mouth follows an AI voice. The file keeps its length, and every clip on
 * the timeline keeps its own footage. `captions` are the ones moved to the voice.
 */
export function matchPicture(captions: Caption[], segments: VideoSegment[], duration: number, quiet: QuietRange[]): PicturePoint[] {
  const clips = segments.length ? segments : [{ id: "", start: 0, end: duration }];
  const points: PicturePoint[] = [{ at: 0, from: 0 }];
  [...clips].sort((first, second) => sourceStart(first) - sourceStart(second)).forEach((clip) => {
    const first = Math.max(0, sourceStart(clip));
    const last = Math.min(duration, sourceEnd(clip));
    // Clips that show the same footage can't each have their own timing.
    if (first < points[points.length - 1].at - 0.01 || last - first < 0.1) return;
    const inClip = (time: number) => toSourceTime(clip, Math.max(clip.start, Math.min(clip.end, time)));
    const spoken = byStart(captions.filter((item) => item.text.trim() && item.voiceShift)).flatMap((item) => {
      const recorded = atRecordedTime(item);
      return recorded.start >= clip.start - 0.01 && recorded.start < clip.end && item.start < clip.end
        ? [{ at: inClip(item.start), atEnd: inClip(item.end), from: inClip(recorded.start), fromEnd: inClip(recorded.end) }] : [];
    });
    const [start, ...rest] = spoken.length ? matchSpeech(spoken, first, last, quiet) : [{ at: first, from: first }, { at: last, from: last }];
    if (start.at > points[points.length - 1].at + 0.001) points.push(start);
    points.push(...rest);
  });
  if (points[points.length - 1].at < duration) points.push({ at: duration, from: duration });
  return points;
}

/** For a voice that is only being tried out: where the video has to be while the voice is at a given moment. */
export function matchPreview(captions: Caption[], shifts: CaptionShifts, duration: number): PicturePoint[] {
  const moved = new Map(followVoice(captions, shifts).map((item) => [item.id, item]));
  const spoken = byStart(captions.filter((item) => item.text.trim() && shifts.has(item.id))).flatMap((item) => {
    const voice = moved.get(item.id);
    return voice ? [{ at: voice.start, atEnd: voice.end, from: item.start, fromEnd: item.end }] : [];
  });
  return matchSpeech(spoken, 0, duration, []);
}

/** The picture that belongs at `time`, and how fast the picture is moving there. */
export function pictureAt(points: PicturePoint[], time: number): { from: number; speed: number } {
  let index = 1;
  while (index < points.length - 1 && points[index].at <= time) index += 1;
  const start = points[index - 1];
  const end = points[index];
  const speed = end.at > start.at ? (end.from - start.from) / (end.at - start.at) : 1;
  return { from: Math.max(start.from, Math.min(end.from, start.from + (time - start.at) * speed)), speed };
}

/** The reverse of `pictureAt`. */
export const voiceAt = (points: PicturePoint[], from: number) => (
  pictureAt(points.map((point) => ({ at: point.from, from: point.at })), from).from
);
