import { AudioLines, Captions, Check, CircleStop, FileAudio, Globe2, Mic2, Play, Sparkles, Trash2, Upload, WandSparkles } from "lucide-react";
import { useRef } from "react";
import { getTranslationLanguageCode, LANGUAGES, TRANSLATION_LANGUAGES } from "../lib/languages";
import type { Caption, CaptionStyle, VideoFilter } from "../types";
import type { VoiceoverTrack } from "../types";

type Props = {
  captions: Caption[];
  sourceLanguage: string;
  targetLanguage: string;
  translationEnabled: boolean;
  translationLoading: boolean;
  translationError: string;
  captionStyle: CaptionStyle;
  videoFilter: VideoFilter;
  voiceoverPlaying: boolean;
  voiceoverTrack: VoiceoverTrack | null;
  voiceoverRecording: boolean;
  voiceoverError: string;
  onSourceLanguageChange: (value: string) => void;
  onTargetLanguageChange: (value: string) => void;
  onTranslationToggle: (value: boolean) => void;
  onCaptionStyleChange: (value: CaptionStyle) => void;
  onVideoFilterChange: (value: VideoFilter) => void;
  onVoiceover: () => void;
  onVoiceoverRecord: () => void;
  onVoiceoverStop: () => void;
  onVoiceoverUpload: (file: File) => void;
  onVoiceoverDelete: () => void;
  onVoiceoverErrorDismiss: () => void;
  onCaptionChange: (id: number, value: string) => void;
  onCaptionDelete: (id: number) => void;
  onAddCaption: () => void;
};

const styleOptions: { id: CaptionStyle; name: string; className: string }[] = [
  { id: "classic", name: "Classic", className: "style-demo-classic" },
  { id: "highlight", name: "Pop", className: "style-demo-pop" },
  { id: "minimal", name: "Minimal", className: "style-demo-minimal" },
];

const filterOptions: { id: VideoFilter; name: string; className: string }[] = [
  { id: "none", name: "Original", className: "filter-chip-original" },
  { id: "warm", name: "Warm", className: "filter-chip-warm" },
  { id: "mono", name: "Mono", className: "filter-chip-mono" },
  { id: "cool", name: "Cool", className: "filter-chip-cool" },
];

