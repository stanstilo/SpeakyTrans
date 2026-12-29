import type { Caption, VideoSegment, VideoTransition } from "../types";
import { createId, findSegmentAt, MIN_SEGMENT_DURATION } from "./timeline";
import { getTransitionDurationForJoin } from "./videoTransitions";

/*
 * Clips have two clocks: where they sit on the timeline (`start`/`end`) and which part of the video file they
 * show (`offset`). Until a clip is moved or added the two are the same and `offset` is left out.
 */

const EDGE = 1e-3;

export function byStart(segments: VideoSegment[]): VideoSegment[] {
  return [...segments].sort((first, second) => first.start - second.start);
}

/** Where in the video file a clip begins. */
export function sourceStart(segment: VideoSegment): number {
  return segment.offset ?? segment.start;
}

/** Seconds of footage shown per second on the timeline. */
export function clipSpeed(segment: VideoSegment): number {
  return segment.speed ?? 1;
}

/** 0 once the clip's sound was moved to its own track. */
export function clipVolume(segment: VideoSegment | undefined): number {
  return segment?.audioDetached ? 0 : 1;
}

export function toSourceTime(segment: VideoSegment, time: number): number {
  return sourceStart(segment) + (time - segment.start) * clipSpeed(segment);
}

export function sourceEnd(segment: VideoSegment): number {
  return toSourceTime(segment, segment.end);
}

/** The reverse of `toSourceTime`. */
export function fromSourceTime(segment: VideoSegment, source: number): number {
  return segment.start + (source - sourceStart(segment)) / clipSpeed(segment);
}

/** True once any clip was moved or added, so timeline time and file time can differ. */
export function isArranged(segments: VideoSegment[]): boolean {
  return segments.some((segment) => segment.offset !== undefined);
}

/** Length of the timeline. Untouched projects keep the whole file on screen, with trimmed parts marked as cut. */
export function layoutDuration(segments: VideoSegment[], fileDuration: number): number {
  return isArranged(segments) ? segments.reduce((latest, segment) => Math.max(latest, segment.end), 0) : fileDuration;
}

function placeAt(segment: VideoSegment, start: number): VideoSegment {
  if (start === segment.start) return segment;
  return { ...segment, offset: sourceStart(segment), start, end: start + segment.end - segment.start };
}

export function trimClip(segment: VideoSegment, edge: "start" | "end", value: number): VideoSegment {
  if (edge === "end") return { ...segment, end: value };
  return {
    ...segment,
    start: value,
    ...(segment.offset === undefined ? {} : { offset: toSourceTime(segment, value) }),
  };
}

/** How far a clip's edges can be dragged: up to its neighbours, and no further than its own footage. */
export function clipBounds(segments: VideoSegment[], id: string, fileDuration: number): [number, number] {
  const ordered = byStart(segments);
  const index = ordered.findIndex((segment) => segment.id === id);
  const segment = ordered[index];
  const firstFrame = fromSourceTime(segment, segment.sourceMin ?? 0);
  const lastFrame = fromSourceTime(segment, segment.sourceMax ?? fileDuration);
  return [
    Math.min(segment.start, Math.max(ordered[index - 1]?.end ?? 0, firstFrame)),
    Math.max(segment.end, Math.min(ordered[index + 1]?.start ?? Number.POSITIVE_INFINITY, lastFrame)),
  ];
}

/** Moves later clips right, only as far as needed so nothing overlaps. */
function pushApart(ordered: VideoSegment[]): VideoSegment[] {
  let cursor = 0;
  return ordered.map((segment) => {
    const placed = segment.start < cursor ? placeAt(segment, cursor) : segment;
    cursor = placed.end;
    return placed;
  });
}

/**
 * Moves a clip towards `desired`. Within its own slot it moves freely, leaving empty space or pushing later clips.
 * Dragged past the middle of another clip, it changes places with it and its old spot closes up.
 */
export function moveClip(segments: VideoSegment[], id: string, desired: number): VideoSegment[] {
  const ordered = byStart(segments);
  const from = ordered.findIndex((segment) => segment.id === id);
  if (from < 0) return segments;
  const moving = ordered[from];
  const length = moving.end - moving.start;
  const target = Math.max(0, desired);
  const others = ordered.filter((segment) => segment.id !== id);
  const leadingEdge = target > moving.start ? target + length : target;
  const to = others.filter((segment) => (segment.start + segment.end) / 2 < leadingEdge).length;
  if (to === from) {
    const start = Math.max(target, others[from - 1]?.end ?? 0);
    return pushApart([...others.slice(0, from), placeAt(moving, start), ...others.slice(from)]);
  }
  const closed = others.map((segment, index) => (index >= from ? placeAt(segment, segment.start - length) : segment));
  const previousEnd = closed[to - 1]?.end ?? 0;
  const next = closed[to];
  // Dropped into a space that is big enough: stay where it was dropped. Otherwise sit right after the previous clip.
  const start = next && next.start - previousEnd >= length
    ? Math.min(next.start - length, Math.max(previousEnd, target))
    : previousEnd;
  return pushApart([...closed.slice(0, to), placeAt(moving, start), ...closed.slice(to)]);
}

