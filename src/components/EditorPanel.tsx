import { Captions, Check, CircleStop, FileAudio, Globe2, Mic2, Pause, Play, Sparkles, Trash2, Upload, Volume2, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTimecode, sortCaptions } from "../lib/timeline";
import { getTranslationLanguageCode, LANGUAGES, TRANSLATION_LANGUAGES } from "../lib/languages";
import type { Caption, CaptionCustomization, CaptionStyle, VideoFilter, VoiceoverSelection, VoiceoverTrack } from "../types";
import { CaptionCustomizer } from "./CaptionCustomizer";
import { VoiceoverStudio } from "./VoiceoverStudio";

type Props = {
  captions: Caption[];
  sourceLanguage: string;
  liveCaptionsEnabled: boolean;
  liveCaptionsSupported: boolean;
  targetLanguage: string;
  translationEnabled: boolean;
  translationLoading: boolean;
  translationError: string;
  captionStyle: CaptionStyle;
  captionCustomization: CaptionCustomization;
  videoFilter: VideoFilter;
  voiceTrackPlaying: boolean;
  voiceTrackPlaybackEnabled: boolean;
  voicePreviewPlaying: boolean;
  canPreviewVoiceover: boolean;
  playhead: number;
  onPreviewVoiceover: (audio: Blob | null, start: number) => Promise<void>;
  onVoicePlaybackHandlerChange: (handler: (() => Promise<void>) | null) => void;
  onVoiceSelectionChange: (selection: VoiceoverSelection | null) => void;
  voiceoverTrack: VoiceoverTrack | null;
  voiceoverRecording: boolean;
  voiceoverError: string;
  originalVolume: number;
  videoDisabled: boolean;
  clipAudioMuted: boolean;
  voiceoverMuted: boolean;
  canExtractAudio: boolean;
  extractingAudio: boolean;
  canCleanAudio: boolean;
  cleaningAudioProgress: number | null;
  isCleaningAudio: boolean;
  cleanAudioError: string;
  hasCleanedAudio: boolean;
  voiceGenerationEnabled: boolean;
  voiceSeparationInProgress: boolean;
  projectId?: string;
  selectedCaptionId: number | null;
  activeCaptionId: number | null;
  onOriginalVolumeChange: (value: number) => void;
  onVideoDisableToggle: () => void;
  onClipAudioMuteToggle: () => void;
  onVoiceoverVolumeChange: (value: number) => void;
  onVoiceoverMuteToggle: () => void;
  onExtractAudio: () => void;
  onCleanAudio: () => void;
  onClearCleanedAudio: () => void;
  onSelectCaption: (id: number) => void;
  onLiveCaptionsToggle: (enabled: boolean) => void;
  onSourceLanguageChange: (value: string) => void;
  onTargetLanguageChange: (value: string) => void;
  onTranslationToggle: (value: boolean) => void;
  onCaptionStyleChange: (value: CaptionStyle) => void;
  onCaptionCustomizationChange: (value: CaptionCustomization) => void;
  onVideoFilterChange: (value: VideoFilter) => void;
  onVoiceTrackPlaybackToggle: () => void;
  onVoiceoverRecord: () => void;
  onVoiceoverStop: () => void;
  onVoiceoverUpload: (file: File) => void;
  onVoiceoverDelete: () => void;
  onVoiceoverErrorDismiss: () => void;
  onAiVoiceoverGenerated: (audio: Blob, voiceName: string, start: number, preserveBackground: boolean) => Promise<void>;
  onCaptionChange: (id: number, value: string) => void;
  onCaptionDelete: (id: number) => void;
  onCaptionBulkDelete: (ids: number[]) => void;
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

const EDITOR_TABS = [
  { id: "captions", label: "Captions" },
  { id: "style", label: "Style & Effects" },
  { id: "voice", label: "AI Voice" },
  { id: "settings", label: "Settings" },
] as const;

type EditorTab = (typeof EDITOR_TABS)[number]["id"];
type CaptionSubtab = "live" | "library";

export function EditorPanel(props: Props) {
  const {
    captions, sourceLanguage, liveCaptionsEnabled, liveCaptionsSupported, targetLanguage, translationEnabled, translationLoading, translationError,
    captionStyle, captionCustomization, videoFilter, voiceTrackPlaying, voiceTrackPlaybackEnabled, voicePreviewPlaying, canPreviewVoiceover, playhead, onPreviewVoiceover, onVoicePlaybackHandlerChange, onVoiceSelectionChange, onSourceLanguageChange, onTargetLanguageChange,
    voiceoverTrack, voiceoverRecording, voiceoverError,
    onTranslationToggle, onCaptionStyleChange, onCaptionCustomizationChange, onVideoFilterChange, onCaptionChange,
    onCaptionDelete, onCaptionBulkDelete, onAddCaption, onVoiceoverRecord, onVoiceoverStop, onVoiceoverUpload,
    onVoiceoverDelete, onVoiceoverErrorDismiss, originalVolume, selectedCaptionId, activeCaptionId,
    onOriginalVolumeChange, onVideoDisableToggle, onClipAudioMuteToggle, onVoiceoverVolumeChange, onVoiceoverMuteToggle, onExtractAudio,
    videoDisabled, clipAudioMuted, voiceoverMuted, canExtractAudio, extractingAudio, onSelectCaption,
    canCleanAudio, cleaningAudioProgress, isCleaningAudio, cleanAudioError, hasCleanedAudio,
    onCleanAudio, onClearCleanedAudio,
    onLiveCaptionsToggle,
    voiceGenerationEnabled, voiceSeparationInProgress, projectId, onAiVoiceoverGenerated, onVoiceTrackPlaybackToggle,
  } = props;
  const voiceoverFileRef = useRef<HTMLInputElement>(null);
  const captionListRef = useRef<HTMLDivElement>(null);
  const selectAllCaptionRef = useRef<HTMLInputElement>(null);
  const [selectedCaptionIds, setSelectedCaptionIds] = useState<Set<number>>(() => new Set());
  const [activeTab, setActiveTab] = useState<EditorTab>("captions");
  const [captionSubtab, setCaptionSubtab] = useState<CaptionSubtab>("live");
  const orderedCaptions = sortCaptions(captions);
  const selectedIdsInList = orderedCaptions.filter((item) => selectedCaptionIds.has(item.id)).map((item) => item.id);
  const allCaptionsSelected = orderedCaptions.length > 0 && selectedIdsInList.length === orderedCaptions.length;
  const firstVoiceClip = voiceoverTrack?.clips[0];
  const voiceClipTotal = voiceoverTrack?.clips.reduce((total, clip) => total + clip.duration, 0) ?? 0;
  const cleanAudioPercent = Number.isFinite(cleaningAudioProgress) && cleaningAudioProgress !== null
    ? Math.round(cleaningAudioProgress)
    : null;

  useEffect(() => {
    const captionIds = new Set(captions.map((item) => item.id));
    setSelectedCaptionIds((current) => {
      const next = new Set([...current].filter((id) => captionIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [captions]);

  useEffect(() => {
    if (selectAllCaptionRef.current) {
      selectAllCaptionRef.current.indeterminate = selectedIdsInList.length > 0 && !allCaptionsSelected;
    }
  }, [allCaptionsSelected, captionSubtab, selectedIdsInList.length]);

  // Keep the selected (or currently playing) caption scrolled into view in the list.
  const highlightedId = selectedCaptionId ?? activeCaptionId;
  useEffect(() => {
    if (highlightedId === null) return;
    const list = captionListRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-caption-id="${highlightedId}"]`);
    if (!list || !row) return;
    // Scroll only the list, never the page.
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }, [captionSubtab, highlightedId]);
  const spokenTranslationCode = getTranslationLanguageCode(sourceLanguage);
  const availableTargetLanguages = TRANSLATION_LANGUAGES.filter((language) => language.code !== spokenTranslationCode);

  function toggleAllCaptions() {
    setSelectedCaptionIds(allCaptionsSelected
      ? new Set()
      : new Set(orderedCaptions.map((item) => item.id)));
  }

  function toggleCaptionSelection(id: number) {
    setSelectedCaptionIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function deleteSelectedCaptions() {
    if (selectedIdsInList.length === 0) return;
    onCaptionBulkDelete(selectedIdsInList);
    setSelectedCaptionIds(new Set());
  }

  return (
    <aside className="editor-panel" aria-label="Video editing controls">
      <div className="panel-title-row">
        <div><span className="eyebrow">YOUR EDITOR</span><h2>Edit your video</h2></div>
      </div>
      <div
        className="editor-main-tabs"
        role="tablist"
        aria-label="Editor sections"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const currentIndex = EDITOR_TABS.findIndex((tab) => tab.id === activeTab);
          const nextIndex = event.key === "Home"
            ? 0
            : event.key === "End"
              ? EDITOR_TABS.length - 1
              : (currentIndex + (event.key === "ArrowRight" ? 1 : EDITOR_TABS.length - 1)) % EDITOR_TABS.length;
          const nextTab = EDITOR_TABS[nextIndex];
          setActiveTab(nextTab.id);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-editor-tab="${nextTab.id}"]`)?.focus();
        }}
      >
        {EDITOR_TABS.map((tab) => (
          <button
            key={tab.id}
            id={`editor-tab-${tab.id}`}
            data-editor-tab={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`editor-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="editor-tab-content" id="editor-panel-settings" role="tabpanel" aria-labelledby="editor-tab-settings" tabIndex={0} hidden={activeTab !== "settings"}>
      <section className="editor-section voice-track-section">
        <div className="section-heading"><span className="section-icon blue"><FileAudio size={15} /></span><div><h3>Track controls</h3><p>Record, add, or extract audio for your edit.</p></div></div>
        <div className="voice-track-actions">
          <button type="button" className={`voice-track-button${voiceoverRecording ? " recording" : ""}`} onClick={voiceoverRecording ? onVoiceoverStop : onVoiceoverRecord}>
            {voiceoverRecording ? <CircleStop size={13} /> : <Mic2 size={13} />}
            {voiceoverRecording ? "Stop take" : "Record at playhead"}
          </button>
          <button type="button" className="voice-track-button secondary" onClick={() => voiceoverFileRef.current?.click()} disabled={voiceoverRecording}>
            <Upload size={13} /> Add audio
          </button>
          <button type="button" className="voice-track-button secondary" onClick={onExtractAudio} disabled={!canExtractAudio || extractingAudio || voiceoverRecording}>
            <FileAudio size={13} /> {extractingAudio ? "Extracting audio…" : "Extract video audio"}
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
            <div className="voice-track-copy"><strong>{voiceoverTrack.name}</strong><small>{firstVoiceClip ? `Starts at ${formatTimecode(firstVoiceClip.start, 1)} · ${voiceClipTotal.toFixed(1)} sec · ${voiceoverTrack.clips.length} ${voiceoverTrack.clips.length === 1 ? "clip" : "clips"}` : "No clips on the timeline"}</small></div>
            <button
              type="button"
              className="voice-track-play"
              onClick={onVoiceTrackPlaybackToggle}
              disabled={!voiceoverTrack.clips.length || !voiceTrackPlaybackEnabled}
              aria-pressed={voiceTrackPlaying}
              aria-label={voiceTrackPlaying ? "Pause voiceover track" : "Play voiceover track"}
              title={voiceTrackPlaying ? "Pause voiceover track" : "Play voiceover track"}
            >
              {voiceTrackPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            </button>
            <button type="button" className="voice-track-delete" onClick={onVoiceoverDelete} aria-label="Delete voiceover track"><Trash2 size={13} /></button>
          </div>
        )}
        <div className="editor-settings-list">
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="video-picture-title">Video picture</strong><small>Show or hide the video in your edit.</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="video-picture-title" aria-checked={!videoDisabled} onClick={onVideoDisableToggle} />
          </div>
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="source-audio-title">Source audio</strong><small>Audio recorded with the video clip.</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="source-audio-title" aria-checked={!clipAudioMuted} onClick={onClipAudioMuteToggle} />
          </div>
          <div className="editor-setting-row editor-setting-row-stacked">
            <div className="editor-setting-copy"><strong id="source-volume-title">Source volume</strong><small>Adjust the original video audio level.</small></div>
            <input type="range" min={0} max={1} step={0.01} value={originalVolume} onChange={(event) => onOriginalVolumeChange(Number(event.target.value))} aria-labelledby="source-volume-title" />
          </div>
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="voiceover-track-title">Voiceover track</strong><small>{voiceoverTrack ? "Control voiceover playback in your edit." : "Add or record a voiceover to enable this."}</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="voiceover-track-title" aria-checked={Boolean(voiceoverTrack) && !voiceoverMuted} onClick={onVoiceoverMuteToggle} disabled={!voiceoverTrack} />
          </div>
          {voiceoverTrack && (
            <div className="editor-setting-row editor-setting-row-stacked">
              <div className="editor-setting-copy"><strong id="voiceover-volume-title">Voiceover volume</strong><small>Adjust the voiceover level in your edit.</small></div>
              <input type="range" min={0} max={1} step={0.01} value={voiceoverTrack.volume} onChange={(event) => onVoiceoverVolumeChange(Number(event.target.value))} aria-labelledby="voiceover-volume-title" />
            </div>
          )}
        </div>
        {voiceoverError && <p className="inline-error voice-track-error" role="alert">{voiceoverError}<button type="button" onClick={onVoiceoverErrorDismiss} aria-label="Dismiss voiceover error">×</button></p>}
      </section>
      </div>

      <div className="editor-tab-content" id="editor-panel-captions" role="tabpanel" aria-labelledby="editor-tab-captions" tabIndex={0} hidden={activeTab !== "captions"}>
          <div className="editor-subtabs" role="group" aria-label="Caption views">
            <button type="button" className={captionSubtab === "live" ? "active" : ""} aria-pressed={captionSubtab === "live"} onClick={() => setCaptionSubtab("live")}>Live captions</button>
            <button type="button" className={captionSubtab === "library" ? "active" : ""} aria-pressed={captionSubtab === "library"} onClick={() => setCaptionSubtab("library")}>Your captions / translations</button>
          </div>
          {captionSubtab === "live" && (
      <section className="editor-section language-section">
        <div className="section-heading">
          <span className="section-icon purple"><Captions size={15} /></span>
          <div><h3>Live captions</h3><p>Words, as you say them.</p></div>
          <label className="toggle-row live-captions-toggle">
            <span className={`live-caption-status${liveCaptionsEnabled ? " enabled" : ""}`}>{liveCaptionsSupported ? liveCaptionsEnabled ? "ON" : "OFF" : "N/A"}</span>
            <input
              type="checkbox"
              checked={liveCaptionsEnabled}
              disabled={!liveCaptionsSupported}
              onChange={(event) => onLiveCaptionsToggle(event.target.checked)}
              aria-label="Enable live captions"
              title={liveCaptionsSupported ? "Enable or pause automatic speech transcription" : "Live speech recognition is not supported in this browser"}
            />
            <span className="toggle-track" aria-hidden="true"><span /></span>
          </label>
        </div>
        <label className="field-label" htmlFor="source-language">Spoken language</label>
        <div className="select-wrap"><select id="source-language" value={sourceLanguage} onChange={(event) => onSourceLanguageChange(event.target.value)}>{LANGUAGES.map((language) => <option value={language.code} key={language.code}>{language.name}</option>)}</select></div>
      </section>
          )}

          {captionSubtab === "library" && (
      <>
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
      <section className="caption-list-section">
        <div className="caption-list-heading"><div><h3>Your captions</h3><span>{captions.length} {captions.length === 1 ? "line" : "lines"}</span></div><button type="button" onClick={onAddCaption}>+ Add</button></div>
        {captions.length > 0 && <p className="caption-list-hint">Click a time to jump there. Drag clips on the timeline to retime them.</p>}
        {captions.length === 0 ? (
          <div className="caption-empty"><div className="caption-empty-icon"><Captions size={16} /></div><p>Your words will land here.</p><span>Start recording or add a line to begin.</span></div>
        ) : (
          <>
            <div className="caption-bulk-actions">
              <label className="caption-select-all">
                <input ref={selectAllCaptionRef} type="checkbox" checked={allCaptionsSelected} onChange={toggleAllCaptions} />
                Select all
              </label>
              {selectedIdsInList.length > 0 && (
                <button type="button" className="caption-bulk-delete" onClick={deleteSelectedCaptions}>
                  <Trash2 size={11} /> Delete {selectedIdsInList.length} selected
                </button>
              )}
            </div>
            <div className="caption-list" ref={captionListRef}>
              {orderedCaptions.map((item) => (
                <div
                  className={`caption-item${item.id === selectedCaptionId ? " selected" : ""}${item.id === activeCaptionId ? " active" : ""}${selectedCaptionIds.has(item.id) ? " bulk-selected" : ""}`}
                  key={item.id}
                  data-caption-id={item.id}
                >
                  <label className="caption-row-select">
                    <input
                      type="checkbox"
                      checked={selectedCaptionIds.has(item.id)}
                      onChange={() => toggleCaptionSelection(item.id)}
                      aria-label={`Select caption at ${formatTimecode(item.start)}`}
                    />
                  </label>
                  <button type="button" className="caption-time" onClick={() => onSelectCaption(item.id)} title={`${formatTimecode(item.start)} – ${formatTimecode(item.end)}`} aria-label={`Select caption at ${formatTimecode(item.start)}`}>
                    {formatTimecode(item.start, 1)}
                  </button>
                  <div className="caption-text-edit">
                    <textarea
                      rows={Math.min(3, Math.max(1, Math.ceil(item.text.length / 30)))}
                      value={item.text}
                      onFocus={() => {
                        if (item.id !== selectedCaptionId) onSelectCaption(item.id);
                      }}
                      onChange={(event) => onCaptionChange(item.id, event.target.value)}
                      aria-label={`Edit caption at ${formatTimecode(item.start)}`}
                    />
                    {item.translation && item.translationLanguage === targetLanguage && <small>{item.translation}</small>}
                  </div>
                  <button type="button" className="caption-delete" onClick={() => onCaptionDelete(item.id)} aria-label="Delete caption">×</button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
      </>
          )}
        </div>

      <div className="editor-tab-content" id="editor-panel-style" role="tabpanel" aria-labelledby="editor-tab-style" tabIndex={0} hidden={activeTab !== "style"}>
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
        <CaptionCustomizer
          captions={captions}
          selectedCaptionId={selectedCaptionId}
          activeCaptionId={activeCaptionId}
          value={captionCustomization}
          onChange={onCaptionCustomizationChange}
        />
      </section>

      <section className="editor-section filter-section">
        <div className="section-heading"><span className="section-icon amber"><Sparkles size={15} /></span><div><h3>Quick filters</h3><p>A little mood goes a long way.</p></div></div>
        <div className="filter-options" role="group" aria-label="Video color filter">
          {filterOptions.map((option) => <button key={option.id} type="button" className={`filter-option${videoFilter === option.id ? " selected" : ""}`} onClick={() => onVideoFilterChange(option.id)} aria-pressed={videoFilter === option.id}><span className={`filter-chip ${option.className}`} /><span>{option.name}</span></button>)}
        </div>
      </section>
          <section className="editor-section audio-cleanup-section">
            <div className="editor-setting-row">
              <div className="editor-setting-copy">
                <strong>Noise reduction</strong>
                <small>Clean background noise on this device. Your original audio stays available.</small>
              </div>
              <div className="editor-setting-actions">
                {hasCleanedAudio && <button type="button" className="setting-action-button secondary" onClick={onClearCleanedAudio} disabled={isCleaningAudio}><Volume2 size={12} /> Use original</button>}
                <button type="button" className="setting-action-button" onClick={onCleanAudio} disabled={!canCleanAudio || isCleaningAudio || voiceoverRecording}>
                  <WandSparkles size={12} /> {isCleaningAudio ? cleanAudioPercent === null ? "Preparing…" : `Cleaning · ${cleanAudioPercent}%` : hasCleanedAudio ? "Clean again" : "Clean audio"}
                </button>
              </div>
            </div>
            {cleanAudioError && <p className="inline-error voice-track-error" role="alert">{cleanAudioError}</p>}
          </section>
      </div>

      <div className="editor-tab-content" id="editor-panel-voice" role="tabpanel" aria-labelledby="editor-tab-voice" tabIndex={0} hidden={activeTab !== "voice"}>
      <VoiceoverStudio
        captions={captions}
        sourceLanguage={sourceLanguage}
        targetLanguage={targetLanguage}
        translationEnabled={translationEnabled}
        projectId={projectId}
        canGenerate={voiceGenerationEnabled}
        separatingAudio={voiceSeparationInProgress}
        playhead={playhead}
        canPreviewVoiceover={canPreviewVoiceover}
        voicePreviewPlaying={voicePreviewPlaying}
        onPreviewVoiceover={onPreviewVoiceover}
        onPlaybackHandlerChange={onVoicePlaybackHandlerChange}
        onVoiceSelectionChange={onVoiceSelectionChange}
        onGenerated={onAiVoiceoverGenerated}
      />
      </div>

    </aside>
  );
}
