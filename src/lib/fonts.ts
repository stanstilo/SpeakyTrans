import type { CaptionFont } from "../types";
import { getCaptionFont } from "./captionText";

/**
 * Loads the files a font needs to draw `text`. Canvas drawing does not wait for fonts, so call this first.
 * Never fails: without a connection the text falls back to a standard font.
 */
export async function loadFont(id: CaptionFont, text = "") {
  if (typeof document === "undefined" || !document.fonts) return;
  const font = getCaptionFont(id);
  const weights = new Set([font.weight, font.titleWeight ?? font.weight]);
  await Promise.all([...weights].map((weight) => (
    document.fonts.load(`${weight} 40px ${font.family}`, text || undefined).catch(() => undefined)
  )));
}

/** Loads several fonts, giving up after `timeout` milliseconds so a poor connection cannot block an export. */
export async function loadFonts(items: Array<{ font: CaptionFont; text?: string }>, timeout = 6000) {
  await Promise.race([
    Promise.all(items.map(({ font, text }) => loadFont(font, text))),
    new Promise((resolve) => window.setTimeout(resolve, timeout)),
  ]);
}