/** Adds a clip at `time`, splitting the clip there if needed and moving everything after it along. */
export function insertClip(
  segments: VideoSegment[],
  clip: { id: string; sourceMin: number; sourceMax: number },
  time: number,
): VideoSegment[] {
  const snap = 0.25;
  let ordered = byStart(segments);
  let at = Math.max(0, time);
  const hit = ordered.find((segment) => at > segment.start && at < segment.end);
  if (hit) {
    if (at - hit.start < snap) at = hit.start;
    else if (hit.end - at < snap) at = hit.end;
    else {
      ordered = ordered.flatMap((segment) => (segment.id === hit.id
        ? [{ ...segment, end: at }, { ...segment, id: createId(), start: at, offset: toSourceTime(segment, at) }]
        : [segment]));
    }
  }
  at = Math.min(at, ordered[ordered.length - 1]?.end ?? 0);
  const inserted: VideoSegment = {
    ...clip, start: at, end: at + clip.sourceMax - clip.sourceMin, offset: clip.sourceMin,
  };
  const index = ordered.filter((segment) => segment.start < at - EDGE).length;
  return pushApart([...ordered.slice(0, index), inserted, ...ordered.slice(index)]);
}

/** Plays a clip slower or faster. It keeps showing the same footage, so its length changes and later clips move along. */
export function setClipSpeed(segments: VideoSegment[], id: string, speed: number): VideoSegment[] {
  let moved = 0;
  return byStart(segments).map((segment) => {
    if (segment.id !== id) return moved ? placeAt(segment, segment.start + moved) : segment;
    const length = Math.max(MIN_SEGMENT_DURATION, (segment.end - segment.start) * clipSpeed(segment) / speed);
    moved = segment.start + length - segment.end;
    return { ...segment, offset: sourceStart(segment), end: segment.start + length, speed: speed === 1 ? undefined : speed };
  });
}

/** Lines all clips up from the start with no empty space between them. */
export function closeGaps(segments: VideoSegment[]): VideoSegment[] {
  let cursor = 0;
  return byStart(segments).map((segment) => {
    const placed = placeAt(segment, cursor);
    cursor = placed.end;
    return placed;
  });
}

/** Marks clips as belonging to the first `duration` seconds of the file, before other footage is added after it. */
export function limitToSource(segments: VideoSegment[], duration: number): VideoSegment[] {
  return segments.map((segment) => ({
    ...segment,
    offset: sourceStart(segment),
    sourceMin: segment.sourceMin ?? 0,
    sourceMax: segment.sourceMax ?? duration,
  }));
}

/** Fits clips to the real length of the file, in file time. */
export function fitToFile(segments: VideoSegment[], fileDuration: number): VideoSegment[] {
  return segments
    .map((segment) => ({ ...segment, end: Math.min(segment.end, fromSourceTime(segment, fileDuration)) }))
    .filter((segment) => segment.end - segment.start >= MIN_SEGMENT_DURATION);
}

/** Returns how far something at `time` moves when `before` is rearranged into `after`, so it stays on its footage. */
export function createShift(before: VideoSegment[], after: VideoSegment[]): (time: number) => number {
  return (time) => {
    const distance = (segment: VideoSegment) => Math.max(segment.start - time, time - segment.end, 0);
    const nearest = before.reduce<VideoSegment | undefined>((best, segment) => (
      !best || distance(segment) < distance(best) ? segment : best
    ), undefined);
    if (!nearest) return 0;
    const onClip = Math.min(nearest.end - EDGE, Math.max(nearest.start, time));
    const source = toSourceTime(nearest, onClip);
    const moved = after.find((segment) => source >= sourceStart(segment) - EDGE && source < sourceEnd(segment));
    return moved ? fromSourceTime(moved, source) - onClip : 0;
  };
}

/** Whether a clip plays at another speed in `after`, so things on it also change length. */
export function hasSpeedChange(before: VideoSegment[], after: VideoSegment[]): boolean {
  return before.some((clip) => {
    const changed = after.find((segment) => segment.id === clip.id);
    return changed !== undefined && clipSpeed(changed) !== clipSpeed(clip);
  });
}

