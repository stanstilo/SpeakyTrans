import type { VideoColorGrade } from "../types";

type CubeLut = {
  size: number;
  min: [number, number, number];
  max: [number, number, number];
  values: Float32Array;
};

let cachedCubeSource = "";
let cachedCubeLut: CubeLut | null = null;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function parseCubeLut(source: string): CubeLut | null {
  if (!source.trim()) return null;
  let size = 0;
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line || /^(TITLE|LUT_1D_SIZE|DOMAIN_MIN|DOMAIN_MAX)\b/i.test(line)) {
      if (/^DOMAIN_MIN\b/i.test(line)) {
        const parts = line.split(/\s+/).slice(1).map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) min.splice(0, 3, ...parts as [number, number, number]);
      } else if (/^DOMAIN_MAX\b/i.test(line)) {
        const parts = line.split(/\s+/).slice(1).map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) max.splice(0, 3, ...parts as [number, number, number]);
      }
      continue;
    }
    if (/^LUT_3D_SIZE\b/i.test(line)) {
      size = Number(line.split(/\s+/)[1]);
      if (!Number.isInteger(size) || size < 2 || size > 33) throw new Error("3D LUT files must use a supported LUT_3D_SIZE between 2 and 33.");
      continue;
    }
    const valuesOnLine = line.split(/\s+/).map(Number);
    if (valuesOnLine.length !== 3 || !valuesOnLine.every(Number.isFinite)) {
      throw new Error("The .cube LUT contains an invalid color entry.");
    }
    values.push(...valuesOnLine);
  }
  if (!size || values.length !== size ** 3 * 3) {
    throw new Error("The .cube file must contain one complete LUT_3D_SIZE table.");
  }
  if (max.some((value, index) => value <= min[index])) throw new Error("The .cube LUT has an invalid color domain.");
  return { size, min, max, values: new Float32Array(values) };
}

function getCubeLut(source: string) {
  if (!source) return null;
  if (source !== cachedCubeSource) {
    cachedCubeSource = source;
    cachedCubeLut = parseCubeLut(source);
  }
  return cachedCubeLut;
}

export function validateCubeLut(source: string) {
  parseCubeLut(source);
}

function sampleCube(lut: CubeLut, red: number, green: number, blue: number): [number, number, number] {
  const position = [red, green, blue].map((value, index) =>
    clamp((value - lut.min[index]) / (lut.max[index] - lut.min[index]), 0, 1) * (lut.size - 1));
  const lower = position.map(Math.floor);
  const upper = lower.map((value) => Math.min(lut.size - 1, value + 1));
  const fraction = position.map((value, index) => value - lower[index]);
  const sample = (r: number, g: number, b: number, channel: number) =>
    lut.values[((b * lut.size + g) * lut.size + r) * 3 + channel];
  const result: [number, number, number] = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    let value = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const rHigh = corner & 1;
      const gHigh = corner & 2;
      const bHigh = corner & 4;
      const r = rHigh ? upper[0] : lower[0];
      const g = gHigh ? upper[1] : lower[1];
      const b = bHigh ? upper[2] : lower[2];
      const weight = (rHigh ? fraction[0] : 1 - fraction[0])
        * (gHigh ? fraction[1] : 1 - fraction[1])
        * (bHigh ? fraction[2] : 1 - fraction[2]);
      value += sample(r, g, b, channel) * weight;
    }
    result[channel] = value;
  }
  return result;
}

