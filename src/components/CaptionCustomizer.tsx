import { Palette, Sparkles, Type } from "lucide-react";
import {
  CAPTION_FONT_OPTIONS,
} from "../lib/captionText";
import type {
  Caption,
  CaptionAccentPlacement,
  CaptionActiveHighlight,
  CaptionBackgroundMode,
  CaptionCustomization,
  CaptionEmphasisStyle,
  CaptionEmphasisMode,
  CaptionRevealAnimation,
} from "../types";

type Props = {
  captions: Caption[];
  selectedCaptionId: number | null;
  activeCaptionId: number | null;
  value: CaptionCustomization;
  onChange: (value: CaptionCustomization) => void;
};

const placementOptions: { id: CaptionAccentPlacement; label: string }[] = [
  { id: "start", label: "Start words" },
  { id: "middle", label: "Middle words" },
  { id: "end", label: "End words" },
  { id: "alternating", label: "Alternating" },
  { id: "manual", label: "Manual selection" },
];

const animationOptions: { id: CaptionRevealAnimation; label: string }[] = [
  { id: "none", label: "None" },
  { id: "pop", label: "Pop" },
  { id: "fade", label: "Fade" },
  { id: "slide-up", label: "Slide up" },
  { id: "scale-bounce", label: "Scale bounce" },
  { id: "typewriter", label: "Typewriter" },
];

const highlightOptions: { id: CaptionActiveHighlight; label: string }[] = [
  { id: "fill", label: "Color fill" },
  { id: "pill", label: "Highlight pill" },
  { id: "underline", label: "Underline" },
  { id: "off", label: "Off" },
];

