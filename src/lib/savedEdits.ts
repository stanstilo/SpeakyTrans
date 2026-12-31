import { DEFAULT_VIDEO_COLOR_GRADE, DEFAULT_VIDEO_TRANSFORM, type Caption, type RecordedVideo, type RecordedVideoEdits } from "../types";
import { createDefaultCaptionCustomization } from "./captionText";
import { byStart } from "./clipLayout";
import { outputDuration } from "./timeline";
import { normalizeVideoTransform } from "./videoTransform";
import { getTransitionDurationForJoin } from "./videoTransitions";

/** Changes whenever a saved edit would look or sound different. Files are compared by size and type. */
export function editSignature(edits: RecordedVideoEdits): string {
  return JSON.stringify({ ...edits, savedAt: undefined, sourceDuration: undefined }, (_key, value: unknown) => (value instanceof Blob ? `${value.type}:${value.size}` : value));
}

const previewKeys = new WeakMap<RecordedVideoEdits, string>();

/** Names the edited version of a recording, so a stored preview is only used while it is up to date. */
export function editedPreviewKey(recording: RecordedVideo, edits: RecordedVideoEdits): string {
  let signature = previewKeys.get(edits);
  if (signature === undefined) previewKeys.set(edits, signature = editSignature(edits));
  // Pictures made before the effects were redrawn are out of date.
  const look = edits.videoEffects?.length ? "effects-2|" : "";
  return `${(recording.sourceBlob ?? recording.blob).size}|${look}${signature}`;
}

function isSame(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (typeof first !== "object" || typeof second !== "object" || !first || !second) return false;
  const a = first as Record<string, unknown>;
  const b = second as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => isSame(a[key], b[key]));
}

const captionContent = (captions: Caption[] = []) => captions.map(({ text, start, end }) => ({ text, start, end }));

/** Whether the edited version differs from the recording. Opening a recording saves its edits even if nothing was changed. */
export function hasEdits(recording: RecordedVideo): boolean {
  if (recording.originalSource) return true;
  const { edits } = recording;
  if (!edits) return false;
  const [clip, ...otherClips] = edits.segments;
  // The length measured while recording is only approximate; it is used for edits saved without the real one.
  const length = edits.sourceDuration ?? recording.durationSeconds;
  const isWholeVideo = !clip || (!otherClips.length && clip.start === 0 && !clip.offset && (clip.speed ?? 1) === 1 && !clip.audioDetached
    && (!length || Math.abs(clip.end - length) < (edits.sourceDuration ? 0.02 : 0.5)));
  return !isWholeVideo
    || Boolean(edits.overlays?.length || edits.videoEffects?.length || edits.voiceover || edits.audioTracks?.length || edits.cleanedAudioBlob)
    || edits.originalVolume !== 1
    || (edits.masterVolume ?? 1) !== 1
    || Boolean(edits.videoDisabled || edits.clipAudioMuted || edits.clipAudioDisabled || edits.translationEnabled)
    || Boolean(edits.hiddenTracks?.captions && edits.captions.length)
    || !isSame(captionContent(edits.captions), captionContent(recording.captions))
    || edits.captionStyle !== (recording.captionStyle ?? "highlight")
    || edits.videoFilter !== (recording.videoFilter ?? "none")
    || !isSame({ ...createDefaultCaptionCustomization(), ...edits.captionCustomization }, createDefaultCaptionCustomization())
    || !isSame(normalizeVideoTransform(edits.videoTransform), DEFAULT_VIDEO_TRANSFORM)
    || !isSame({ ...DEFAULT_VIDEO_COLOR_GRADE, ...edits.colorGrade }, DEFAULT_VIDEO_COLOR_GRADE);
}

type EditSummary = Pick<RecordedVideoEdits, "segments" | "transitions" | "captions" | "overlays" | "voiceover" | "audioTracks" | "videoTransform" | "hiddenTracks">;

/** A short description of what an export will contain, such as "4.2 sec · 2 clips · 3 captions". */
export function describeEdits(edits: EditSummary): string {
  const segments = byStart(edits.segments);
  const hidden = edits.hiddenTracks ?? {};
  const transitions = hidden.transitions ? [] : edits.transitions ?? [];
  const overlap = segments.slice(0, -1).reduce((total, segment, index) => (
    total + getTransitionDurationForJoin(transitions, segment, segments[index + 1])), 0);
  const seconds = Math.max(0, outputDuration(segments) - overlap) / (edits.videoTransform?.speed || 1);
  const count = (amount: number, name: string) => (amount ? `${amount} ${name}${amount === 1 ? "" : "s"}` : "");
  return [
    seconds ? `${seconds.toFixed(1)} sec` : "",
    count(segments.length, "clip"),
    hidden.captions ? "" : count(edits.captions.filter((item) => item.text.trim()).length, "caption"),
    hidden.overlays ? "" : count(edits.overlays?.length ?? 0, "overlay"),
    count(transitions.length, "transition"),
    edits.voiceover?.clips.length && !edits.voiceover.muted ? "voiceover" : "",
    count(edits.audioTracks?.filter((track) => track.clips.length && !track.muted).length ?? 0, "audio track"),
  ].filter(Boolean).join(" · ");
}

/** Edits saved before single clips could be extracted muted the whole video instead. */
export function detachedWholeVideo(edits: RecordedVideoEdits | undefined): boolean {
  return Boolean(edits?.clipAudioMuted && edits.audioTracks?.some((track) => track.kind === "source")
    && !edits.segments?.some((segment) => segment.audioDetached));
}