/** Places captions timed against the video file onto the arranged timeline. Speech in removed parts is dropped. */
export function captionsFromSource(captions: Caption[], segments: VideoSegment[]): Caption[] {
  if (!isArranged(segments)) return captions;
  return captions.flatMap((caption) => {
    let best: Caption | null = null;
    let longest = 0.1;
    segments.forEach((segment) => {
      const from = Math.max(caption.start, sourceStart(segment));
      const to = Math.min(caption.end, sourceEnd(segment));
      if (to - from > longest) {
        longest = to - from;
        best = { ...caption, start: fromSourceTime(segment, from), end: fromSourceTime(segment, to) };
      }
    });
    return best ? [best] : [];
  });
}

// ---- Playback -------------------------------------------------------------------------------------------------

type Clock = { segments: VideoSegment[]; rate: number; activeId: string; hold: { source: number; time: number } | null };
const clocks = new WeakMap<HTMLVideoElement, Clock>();

function setRate(video: HTMLVideoElement, rate: number) {
  if (Math.abs(video.playbackRate - rate) > 1e-3) video.playbackRate = rate;
}

/**
 * Tells the video which clips it is playing, and the speed of the whole project. Without moved or slowed clips the
 * video's own time is the timeline time.
 */
export function setClockSegments(video: HTMLVideoElement, segments: VideoSegment[], rate = 1) {
  if (video.defaultPlaybackRate !== rate) video.defaultPlaybackRate = rate; // Kept when another file loads.
  if (!isArranged(segments)) {
    clocks.delete(video);
    setRate(video, rate);
    return;
  }
  let clock = clocks.get(video);
  if (clock) Object.assign(clock, { segments, rate });
  else clocks.set(video, clock = { segments, rate, activeId: "", hold: null });
  const active = activeSegment(video, clock);
  if (active) setRate(video, rate * clipSpeed(active));
}

function activeSegment(video: HTMLVideoElement, clock: Clock): VideoSegment | undefined {
  const time = video.currentTime;
  const current = clock.segments.find((segment) => segment.id === clock.activeId);
  // Playback can run slightly past a clip's end before the next frame moves it on.
  if (current && time >= sourceStart(current) - 0.05 && time <= sourceEnd(current) + 0.3) return current;
  const found = clock.segments.find((segment) => time >= sourceStart(segment) - EDGE && time < sourceEnd(segment));
  if (found) clock.activeId = found.id;
  return found;
}

export function getTimelineTime(video: HTMLVideoElement): number {
  const clock = clocks.get(video);
  if (!clock) return video.currentTime;
  if (clock.hold && video.paused && Math.abs(clock.hold.source - video.currentTime) < 0.05) return clock.hold.time;
  const segment = activeSegment(video, clock);
  if (!segment) return clock.hold?.time ?? byStart(clock.segments)[0].start;
  return Math.min(segment.end, Math.max(segment.start, fromSourceTime(segment, video.currentTime)));
}

/** The file time to seek to for a timeline time. In empty space the next clip's first frame is shown. */
export function resolveTimelineSeek(video: HTMLVideoElement, time: number): number {
  const clock = clocks.get(video);
  if (!clock) return time;
  const ordered = byStart(clock.segments);
  const next = findSegmentAt(ordered, time) ?? ordered.find((segment) => segment.start >= time - EDGE);
  const segment = next ?? ordered[ordered.length - 1];
  const onClip = Math.min(segment.end - (next ? 0 : 0.02), Math.max(segment.start, time));
  const source = toSourceTime(segment, onClip);
  clock.activeId = segment.id;
  setRate(video, clock.rate * clipSpeed(segment));
  clock.hold = { source, time };
  return source;
}

/** Call every frame while playing: jumps to the next clip when one ends. Returns the timeline time, or null after the last clip. */
export function advancePlayback(video: HTMLVideoElement, transitions: VideoTransition[]): number | null {
  const clock = clocks.get(video);
  if (!clock) return video.currentTime;
  const segment = activeSegment(video, clock);
  if (!segment) {
    const time = byStart(clock.segments)[0].start;
    video.currentTime = resolveTimelineSeek(video, time);
    return time;
  }
  setRate(video, clock.rate * clipSpeed(segment));
  const ordered = byStart(clock.segments);
  const next = ordered[ordered.indexOf(segment) + 1];
  const end = sourceEnd(segment);
  const continues = next && Math.abs(sourceStart(next) - end) < 0.02;
  // Move on slightly early so a frame of the footage after this clip never shows. The browser also stops by itself
  // at the end of the file.
  const margin = continues ? EDGE : next && Number.isFinite(video.duration) && video.duration - end < 0.06 ? 0.06 : 0.045 * Math.min(1, Math.max(0.4, clipSpeed(segment)));
  if (video.currentTime < end - margin && !video.ended) return getTimelineTime(video);
  if (!next) return null;
  const time = Math.min(next.end, next.start + getTransitionDurationForJoin(transitions, segment, next));
  const source = resolveTimelineSeek(video, time);
  // Clips cut from one continuous shot play straight on.
  if (Math.abs(source - video.currentTime) > 0.05) video.currentTime = source;
  return time;
}
