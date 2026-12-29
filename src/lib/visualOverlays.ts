import type { CaptionFont, VisualOverlay } from "../types";
import { getCaptionFont } from "./captionText";
import type { SceneOptions } from "./cinematicLooks";
import { resolveMediaDuration } from "./mediaDuration";

export const OVERLAY_FONT_SIZE_MIN = 1;
export const OVERLAY_FONT_SIZE_MAX = 12;
export const OVERLAY_FONT_SIZE_STEP = 0.5;
export const SCENE_DEFAULT_DURATION = 5;

export function getSceneFont(font: CaptionFont) {
  const { family, weight, titleWeight } = getCaptionFont(font);
  return { fontFamily: family, fontWeight: titleWeight ?? weight };
}

export function getSceneOptions(overlay: VisualOverlay, time: number, width: number, height: number): SceneOptions {
  return {
    scene: overlay.scene ?? "glass-panels",
    time: time - overlay.start,
    duration: overlay.end - overlay.start,
    placement: overlay.placement ?? "between",
    width,
    height,
    title: overlay.text ?? "",
    ...getSceneFont(overlay.font ?? "impact"),
    color: overlay.color ?? "#ffffff",
    fontSize: overlay.fontSize ?? 9,
    positionX: overlay.positionX ?? 50,
    positionY: overlay.positionY ?? 74,
  };
}

// ---- Images and videos on top of the picture ----------------------------------------------------------------------

export const OVERLAY_MEDIA_SIZE_MIN = 5;
export const OVERLAY_MEDIA_SIZE_STEP = 5;
const MIN_OVERLAY_DURATION = 0.1;

/** The width a new image or video starts at, as a percentage of the frame's width. Both shapes are width / height. */
export function getDefaultMediaSize(kind: VisualOverlay["kind"], aspect: number, frameAspect: number) {
  const [maxWidth, maxHeight] = kind === "video" ? [0.42, 0.32] : [0.62, 0.42];
  return Math.round(1000 * Math.min(maxWidth, maxHeight * aspect / frameAspect)) / 10;
}

/** The width at which an image or video covers the whole frame. */
export function getCoverMediaSize(aspect: number, frameAspect: number) {
  return Math.max(100, Math.ceil(1000 * aspect / frameAspect) / 10);
}

export function getMediaBox(overlay: VisualOverlay, aspect: number, frameWidth: number, frameHeight: number) {
  const size = overlay.size ?? getDefaultMediaSize(overlay.kind, aspect, frameWidth / frameHeight);
  const width = frameWidth * size / 100;
  // Small videos get rounded corners; one that fills the frame keeps square ones.
  const radius = overlay.kind === "video" && size < 99 ? Math.min(frameWidth, frameHeight) * 0.025 : 0;
  return { size, width, height: width / aspect, radius };
}

/** Changes when an overlay shows. Trimming the front of a video skips that part of it; moving it does not. */
export function retimeOverlay(overlay: VisualOverlay, start: number, end: number, timelineDuration: number) {
  let from = Math.max(0, Math.min(start, Math.max(0, timelineDuration - MIN_OVERLAY_DURATION)));
  let to = Math.max(from + MIN_OVERLAY_DURATION, Math.min(end, timelineDuration));
  if (overlay.kind !== "video") return { start: from, end: to };
  let sourceOffset = overlay.sourceOffset ?? 0;
  const moved = Math.abs((end - start) - (overlay.end - overlay.start)) < 1e-6;
  if (!moved && from !== overlay.start) {
    from = Math.max(from, overlay.start - sourceOffset);
    to = Math.max(to, from + MIN_OVERLAY_DURATION);
    sourceOffset = Math.max(0, sourceOffset + from - overlay.start);
  }
  if (overlay.sourceDuration) to = Math.min(to, from + Math.max(MIN_OVERLAY_DURATION, overlay.sourceDuration - sourceOffset));
  return { start: from, end: to, sourceOffset };
}

/** Where in its own file an overlay video should be at `time` on the timeline. */
export function getOverlaySourceTime(overlay: VisualOverlay, time: number) {
  const wanted = (overlay.sourceOffset ?? 0) + Math.max(0, time - overlay.start);
  return overlay.sourceDuration ? Math.min(wanted, Math.max(0, overlay.sourceDuration - 0.03)) : wanted;
}

/**
 * Keeps an overlay video in step with the timeline. Call it on every frame. Small differences are closed by playing
 * very slightly faster or slower, which cannot be heard; only large ones make it jump.
 */
export function syncOverlayVideo(element: HTMLVideoElement, overlay: VisualOverlay, time: number, playing: boolean, rate: number) {
  const active = time >= overlay.start && time < overlay.end;
  const wanted = getOverlaySourceTime(overlay, active ? time : overlay.start);
  const drift = wanted - element.currentTime;
  if (!active || !playing) {
    if (!element.paused) element.pause();
    if (!element.seeking && Math.abs(drift) > 0.02) element.currentTime = wanted;
    return active;
  }
  if (Math.abs(drift) > 0.3) {
    if (!element.seeking) element.currentTime = wanted;
  } else {
    const nudge = Math.abs(drift) > 0.025 ? Math.max(-0.08, Math.min(0.08, drift)) : 0;
    const next = Math.max(0.1, rate * (1 + nudge));
    if (Math.abs(element.playbackRate - next) > 0.004) element.playbackRate = next;
  }
  if (element.paused && !element.ended) void element.play().catch(() => undefined); // Retried on the next frame.
  return active;
}

/** Reads the shape, and for videos the length, of a file before it is placed on the video. */
export async function readOverlayMedia(file: Blob, kind: "image" | "video"): Promise<{ aspect: number; duration: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (kind === "image") {
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => { throw new Error("This image could not be opened. Try a JPG or PNG file."); });
      return { aspect: image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : 1, duration: 0 };
    }
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error("This browser could not open that video. Try an MP4 or WebM file."));
        video.src = url;
      });
      const duration = await resolveMediaDuration(video);
      if (!video.videoWidth || !video.videoHeight || duration <= 0) throw new Error("That file has no playable video.");
      return { aspect: video.videoWidth / video.videoHeight, duration };
    } finally {
      video.removeAttribute("src");
      video.load();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
