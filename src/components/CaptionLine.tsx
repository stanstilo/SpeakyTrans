import { useLayoutEffect, useRef } from "react";
import { getCaptionAccentIndexes, getCaptionFont, isCaptionWordEmphasized } from "../lib/captionText";
import type { CaptionCustomization } from "../types";

type Props = {
  words: string[];
  visibleWordIndex: number;
  captionId: number | null;
  customization: CaptionCustomization;
  fontSize: number;
  /** Words are arriving from live speech, so the newest one stays in view. */
  live: boolean;
  /** Words are revealed in time with playback. */
  timed: boolean;
  viewportStyle: React.CSSProperties;
  /** Changes whenever the space around the line does, so the active word is scrolled back into view. */
  layoutKey: string;
};

/** One scrolling row of word-styled caption text in the video preview. */
export function CaptionLine({ words, visibleWordIndex, captionId, customization, fontSize, live, timed, viewportStyle, layoutKey }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const font = getCaptionFont(customization.font);
  const text = words.join(" ");
  const accentWordIndexes = getCaptionAccentIndexes(
    words.length,
    customization.accentPlacement,
    customization.accentWordCount,
    captionId === null ? [] : customization.manualWordSelections[captionId] ?? [],
  );

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const activeWordEl = wordRefs.current[visibleWordIndex];

    if ((!timed && !live) || !activeWordEl) {
      viewport.scrollLeft = 0;
      return;
    }

    const wordLeft = activeWordEl.offsetLeft;
    const wordRight = wordLeft + activeWordEl.offsetWidth;

    if (live) {
      // Newest word sits at the right edge, so preceding words stay readable.
      viewport.scrollLeft = Math.max(0, wordRight - viewport.clientWidth + 16);
      return;
    }

    // Timed playback keeps the paging behaviour.
    if (wordLeft < viewport.scrollLeft + 12 || wordRight > viewport.scrollLeft + viewport.clientWidth - 16) {
      viewport.scrollLeft = Math.max(0, wordLeft - 12);
    }
  }, [captionId, customization, fontSize, layoutKey, live, text, timed, visibleWordIndex]);

  return (
    <div ref={viewportRef} className="caption-scroll-viewport" style={viewportStyle}>
      <span className="caption-text-row">
        {words.map((word, index) => {
          const emphasized = isCaptionWordEmphasized(word, customization);
          const active = index === visibleWordIndex;
          const pill = active && customization.activeHighlight === "pill";
          const fill = active && customization.activeHighlight === "fill";
          const underline = active && customization.activeHighlight === "underline";
          const accented = accentWordIndexes.has(index) || fill;
          const revealClass = active && customization.revealAnimation !== "none"
            ? ` caption-reveal-${customization.revealAnimation}`
            : "";
          return (
            <span
              ref={(element) => { wordRefs.current[index] = element; }}
              className={`caption-word${active ? " caption-word-active" : ""}${revealClass}`}
              key={`${index}-${word}`}
              style={{
                visibility: index <= visibleWordIndex ? "visible" : "hidden",
                color: pill ? customization.primaryColor : accented ? customization.secondaryColor : customization.primaryColor,
                backgroundColor: pill ? customization.secondaryColor : "transparent",
                borderBottom: underline ? `0.12em solid ${customization.secondaryColor}` : "none",
                borderRadius: pill ? "0.22em" : undefined,
                padding: pill ? "0.02em 0.16em" : undefined,
                fontFamily: font.family,
                fontSize: `${fontSize * (emphasized && customization.emphasisStyle === "scale" ? 1.14 : 1)}px`,
                fontWeight: emphasized && customization.emphasisStyle === "bold" ? 900 : font.weight,
                textTransform: emphasized && customization.emphasisStyle === "uppercase" ? "uppercase" : undefined,
                textShadow: emphasized && customization.emphasisStyle === "glow"
                  ? `0 0 0.45em ${customization.secondaryColor}`
                  : customization.shadow ? "0 2px 6px rgba(0,0,0,.7)" : "none",
                WebkitTextStroke: customization.strokeWidth > 0
                  ? `${customization.strokeWidth}px ${customization.strokeColor}`
                  : undefined,
                transition: "color .16s ease, background-color .16s ease",
                ...(active && customization.revealAnimation === "typewriter"
                  ? { animationTimingFunction: `steps(${Math.max(1, Array.from(word).length)}, end)` }
                  : {}),
              }}
            >
              {word}
            </span>
          );
        })}
      </span>
    </div>
  );
}
