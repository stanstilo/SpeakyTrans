import type { VideoEffectId, VideoFilter } from "../types";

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
  { id: "sharpen", name: "Sharpen", category: "Color & Lighting", description: "Increase edge clarity in the image." },
  { id: "motion-blur", name: "Motion Blur", category: "Distortion & Motion", description: "Add a short directional blur to moving footage." },
  { id: "chromatic-aberration", name: "Chromatic Aberration", category: "Distortion & Motion", description: "Separate red and blue channels for a lens-fringe look." },
  { id: "fisheye", name: "Fisheye", category: "Distortion & Motion", description: "Bend the frame outward for a wide-angle lens look." },
  { id: "ripple", name: "Ripple", category: "Distortion & Motion", description: "Add animated ripples across the frame." },
  { id: "wave-distortion", name: "Wave Distortion", category: "Distortion & Motion", description: "Bend the frame with a moving wave." },
  { id: "stop-motion", name: "Stop Motion", category: "Distortion & Motion", description: "Render the picture at a choppy 8 fps cadence." },
];

const THERMAL_FILTER_ID = "speaky-thermal-filter";

/**
 * Adds the heat-map palette (dark blue, purple, red, yellow, white by brightness) to the page. CSS filter
 * functions can only shift hues, which turned every darker area into the same flat blue.
 */
function ensureThermalFilter() {
  if (typeof document === "undefined" || document.getElementById(THERMAL_FILTER_ID)) return;
  const holder = document.createElement("div");
  holder.innerHTML = `<svg width="0" height="0" aria-hidden="true" style="position:absolute;pointer-events:none">
    <filter id="${THERMAL_FILTER_ID}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
      <feColorMatrix values=".299 .587 .114 0 0 .299 .587 .114 0 0 .299 .587 .114 0 0 0 0 0 1 0"/>
      <feComponentTransfer>
        <feFuncR type="gamma" exponent=".7"/><feFuncG type="gamma" exponent=".7"/><feFuncB type="gamma" exponent=".7"/>
      </feComponentTransfer>
      <feComponentTransfer>
        <feFuncR type="table" tableValues=".02 .2 .6 .9 1 1 1"/>
        <feFuncG type="table" tableValues=".02 .02 .05 .25 .6 .88 1"/>
        <feFuncB type="table" tableValues=".2 .55 .6 .25 .05 .2 .9"/>
      </feComponentTransfer>
    </filter>
  </svg>`;
  document.body.append(holder.firstElementChild!);
}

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
  thermal: `url("#${THERMAL_FILTER_ID}")`,
  "night-vision": "grayscale(1) sepia(1) hue-rotate(65deg) saturate(3) contrast(1.15)",
  "soft-blur": "blur(3px)",
};

const overlayEffects = new Set<VideoEffectId>([
  "vignette", "vhs", "film-grain", "glitch", "halftone", "crt-scanlines",
]);

export function getCombinedVideoFilter(filter: VideoFilter, effects: VideoEffectId[]): string {
  if (effects.includes("thermal")) ensureThermalFilter();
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

export function hasCanvasVideoEffects(effects: VideoEffectId[]): boolean {
  return effects.some((effect) => [
    "sharpen", "motion-blur", "chromatic-aberration", "fisheye", "ripple", "wave-distortion",
  ].includes(effect));
}

export function applyVideoPixelEffects(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  effects: VideoEffectId[],
  time: number,
) {
  if (!hasCanvasVideoEffects(effects)) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const width = canvas.width;
  const height = canvas.height;
  const source = new Uint8ClampedArray(pixels);
  const sample = (x: number, y: number, channel: number) => {
    const safeX = Math.max(0, Math.min(width - 1, x));
    const safeY = Math.max(0, Math.min(height - 1, y));
    return source[(safeY * width + safeX) * 4 + channel];
  };
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.max(1, Math.min(centerX, centerY));
  const fisheye = effects.includes("fisheye");
  const ripple = effects.includes("ripple");
  const wave = effects.includes("wave-distortion");
  const motionBlur = effects.includes("motion-blur");
  const chromatic = effects.includes("chromatic-aberration");
  const sharpen = effects.includes("sharpen");
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sourceX = x;
      let sourceY = y;
      if (fisheye) {
        const dx = (x - centerX) / centerX;
        const dy = (y - centerY) / centerY;
        const radial = dx * dx + dy * dy;
        const scale = 1 + radial * 0.16;
        sourceX = Math.round(centerX + dx * scale * centerX);
        sourceY = Math.round(centerY + dy * scale * centerY);
      }
      if (ripple) sourceY += Math.round(Math.sin(sourceX / Math.max(1, width) * Math.PI * 18 + time * 5) * 3);
      if (wave) sourceX += Math.round(Math.sin(sourceY / Math.max(1, height) * Math.PI * 8 + time * 2) * 5);
      const distance = Math.hypot(sourceX - centerX, sourceY - centerY) / radius;
      const edgeMix = Math.min(1, distance * 1.4);
      const target = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        let value: number;
        if (chromatic && channel === 0) value = sample(sourceX + 2 * edgeMix, sourceY, channel);
        else if (chromatic && channel === 2) value = sample(sourceX - 2 * edgeMix, sourceY, channel);
        else value = sample(sourceX, sourceY, channel);
        if (motionBlur) {
          value = (value + sample(sourceX - 3, sourceY, channel) + sample(sourceX + 3, sourceY, channel)) / 3;
        }
        if (sharpen) {
          const neighbors = sample(sourceX - 1, sourceY, channel) + sample(sourceX + 1, sourceY, channel)
            + sample(sourceX, sourceY - 1, channel) + sample(sourceX, sourceY + 1, channel);
          value = value * 1.65 - neighbors * 0.1625;
        }
        pixels[target + channel] = Math.max(0, Math.min(255, value));
      }
    }
  }
  context.putImageData(image, 0, 0);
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
