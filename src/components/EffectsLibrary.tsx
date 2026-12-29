import { useState } from "react";
import { Check } from "lucide-react";
import type { VideoEffectId } from "../types";
import { VIDEO_EFFECTS, type VideoEffectCategory } from "../lib/videoEffects";

type Props = {
  categories: readonly VideoEffectCategory[];
  value: VideoEffectId[];
  unavailableReason: string | null;
  onChange: (value: VideoEffectId[]) => void;
};

/** Effect cards under a heading for each category. */
export function EffectsLibrary({ categories, value, unavailableReason, onChange }: Props) {
  const [chosen, setChosen] = useState<VideoEffectCategory | "All">("All");
  const shown = VIDEO_EFFECTS.filter((effect) => categories.includes(effect.category));
  const selectedCount = shown.filter((effect) => value.includes(effect.id)).length;

  return (
    <div className="effects-library">
      {categories.length > 1 && (
        <nav className="effects-category-tabs" aria-label="Effect categories">
          {(["All", ...categories] as const).map((category) => (
            <button type="button" key={category} className={chosen === category ? "active" : ""} aria-pressed={chosen === category} onClick={() => setChosen(category)}>{category}</button>
          ))}
        </nav>
      )}
      {unavailableReason && <p className="caption-list-hint">{unavailableReason} to apply effects.</p>}
      {categories.filter((category) => chosen === "All" || chosen === category).map((category) => (
        <section key={category} aria-label={category}>
          {categories.length > 1 && <h4>{category}</h4>}
          <div className="effects-library-grid">
            {shown.filter((effect) => effect.category === category).map((effect) => {
              const selected = value.includes(effect.id);
              return (
                <button
                  type="button"
                  key={effect.id}
                  id={`effect-${effect.id}`}
                  className={`effect-gallery-card${selected ? " selected" : ""}`}
                  disabled={Boolean(unavailableReason)}
                  title={unavailableReason ? `${unavailableReason} to apply effects` : effect.description}
                  onClick={() => onChange(selected ? value.filter((item) => item !== effect.id) : [...value, effect.id])}
                  aria-pressed={selected}
                >
                  <span className={`effect-gallery-preview effect-preview-${effect.id}`} aria-hidden="true"><i /></span>
                  <span className="effect-gallery-card-copy"><strong>{effect.name}</strong><small>{effect.description}</small></span>
                  {selected && <span className="effect-gallery-check" aria-hidden="true"><Check size={12} /></span>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {categories.length > 1 && (
        <footer className="effects-gallery-footer">
          <p>{selectedCount} selected. Effects appear in the preview and the edited export.</p>
          <button type="button" onClick={() => onChange(value.filter((id) => !shown.some((effect) => effect.id === id)))} disabled={selectedCount === 0}>Clear all</button>
        </footer>
      )}
    </div>
  );
}
