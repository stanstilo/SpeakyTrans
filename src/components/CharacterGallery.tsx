import { useEffect, useState } from "react";
import { Check, LoaderCircle, Undo2, UserRound } from "lucide-react";
import { AI_CHARACTERS, characterThumbnail, getCharacter, type CharacterGender, type CharacterMode } from "../lib/characters";
import type { CharacterMovement } from "../types";
import { fetchAiMediaProviders } from "../lib/mediaGeneration";

export type CharacterRequest = { characterId: string; mode: CharacterMode; movement: CharacterMovement; resolution: "480p" | "720p" };
export type CharacterProgress = { label: string; percentage: number | null };

type Props = {
  /** The character now shown in place of the speaker. */
  current: { characterId: string; mode: CharacterMode; movement?: CharacterMovement } | null;
  progress: CharacterProgress | null;
  /** Why the person can't be replaced right now; empty when they can. */
  disabledReason: string;
  duration: number;
  error: string;
  onReplace: (request: CharacterRequest) => void;
  onRestore: () => void;
  onCancel: () => void;
};

const FILTERS: { id: "all" | CharacterGender; label: string }[] = [
  { id: "all", label: "All" }, { id: "female", label: "Women" }, { id: "male", label: "Men" },
];
const REALISTIC_MAX_SECONDS = 60;
/** What fal.ai charges for each second of a clip sent at 24 frames a second. Shown only during development. */
const PRICE_PER_SECOND = { "480p": 0.06, "720p": 0.12 };

export function CharacterGallery({ current, progress, disabledReason, duration, error, onReplace, onRestore, onCancel }: Props) {
  const [filter, setFilter] = useState<"all" | CharacterGender>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<CharacterMode>("animated");
  const [movement, setMovement] = useState<CharacterMovement>("voice");
  const [resolution, setResolution] = useState<"480p" | "720p">("480p");
  const [agreed, setAgreed] = useState(false);
  const [realistic, setRealistic] = useState<"unknown" | "checking" | "ready" | "unavailable">("unknown");
  const selected = getCharacter(selectedId ?? current?.characterId ?? "");
  const working = progress !== null;

  useEffect(() => {
    if (mode !== "realistic" || realistic !== "unknown") return;
    setRealistic("checking");
    fetchAiMediaProviders()
      .then(({ providers }) => setRealistic(providers.some((provider) => provider.tasks.includes("character-swap")) ? "ready" : "unavailable"))
      .catch(() => setRealistic("unavailable"));
  }, [mode, realistic]);

  const changeMode = (next: CharacterMode) => {
    setMode(next);
    if (next === "realistic" && realistic === "unavailable") setRealistic("unknown");
  };

  const blocked = disabledReason
    || (mode !== "realistic" ? ""
      : duration > REALISTIC_MAX_SECONDS + 0.5 ? `Realistic works on videos up to ${REALISTIC_MAX_SECONDS} seconds.`
        : realistic === "unavailable" ? "Realistic isn’t available right now. You can still use Animated."
          : "");
  const isShown = Boolean(current && selected && current.characterId === selected.id && current.mode === mode
    && (mode === "realistic" || (current.movement ?? "person") === movement));

  return (
    <section id="tool-characters" className="editor-section character-gallery">
      <div className="section-heading"><span className="section-icon purple"><UserRound size={15} /></span><div><h3>AI characters</h3><p>Pick someone to appear and speak in your place.</p></div></div>
      <div className="character-filters" role="group" aria-label="Filter characters">
        {FILTERS.map((item) => (
          <button key={item.id} type="button" className={filter === item.id ? "active" : ""} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>
        ))}
      </div>
      <div className="character-grid">
        {AI_CHARACTERS.filter((character) => filter === "all" || character.gender === filter).map((character) => {
          const active = selected?.id === character.id;
          return (
            <button key={character.id} id={`character-${character.id}`} type="button" className={`character-card${active ? " selected" : ""}`} aria-pressed={active} title={character.look} disabled={working} onClick={() => setSelectedId(character.id)}>
              <span className="character-picture">
                <img src={characterThumbnail(character.id)} alt="" loading="lazy" width={96} height={96} />
                {current?.characterId === character.id && <span className="character-check"><Check size={9} /> In video</span>}
              </span>
              <strong>{character.name}</strong>
            </button>
          );
        })}
      </div>
      <div className="character-dock">
        {progress ? (
          <div className="character-progress" role="status" aria-live="polite">
            <div><LoaderCircle size={12} className="ai-media-spinner" /><span>{progress.label}</span>{progress.percentage !== null && <b>{Math.round(progress.percentage)}%</b>}</div>
            <progress max={100} value={progress.percentage ?? undefined} />
            <div><small>Keep this tab open.</small><button type="button" onClick={onCancel}>Cancel</button></div>
          </div>
        ) : !selected ? (
          <p className="character-empty">Choose a character to replace the person in your video. Your own voice is kept.</p>
        ) : (
          <>
            <div className="character-modes" role="group" aria-label="Kind of character">
              <button type="button" className={mode === "animated" ? "active" : ""} aria-pressed={mode === "animated"} onClick={() => changeMode("animated")}><strong>Animated</strong><small>Free, on this device</small></button>
              <button type="button" className={mode === "realistic" ? "active" : ""} aria-pressed={mode === "realistic"} onClick={() => changeMode("realistic")}><strong>Realistic</strong><small>AI service, up to 1 min</small></button>
            </div>
            {mode === "animated" ? (
              <>
                <label className="character-quality">Movement
                  <select value={movement} onChange={(event) => setMovement(event.target.value as CharacterMovement)}>
                    <option value="voice">Follows the voice</option>
                    <option value="person">Copies my movements</option>
                  </select>
                </label>
                <p className="character-note">{movement === "voice"
                  ? `${selected.name} speaks from the sound, using your AI voice if you’ve added one. Nobody has to face the camera. No hand gestures.`
                  : `${selected.name} copies your head, eyes and lips. Needs one person facing the camera. No hand gestures.`}</p>
              </>
            ) : (
              <>
                <label className="character-quality">Quality
                  <select value={resolution} onChange={(event) => setResolution(event.target.value as "480p" | "720p")}>
                    <option value="480p">Standard (480p)</option>
                    <option value="720p">High (720p)</option>
                  </select>
                </label>
                <label className="character-consent">
                  <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
                  <span>Send this video, without its sound, to an outside AI service. Everyone shown has agreed.</span>
                </label>
                {import.meta.env.DEV && duration > 0 && <p className="character-note">Developer note: about ${(duration * PRICE_PER_SECOND[resolution]).toFixed(2)} on fal.ai.</p>}
              </>
            )}
            {blocked && <p className="character-note" role="status">{blocked}</p>}
            <button type="button" className="overlay-add-button ai-media-generate" disabled={Boolean(blocked) || isShown || (mode === "realistic" && (!agreed || realistic !== "ready"))} onClick={() => onReplace({ characterId: selected.id, mode, movement, resolution })}>
              <UserRound size={13} /> {isShown ? `${selected.name} is in your video` : `Switch to ${selected.name}`}
            </button>
          </>
        )}
        {error && !working && <p className="inline-error" role="alert">{error}</p>}
        {current && !working && (
          <button type="button" className="character-restore" disabled={Boolean(disabledReason)} onClick={onRestore}><Undo2 size={12} /> Bring back the original person</button>
        )}
      </div>
    </section>
  );
}
