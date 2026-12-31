import type { VideoSegment, VideoTransition, VoiceoverClip } from "../types";
import { advancePlayback, byStart, isArranged, resolveTimelineSeek } from "./clipLayout";
import { playMedia } from "./playMedia";
import { findVoiceClipAt, resolvePlayableTime } from "./timeline";
import { getTransitionDurationForJoin } from "./videoTransitions";

type Layout = { segments: VideoSegment[]; transitions: VideoTransition[] };

/** While the video plays, reports the timeline time every frame, skips cut parts and stops after the last clip. */
export function followPlayback(video: HTMLVideoElement, getLayout: () => Layout, onTime: (time: number) => void): () => void {
  let frame = 0;
  const tick = () => {
    const time = video.currentTime;
    const { segments, transitions } = getLayout();
    if (isArranged(segments)) {
      const position = advancePlayback(video, transitions);
      if (position === null) {
        const end = segments[segments.length - 1].end;
        video.pause();
        video.currentTime = resolveTimelineSeek(video, end);
        onTime(end);
        return;
      }
      if (video.paused && !video.seeking) return;
      onTime(position);
      frame = requestAnimationFrame(tick);
      return;
    }
    if (segments.length > 0) {
      const playable = resolvePlayableTime(segments, time, transitions);
      if (playable === null) {
        const end = segments[segments.length - 1].end;
        video.pause();
        video.currentTime = end;
        onTime(end);
        return;
      }
      if (playable - time > 0.001) {
        video.currentTime = playable;
        onTime(playable);
        frame = requestAnimationFrame(tick);
        return;
      }
    }
    onTime(time);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/** The browser stops at the end of the file, but after rearranging that isn't always the last clip. */
export function playOnAfterFileEnd(video: HTMLVideoElement, getLayout: () => Layout, onTime: (time: number) => void): () => void {
  const playOn = () => {
    const time = advancePlayback(video, getLayout().transitions);
    if (time === null) return;
    onTime(time);
    void playMedia(video).catch(() => undefined);
  };
  video.addEventListener("ended", playOn);
  return () => video.removeEventListener("ended", playOn);
}

/** Keeps a separate audio track in step with the timeline, silent wherever it has no clip. */
export function syncTrackAudio(audio: HTMLAudioElement, clips: VoiceoverClip[], time: number, playing: boolean, onError: (error: unknown) => void) {
  const clip = findVoiceClipAt(clips, time);
  const desired = clip ? clip.offset + time - clip.start : 0;
  if (clip && playing) {
    if (Math.abs(audio.currentTime - desired) > 0.2) audio.currentTime = desired;
    if (audio.paused) void playMedia(audio).catch(onError);
    return;
  }
  if (!audio.paused) audio.pause();
  if (clip && Math.abs(audio.currentTime - desired) > 0.05) audio.currentTime = desired;
}

/** Each clip with the moment it starts in the finished video, where gaps are gone and transitions overlap. */
function placeInOutput({ segments, transitions }: Layout) {
  let cursor = 0;
  const ordered = byStart(segments);
  return ordered.map((segment, index) => {
    const at = cursor;
    const next = ordered[index + 1];
    cursor += segment.end - segment.start - (next ? getTransitionDurationForJoin(transitions, segment, next) : 0);
    return { segment, at, length: segment.end - segment.start };
  });
}

/** Where a timeline time falls in the finished video, before the project's speed is applied. */
export function toOutputTime(layout: Layout, time: number): number {
  const placed = placeInOutput(layout);
  const clip = placed.find(({ segment }) => time < segment.end) ?? placed[placed.length - 1];
  return clip ? clip.at + Math.min(clip.length, Math.max(0, time - clip.segment.start)) : time;
}

/** The reverse of `toOutputTime`. */
export function fromOutputTime(layout: Layout, output: number): number {
  const placed = placeInOutput(layout);
  const clip = placed.find(({ at, length }) => output < at + length) ?? placed[placed.length - 1];
  return clip ? clip.segment.start + Math.min(clip.length, Math.max(0, output - clip.at)) : output;
}