export function EditorPanel(props: Props) {
  const {
    captions, sourceLanguage, targetLanguage, translationEnabled, translationLoading, translationError,
    captionStyle, videoFilter, voiceoverPlaying, onSourceLanguageChange, onTargetLanguageChange,
    voiceoverTrack, voiceoverRecording, voiceoverError,
    onTranslationToggle, onCaptionStyleChange, onVideoFilterChange, onVoiceover, onCaptionChange,
    onCaptionDelete, onAddCaption, onVoiceoverRecord, onVoiceoverStop, onVoiceoverUpload,
    onVoiceoverDelete, onVoiceoverErrorDismiss,
  } = props;
  const voiceoverFileRef = useRef<HTMLInputElement>(null);
  const spokenTranslationCode = getTranslationLanguageCode(sourceLanguage);
  const availableTargetLanguages = TRANSLATION_LANGUAGES.filter((language) => language.code !== spokenTranslationCode);

  return (
    <aside className="editor-panel" aria-label="Video editing controls">
      <div className="panel-title-row">
        <div><span className="eyebrow">YOUR EDITOR</span><h2>Make it yours</h2></div>
        <span className="panel-spark"><Sparkles size={16} /></span>
      </div>

      <section className="editor-section language-section">
        <div className="section-heading"><span className="section-icon purple"><Captions size={15} /></span><div><h3>Live captions</h3><p>Words, as you say them.</p></div><span className="section-status"><span />ON</span></div>
        <label className="field-label" htmlFor="source-language">Spoken language</label>
        <div className="select-wrap"><select id="source-language" value={sourceLanguage} onChange={(event) => onSourceLanguageChange(event.target.value)}>{LANGUAGES.map((language) => <option value={language.code} key={language.code}>{language.name}</option>)}</select></div>
      </section>

      <section className="editor-section translation-section">
        <div className="section-heading"><span className="section-icon mint"><Globe2 size={15} /></span><div><h3>Instant translation</h3><p>Share your words worldwide.</p></div></div>
        <label className="toggle-row">
          <span className="toggle-copy"><strong>Translate captions</strong><small>Show translated captions on video · online</small></span>
          <input type="checkbox" checked={translationEnabled} onChange={(event) => onTranslationToggle(event.target.checked)} aria-label="Enable caption translation" />
          <span className="toggle-track" aria-hidden="true"><span /></span>
        </label>
        {translationEnabled && (
          <div className="translation-options">
            <label className="field-label" htmlFor="target-language">Translate to</label>
            <div className="select-wrap"><select id="target-language" value={targetLanguage} onChange={(event) => onTargetLanguageChange(event.target.value)}>{availableTargetLanguages.map((language) => <option value={language.code} key={language.code}>{language.name}</option>)}</select></div>
            {translationLoading && <p className="inline-note"><span className="loading-dot" /> Translating captions…</p>}
            {translationError && <p className="inline-error" role="status">{translationError}</p>}
            <p className="privacy-note"><span>ⓘ</span> Caption text is sent to MyMemory for translation. Avoid sensitive speech.</p>
          </div>
        )}
      </section>

      <section className="editor-section style-section">
        <div className="section-heading"><span className="section-icon coral"><WandSparkles size={15} /></span><div><h3>Caption style</h3><p>Make every word stand out.</p></div></div>
        <div className="style-options" role="group" aria-label="Caption appearance">
          {styleOptions.map((option) => (
            <button type="button" className={`style-option${captionStyle === option.id ? " selected" : ""}`} key={option.id} onClick={() => onCaptionStyleChange(option.id)} aria-pressed={captionStyle === option.id}>
              <span className={`style-demo ${option.className}`}><span>Make it</span><b>matter</b></span>
              <span className="style-name">{option.name}{captionStyle === option.id && <Check size={11} />}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="editor-section filter-section">
        <div className="section-heading"><span className="section-icon amber"><Sparkles size={15} /></span><div><h3>Quick filters</h3><p>A little mood goes a long way.</p></div></div>
        <div className="filter-options" role="group" aria-label="Video color filter">
          {filterOptions.map((option) => <button key={option.id} type="button" className={`filter-option${videoFilter === option.id ? " selected" : ""}`} onClick={() => onVideoFilterChange(option.id)} aria-pressed={videoFilter === option.id}><span className={`filter-chip ${option.className}`} /><span>{option.name}</span></button>)}
        </div>
      </section>

      <section className="editor-section voice-section">
        <div className="voice-copy"><span className="section-icon blue"><AudioLines size={15} /></span><div><h3>Voiceover & dub preview</h3><p>Hear source or translated captions.</p></div></div>
        <button className={`voiceover-button${voiceoverPlaying ? " speaking" : ""}`} type="button" onClick={onVoiceover}>
          {voiceoverPlaying ? <AudioLines size={14} /> : <Play size={13} fill="currentColor" />}
          {voiceoverPlaying ? "Speaking…" : "Play voiceover"}
        </button>
        <div className="local-voice-note"><Mic2 size={12} /> Uses a voice available on this device</div>
      </section>

      <section className="editor-section voice-track-section">
        <div className="section-heading"><span className="section-icon blue"><FileAudio size={15} /></span><div><h3>Voiceover track</h3><p>Record a take or add an audio file.</p></div></div>
        <div className="voice-track-actions">
          <button type="button" className={`voice-track-button${voiceoverRecording ? " recording" : ""}`} onClick={voiceoverRecording ? onVoiceoverStop : onVoiceoverRecord}>
            {voiceoverRecording ? <CircleStop size={13} /> : <Mic2 size={13} />}
            {voiceoverRecording ? "Stop take" : "Record at playhead"}
          </button>
          <button type="button" className="voice-track-button secondary" onClick={() => voiceoverFileRef.current?.click()} disabled={voiceoverRecording}>
            <Upload size={13} /> Add audio
          </button>
          <input
            ref={voiceoverFileRef}
            className="visually-hidden"
            type="file"
            accept="audio/*"
            aria-label="Choose voiceover audio file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onVoiceoverUpload(file);
              event.target.value = "";
            }}
          />
        </div>
        {voiceoverTrack && (
          <div className="voice-track-card">
            <div className="voice-track-wave" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
            <div className="voice-track-copy"><strong>{voiceoverTrack.name}</strong><small>Starts at {Math.floor(voiceoverTrack.start / 60).toString().padStart(2, "0")}:{Math.floor(voiceoverTrack.start % 60).toString().padStart(2, "0")} · {voiceoverTrack.duration.toFixed(1)} sec</small></div>
            <button type="button" className="voice-track-delete" onClick={onVoiceoverDelete} aria-label="Delete voiceover track"><Trash2 size={13} /></button>
          </div>
        )}
        {voiceoverError && <p className="inline-error voice-track-error" role="alert">{voiceoverError}<button type="button" onClick={onVoiceoverErrorDismiss} aria-label="Dismiss voiceover error">×</button></p>}
      </section>

      <section className="caption-list-section">
        <div className="caption-list-heading"><div><h3>Your captions</h3><span>{captions.length} {captions.length === 1 ? "line" : "lines"}</span></div><button type="button" onClick={onAddCaption}>+ Add</button></div>
        {captions.length > 0 && <p className="caption-list-hint">Click a timeline clip to edit its text and timing.</p>}
        {captions.length === 0 ? (
          <div className="caption-empty"><div className="caption-empty-icon"><Captions size={16} /></div><p>Your words will land here.</p><span>Start recording or add a line to begin.</span></div>
        ) : (
          <div className="caption-list">
            {captions.slice(-4).map((item) => (
              <div className="caption-item" key={item.id}>
                <span className="caption-time">{String(Math.floor(item.start / 60)).padStart(2, "0")}:{String(Math.floor(item.start % 60)).padStart(2, "0")}</span>
                <div className="caption-text-edit">
                  <textarea rows={Math.min(3, Math.max(1, Math.ceil(item.text.length / 30)))} value={item.text} onChange={(event) => onCaptionChange(item.id, event.target.value)} aria-label={`Edit caption at ${String(Math.floor(item.start / 60)).padStart(2, "0")}:${String(Math.floor(item.start % 60)).padStart(2, "0")}`} />
                  {item.translation && item.translationLanguage === targetLanguage && <small>{item.translation}</small>}
                </div>
                <button type="button" className="caption-delete" onClick={() => onCaptionDelete(item.id)} aria-label="Delete caption">×</button>
              </div>
            ))}
            {captions.length > 4 && <p className="older-captions">+ {captions.length - 4} earlier lines in the timeline</p>}
          </div>
        )}
      </section>
    </aside>
  );
}
