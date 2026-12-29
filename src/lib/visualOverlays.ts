import type { CaptionFont, VisualOverlay } from "../types";
import { getCaptionFont } from "./captionText";
import type { SceneOptions } from "./cinematicLooks";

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
