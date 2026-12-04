const FILLERS = /(^|\s)(?:u+m+|u+h+|u+h+m+|e+r+m+)(?:[,.…]+)?(?=\s|$)/gi;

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

export const SCRIPT_FONT = '"Great Vibes", cursive';

/** Loads the script font once, for both the on-screen overlay and the recording canvas. */
export function loadScriptFont(): void {
  if (typeof document === "undefined" || document.getElementById("caption-script-font")) return;
  const link = document.createElement("link");
  link.id = "caption-script-font";
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap";
  link.onload = () => void document.fonts.load(`48px ${SCRIPT_FONT}`);
  document.head.appendChild(link);
}

/** Draws one tilted white script word, centred on (x, y). */
export function drawScriptWord(context: CanvasRenderingContext2D, word: string, x: number, y: number, size: number, maxWidth: number): void {
  context.save();
  context.translate(x, y);
  context.rotate((-8 * Math.PI) / 180);
  context.font = `${size}px ${SCRIPT_FONT}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#fff";
  context.shadowColor = "rgba(0, 0, 0, .6)";
  context.shadowBlur = size * 0.12;
  context.shadowOffsetY = size * 0.03;
  context.fillText(word, 0, 0, maxWidth);
  context.restore();
}