function rgbToHsl(red: number, green: number, blue: number): [number, number, number] {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const lightness = (max + min) / 2;
  if (delta === 0) return [0, 0, lightness];
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const hue = max === red
    ? ((green - blue) / delta) % 6
    : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return [(hue * 60 + 360) % 360, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = hue / 60;
  const secondary = chroma * (1 - Math.abs(segment % 2 - 1));
  const [red, green, blue] = segment < 1 ? [chroma, secondary, 0]
    : segment < 2 ? [secondary, chroma, 0]
      : segment < 3 ? [0, chroma, secondary]
        : segment < 4 ? [0, secondary, chroma]
          : segment < 5 ? [secondary, 0, chroma] : [chroma, 0, secondary];
  const match = lightness - chroma / 2;
  return [red + match, green + match, blue + match];
}

function applyWheel(rgb: [number, number, number], wheel: VideoColorGrade["shadows"], weight: number) {
  return rgb.map((value, index) => value + wheel[["red", "green", "blue"][index] as keyof typeof wheel] * weight / 200) as [number, number, number];
}

export function getColorGradeFilter(grade: VideoColorGrade): string {
  const brightness = grade.brightness / 100 * 2 ** grade.exposure;
  return [
    `brightness(${clamp(brightness, 0, 8)})`,
    `contrast(${clamp(grade.contrast / 100, 0.1, 3)})`,
    `saturate(${clamp(grade.saturation / 100, 0, 3)})`,
  ].join(" ");
}

export function hasAdvancedColorGrade(grade: VideoColorGrade): boolean {
  const wheelAdjusted = [...Object.values(grade.shadows), ...Object.values(grade.midtones), ...Object.values(grade.highlights)].some((value) => value !== 0);
  return Boolean(grade.temperature || grade.tint || wheelAdjusted || grade.redCurve || grade.greenCurve
    || grade.blueCurve || grade.hueCurve || grade.saturationCurve
    || (grade.qualifierEnabled && grade.qualifierSaturation) || grade.lutCube);
}

export function applyVideoColorGrade(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  grade: VideoColorGrade,
) {
  if (!hasAdvancedColorGrade(grade)) return;
  const lut = getCubeLut(grade.lutCube);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const redGamma = 2 ** (-grade.redCurve / 100);
  const greenGamma = 2 ** (-grade.greenCurve / 100);
  const blueGamma = 2 ** (-grade.blueCurve / 100);
  const temperature = grade.temperature * 0.42;
  const tint = grade.tint * 0.28;
  const hueShift = grade.hueCurve;
  const saturationShift = grade.saturationCurve / 100;
  const qualifierHue = ((grade.qualifierHue % 360) + 360) % 360;
  const qualifierHalfWidth = clamp(grade.qualifierWidth, 1, 180) / 2;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    let red = pixels[offset] / 255;
    let green = pixels[offset + 1] / 255;
    let blue = pixels[offset + 2] / 255;
    red = clamp(red + temperature / 255, 0, 1);
    green = clamp(green - tint / 255, 0, 1);
    blue = clamp(blue - temperature / 255, 0, 1);
    const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
    const shadowsWeight = clamp(1 - luminance * 2, 0, 1);
    const highlightsWeight = clamp((luminance - 0.5) * 2, 0, 1);
    const midtonesWeight = 1 - shadowsWeight - highlightsWeight;
    [red, green, blue] = applyWheel([red, green, blue], grade.shadows, shadowsWeight);
    [red, green, blue] = applyWheel([red, green, blue], grade.midtones, midtonesWeight);
    [red, green, blue] = applyWheel([red, green, blue], grade.highlights, highlightsWeight);
    red = clamp(red, 0, 1) ** redGamma;
    green = clamp(green, 0, 1) ** greenGamma;
    blue = clamp(blue, 0, 1) ** blueGamma;
    let [hue, pixelSaturation, lightness] = rgbToHsl(red, green, blue);
    hue = (hue + hueShift + 360) % 360;
    pixelSaturation = clamp(pixelSaturation * (1 + saturationShift), 0, 1);
    if (grade.qualifierEnabled) {
      const difference = Math.abs(((hue - qualifierHue + 540) % 360) - 180);
      const weight = clamp(1 - difference / qualifierHalfWidth, 0, 1);
      pixelSaturation = clamp(pixelSaturation * (1 + grade.qualifierSaturation / 100 * weight), 0, 1);
    }
    [red, green, blue] = hslToRgb(hue, pixelSaturation, lightness);
    if (lut) [red, green, blue] = sampleCube(lut, red, green, blue);
    pixels[offset] = clamp(Math.round(red * 255), 0, 255);
    pixels[offset + 1] = clamp(Math.round(green * 255), 0, 255);
    pixels[offset + 2] = clamp(Math.round(blue * 255), 0, 255);
  }
  context.putImageData(image, 0, 0);
}
