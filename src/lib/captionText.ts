import type {
  CaptionCustomization,
  CaptionFont,
  CaptionStyle,
} from "../types";

const FILLERS = /(^|\s)(?:u+m+|u+h+|u+h+m+|e+r+m+)(?:[,.…]+)?(?=\s|$)/gi;

export const DEFAULT_CAPTION_CUSTOMIZATION: CaptionCustomization = {
  font: "dm-sans",
  fontSize: 100,
  primaryColor: "#ffffff",
  secondaryColor: "#ffd166",
  accentPlacement: "alternating",
  accentWordCount: 1,
  manualWordSelections: {},
  strokeWidth: 0,
  strokeColor: "#111111",
  shadow: true,
  backgroundMode: "preset",
  backgroundColor: "#121216",
  backgroundOpacity: 78,
  activeHighlight: "fill",
  emphasisMode: "automatic",
  emphasisStyle: "scale",
  emphasisWords: ["important", "amazing", "best", "never", "always", "love", "wow", "stop", "now", "new", "free"],
  revealAnimation: "none",
};

export function createDefaultCaptionCustomization(): CaptionCustomization {
  return {
    ...DEFAULT_CAPTION_CUSTOMIZATION,
    manualWordSelections: {},
    emphasisWords: [...DEFAULT_CAPTION_CUSTOMIZATION.emphasisWords],
  };
}

export const CAPTION_FONT_GROUPS = ["Standard", "Bold", "Elegant", "Script & handwriting", "Fun & themed"] as const;
export type CaptionFontGroup = typeof CAPTION_FONT_GROUPS[number];

export const CAPTION_FONT_OPTIONS: {
  id: CaptionFont;
  label: string;
  group: CaptionFontGroup;
  family: string;
  weight: number;
  /** Heavier weight for titles. Leave out for fonts that only come in one weight, or the browser smears them. */
  titleWeight?: number;
}[] = [
  { id: "dm-sans", label: "DM Sans · Clean", group: "Standard", family: '"DM Sans", "Noto Sans", Arial, sans-serif', weight: 700, titleWeight: 900 },
  { id: "manrope", label: "Manrope · Modern", group: "Standard", family: '"Manrope", "DM Sans", sans-serif', weight: 800, titleWeight: 900 },
  { id: "noto-sans", label: "Noto Sans · Subtitle", group: "Standard", family: '"Noto Sans", "Noto Sans Arabic", "Noto Sans Bengali", "Noto Sans Devanagari", "Noto Sans Hebrew", "Noto Sans Tamil", "Noto Sans Telugu", "Noto Sans Thai", sans-serif', weight: 700, titleWeight: 900 },
  { id: "arial", label: "Arial · Classic", group: "Standard", family: 'Arial, "Segoe UI", sans-serif', weight: 700, titleWeight: 900 },
  { id: "impact", label: "Impact · Display", group: "Standard", family: 'Impact, "Arial Black", sans-serif', weight: 400 },
  { id: "anton", label: "Anton", group: "Bold", family: '"Anton", "Noto Sans", sans-serif', weight: 400 },
  { id: "bebas-neue", label: "Bebas Neue", group: "Bold", family: '"Bebas Neue", "Noto Sans", sans-serif', weight: 400 },
  { id: "oswald", label: "Oswald", group: "Bold", family: '"Oswald", "Noto Sans", sans-serif', weight: 700 },
  { id: "montserrat", label: "Montserrat", group: "Bold", family: '"Montserrat", "Noto Sans", sans-serif', weight: 800 },
  { id: "poppins", label: "Poppins", group: "Bold", family: '"Poppins", "Noto Sans", sans-serif', weight: 800 },
  { id: "archivo-black", label: "Archivo Black", group: "Bold", family: '"Archivo Black", "Noto Sans", sans-serif', weight: 400 },
  { id: "league-spartan", label: "League Spartan", group: "Bold", family: '"League Spartan", "Noto Sans", sans-serif', weight: 800 },
  { id: "playfair-display", label: "Playfair Display", group: "Elegant", family: '"Playfair Display", "Noto Sans", serif', weight: 800 },
  { id: "cinzel", label: "Cinzel", group: "Elegant", family: '"Cinzel", "Noto Sans", serif', weight: 700 },
  { id: "cormorant-garamond", label: "Cormorant Garamond", group: "Elegant", family: '"Cormorant Garamond", "Noto Sans", serif', weight: 700 },
  { id: "dm-serif-display", label: "DM Serif Display", group: "Elegant", family: '"DM Serif Display", "Noto Sans", serif', weight: 400 },
  { id: "abril-fatface", label: "Abril Fatface", group: "Elegant", family: '"Abril Fatface", "Noto Sans", serif', weight: 400 },
  { id: "great-vibes", label: "Great Vibes", group: "Script & handwriting", family: '"Great Vibes", "Noto Sans", cursive', weight: 400 },
  { id: "dancing-script", label: "Dancing Script", group: "Script & handwriting", family: '"Dancing Script", "Noto Sans", cursive', weight: 700 },
  { id: "pacifico", label: "Pacifico", group: "Script & handwriting", family: '"Pacifico", "Noto Sans", cursive', weight: 400 },
  { id: "lobster", label: "Lobster", group: "Script & handwriting", family: '"Lobster", "Noto Sans", cursive', weight: 400 },
  { id: "satisfy", label: "Satisfy", group: "Script & handwriting", family: '"Satisfy", "Noto Sans", cursive', weight: 400 },
  { id: "caveat", label: "Caveat", group: "Script & handwriting", family: '"Caveat", "Noto Sans", cursive', weight: 700 },
  { id: "permanent-marker", label: "Permanent Marker", group: "Script & handwriting", family: '"Permanent Marker", "Noto Sans", cursive', weight: 400 },
  { id: "bangers", label: "Bangers", group: "Fun & themed", family: '"Bangers", "Noto Sans", sans-serif', weight: 400 },
  { id: "fredoka", label: "Fredoka", group: "Fun & themed", family: '"Fredoka", "Noto Sans", sans-serif', weight: 600 },
  { id: "righteous", label: "Righteous", group: "Fun & themed", family: '"Righteous", "Noto Sans", sans-serif', weight: 400 },
  { id: "orbitron", label: "Orbitron", group: "Fun & themed", family: '"Orbitron", "Noto Sans", sans-serif', weight: 800 },
  { id: "special-elite", label: "Special Elite", group: "Fun & themed", family: '"Special Elite", "Noto Sans", sans-serif', weight: 400 },
];

