import type { VideoEffectId, VideoFilter } from "../types";

export const VIDEO_EFFECT_CATEGORIES = [
  "Color & Lighting",
  "Retro & Stylistic",
  "Blur & Lens",
  "Motion & Camera",
  "AI & Background",
] as const;

export type VideoEffectCategory = typeof VIDEO_EFFECT_CATEGORIES[number];

export const VIDEO_EFFECTS: {
  id: VideoEffectId;
  name: string;
  category: VideoEffectCategory;
  description: string;
}[] = [
  { id: "brightness", name: "Brightness", category: "Color & Lighting", description: "Lift the image for a brighter look." },
  { id: "contrast", name: "Contrast", category: "Color & Lighting", description: "Deepen shadows and brighten highlights." },
  { id: "exposure", name: "Exposure", category: "Color & Lighting", description: "Add an overall exposure boost." },
  { id: "saturation", name: "Vibrance", category: "Color & Lighting", description: "Bring color forward." },
  { id: "black-white", name: "Black & White", category: "Color & Lighting", description: "Remove color for a monochrome look." },
  { id: "sepia", name: "Sepia", category: "Color & Lighting", description: "Give footage a warm, aged tone." },
  { id: "vignette", name: "Vignette", category: "Color & Lighting", description: "Darken the edges to draw focus inward." },
  { id: "glow", name: "Soft Glow", category: "Color & Lighting", description: "Add a gentle luminous halo." },
  { id: "invert", name: "Negative", category: "Color & Lighting", description: "Invert the image colors." },
  { id: "vhs", name: "VHS", category: "Retro & Stylistic", description: "Add a camcorder color cast and scanlines." },
  { id: "film-grain", name: "Film Grain", category: "Retro & Stylistic", description: "Overlay fine film-like grain." },
  { id: "glitch", name: "Glitch", category: "Retro & Stylistic", description: "Add color shifts and animated signal bands." },
  { id: "halftone", name: "Halftone", category: "Retro & Stylistic", description: "Overlay a pop-art dot pattern." },
  { id: "cartoon", name: "Cartoon Contrast", category: "Retro & Stylistic", description: "Boost color and contrast for a graphic look." },
  { id: "thermal", name: "Thermal", category: "Retro & Stylistic", description: "Shift colors into a thermal-inspired palette." },
  { id: "night-vision", name: "Night Vision", category: "Retro & Stylistic", description: "Tint footage green with heightened contrast." },
  { id: "crt-scanlines", name: "CRT Scanlines", category: "Retro & Stylistic", description: "Overlay classic monitor scanlines." },
  { id: "soft-blur", name: "Soft Blur", category: "Blur & Lens", description: "Apply a soft-focus blur." },
  { id: "mirror", name: "Mirror", category: "Blur & Lens", description: "Flip the image horizontally." },
  { id: "flip-vertical", name: "Flip Vertical", category: "Blur & Lens", description: "Turn the image upside down." },
  { id: "zoom", name: "Zoom", category: "Motion & Camera", description: "Magnify the image slightly." },
  { id: "camera-shake", name: "Handheld Shake", category: "Motion & Camera", description: "Add a subtle moving camera shake." },
  { id: "remove-background", name: "Remove Background", category: "AI & Background", description: "Cut out the foreground with an on-device AI model." },
];

const effectFilters: Partial<Record<VideoEffectId, string>> = {
  brightness: "brightness(1.2)",
  contrast: "contrast(1.25)",
  exposure: "brightness(1.3) contrast(1.04)",
  saturation: "saturate(1.65)",
  "black-white": "grayscale(1)",
  sepia: "sepia(1)",
  glow: "brightness(1.08) drop-shadow(0 0 9px rgba(255,214,164,.75))",
  invert: "invert(1)",
  vhs: "contrast(1.12) saturate(1.25) hue-rotate(-7deg)",
  glitch: "contrast(1.22) saturate(1.4)",
  cartoon: "contrast(1.5) saturate(1.5)",
  thermal: "sepia(1) hue-rotate(210deg) saturate(2.4)",
  "night-vision": "grayscale(1) sepia(1) hue-rotate(65deg) saturate(3) contrast(1.15)",
  "soft-blur": "blur(3px)",
};

const overlayEffects = new Set<VideoEffectId>([
  "vignette", "vhs", "film-grain", "glitch", "halftone", "crt-scanlines",
]);

