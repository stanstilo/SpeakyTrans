import type { RecordedVideoEdits } from "../types";
import { byStart } from "./clipLayout";
import { outputDuration } from "./timeline";
import { getTransitionDurationForJoin } from "./videoTransitions";

/** Changes whenever a saved edit would look or sound different. Files are compared by size and type. */
export function editSignature(edits: RecordedVideoEdits): string {
  return JSON.stringify({ ...edits, savedAt: undefined }, (_key, value: unknown) => (value instanceof Blob ? `${value.type}:${value.size}` : value));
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
