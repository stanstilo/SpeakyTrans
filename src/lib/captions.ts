import type { Caption, VideoSegment, VideoTransition } from "../types";
import { mapCaptionsToOutput, sortCaptions } from "./timeline";

function formatTime(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const remainingSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const fraction = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")},${String(fraction).padStart(3, "0")}`;
}

/** Builds SRT. When `segments` are given, timings follow the trimmed/cut output video, played at `speed`. */
export function captionsToSrt(captions: Caption[], segments: VideoSegment[] = [], transitions: VideoTransition[] = [], speed = 1): string {
  return mapCaptionsToOutput(captions.filter((caption) => caption.text.trim()), segments, transitions)
    .map(
      (caption, index) =>
        `${index + 1}\n${formatTime(caption.start / speed)} --> ${formatTime(caption.end / speed)}\n${caption.text}${caption.translation ? `\n${caption.translation}` : ""}`,
    )
    .join("\n\n");
}

export function captionsToText(captions: Caption[]): string {
  return sortCaptions(captions).map((caption) => caption.text.trim()).filter(Boolean).join(" ");
}
