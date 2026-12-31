import { useEffect, useRef, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import type { EffectLevels, VideoEffectId } from "../types";
import { getEffectLevel, VIDEO_EFFECTS, type VideoEffectCategory } from "../lib/videoEffects";
import { EffectPreview } from "./EffectPreview";
import { LevelSlider } from "./LevelSlider";

type Props = {
  categories: readonly VideoEffectCategory[];
  value: VideoEffectId[];
  levels: EffectLevels | undefined;
  unavailableReason: string | null;
  onChange: (value: VideoEffectId[]) => void;
  onLevelsChange: (levels: EffectLevels) => void;
  onLevelEditStart: () => void;
};

/**
 * Effects scroll inside their own box, with the strength of the current one always in view underneath, so
 * choosing and adjusting never need the page to scroll.
 */
export function EffectsLibrary({ categories, value, levels, unavailableReason, onChange, onLevelsChange, onLevelEditStart }: Props) {
  const [chosen, setChosen] = useState<VideoEffectCategory | "All">("All");
  const [focused, setFocused] = useState<VideoEffectId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const isGallery = categories.length > 1;
  const available = VIDEO_EFFECTS.filter((effect) => categories.includes(effect.category));
  const shown = available.filter((effect) => chosen === "All" || effect.category === chosen);
  // The newest effect comes first.
  const applied = [...value].reverse().flatMap((id) => available.find((effect) => effect.id === id) ?? []);
  const current = applied.find((effect) => effect.id === focused) ?? applied[0];
  const locked = Boolean(unavailableReason);
  const levelText = (id: VideoEffectId, signed?: boolean) => {
    const level = getEffectLevel(id, levels);
    return `${signed && level > 0 ? "+" : ""}${level}%`;
  };
  const remove = (id: VideoEffectId) => onChange(value.filter((item) => item !== id));
  const pick = (id: VideoEffectId) => {
    if (!value.includes(id)) onChange([...value, id]);
    else if (!isGallery || current?.id === id) {
      remove(id);
      return;
    }
    setFocused(id);
  };

  useEffect(() => {
    gridRef.current?.scrollTo({ top: 0 });
  }, [chosen]);

  useEffect(() => {
    // Only the row of names moves, never the page.
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>(".active");
    if (row && chip) row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2 });
  }, [current?.id, applied.length]);

  return (
    <div className={`effects-library${isGallery ? " is-gallery" : ""}`}>
      {isGallery && (
        <nav className="effects-category-tabs" aria-label="Effect categories">
          {(["All", ...categories] as const).map((category) => (
            <button
              type="button"
              key={category}
              className={chosen === category ? "active" : ""}
              aria-pressed={chosen === category}
              onClick={(event) => {
                const tab = event.currentTarget;
                const row = tab.parentElement!;
                setChosen(category);
                row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
              }}
            >{category}</button>
          ))}
        </nav>
      )}
      {unavailableReason && <p className="caption-list-hint">{unavailableReason} to apply effects.</p>}
      <div className="effects-library-grid" ref={gridRef}>
        {shown.map((effect) => {
          const selected = value.includes(effect.id);
          const adjusting = isGallery && selected && current?.id === effect.id;
          return (
            <button
              type="button"
              key={effect.id}
              id={`effect-${effect.id}`}
              className={`effect-gallery-card${selected ? " selected" : ""}${adjusting ? " adjusting" : ""}`}
              disabled={locked}
              title={unavailableReason ? `${unavailableReason} to apply effects` : adjusting ? "Click again to remove" : selected && isGallery ? "Click to adjust" : effect.description}
              onClick={() => pick(effect.id)}
              aria-pressed={selected}
            >
              <span className="effect-gallery-preview">
                {effect.id === "remove-background" ? <span className="effect-preview-remove-background" aria-hidden="true"><i /></span> : <EffectPreview effect={effect.id} />}
                {selected && <span className="effect-gallery-check">{effect.level === undefined ? <Check size={11} aria-hidden="true" /> : levelText(effect.id, effect.signed)}</span>}
              </span>
              <strong>{effect.name}</strong>
            </button>
          );
        })}
      </div>
      {isGallery && (
        <section className="effect-adjust" aria-label="Adjust effects">
          {!current ? <p className="effect-adjust-empty">Click an effect to add it, then set its strength here.</p> : (
            <>
              <header>
                <div className="effect-adjust-chips" ref={chipsRef} role="group" aria-label="Effects in use">
                  {applied.map(({ id, name }) => (
                    <button type="button" key={id} className={id === current.id ? "active" : ""} aria-pressed={id === current.id} onClick={() => setFocused(id)}>{name}</button>
                  ))}
                </div>
                {applied.length > 1 && <button type="button" className="effect-adjust-clear" disabled={locked} onClick={() => onChange(value.filter((id) => !available.some((effect) => effect.id === id)))}>Clear all</button>}
              </header>
              <div className="effect-adjust-row">
                {current.level === undefined ? <p className="effect-adjust-fixed"><strong>{current.name}</strong> is on. It has no strength to set.</p> : (
                  <LevelSlider
                    key={current.id}
                    label={current.name}
                    value={getEffectLevel(current.id, levels)}
                    min={current.signed ? -100 : 0}
                    max={100}
                    neutral={0}
                    resetTo={current.level}
                    text={levelText(current.id, current.signed)}
                    disabled={locked}
                    onEditStart={onLevelEditStart}
                    onChange={(next) => onLevelsChange({ ...levels, [current.id]: next })}
                  />
                )}
                <button type="button" className="effect-adjust-remove" disabled={locked} onClick={() => remove(current.id)} aria-label={`Remove ${current.name}`} title={`Remove ${current.name}`}><Trash2 size={13} /></button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