export function CaptionCustomizer({ captions, selectedCaptionId, activeCaptionId, value, onChange }: Props) {
  const activeCaption = captions.find((caption) => caption.id === (selectedCaptionId ?? activeCaptionId));
  const words = activeCaption?.text.trim().split(/\s+/).filter(Boolean) ?? [];
  const selectedWords = new Set(activeCaption ? value.manualWordSelections[activeCaption.id] ?? [] : []);

  function update<K extends keyof CaptionCustomization>(key: K, nextValue: CaptionCustomization[K]) {
    onChange({ ...value, [key]: nextValue });
  }

  function toggleManualWord(index: number) {
    if (!activeCaption) return;
    const next = new Set(value.manualWordSelections[activeCaption.id] ?? []);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    onChange({
      ...value,
      manualWordSelections: { ...value.manualWordSelections, [activeCaption.id]: [...next].sort((a, b) => a - b) },
    });
  }

  return (
    <section className="caption-customizer" aria-label="Text styling and word animation">
      <div className="caption-customizer-heading">
        <span className="section-icon coral"><Palette size={14} /></span>
        <div><h4>Text styling & word animation</h4><p>Style each phrase and its active word.</p></div>
      </div>

      <div className="caption-customizer-grid">
        <label className="caption-customizer-field caption-customizer-wide">
          <span><Type size={12} /> Font<small>Choose the typeface used for captions.</small></span>
          <select value={value.font} onChange={(event) => update("font", event.target.value as CaptionCustomization["font"])}>
            {CAPTION_FONT_OPTIONS.map((font) => <option value={font.id} key={font.id}>{font.label}</option>)}
          </select>
        </label>
        <label className="caption-customizer-field caption-customizer-wide">
          <span>Text size <b>{value.fontSize}%</b><small>Scale captions against the video frame.</small></span>
          <input type="range" min="60" max="160" step="5" value={value.fontSize} onChange={(event) => update("fontSize", Number(event.target.value))} />
        </label>
        <label className="caption-customizer-field">
          <span>Primary</span>
          <input type="color" value={value.primaryColor} onChange={(event) => update("primaryColor", event.target.value)} />
        </label>
        <label className="caption-customizer-field">
          <span>Accent</span>
          <input type="color" value={value.secondaryColor} onChange={(event) => update("secondaryColor", event.target.value)} />
        </label>
        <label className="caption-customizer-field caption-customizer-wide">
          <span>Accent position</span>
          <select value={value.accentPlacement} onChange={(event) => update("accentPlacement", event.target.value as CaptionAccentPlacement)}>
            {placementOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select>
        </label>
        {["start", "middle", "end"].includes(value.accentPlacement) && (
          <label className="caption-customizer-field caption-customizer-wide">
            <span>Accent word count <b>{value.accentWordCount}</b></span>
            <input type="range" min="1" max="5" step="1" value={value.accentWordCount} onChange={(event) => update("accentWordCount", Number(event.target.value))} />
          </label>
        )}
        {value.accentPlacement === "manual" && (
          <div className="caption-customizer-field caption-customizer-wide">
            <span>Choose accent words {activeCaption ? `· caption ${activeCaption.id}` : ""}</span>
            {words.length > 0
              ? <div className="caption-manual-word-list">
                {words.map((word, index) => (
                  <button
                    type="button"
                    key={`${index}-${word}`}
                    className={selectedWords.has(index) ? "selected" : ""}
                    aria-pressed={selectedWords.has(index)}
                    onClick={() => toggleManualWord(index)}
                  >{word}</button>
                ))}
              </div>
              : <small>Select a caption on the timeline to choose its accent words.</small>}
            <small>Word positions are reused when the caption is translated.</small>
          </div>
        )}
        <label className="caption-customizer-field">
          <span>Stroke <b>{value.strokeWidth}px</b></span>
          <input type="range" min="0" max="5" step="0.5" value={value.strokeWidth} onChange={(event) => update("strokeWidth", Number(event.target.value))} />
        </label>
        <label className="caption-customizer-field">
          <span>Stroke color</span>
          <input type="color" value={value.strokeColor} onChange={(event) => update("strokeColor", event.target.value)} />
        </label>
        <label className="caption-customizer-field caption-customizer-wide">
          <span>Background box</span>
          <select value={value.backgroundMode} onChange={(event) => update("backgroundMode", event.target.value as CaptionBackgroundMode)}>
            <option value="preset">Use caption preset</option>
            <option value="custom">Custom color</option>
            <option value="none">No box</option>
          </select>
        </label>
        {value.backgroundMode === "custom" && (
          <>
            <label className="caption-customizer-field">
              <span>Box color</span>
              <input type="color" value={value.backgroundColor} onChange={(event) => update("backgroundColor", event.target.value)} />
            </label>
            <label className="caption-customizer-field">
              <span>Opacity <b>{value.backgroundOpacity}%</b></span>
              <input type="range" min="10" max="100" step="5" value={value.backgroundOpacity} onChange={(event) => update("backgroundOpacity", Number(event.target.value))} />
            </label>
          </>
        )}
        <label className="caption-customizer-field caption-customizer-wide">
          <span>Active word highlight<small>Choose how the currently spoken word stands out.</small></span>
          <select value={value.activeHighlight} onChange={(event) => update("activeHighlight", event.target.value as CaptionActiveHighlight)}>
            {highlightOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label className="caption-customizer-field caption-customizer-wide">
          <span><Sparkles size={12} /> Word emphasis<small>Highlight key words automatically or choose them yourself.</small></span>
          <select value={value.emphasisMode} onChange={(event) => update("emphasisMode", event.target.value as CaptionEmphasisMode)}>
            <option value="off">Off</option>
            <option value="automatic">Automatic keywords</option>
            <option value="manual">My keywords</option>
          </select>
        </label>
        {value.emphasisMode !== "off" && (
          <label className="caption-customizer-field caption-customizer-wide">
            <span>Emphasis effect</span>
            <select value={value.emphasisStyle} onChange={(event) => update("emphasisStyle", event.target.value as CaptionEmphasisStyle)}>
              <option value="scale">Scale pop</option>
              <option value="bold">Bold weight</option>
              <option value="uppercase">Uppercase</option>
              <option value="glow">Glow</option>
            </select>
          </label>
        )}
        {value.emphasisMode === "manual" && (
          <label className="caption-customizer-field caption-customizer-wide">
            <span>Emphasis words</span>
            <input
              type="text"
              value={value.emphasisWords.join(", ")}
              placeholder="wow, important, amazing"
              onChange={(event) => update("emphasisWords", event.target.value.split(",").map((word) => word.trim()).filter(Boolean))}
            />
          </label>
        )}
        <label className="caption-customizer-field caption-customizer-wide">
          <span>Word reveal animation<small>Choose how caption words appear during playback.</small></span>
          <select value={value.revealAnimation} onChange={(event) => update("revealAnimation", event.target.value as CaptionRevealAnimation)}>
            {animationOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label className="caption-customizer-toggle caption-customizer-wide toggle-row">
          <span className="toggle-copy"><strong>Text shadow</strong><small>Improve readability over busy footage.</small></span>
          <input type="checkbox" checked={value.shadow} onChange={(event) => update("shadow", event.target.checked)} />
          <span className="toggle-track" aria-hidden="true"><span /></span>
        </label>
      </div>
    </section>
  );
}
