import type { EffectLevels, VideoEffectId, VideoFilter } from "../types";
import { renderEffects, type EffectAmounts } from "./effectsRenderer";

export const VIDEO_EFFECT_CATEGORIES = [
  "Color & Lighting",
  "Retro & Stylistic",
  "Blur & Lens",
  "Motion & Camera",
  "Distortion & Motion",
  "AI & Background",
] as const;

export type VideoEffectCategory = typeof VIDEO_EFFECT_CATEGORIES[number];

export const VIDEO_EFFECTS: {
  id: VideoEffectId;
  name: string;
  category: VideoEffectCategory;
  description: string;
  /** The strength it starts with, in percent. Left out for effects that are only on or off. */
  level?: number;
  /** Can also go below zero, for example to darken. */
  signed?: boolean;
}[] = [
  { id: "brightness", name: "Brightness", category: "Color & Lighting", description: "Lift or darken the picture without washing out black and white.", level: 25, signed: true },
  { id: "contrast", name: "Contrast", category: "Color & Lighting", description: "Deepen or soften the difference between light and dark.", level: 30, signed: true },
  { id: "exposure", name: "Exposure", category: "Color & Lighting", description: "Open or close the lens, with smooth highlights.", level: 30, signed: true },
  { id: "saturation", name: "Vibrance", category: "Color & Lighting", description: "Bring out muted colors while protecting skin tones.", level: 40, signed: true },
  { id: "black-white", name: "Black & White", category: "Color & Lighting", description: "A rich monochrome with film-like contrast.", level: 100 },
  { id: "sepia", name: "Sepia", category: "Color & Lighting", description: "Warm brown shadows and cream highlights.", level: 85 },
  { id: "vignette", name: "Vignette", category: "Color & Lighting", description: "Darken the edges naturally to draw focus inward.", level: 50 },
  { id: "glow", name: "Soft Glow", category: "Color & Lighting", description: "Let highlights bloom with a dreamy, cinematic haze.", level: 50 },
  { id: "invert", name: "Negative", category: "Color & Lighting", description: "Invert the image colors." },
  { id: "vhs", name: "VHS", category: "Retro & Stylistic", description: "Bleeding color, tape noise and a rolling tracking fault.", level: 70 },
  { id: "film-grain", name: "Film Grain", category: "Retro & Stylistic", description: "Fine moving grain, strongest in the midtones.", level: 45 },
  { id: "glitch", name: "Glitch", category: "Retro & Stylistic", description: "Bursts of torn blocks and split color.", level: 60 },
  { id: "halftone", name: "Halftone", category: "Retro & Stylistic", description: "Print the picture as comic-book ink dots.", level: 85 },
  { id: "cartoon", name: "Cartoon Contrast", category: "Retro & Stylistic", description: "Smooth painted color with inked outlines.", level: 85 },
  { id: "thermal", name: "Thermal", category: "Retro & Stylistic", description: "A heat-camera palette from dark blue to white.", level: 100 },
  { id: "night-vision", name: "Night Vision", category: "Retro & Stylistic", description: "Green phosphor with sensor noise and a tube edge.", level: 100 },
  { id: "crt-scanlines", name: "CRT Scanlines", category: "Retro & Stylistic", description: "Curved glass, scanlines and color phosphors.", level: 65 },
  { id: "soft-blur", name: "Soft Blur", category: "Blur & Lens", description: "A smooth, even lens blur.", level: 30 },
  { id: "mirror", name: "Mirror", category: "Blur & Lens", description: "Flip the image horizontally." },
  { id: "flip-vertical", name: "Flip Vertical", category: "Blur & Lens", description: "Turn the image upside down." },
  { id: "zoom", name: "Zoom", category: "Motion & Camera", description: "Move in closer on the center.", level: 35 },
  { id: "camera-shake", name: "Handheld Shake", category: "Motion & Camera", description: "Natural handheld drift and small tremors.", level: 40 },
  { id: "remove-background", name: "Remove Background", category: "AI & Background", description: "Cut out the foreground with an on-device AI model." },
  { id: "sharpen", name: "Sharpen", category: "Color & Lighting", description: "Bring out detail without halos.", level: 50 },
  { id: "motion-blur", name: "Motion Blur", category: "Distortion & Motion", description: "Streak the edges sideways while the center stays readable.", level: 45 },
  { id: "chromatic-aberration", name: "Chromatic Aberration", category: "Distortion & Motion", description: "Split colors toward the edges, like a real lens.", level: 40 },
  { id: "fisheye", name: "Fisheye", category: "Distortion & Motion", description: "Bulge the center like an ultra-wide lens.", level: 55 },
  { id: "ripple", name: "Ripple", category: "Distortion & Motion", description: "Rings of water spreading from the center.", level: 50 },
  { id: "wave-distortion", name: "Wave Distortion", category: "Distortion & Motion", description: "Sway the picture in slow liquid waves.", level: 50 },
  { id: "stop-motion", name: "Stop Motion", category: "Distortion & Motion", description: "Hold each picture for a choppy, handmade look.", level: 50 },
];

const effectsById = new Map(VIDEO_EFFECTS.map((effect) => [effect.id, effect]));

/** An effect's strength in percent: the chosen one, or the one it starts with. */
export function getEffectLevel(id: VideoEffectId, levels: EffectLevels | undefined): number {
  const effect = effectsById.get(id);
  const level = levels?.[id] ?? effect?.level ?? 100;
  return Math.max(effect?.signed ? -100 : 0, Math.min(100, level));
}

/** Drops the levels of effects that are no longer used. */
export function keepLevelsFor(effects: VideoEffectId[], levels: EffectLevels | undefined): EffectLevels | undefined {
  const kept = Object.entries(levels ?? {}).filter(([id]) => effects.includes(id as VideoEffectId));
  return kept.length ? Object.fromEntries(kept) : undefined;
}

export function getVideoFilterCss(filter: VideoFilter): string {
  if (filter === "warm") return "sepia(.18) saturate(1.12) hue-rotate(-6deg)";
  if (filter === "mono") return "grayscale(1)";
  if (filter === "cool") return "saturate(.9) hue-rotate(11deg) brightness(1.03)";
  return "none";
}

export function hasVideoEffect(effects: VideoEffectId[], effect: VideoEffectId): boolean {
  return effects.includes(effect);
}

/** Background removal and stop motion are handled where frames are read, not by the effects renderer. */
export function hasRenderedEffects(effects: VideoEffectId[]): boolean {
  return effects.some((effect) => effect !== "remove-background" && effect !== "stop-motion");
}

/** How long Stop Motion holds each picture, in seconds: 12 to 4 pictures a second. */
export function getStopMotionHold(levels: EffectLevels | undefined): number {
  return 1 / (12 - 8 * getEffectLevel("stop-motion", levels) / 100);
}

export function applyVideoEffects(context: CanvasRenderingContext2D, effects: VideoEffectId[], levels: EffectLevels | undefined, time: number) {
  if (!hasRenderedEffects(effects)) return;
  const amounts: EffectAmounts = {};
  effects.forEach((effect) => { amounts[effect] = getEffectLevel(effect, levels) / 100; });
  if (Object.values(amounts).some(Boolean)) renderEffects(context, amounts, time);
}