export function getCombinedVideoFilter(filter: VideoFilter, effects: VideoEffectId[]): string {
  const base = filter === "warm"
    ? "sepia(.18) saturate(1.12) hue-rotate(-6deg)"
    : filter === "mono"
      ? "grayscale(1)"
      : filter === "cool"
        ? "saturate(.9) hue-rotate(11deg) brightness(1.03)"
        : "";
  const additions = effects.flatMap((effect) => {
    const effectFilter = effectFilters[effect];
    return effectFilter ? [effectFilter] : [];
  });
  return [base, ...additions].filter(Boolean).join(" ") || "none";
}

export function getVideoEffectTransform(effects: VideoEffectId[]): string {
  const transforms: string[] = [];
  if (effects.includes("mirror")) transforms.push("scaleX(-1)");
  if (effects.includes("flip-vertical")) transforms.push("scaleY(-1)");
  if (effects.includes("zoom")) transforms.push("scale(1.14)");
  return transforms.join(" ");
}

export function getVideoOverlayEffects(effects: VideoEffectId[]): VideoEffectId[] {
  return effects.filter((effect) => overlayEffects.has(effect));
}

export function hasVideoEffect(effects: VideoEffectId[], effect: VideoEffectId): boolean {
  return effects.includes(effect);
}

export function createVideoEffectPatterns(context: CanvasRenderingContext2D) {
  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = 64;
  grainCanvas.height = 64;
  const grainContext = grainCanvas.getContext("2d");
  if (grainContext) {
    const grain = grainContext.createImageData(grainCanvas.width, grainCanvas.height);
    for (let index = 0; index < grain.data.length; index += 4) {
      const shade = Math.random() > 0.5 ? 255 : 0;
      grain.data[index] = shade;
      grain.data[index + 1] = shade;
      grain.data[index + 2] = shade;
      grain.data[index + 3] = 62;
    }
    grainContext.putImageData(grain, 0, 0);
  }

  const halftoneCanvas = document.createElement("canvas");
  halftoneCanvas.width = 8;
  halftoneCanvas.height = 8;
  const halftoneContext = halftoneCanvas.getContext("2d");
  if (halftoneContext) {
    halftoneContext.fillStyle = "rgba(12, 10, 18, .42)";
    halftoneContext.beginPath();
    halftoneContext.arc(2, 2, 1, 0, Math.PI * 2);
    halftoneContext.fill();
  }

  return {
    grain: grainContext ? context.createPattern(grainCanvas, "repeat") : null,
    halftone: halftoneContext ? context.createPattern(halftoneCanvas, "repeat") : null,
  };
}

export function drawVideoEffectOverlays(
  context: CanvasRenderingContext2D,
  effects: VideoEffectId[],
  width: number,
  height: number,
  videoTime: number,
  patterns: ReturnType<typeof createVideoEffectPatterns>,
) {
  if (effects.includes("vignette")) {
    const gradient = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.22, width / 2, height / 2, Math.max(width, height) * 0.72);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,.62)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }

  if (effects.includes("film-grain") && patterns.grain) {
    context.save();
    context.globalAlpha = 0.38;
    context.globalCompositeOperation = "soft-light";
    context.fillStyle = patterns.grain;
    context.fillRect(0, 0, width, height);
    context.restore();
  }

  if (effects.includes("halftone") && patterns.halftone) {
    context.save();
    context.globalAlpha = 0.48;
    context.fillStyle = patterns.halftone;
    context.fillRect(0, 0, width, height);
    context.restore();
  }

  if (effects.includes("vhs") || effects.includes("crt-scanlines")) {
    context.save();
    context.fillStyle = effects.includes("vhs") ? "rgba(12,8,24,.16)" : "rgba(0,0,0,.22)";
    for (let y = 0; y < height; y += 4) context.fillRect(0, y, width, 1);
    context.restore();
  }

  if (effects.includes("glitch")) {
    const bandY = Math.floor((0.5 + Math.sin(videoTime * 37) * 0.5) * height);
    context.save();
    context.globalCompositeOperation = "screen";
    context.fillStyle = "rgba(255,35,108,.42)";
    context.fillRect(0, bandY, width, Math.max(3, height * 0.012));
    context.fillStyle = "rgba(40,235,255,.35)";
    context.fillRect(width * 0.08, bandY + height * 0.018, width * 0.84, Math.max(2, height * 0.006));
    context.restore();
  }
}
