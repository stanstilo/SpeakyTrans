import type { VideoAspectRatio, VideoMotionKeyframe, VideoTransform } from "../types";
import { DEFAULT_VIDEO_TRANSFORM } from "../types";

export function normalizeVideoTransform(value?: Partial<VideoTransform> | null): VideoTransform {
  return {
    ...DEFAULT_VIDEO_TRANSFORM,
    ...value,
    motionStart: { ...DEFAULT_VIDEO_TRANSFORM.motionStart, ...value?.motionStart },
    motionEnd: { ...DEFAULT_VIDEO_TRANSFORM.motionEnd, ...value?.motionEnd },
  };
}

export function getVideoMotionAtTime(transform: VideoTransform, time: number, duration: number): VideoMotionKeyframe {
  const progress = duration > 0 ? Math.max(0, Math.min(1, time / duration)) : 0;
  return Object.fromEntries(
    Object.keys(transform.motionStart).map((key) => {
      const property = key as keyof VideoMotionKeyframe;
      const start = transform.motionStart[property];
      const end = transform.motionEnd[property];
      return [property, start + (end - start) * progress];
    }),
  ) as VideoMotionKeyframe;
}

export function getVideoAspectRatio(ratio: VideoAspectRatio, orientation: "portrait" | "landscape"): string {
  return ratio === "auto" ? (orientation === "landscape" ? "16:9" : "9:16") : ratio;
}

export function getVideoOutputSize(
  ratio: VideoAspectRatio,
  sourceWidth: number,
  sourceHeight: number,
  keepSourceShape: boolean,
): { width: number; height: number } {
  if (ratio === "auto") {
    if (!keepSourceShape || !sourceWidth || !sourceHeight) return { width: 720, height: 1280 };
    const scale = Math.min(1, 1280 / Math.max(sourceWidth, sourceHeight));
    return { width: even(sourceWidth * scale), height: even(sourceHeight * scale) };
  }
  const ratios: Record<Exclude<VideoAspectRatio, "auto">, number> = {
    "9:16": 9 / 16,
    "16:9": 16 / 9,
    "1:1": 1,
    "4:5": 4 / 5,
  };
  const aspect = ratios[ratio];
  const height = aspect >= 1 ? 720 : 1280;
  return { width: even(height * aspect), height: even(height) };
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