export function getCaptionFont(font: CaptionFont) {
  return CAPTION_FONT_OPTIONS.find((option) => option.id === font) ?? CAPTION_FONT_OPTIONS[0];
}

export function getCaptionWordTiming(text: string, time: number, start: number, end: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { index: -1, progress: 0 };
  if (!Number.isFinite(time) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { index: words.length - 1, progress: 1 };
  }
  const weights = words.map((word) => {
    const punctuationPause = /[.!?]$/.test(word) ? 4 : /[,;:]$/.test(word) ? 2 : 0;
    return Math.max(2, word.replace(/[.,!?;:]/g, "").length) + punctuationPause;
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const progress = Math.max(0, Math.min(1, (time - start) / Math.max(0.3, end - start)));
  const target = progress * total;
  let spoken = 0;
  for (let index = 0; index < weights.length; index += 1) {
    const weight = weights[index];
    if (target <= spoken + weight || index === weights.length - 1) {
      return {
        index,
        progress: Math.max(0, Math.min(1, (target - spoken) / weight)),
      };
    }
    spoken += weight;
  }
  return { index: words.length - 1, progress: 1 };
}

export function getCaptionAccentIndexes(
  count: number,
  placement: CaptionCustomization["accentPlacement"],
  accentWordCount: number,
  manual: number[],
) {
  const selected = new Set<number>();
  const amount = Math.max(1, Math.min(5, Math.round(accentWordCount)));
  if (placement === "start") {
    for (let index = 0; index < Math.min(amount, count); index += 1) selected.add(index);
  } else if (placement === "end") {
    for (let index = Math.max(0, count - amount); index < count; index += 1) selected.add(index);
  } else if (placement === "middle") {
    const start = Math.max(0, Math.floor((count - amount) / 2));
    for (let index = start; index < Math.min(count, start + amount); index += 1) selected.add(index);
  } else if (placement === "alternating") {
    for (let index = 0; index < count; index += 2) selected.add(index);
  } else {
    manual.forEach((index) => {
      if (Number.isInteger(index) && index >= 0 && index < count) selected.add(index);
    });
  }
  return selected;
}

const AUTOMATIC_EMPHASIS = new Set(DEFAULT_CAPTION_CUSTOMIZATION.emphasisWords);

export function isCaptionWordEmphasized(
  word: string,
  customization: CaptionCustomization,
) {
  if (customization.emphasisMode === "off") return false;
  const normalized = word.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (!normalized) return false;
  if (customization.emphasisMode === "automatic") {
    return AUTOMATIC_EMPHASIS.has(normalized) || /[!?]$/.test(word);
  }
  const terms = new Set(customization.emphasisWords.map((item) => item.trim().toLocaleLowerCase()).filter(Boolean));
  return terms.has(normalized);
}

export function getCaptionBackgroundColor(hex: string, opacity: number) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return `rgba(18, 18, 22, ${Math.max(0, Math.min(1, opacity / 100))})`;
  const value = Number.parseInt(match[1], 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${Math.max(0, Math.min(1, opacity / 100))})`;
}

type DrawStyledCaptionOptions = {
  captionId?: number;
  activeWordIndex: number;
  activeWordProgress: number;
  captionStyle: CaptionStyle;
  /** Returns the box dimensions without drawing anything. */
  measureOnly?: boolean;
};

/** Draws a timed, word-styled caption and returns its rendered box dimensions. */
export function drawStyledCaption(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  customization: CaptionCustomization,
  options: DrawStyledCaptionOptions,
) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || maxWidth <= 0 || fontSize <= 0) return { width: 0, height: 0 };
  const font = getCaptionFont(customization.font);
  const manual = options.captionId === undefined
    ? []
    : customization.manualWordSelections[options.captionId] ?? [];
  const accented = getCaptionAccentIndexes(words.length, customization.accentPlacement, customization.accentWordCount, manual);
  const spacing = fontSize * 0.28;
  const contentWidth = Math.max(1, maxWidth - fontSize * 0.6);
  const lines: { indexes: number[]; width: number }[] = [];
  context.save();
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.font = `${font.weight} ${fontSize}px ${font.family}`;

  words.forEach((word, index) => {
    const emphatic = isCaptionWordEmphasized(word, customization);
    const visibleWord = emphatic && customization.emphasisStyle === "uppercase" ? word.toLocaleUpperCase() : word;
    const visibleFontSize = emphatic && customization.emphasisStyle === "scale" ? fontSize * 1.14 : fontSize;
    const visibleWeight = emphatic && customization.emphasisStyle === "bold" ? 900 : font.weight;
    context.font = `${visibleWeight} ${visibleFontSize}px ${font.family}`;
    const measured = context.measureText(visibleWord).width;
    let line = lines[lines.length - 1];
    if (!line || (line.width + spacing + measured > contentWidth && line.indexes.length > 0)) {
      line = { indexes: [], width: 0 };
      lines.push(line);
    }
    if (line.indexes.length) line.width += spacing;
    line.indexes.push(index);
    line.width += Math.min(measured, contentWidth);
  });

  const lineHeight = fontSize * 1.24;
  const paddingX = fontSize * 0.3;
  const paddingY = fontSize * 0.2;
  const boxWidth = Math.min(maxWidth, Math.max(...lines.map((line) => line.width)) + paddingX * 2);
  const boxHeight = lines.length * lineHeight + paddingY * 2;
  if (options.measureOnly) {
    context.restore();
    return { width: boxWidth, height: boxHeight };
  }
  const boxX = x - boxWidth / 2;
  const boxY = y - boxHeight / 2;
  if (customization.backgroundMode === "custom"
    || (customization.backgroundMode === "preset" && options.captionStyle !== "minimal")) {
    context.fillStyle = customization.backgroundMode === "custom"
      ? getCaptionBackgroundColor(customization.backgroundColor, customization.backgroundOpacity)
      : options.captionStyle === "highlight" ? "#b8a4ff" : "rgba(12, 12, 14, .78)";
    context.beginPath();
    context.roundRect(boxX, boxY, boxWidth, boxHeight, fontSize * 0.2);
    context.fill();
  }

  const activeIndex = Math.max(0, Math.min(options.activeWordIndex, words.length - 1));
  lines.forEach((line, lineIndex) => {
    const lineY = y + (lineIndex - (lines.length - 1) / 2) * lineHeight;
    let cursor = x - line.width / 2;
    line.indexes.forEach((index) => {
      if (index > activeIndex) return;
      const originalWord = words[index];
      const emphasized = isCaptionWordEmphasized(originalWord, customization);
      const displayWord = emphasized && customization.emphasisStyle === "uppercase"
        ? originalWord.toLocaleUpperCase()
        : originalWord;
      const fontSizeForWord = emphasized && customization.emphasisStyle === "scale" ? fontSize * 1.14 : fontSize;
      const fontWeight = emphasized && customization.emphasisStyle === "bold" ? 900 : font.weight;
      context.font = `${fontWeight} ${fontSizeForWord}px ${font.family}`;
      const wordWidth = Math.min(context.measureText(displayWord).width, contentWidth);
      const isActive = index === activeIndex;
      let word = displayWord;
      let alpha = 1;
      let scale = 1;
      let offsetY = 0;
      const progress = Math.max(0, Math.min(1, options.activeWordProgress));
      if (isActive) {
        if (customization.revealAnimation === "fade") alpha = progress;
        if (customization.revealAnimation === "pop") scale = 0.82 + progress * 0.18;
        if (customization.revealAnimation === "slide-up") {
          alpha = progress;
          offsetY = (1 - progress) * fontSize * 0.35;
        }
        if (customization.revealAnimation === "scale-bounce") {
          scale = 0.72 + progress * 0.28 + Math.sin(Math.PI * progress) * (1 - progress) * 0.25;
        }
        if (customization.revealAnimation === "typewriter") {
          const characters = Array.from(displayWord);
          word = characters.slice(0, Math.ceil(characters.length * progress)).join("");
        }
      }
      if (isActive && customization.activeHighlight === "pill") {
        context.fillStyle = customization.secondaryColor;
        context.beginPath();
        context.roundRect(cursor - fontSize * 0.1, lineY - lineHeight * 0.38, wordWidth + fontSize * 0.2, lineHeight * 0.76, fontSize * 0.16);
        context.fill();
      }
      context.save();
      context.globalAlpha *= alpha;
      context.translate(cursor + wordWidth / 2, lineY + offsetY);
      context.scale(scale, scale);
      context.textAlign = "center";
      context.font = `${fontWeight} ${fontSizeForWord}px ${font.family}`;
      const useAccent = accented.has(index) || (isActive && customization.activeHighlight === "fill");
      context.fillStyle = isActive && customization.activeHighlight === "pill"
        ? customization.primaryColor
        : useAccent ? customization.secondaryColor : customization.primaryColor;
      context.lineWidth = Math.max(0, customization.strokeWidth);
      context.lineJoin = "round";
      context.strokeStyle = customization.strokeColor;
      if (context.lineWidth > 0) context.strokeText(word, 0, 0, contentWidth);
      context.shadowColor = emphasized && customization.emphasisStyle === "glow"
        ? customization.secondaryColor
        : customization.shadow ? "rgba(0, 0, 0, .7)" : "transparent";
      context.shadowBlur = emphasized && customization.emphasisStyle === "glow"
        ? fontSize * 0.32
        : customization.shadow ? fontSize * 0.09 : 0;
      context.shadowOffsetY = customization.shadow ? fontSize * 0.035 : 0;
      context.fillText(word, 0, 0, contentWidth);
      context.restore();
      if (isActive && customization.activeHighlight === "underline") {
        context.strokeStyle = customization.secondaryColor;
        context.lineWidth = Math.max(2, fontSize * 0.045);
        context.beginPath();
        context.moveTo(cursor, lineY + lineHeight * 0.34);
        context.lineTo(cursor + wordWidth, lineY + lineHeight * 0.34);
        context.stroke();
      }
      cursor += wordWidth + spacing;
    });
  });
  context.restore();
  return { width: boxWidth, height: boxHeight };
}

/** Draws caption blocks stacked top to bottom, centred on `y` but kept inside the canvas. */
export function drawStyledCaptionStack(
  context: CanvasRenderingContext2D,
  blocks: { text: string; options: DrawStyledCaptionOptions }[],
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  customization: CaptionCustomization,
) {
  const gap = fontSize * 0.2;
  const heights = blocks.map(({ text, options }) => (
    drawStyledCaption(context, text, x, y, maxWidth, fontSize, customization, { ...options, measureOnly: true }).height
  ));
  const total = heights.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, blocks.length - 1);
  const margin = fontSize * 0.4;
  let top = Math.max(margin, Math.min(context.canvas.height - margin - total, y - total / 2));
  blocks.forEach(({ text, options }, index) => {
    drawStyledCaption(context, text, x, top + heights[index] / 2, maxWidth, fontSize, customization, options);
    top += heights[index] + gap;
  });
}

/** Light "clean transcription": drops English hesitation sounds only. */
export function cleanTranscript(text: string, language: string): string {
  const trimmed = text.trim();
  // "um" and similar are real words in some languages, so only clean English.
  if (!language.toLowerCase().startsWith("en")) return trimmed;
  const cleaned = trimmed.replace(FILLERS, "$1").replace(/\s{2,}/g, " ").trim();
  return /^[A-Z]/.test(trimmed) ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : cleaned;
}

/** Up to two short lines: rolling while live, steady two-line pages during playback. */
export function captionLines(words: string[], activeIndex: number, live: boolean, maxChars = 28): string[] {
  const lines: { text: string; last: number }[] = [];
  words.forEach((word, index) => {
    const line = lines[lines.length - 1];
    if (line && line.text.length + word.length + 1 <= maxChars) {
      line.text += ` ${word}`;
      line.last = index;
    } else lines.push({ text: word, last: index });
  });
  const found = lines.findIndex((line) => activeIndex <= line.last);
  const current = found === -1 ? lines.length - 1 : found;
  const start = live ? Math.max(0, current - 1) : current - (current % 2);
  return lines.slice(start, start + 2).map((line) => line.text);
}
