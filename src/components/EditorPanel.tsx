import type { SpokenTiming } from "../lib/captionTiming";
import { AudioLines, Captions, Check, ChevronRight, CircleHelp, Combine, Download, FileAudio, Film, Globe2, ImagePlus, Pause, Play, PictureInPicture2, Sparkles, Trash2, Type, Upload, Volume2, VolumeX, WandSparkles, Crop, Gauge, Move3d } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { formatTimecode, sortCaptions } from "../lib/timeline";
import { getTranslationLanguageCode, LANGUAGES, TRANSLATION_LANGUAGES } from "../lib/languages";
import { getCaptionFont } from "../lib/captionText";
import { FontSelect } from "./FontSelect";
import { EffectsLibrary } from "./EffectsLibrary";
import { ToolDirectory } from "./ToolDirectory";
import { VIDEO_EFFECT_CATEGORIES } from "../lib/videoEffects";
import { EDITOR_TABS, type EditorTab, type ToolAction, type ToolTarget } from "../lib/toolCatalog";
import { SCENES } from "../lib/cinematicLooks";
import { OVERLAY_FONT_SIZE_MAX, OVERLAY_FONT_SIZE_MIN, OVERLAY_FONT_SIZE_STEP, OVERLAY_MEDIA_SIZE_MIN } from "../lib/visualOverlays";
import { LookPreview } from "./LookPreview";
import type { SceneId, ScenePlacement, Caption, CaptionCustomization, CaptionStyle, VideoColorGrade, VideoEffectId, VideoFilter, VideoMotionKeyframe, VideoTransform, VisualOverlay, VisualTextAnimation, VisualTextStyle, VoiceoverSelection, VoiceoverTrack } from "../types";
import { BackgroundReplacement } from "./BackgroundReplacement";
import { CaptionCustomizer } from "./CaptionCustomizer";
import { ColorGradePanel } from "./ColorGradePanel";
import { VoiceRecorder, type VoiceUse } from "./VoiceRecorder";
import type { VoiceCapture } from "../hooks/useVoiceCapture";
import { VoiceoverStudio } from "./VoiceoverStudio";
import type { SoundEffectPreset } from "../lib/generateSoundEffect";
import { AiMediaStudio } from "./AiMediaStudio";
import { CharacterGallery } from "./CharacterGallery";
import type { AiMediaTask } from "../lib/mediaGeneration";
import { EditorAgent } from "./EditorAgent";
import type { EditorAgentAction, EditorAgentContext } from "../lib/editorAgent";
import { TranscriptAnalysisPanel } from "./TranscriptAnalysisPanel";

type Props = {
  captions: Caption[];
  canTranscribeVideo: boolean;
  videoTranscriptionStage: "extracting" | "transcribing" | null;
  onTranscribeVideo: () => void;
  voiceCapture: VoiceCapture;
  voiceCaptureDisabled: boolean;
  onVoiceCaptureUse: (use: VoiceUse) => void;
  onVoiceCaptureDownload: (kind: "voice" | "transcript") => void;
  overlays: VisualOverlay[];
  overlayAssetUrls: Record<string, string>;
  durationSeconds: number;
  sourceLanguage: string;
  liveCaptionsEnabled: boolean;
  liveCaptionsSupported: boolean;
  targetLanguage: string;
  translationEnabled: boolean;
  bilingualCaptions: boolean;
  translationLoading: boolean;
  translationError: string;
  captionStyle: CaptionStyle;
  captionCustomization: CaptionCustomization;
  videoFilter: VideoFilter;
  colorGrade: VideoColorGrade;
  videoRef: React.RefObject<HTMLVideoElement>;
  onColorGradeChange: (value: VideoColorGrade) => void;
  onColorGradeEditStart: () => void;
  editorAgentContext: EditorAgentContext;
  editorAgentDisabledReason: string;
  characterGallery: ComponentProps<typeof CharacterGallery>;
  onApplyEditorAgentActions: (actions: EditorAgentAction[]) => void;
  transcriptText: string;
  onExportTranscript: () => void;
  onExportSubtitles: () => void;
  videoTransform: VideoTransform;
  onVideoTransformChange: (value: VideoTransform) => void;
  onTransformEditStart: () => void;
  voiceTrackPlaying: boolean;
  voiceTrackPlaybackEnabled: boolean;
  voicePreviewPlaying: boolean;
  canPreviewVoiceover: boolean;
  playhead: number;
  onPreviewVoiceover: (audio: Blob | null, start: number, spoken?: SpokenTiming[]) => Promise<void>;
  onVoicePlaybackHandlerChange: (handler: (() => Promise<void>) | null) => void;
  onVoiceSelectionChange: (selection: VoiceoverSelection | null) => void;
  voiceoverTrack: VoiceoverTrack | null;
  musicTrack: VoiceoverTrack | null;
  soundEffectsTrack: VoiceoverTrack | null;
  /** The video's own sound after it was extracted to its own track. */
  extractedAudioTrack: VoiceoverTrack | null;
  mergingAudio: boolean;
  onExtractedAudioVolumeChange: (volume: number) => void;
  onExtractedAudioMuteToggle: () => void;
  onDownloadExtractedAudio: () => void;
  onMergeExtractedAudio: () => void;
  onMusicUpload: (file: File) => void;
  onSoundEffectsUpload: (file: File) => void;
  onGenerateSoundEffect: (preset: SoundEffectPreset, duration: number) => void;
  onMusicVolumeChange: (value: number) => void;
  onSoundEffectsVolumeChange: (value: number) => void;
  onMusicMuteToggle: () => void;
  onSoundEffectsMuteToggle: () => void;
  audioDucking: boolean;
  onAudioDuckingChange: (enabled: boolean) => void;
  masterVolume: number;
  onMasterVolumeChange: (value: number) => void;
  voiceRecording: boolean;
  voiceoverError: string;
  originalVolume: number;
  videoDisabled: boolean;
  clipAudioMuted: boolean;
  voiceoverMuted: boolean;
  canExtractAudio: boolean;
  extractLabel: string;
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
  onBilingualCaptionsToggle: (value: boolean) => void;
  onCaptionStyleChange: (value: CaptionStyle) => void;
  onCaptionCustomizationChange: (value: CaptionCustomization) => void;
  onVideoFilterChange: (value: VideoFilter) => void;
  onVoiceTrackPlaybackToggle: () => void;
  onVoiceoverDelete: () => void;
  onVoiceoverErrorDismiss: () => void;
  onAiVoiceoverGenerated: (audio: Blob, spoken: SpokenTiming[], voiceName: string, start: number, preserveBackground: boolean) => Promise<void>;
  onCaptionChange: (id: number, value: string) => void;
  onCaptionDelete: (id: number) => void;
  onCaptionBulkDelete: (ids: number[]) => void;
  onAddCaption: () => void;
  onAddTextOverlay: (text: string, start: number, end: number, color: string, fontSize: number, options: Pick<VisualOverlay, "font" | "style" | "animation" | "alignment">) => void;
  onAddScene: (scene: SceneId, placement: ScenePlacement, title: string) => void;
  selectedOverlayId: string | null;
  overlayEditRequest: number;
  overlaySelectRequest: number;
  onAddImageOverlay: (file: File, start: number, end: number) => void;
  onAddVideoOverlay: (file: File) => void;
  onUpdateOverlay: (id: string, update: Partial<VisualOverlay>) => void;
  onDeleteOverlay: (id: string) => void;
  onOverlayEditStart: () => void;
  onAttachAiMedia: (file: File, task: AiMediaTask) => Promise<boolean>;
  videoEffects: VideoEffectId[];
  effectsUnavailableReason: string | null;
  onVideoEffectsChange: (value: VideoEffectId[]) => void;
  /** Goes up each time the preview's Effects button is pressed. */
  effectsRequest: number;
  canImportMedia: boolean;
  onUploadVideo: (file: File) => void;
  onAddClips: (files: File[]) => void;
  outputFormat: string;
  onToolAction: (action: ToolAction) => void;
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

const BACKGROUND_CATEGORIES = ["AI & Background"] as const;
const GALLERY_CATEGORIES = VIDEO_EFFECT_CATEGORIES.filter((category) => category !== "AI & Background");

type GroupedTab = "captions" | "effects" | "audio" | "overlays" | "media" | "ai";

function GroupNav({ tab, value, onChange }: { tab: GroupedTab; value: string; onChange: (group: string) => void }) {
  const { label, groups } = EDITOR_TABS.find((item) => item.id === tab)!;
  return (
    <div className="editor-subtabs" role="group" aria-label={`${label} groups`}>
      {groups.map((group) => (
        <button type="button" key={group.id} className={value === group.id ? "active" : ""} aria-pressed={value === group.id} onClick={() => onChange(group.id)}>{group.label}</button>
      ))}
    </div>
  );
}

export function EditorPanel(props: Props) {
  const {
    captions, canTranscribeVideo, videoTranscriptionStage, onTranscribeVideo,
    voiceCapture, voiceCaptureDisabled, onVoiceCaptureUse, onVoiceCaptureDownload,
    overlays, overlayAssetUrls, durationSeconds, sourceLanguage, liveCaptionsEnabled, liveCaptionsSupported, targetLanguage, translationEnabled, bilingualCaptions, translationLoading, translationError,
    captionStyle, captionCustomization, videoFilter, voiceTrackPlaying, voiceTrackPlaybackEnabled, voicePreviewPlaying, canPreviewVoiceover, playhead, onPreviewVoiceover, onVoicePlaybackHandlerChange, onVoiceSelectionChange, onSourceLanguageChange, onTargetLanguageChange,
    voiceoverTrack, voiceRecording, voiceoverError,
    extractedAudioTrack, mergingAudio, onExtractedAudioVolumeChange, onExtractedAudioMuteToggle, onDownloadExtractedAudio, onMergeExtractedAudio,
    musicTrack, soundEffectsTrack, onMusicUpload, onSoundEffectsUpload, onGenerateSoundEffect,
    onMusicVolumeChange, onSoundEffectsVolumeChange, onMusicMuteToggle, onSoundEffectsMuteToggle,
    audioDucking, onAudioDuckingChange, masterVolume, onMasterVolumeChange,
    onTranslationToggle, onBilingualCaptionsToggle, onCaptionStyleChange, onCaptionCustomizationChange, onVideoFilterChange, onCaptionChange,
    onCaptionDelete, onCaptionBulkDelete, onAddCaption,
    onVoiceoverDelete, onVoiceoverErrorDismiss, originalVolume, selectedCaptionId, activeCaptionId,
    onOriginalVolumeChange, onVideoDisableToggle, onClipAudioMuteToggle, onVoiceoverVolumeChange, onVoiceoverMuteToggle, onExtractAudio,
    videoDisabled, clipAudioMuted, voiceoverMuted, canExtractAudio, extractLabel, extractingAudio, onSelectCaption,
    canCleanAudio, cleaningAudioProgress, isCleaningAudio, cleanAudioError, hasCleanedAudio,
    onCleanAudio, onClearCleanedAudio,
    onLiveCaptionsToggle,
    voiceGenerationEnabled, voiceSeparationInProgress, projectId, onAiVoiceoverGenerated, onVoiceTrackPlaybackToggle,
    onAddTextOverlay, onAddScene, selectedOverlayId, overlayEditRequest, overlaySelectRequest, onAddImageOverlay, onAddVideoOverlay, onUpdateOverlay, onDeleteOverlay, onOverlayEditStart, onAttachAiMedia,
    videoTransform, onVideoTransformChange, onTransformEditStart,
    colorGrade, videoRef, onColorGradeChange, onColorGradeEditStart,
    editorAgentContext, editorAgentDisabledReason, onApplyEditorAgentActions, characterGallery,
    transcriptText, onExportTranscript, onExportSubtitles,
    videoEffects, effectsUnavailableReason, onVideoEffectsChange, effectsRequest, canImportMedia, onUploadVideo, onAddClips, outputFormat, onToolAction,
  } = props;
  const musicFileRef = useRef<HTMLInputElement>(null);
  const soundEffectsFileRef = useRef<HTMLInputElement>(null);
  const overlayImageFileRef = useRef<HTMLInputElement>(null);
  const quickImageFileRef = useRef<HTMLInputElement>(null);
  const quickVideoFileRef = useRef<HTMLInputElement>(null);
  const overlayListRef = useRef<HTMLDivElement>(null);
  const captionListRef = useRef<HTMLDivElement>(null);
  const selectAllCaptionRef = useRef<HTMLInputElement>(null);
  const [selectedCaptionIds, setSelectedCaptionIds] = useState<Set<number>>(() => new Set());
  const [activeTab, setActiveTab] = useState<EditorTab>("captions");
  const [openGroups, setOpenGroups] = useState<Record<GroupedTab, string>>({
    captions: "create", effects: "filters", audio: "record", overlays: "all", media: "library", ai: "characters",
  });
  const panelRef = useRef<HTMLElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);
  const clipFileRef = useRef<HTMLInputElement>(null);
  const [overlayCaptionId, setOverlayCaptionId] = useState<number | null>(null);
  const [selectedWordIndexes, setSelectedWordIndexes] = useState<number[]>([]);
  const [overlayTextDraft, setOverlayTextDraft] = useState("");
  const [overlayColor, setOverlayColor] = useState("#ffffff");
  const [overlayFontSize, setOverlayFontSize] = useState(7);
  const [overlayFont, setOverlayFont] = useState<NonNullable<VisualOverlay["font"]>>("manrope");
  const [overlayStyle, setOverlayStyle] = useState<VisualTextStyle>("standard");
  const [overlayAnimation, setOverlayAnimation] = useState<VisualTextAnimation>("fade");
  const [overlayAlignment, setOverlayAlignment] = useState<NonNullable<VisualOverlay["alignment"]>>("center");
  const [overlayTextDrafts, setOverlayTextDrafts] = useState<Record<string, string>>({});
  const [sceneChoice, setSceneChoice] = useState<SceneId>("glass-panels");
  const [sceneTitle, setSceneTitle] = useState("");
  const [soundEffectPreset, setSoundEffectPreset] = useState<SoundEffectPreset>("whoosh");
  const [soundEffectDuration, setSoundEffectDuration] = useState(1);
  const orderedCaptions = sortCaptions(captions);
  const selectedIdsInList = orderedCaptions.filter((item) => selectedCaptionIds.has(item.id)).map((item) => item.id);
  const allCaptionsSelected = orderedCaptions.length > 0 && selectedIdsInList.length === orderedCaptions.length;
  const firstVoiceClip = voiceoverTrack?.clips[0];
  const voiceClipTotal = voiceoverTrack?.clips.reduce((total, clip) => total + clip.duration, 0) ?? 0;
  const cleanAudioPercent = Number.isFinite(cleaningAudioProgress) && cleaningAudioProgress !== null
    ? Math.round(cleaningAudioProgress)
    : null;
  const chosenOverlayCaptionId = overlayCaptionId ?? selectedCaptionId ?? activeCaptionId;
  const overlayCaption = captions.find((caption) => caption.id === chosenOverlayCaptionId);
  const overlayWords = overlayCaption?.text.trim().split(/\s+/).filter(Boolean) ?? [];
  const motionProperties: { id: keyof VideoMotionKeyframe; label: string; min: number; max: number; step: number; suffix: string }[] = [
    { id: "zoom", label: "Zoom", min: 1, max: 2, step: 0.01, suffix: "×" },
    { id: "panX", label: "Horizontal move", min: -30, max: 30, step: 1, suffix: "%" },
    { id: "panY", label: "Vertical move", min: -30, max: 30, step: 1, suffix: "%" },
    { id: "rotateX", label: "3D tilt X", min: -35, max: 35, step: 1, suffix: "°" },
    { id: "rotateY", label: "3D tilt Y", min: -35, max: 35, step: 1, suffix: "°" },
    { id: "rotateZ", label: "Rotation", min: -180, max: 180, step: 1, suffix: "°" },
  ];

  function updateMotion(frame: "motionStart" | "motionEnd", property: keyof VideoMotionKeyframe, value: number) {
    onVideoTransformChange({
      ...videoTransform,
      [frame]: { ...videoTransform[frame], [property]: value },
    });
  }

  useEffect(() => {
    setSelectedWordIndexes([]);
    setOverlayTextDraft(overlayCaption?.text ?? "");
  }, [overlayCaption?.id]);

  function openGroup(tab: GroupedTab, group: string) {
    setOpenGroups((current) => (current[tab] === group ? current : { ...current, [tab]: group }));
  }

  /** Goes to a tool: another part of the app, or a tab and group here. */
  function openTool(target: ToolTarget) {
    if ("action" in target) {
      onToolAction(target.action);
      return;
    }
    setActiveTab(target.tab);
    if (target.group) openGroup(target.tab as GroupedTab, target.group);
    // Wait for the group to become visible before scrolling to it.
    requestAnimationFrame(() => {
      const element = target.anchor ? document.getElementById(target.anchor) : null;
      (element ?? panelRef.current)?.scrollIntoView({ block: element ? "center" : "nearest" });
      if (!element) return;
      element.classList.add("tool-found");
      window.setTimeout(() => element.classList.remove("tool-found"), 1600);
    });
  }

  useEffect(() => {
    if (effectsRequest > 0) openTool({ tab: "effects", group: "gallery" });
  }, [effectsRequest]);

  // Selecting an overlay on the video or timeline opens its controls here.
  useEffect(() => {
    if (!selectedOverlayId) return;
    setActiveTab("overlays");
    openGroup("overlays", "all");
  }, [selectedOverlayId, overlaySelectRequest]);

  useEffect(() => {
    if (!selectedOverlayId || activeTab !== "overlays") return;
    // Scroll only the list, not the page, so the video stays in view.
    const list = overlayListRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-overlay-id="${CSS.escape(selectedOverlayId)}"]`);
    if (list && item) list.scrollTop += item.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }, [activeTab, openGroups.overlays, selectedOverlayId]);

  useEffect(() => {
    if (!overlayEditRequest || !selectedOverlayId) return;
    setActiveTab("overlays");
    openGroup("overlays", "all");
    // Wait for the tab to become visible, because hidden fields cannot take focus.
    const frameId = requestAnimationFrame(() => {
      const input = overlayListRef.current?.querySelector<HTMLInputElement>(`[data-overlay-id="${CSS.escape(selectedOverlayId)}"] input[type="text"]`);
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(frameId);
  }, [overlayEditRequest]);

  useEffect(() => {
    setOverlayTextDrafts((current) => Object.fromEntries(
      overlays.filter((overlay) => overlay.kind === "text").map((overlay) => [
        overlay.id,
        current[overlay.id] ?? overlay.text ?? "",
      ]),
    ));
  }, [overlays]);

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
  }, [allCaptionsSelected, openGroups.captions, selectedIdsInList.length]);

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
  }, [openGroups.captions, highlightedId]);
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

  function chooseOverlayCaption(id: number | null) {
    setOverlayCaptionId(id);
    setSelectedWordIndexes([]);
    const caption = captions.find((item) => item.id === id);
    setOverlayTextDraft(caption?.text ?? "");
    if (caption) onSelectCaption(caption.id);
  }

  function toggleOverlayWord(index: number) {
    const next = selectedWordIndexes.includes(index)
      ? selectedWordIndexes.filter((item) => item !== index)
      : [...selectedWordIndexes, index].sort((first, second) => first - second);
    setSelectedWordIndexes(next);
    setOverlayTextDraft(next.length > 0
      ? next.map((item) => overlayWords[item]).filter(Boolean).join(" ")
      : overlayCaption?.text ?? "");
  }

  /** Brings one of the overlay tools into view and puts the cursor in it. */
  function showOverlayTool(group: string, id: string) {
    openGroup("overlays", group);
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function getOverlayTiming() {
    if (!overlayCaption) {
      const start = Math.min(Math.max(0, playhead), Math.max(0, durationSeconds - 0.25));
      return { start, end: Math.min(durationSeconds || start + 3, start + 3) };
    }
    if (selectedWordIndexes.length === 0 || overlayWords.length === 0) {
      return { start: overlayCaption.start, end: overlayCaption.end };
    }
    const indexes = [...selectedWordIndexes].sort((first, second) => first - second);
    const wordDuration = (overlayCaption.end - overlayCaption.start) / overlayWords.length;
    return {
      start: overlayCaption.start + indexes[0] * wordDuration,
      end: overlayCaption.start + (indexes[indexes.length - 1] + 1) * wordDuration,
    };
  }

  return (
    <aside ref={panelRef} className="editor-panel" aria-label="Video editing controls">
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

      <div className="editor-tab-content" id="editor-panel-tools" role="tabpanel" aria-labelledby="editor-tab-tools" tabIndex={0} hidden={activeTab !== "tools"}>
        <ToolDirectory onOpen={openTool} />
      </div>

      <div className="editor-tab-content" id="editor-panel-captions" role="tabpanel" aria-labelledby="editor-tab-captions" tabIndex={0} hidden={activeTab !== "captions"}>
        <GroupNav tab="captions" value={openGroups.captions} onChange={(group) => openGroup("captions", group)} />
        <div className="editor-group" hidden={openGroups.captions !== "create"}>
          <section id="tool-transcribe" className="editor-section video-transcription-section">
        <div className="section-heading"><span className="section-icon mint"><Captions size={15} /></span><div><h3>Transcribe video</h3><p>Generate editable, time-aligned captions from the loaded video's speech.</p></div></div>
        <button type="button" className="voice-track-button video-transcription-button" onClick={onTranscribeVideo} disabled={!canTranscribeVideo}>
          <WandSparkles size={13} />
          {videoTranscriptionStage === "extracting" ? "Extracting audio…" : videoTranscriptionStage === "transcribing" ? "Transcribing on this device…" : "Generate transcript"}
        </button>
        <p className="video-transcription-note" role={videoTranscriptionStage ? "status" : undefined}>
          Speech is transcribed locally with Whisper. The first run downloads the model; existing captions are replaced only after confirmation.
        </p>
      </section>
          <section id="tool-live-captions" className="editor-section language-section">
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
        </div>
        <div className="editor-group" hidden={openGroups.captions !== "edit"}>
          <section id="tool-translate" className="editor-section translation-section">
        <div className="section-heading"><span className="section-icon mint"><Globe2 size={15} /></span><div><h3>Instant translation</h3><p>Share your words worldwide.</p></div></div>
        <label className="toggle-row">
          <span className="toggle-copy"><strong>Translate captions</strong><small>Show translated captions on video · online</small></span>
          <input type="checkbox" checked={translationEnabled} onChange={(event) => onTranslationToggle(event.target.checked)} aria-label="Enable caption translation" />
          <span className="toggle-track" aria-hidden="true"><span /></span>
        </label>
        <label className="toggle-row">
          <span className="toggle-copy"><strong>Show both languages</strong><small>Spoken text on top, translation below · online</small></span>
          <input type="checkbox" checked={bilingualCaptions} onChange={(event) => onBilingualCaptionsToggle(event.target.checked)} aria-label="Show spoken and translated captions together" />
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
          <section id="tool-caption-list" className="caption-list-section">
        <div className="caption-list-heading"><div><h3>Your captions</h3><span>{captions.length} {captions.length === 1 ? "line" : "lines"}</span></div><button type="button" onClick={onAddCaption}>+ Add</button></div>
        {captions.length > 0 && (
          <div className="caption-downloads" role="group" aria-label="Download captions">
            <button type="button" onClick={onExportTranscript} title="Plain text of everything said"><Download size={12} /> Transcript (TXT)</button>
            <button type="button" onClick={onExportSubtitles} title="The same words with timings, for video players"><Download size={12} /> Subtitles (SRT)</button>
          </div>
        )}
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
                  <Trash2 size={11} /> {allCaptionsSelected ? "Delete all" : `Delete ${selectedIdsInList.length} selected`}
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
                  <button type="button" className="caption-delete" onClick={() => onCaptionDelete(item.id)} aria-label={`Delete caption at ${formatTimecode(item.start)}`} title="Delete caption"><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
        </div>
        <div className="editor-group" hidden={openGroups.captions !== "style"}>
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
        </div>
      </div>

      <div className="editor-tab-content" id="editor-panel-effects" role="tabpanel" aria-labelledby="editor-tab-effects" tabIndex={0} hidden={activeTab !== "effects"}>
        <GroupNav tab="effects" value={openGroups.effects} onChange={(group) => openGroup("effects", group)} />
        <div className="editor-group" hidden={openGroups.effects !== "filters"}>
          <section className="editor-section filter-section">
        <div className="section-heading"><span className="section-icon amber"><Sparkles size={15} /></span><div><h3>Quick filters</h3><p>A little mood goes a long way.</p></div></div>
        <div className="filter-options" role="group" aria-label="Video color filter">
          {filterOptions.map((option) => <button key={option.id} type="button" className={`filter-option${videoFilter === option.id ? " selected" : ""}`} onClick={() => onVideoFilterChange(option.id)} aria-pressed={videoFilter === option.id}><span className={`filter-chip ${option.className}`} /><span>{option.name}</span></button>)}
        </div>
      </section>
        </div>
        <div className="editor-group" hidden={openGroups.effects !== "gallery"}>
          <section className="editor-section"><div className="section-heading"><span className="section-icon amber"><Sparkles size={15} /></span><div><h3>Visual effects</h3><p>Combine as many as you like and set the strength of each.</p></div></div><EffectsLibrary categories={GALLERY_CATEGORIES} value={videoEffects} unavailableReason={effectsUnavailableReason} onChange={onVideoEffectsChange} levels={colorGrade.effectLevels} onLevelsChange={(effectLevels) => onColorGradeChange({ ...colorGrade, effectLevels })} onLevelEditStart={onColorGradeEditStart} /></section>
        </div>
        <div className="editor-group" hidden={openGroups.effects !== "color"}>
          <ColorGradePanel value={colorGrade} videoRef={videoRef} onChange={onColorGradeChange} onEditStart={onColorGradeEditStart} />
        </div>
        <div className="editor-group" hidden={openGroups.effects !== "motion"}>
          <section id="tool-crop" className="editor-section video-transform-section">
          <div className="section-heading"><span className="section-icon coral"><Crop size={15} /></span><div><h3>Crop</h3><p>Zoom in and position the shot. The output shape is in Settings.</p></div></div>
                    <label className="motion-range">
            <span><b>Crop zoom</b><output>{videoTransform.cropZoom.toFixed(2)}×</output></span>
            <input type="range" min="1" max="2" step="0.01" value={videoTransform.cropZoom} onPointerDown={onTransformEditStart} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onTransformEditStart(); }} onChange={(event) => onVideoTransformChange({ ...videoTransform, cropZoom: Number(event.target.value) })} />
          </label>
          <div className="motion-range-grid">
            <label className="motion-range"><span><b>Crop left / right</b><output>{videoTransform.cropX.toFixed(1)}</output></span><input type="range" min="-1" max="1" step="0.01" value={videoTransform.cropX} onPointerDown={onTransformEditStart} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onTransformEditStart(); }} onChange={(event) => onVideoTransformChange({ ...videoTransform, cropX: Number(event.target.value) })} /></label>
            <label className="motion-range"><span><b>Crop up / down</b><output>{videoTransform.cropY.toFixed(1)}</output></span><input type="range" min="-1" max="1" step="0.01" value={videoTransform.cropY} onPointerDown={onTransformEditStart} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onTransformEditStart(); }} onChange={(event) => onVideoTransformChange({ ...videoTransform, cropY: Number(event.target.value) })} /></label>
          </div>
        </section>
          <section id="tool-speed" className="editor-section video-transform-section">
          <div className="section-heading"><span className="section-icon amber"><Gauge size={15} /></span><div><h3>Whole video speed</h3><p>Changes everything, including music. For slow motion on one clip, click it on the timeline and use Clip speed.</p></div></div>
          <label className="field-label" htmlFor="video-speed">Speed</label>
          <div className="select-wrap">
            <select id="video-speed" value={videoTransform.speed} onFocus={onTransformEditStart} onChange={(event) => onVideoTransformChange({ ...videoTransform, speed: Number(event.target.value) })}>
              {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => <option value={speed} key={speed}>{speed}×{speed === 1 ? " · Normal" : speed < 1 ? " · Slow motion" : " · Fast"}</option>)}
            </select>
          </div>
        </section>
          <section id="tool-motion" className="editor-section video-transform-section">
          <div className="section-heading"><span className="section-icon mint"><Move3d size={15} /></span><div><h3>3D motion keyframes</h3><p>Animate framing and perspective from the first to last frame.</p></div></div>
          <div className="motion-keyframe-grid">
            {(["motionStart", "motionEnd"] as const).map((frame) => (
              <div className="motion-keyframe-column" key={frame}>
                <strong>{frame === "motionStart" ? "Start keyframe" : "End keyframe"}</strong>
                {motionProperties.map((property) => (
                  <label className="motion-range" key={property.id}>
                    <span><b>{property.label}</b><output>{videoTransform[frame][property.id]}{property.suffix}</output></span>
                    <input
                      type="range"
                      min={property.min}
                      max={property.max}
                      step={property.step}
                      value={videoTransform[frame][property.id]}
                      onPointerDown={onTransformEditStart}
                      onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onTransformEditStart(); }}
                      onChange={(event) => updateMotion(frame, property.id, Number(event.target.value))}
                    />
                  </label>
                ))}
              </div>
            ))}
          </div>
          <label className="editor-setting-row stabilization-toggle">
            <span className="editor-setting-copy"><strong>Stabilization crop</strong><small>Apply a small safety crop to reduce edge exposure during motion.</small></span>
            <input
              type="checkbox"
              checked={videoTransform.stabilization}
              onFocus={onTransformEditStart}
              onChange={(event) => onVideoTransformChange({ ...videoTransform, stabilization: event.target.checked })}
            />
          </label>
          <p className="caption-list-hint">The editor interpolates each property across the clip. Set matching start and end values for a static crop.</p>
        </section>
        </div>
        <div className="editor-group" hidden={openGroups.effects !== "background"}>
          <section className="editor-section"><div className="section-heading"><span className="section-icon purple"><WandSparkles size={15} /></span><div><h3>Background removal</h3><p>Cuts you out from what is behind you.</p></div></div><EffectsLibrary categories={BACKGROUND_CATEGORIES} value={videoEffects} unavailableReason={effectsUnavailableReason} onChange={onVideoEffectsChange} levels={colorGrade.effectLevels} onLevelsChange={(effectLevels) => onColorGradeChange({ ...colorGrade, effectLevels })} onLevelEditStart={onColorGradeEditStart} /></section>
          <BackgroundReplacement value={colorGrade} onChange={onColorGradeChange} onEditStart={onColorGradeEditStart} />
        </div>
        <div className="editor-group" hidden={openGroups.effects !== "more"}>
          <section className="editor-section"><div className="section-heading"><span className="section-icon coral"><Film size={15} /></span><div><h3>Transitions</h3><p>Applied where two clips meet on the timeline.</p></div></div><button type="button" className="tool-link" onClick={() => onToolAction("transitions")}>Open the transition library <ChevronRight size={11} /></button></section>
          <section className="editor-section"><div className="section-heading"><span className="section-icon blue"><FileAudio size={15} /></span><div><h3>Audio effects</h3><p>These live with the rest of the sound controls.</p></div></div><button type="button" className="tool-link" onClick={() => openTool({ tab: "audio", group: "processing", anchor: "tool-noise" })}>Noise reduction <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => openTool({ tab: "audio", group: "processing", anchor: "tool-ducking" })}>Audio ducking <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => openTool({ tab: "audio", group: "mixer" })}>Volume mixer <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => openTool({ tab: "audio", group: "voice" })}>AI voices <ChevronRight size={11} /></button></section>
        </div>
      </div>

      <div className="editor-tab-content" id="editor-panel-audio" role="tabpanel" aria-labelledby="editor-tab-audio" tabIndex={0} hidden={activeTab !== "audio"}>
        <GroupNav tab="audio" value={openGroups.audio} onChange={(group) => openGroup("audio", group)} />
        <div className="editor-group" hidden={openGroups.audio !== "record"}>
          <div id="tool-voice-recorder"><VoiceRecorder
        capture={voiceCapture}
        disabled={voiceCaptureDisabled}
        playhead={playhead}
        language={sourceLanguage}
        onLanguageChange={onSourceLanguageChange}
        onUse={onVoiceCaptureUse}
        onDownload={onVoiceCaptureDownload}
      /></div>
          {(voiceoverTrack || voiceoverError) && <section className="editor-section voice-track-section">
            <div className="section-heading"><span className="section-icon mint"><AudioLines size={15} /></span><div><h3>Current voiceover</h3><p>Play or delete the voiceover on the timeline.</p></div></div>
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
            {voiceoverError && <p className="inline-error voice-track-error" role="alert">{voiceoverError}<button type="button" onClick={onVoiceoverErrorDismiss} aria-label="Dismiss voiceover error">×</button></p>}
          </section>}
          <section id="tool-extract-audio" className="editor-section voice-track-section">
            <div className="section-heading"><span className="section-icon blue"><FileAudio size={15} /></span><div><h3>Video audio</h3><p>Moves the selected clip's sound to its own track, or every clip's if none is selected.</p></div></div>
            <button type="button" className="voice-track-button secondary" onClick={onExtractAudio} disabled={!canExtractAudio} title={canExtractAudio || !extractedAudioTrack ? "Moves the sound to its own track and leaves the clip silent" : "This audio is already on its own track"}>
            <FileAudio size={13} /> {extractingAudio ? "Extracting audio…" : extractLabel}
          </button>
            {extractedAudioTrack && (
              <div className="voice-track-actions">
                <button type="button" className="voice-track-button secondary" onClick={onDownloadExtractedAudio}><Download size={13} /> Download audio</button>
                <button type="button" className="voice-track-button secondary" onClick={onMergeExtractedAudio} disabled={mergingAudio}><Combine size={13} /> {mergingAudio ? "Merging…" : "Merge into video"}</button>
              </div>
            )}
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.audio !== "sounds"}>
          <section id="tool-music" className="editor-section audio-mixer-section"><div className="section-heading"><span className="section-icon amber"><FileAudio size={15} /></span><div><h3>Background music</h3><p>Plays under the whole edit.</p></div></div>
            <input ref={musicFileRef} className="visually-hidden" type="file" accept="audio/*" aria-label="Choose background music" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onMusicUpload(file);
          event.target.value = "";
        }} />
            <button type="button" className="voice-track-button secondary" onClick={() => musicFileRef.current?.click()} disabled={voiceRecording}><Upload size={13} /> Add background music</button>
            {musicTrack && <p className="caption-list-hint">Added: {musicTrack.name}. Its volume is in Mixer.</p>}
          </section>
          <section id="tool-sound-effects" className="editor-section audio-mixer-section"><div className="section-heading"><span className="section-icon coral"><Sparkles size={15} /></span><div><h3>Sound effects</h3><p>Upload one, or generate one here.</p></div></div>
            <input ref={soundEffectsFileRef} className="visually-hidden" type="file" accept="audio/*" aria-label="Choose sound effects audio" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onSoundEffectsUpload(file);
          event.target.value = "";
        }} />
            <button type="button" className="voice-track-button secondary" onClick={() => soundEffectsFileRef.current?.click()} disabled={voiceRecording}><Upload size={13} /> Add sound effects track</button>
            {soundEffectsTrack && <p className="caption-list-hint">Added: {soundEffectsTrack.name}. Its volume is in Mixer.</p>}
            <div className="sound-effect-generator">
          <label>Generate offline effect
            <select value={soundEffectPreset} onChange={(event) => setSoundEffectPreset(event.target.value as SoundEffectPreset)}>
              <option value="whoosh">Whoosh</option>
              <option value="chime">Chime</option>
              <option value="click">Click</option>
              <option value="impact">Impact</option>
              <option value="ambient">Ambient tone</option>
            </select>
          </label>
          <label>Duration
            <select value={soundEffectDuration} onChange={(event) => setSoundEffectDuration(Number(event.target.value))}>
              {[0.25, 0.5, 1, 2, 3].map((duration) => <option value={duration} key={duration}>{duration}s</option>)}
            </select>
          </label>
          <button type="button" className="overlay-add-button secondary" onClick={() => onGenerateSoundEffect(soundEffectPreset, soundEffectDuration)}><Sparkles size={12} /> Generate at playhead</button>
          <small>Effects are synthesized locally; no sound-generation AI service is configured.</small>
        </div>
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.audio !== "mixer"}>
          <section className="editor-section audio-mixer-section"><div className="section-heading"><span className="section-icon blue"><Volume2 size={15} /></span><div><h3>Mixer</h3><p>Turn each track on or off and set its level.</p></div></div>
            <div className="editor-settings-list">
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="source-audio-title">Source audio</strong><small>{extractedAudioTrack ? "Sound of clips you haven't extracted." : "Audio recorded with the video clip."}</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="source-audio-title" aria-checked={!clipAudioMuted} onClick={onClipAudioMuteToggle} />
          </div>
          <div className="editor-setting-row editor-setting-row-stacked">
            <div className="editor-setting-copy"><strong id="source-volume-title">Source volume</strong><small>Adjust the original video audio level.</small></div>
            <input type="range" min={0} max={1} step={0.01} value={originalVolume} onChange={(event) => onOriginalVolumeChange(Number(event.target.value))} aria-labelledby="source-volume-title" />
          </div>
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="voiceover-track-title">Voiceover track</strong><small>{voiceoverTrack ? "Control voiceover playback in your edit." : "Record or upload a voice in Record & add to enable this."}</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="voiceover-track-title" aria-checked={Boolean(voiceoverTrack) && !voiceoverMuted} onClick={onVoiceoverMuteToggle} disabled={!voiceoverTrack} />
          </div>
          {voiceoverTrack && (
            <div className="editor-setting-row editor-setting-row-stacked">
              <div className="editor-setting-copy"><strong id="voiceover-volume-title">Voiceover volume</strong><small>Adjust the voiceover level in your edit.</small></div>
              <input type="range" min={0} max={1} step={0.01} value={voiceoverTrack.volume} onChange={(event) => onVoiceoverVolumeChange(Number(event.target.value))} aria-labelledby="voiceover-volume-title" />
            </div>
          )}
            </div>
            {extractedAudioTrack && (
              <div className="audio-mix-track">
                <div><strong>{extractedAudioTrack.name}</strong><small>Extracted video audio</small></div>
                <button type="button" className="setting-switch" role="switch" aria-label="Extracted audio enabled" aria-checked={!extractedAudioTrack.muted} onClick={onExtractedAudioMuteToggle} />
                <input type="range" min={0} max={1} step={0.01} value={extractedAudioTrack.volume} onChange={(event) => onExtractedAudioVolumeChange(Number(event.target.value))} aria-label="Extracted audio volume" />
              </div>
            )}
            {musicTrack && (
          <div className="audio-mix-track">
            <div><strong>{musicTrack.name}</strong><small>Music · {musicTrack.clips.length} clip{musicTrack.clips.length === 1 ? "" : "s"}</small></div>
            <button type="button" className="setting-switch" role="switch" aria-label="Background music enabled" aria-checked={!musicTrack.muted} onClick={onMusicMuteToggle} />
            <input type="range" min={0} max={1} step={0.01} value={musicTrack.volume} onChange={(event) => onMusicVolumeChange(Number(event.target.value))} aria-label="Background music volume" />
          </div>
        )}
            {soundEffectsTrack && (
          <div className="audio-mix-track">
            <div><strong>{soundEffectsTrack.name}</strong><small>Effects · {soundEffectsTrack.clips.length} clip{soundEffectsTrack.clips.length === 1 ? "" : "s"}</small></div>
            <button type="button" className="setting-switch" role="switch" aria-label="Sound effects enabled" aria-checked={!soundEffectsTrack.muted} onClick={onSoundEffectsMuteToggle} />
            <input type="range" min={0} max={1} step={0.01} value={soundEffectsTrack.volume} onChange={(event) => onSoundEffectsVolumeChange(Number(event.target.value))} aria-label="Sound effects volume" />
          </div>
        )}
            {!musicTrack && !soundEffectsTrack && <p className="caption-list-hint">Music and sound effects appear here once you add them.</p>}
            <label className="editor-setting-row editor-setting-row-stacked">
          <span className="editor-setting-copy"><strong>Master output</strong><small>Final mix level · exported through a soft limiter.</small></span>
          <input type="range" min={0} max={1} step={0.01} value={masterVolume} onChange={(event) => onMasterVolumeChange(Number(event.target.value))} aria-label="Master audio volume" />
        </label>
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.audio !== "processing"}>
          <p className="caption-list-hint">Applied in this order: noise reduction, then ducking, then a limiter on the exported mix.</p>
          <section id="tool-noise" className="editor-section audio-cleanup-section">
            <div className="editor-setting-row">
              <div className="editor-setting-copy">
                <strong>Noise reduction</strong>
                <small>{extractedAudioTrack ? "Merge the extracted audio back into the video to clean it." : "Clean background noise on this device. Your original audio stays available."}</small>
              </div>
              <div className="editor-setting-actions">
                {hasCleanedAudio && <button type="button" className="setting-action-button secondary" onClick={onClearCleanedAudio} disabled={isCleaningAudio}><Volume2 size={12} /> Use original</button>}
                <button type="button" className="setting-action-button" onClick={onCleanAudio} disabled={!canCleanAudio || isCleaningAudio || voiceRecording}>
                  <WandSparkles size={12} /> {isCleaningAudio ? cleanAudioPercent === null ? "Preparing…" : `Cleaning · ${cleanAudioPercent}%` : hasCleanedAudio ? "Clean again" : "Clean audio"}
                </button>
              </div>
            </div>
            {cleanAudioError && <p className="inline-error voice-track-error" role="alert">{cleanAudioError}</p>}
          </section>
          <section id="tool-ducking" className="editor-section"><label className="editor-setting-row audio-ducking-toggle">
          <span className="editor-setting-copy"><strong>Duck music under dialogue</strong><small>Lower the music to 25% while captions or voiceover are active.</small></span>
          <input type="checkbox" checked={audioDucking} onChange={(event) => onAudioDuckingChange(event.target.checked)} />
        </label></section>
        </div>
        <div className="editor-group" hidden={openGroups.audio !== "voice"}>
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
      </div>

      <div className="editor-tab-content" id="editor-panel-overlays" role="tabpanel" aria-labelledby="editor-tab-overlays" tabIndex={0} hidden={activeTab !== "overlays"}>
        <GroupNav tab="overlays" value={openGroups.overlays} onChange={(group) => openGroup("overlays", group)} />
        <div className="editor-group" hidden={openGroups.overlays !== "all"}>
          <section id="tool-add-overlay" className="editor-section overlay-quick-section">
            <div className="overlay-quick-add" role="group" aria-label="Add an overlay">
              <button type="button" onClick={() => showOverlayTool("text", "overlay-text")}><Type size={15} /> Text</button>
              <button type="button" disabled={durationSeconds <= 0} onClick={() => quickImageFileRef.current?.click()}><ImagePlus size={15} /> Image</button>
              <button type="button" disabled={durationSeconds <= 0} onClick={() => quickVideoFileRef.current?.click()}><PictureInPicture2 size={15} /> Video</button>
              <button type="button" onClick={() => showOverlayTool("scenes", "scene-title")}><Sparkles size={15} /> Intro/outro</button>
            </div>
            <p className="caption-list-hint">{durationSeconds > 0 ? "Images and videos are added on top of your video at the playhead." : "Load or record a video first, then add images and videos on top of it."}</p>
            <input ref={quickImageFileRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Choose an image to add at the playhead" onChange={(event) => {
              const file = event.target.files?.[0];
              const start = Math.max(0, Math.min(playhead, durationSeconds - 1));
              if (file) onAddImageOverlay(file, start, start + 3);
              event.target.value = "";
            }} />
            <input ref={quickVideoFileRef} className="visually-hidden" type="file" accept="video/*" tabIndex={-1} aria-label="Choose a video overlay" onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onAddVideoOverlay(file);
              event.target.value = "";
            }} />
          </section>
          <section id="tool-overlay-list" className="editor-section overlay-list-section">
            <div className="caption-list-heading"><div><h3>Your overlays</h3><span>{overlays.length}</span></div></div>
            {overlays.length === 0 ? <p className="caption-list-hint">Everything you add appears here, where you can edit or delete it. You can also click it on the video.</p> : (
              <div className="visual-overlay-list" ref={overlayListRef}>
                {overlays.map((overlay) => (
                  <div className={`visual-overlay-item${overlay.id === selectedOverlayId ? " selected" : ""}`} key={overlay.id} data-overlay-id={overlay.id}>
                    <div className="visual-overlay-preview">
                      {overlay.kind === "image" && overlayAssetUrls[overlay.id]
                        ? <img src={overlayAssetUrls[overlay.id]} alt="" />
                        : overlay.kind === "video" && overlayAssetUrls[overlay.id]
                          ? <video src={overlayAssetUrls[overlay.id]} muted playsInline preload="metadata" aria-hidden="true" />
                        : <span style={{ color: overlay.color ?? "#fff" }}>{overlay.text || (overlay.kind === "scene" ? "Scene" : "Text overlay")}</span>}
                    </div>
                    <div className="visual-overlay-fields">
                      {overlay.kind === "text" ? (
                        <>
                          <input
                            type="text"
                            aria-label="Edit overlay text"
                            value={overlayTextDrafts[overlay.id] ?? overlay.text ?? ""}
                            onFocus={onOverlayEditStart}
                            onChange={(event) => {
                              const text = event.target.value;
                              setOverlayTextDrafts((current) => ({ ...current, [overlay.id]: text }));
                              if (text.trim()) onUpdateOverlay(overlay.id, { text });
                            }}
                            onBlur={(event) => {
                              if (event.target.value !== overlay.text) onUpdateOverlay(overlay.id, { text: event.target.value });
                            }}
                          />
                          <div className="visual-overlay-layout-fields">
                            <label>Preset
                              <select value={overlay.style ?? "standard"} onFocus={onOverlayEditStart} onChange={(event) => {
                                const style = event.target.value as VisualTextStyle;
                                onUpdateOverlay(overlay.id, {
                                  style,
                                  positionX: style === "lower-third" ? 22 : 50,
                                  positionY: style === "lower-third" ? 78 : style === "title" ? 32 : 20,
                                });
                              }}>
                                <option value="standard">Standard</option><option value="title">Title</option><option value="lower-third">Lower third</option>
                              </select>
                            </label>
                            <label>Font
                              <FontSelect value={overlay.font ?? "manrope"} onFocus={onOverlayEditStart} onChange={(font) => onUpdateOverlay(overlay.id, { font })} />
                            </label>
                            <label>Align
                              <select value={overlay.alignment ?? "center"} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { alignment: event.target.value as NonNullable<VisualOverlay["alignment"]> })}>
                                <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                              </select>
                            </label>
                            <label>Animate
                              <select value={overlay.animation ?? "none"} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { animation: event.target.value as VisualTextAnimation })}>
                                <option value="none">None</option><option value="fade">Fade</option><option value="slide-up">Slide up</option><option value="pop">Pop</option><option value="typewriter">Typewriter</option>
                              </select>
                            </label>
                            <label>Color
                              <input type="color" value={overlay.color ?? "#ffffff"} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { color: event.target.value })} />
                            </label>
                            <label>Size <span>{overlay.fontSize ?? 7}%</span>
                              <input type="range" min={OVERLAY_FONT_SIZE_MIN} max={OVERLAY_FONT_SIZE_MAX} step={OVERLAY_FONT_SIZE_STEP} value={overlay.fontSize ?? 7} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { fontSize: Number(event.target.value) })} />
                            </label>
                            <label className="visual-overlay-position">Horizontal <span>{Math.round(overlay.positionX ?? (overlay.style === "lower-third" ? 22 : 50))}%</span>
                              <input type="range" min="0" max="100" value={overlay.positionX ?? (overlay.style === "lower-third" ? 22 : 50)} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { positionX: Number(event.target.value) })} />
                            </label>
                            <label className="visual-overlay-position">Vertical <span>{Math.round(overlay.positionY ?? (overlay.style === "lower-third" ? 78 : overlay.style === "title" ? 32 : 20))}%</span>
                              <input type="range" min="0" max="100" value={overlay.positionY ?? (overlay.style === "lower-third" ? 78 : overlay.style === "title" ? 32 : 20)} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { positionY: Number(event.target.value) })} />
                            </label>
                          </div>
                        </>
                      ) : overlay.kind === "scene" ? (
                        <>
                          <input
                            type="text"
                            aria-label="Edit scene title"
                            placeholder="Title (optional)"
                            value={overlay.text ?? ""}
                            onFocus={onOverlayEditStart}
                            onChange={(event) => onUpdateOverlay(overlay.id, { text: event.target.value })}
                          />
                          <div className="visual-overlay-layout-fields">
                            <label>Look
                              <select value={overlay.scene} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { scene: event.target.value as SceneId })}>
                                {SCENES.map((scene) => <option value={scene.id} key={scene.id}>{scene.name}</option>)}
                              </select>
                            </label>
                            <label>Font
                              <FontSelect value={overlay.font ?? "impact"} onFocus={onOverlayEditStart} onChange={(font) => onUpdateOverlay(overlay.id, { font })} />
                            </label>
                            <label>Color
                              <input type="color" value={overlay.color ?? "#ffffff"} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { color: event.target.value })} />
                            </label>
                            <label>Size <span>{overlay.fontSize ?? 9}%</span>
                              <input type="range" min={OVERLAY_FONT_SIZE_MIN} max={20} step={OVERLAY_FONT_SIZE_STEP} value={overlay.fontSize ?? 9} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { fontSize: Number(event.target.value) })} />
                            </label>
                            {([["positionX", "Horizontal", 50], ["positionY", "Vertical", 74]] as const).map(([field, label, fallback]) => (
                              <label className="visual-overlay-position" key={field}>{label} <span>{Math.round(overlay[field] ?? fallback)}%</span>
                                <input type="range" min="0" max="100" value={overlay[field] ?? fallback} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { [field]: Number(event.target.value) })} />
                              </label>
                            ))}
                          </div>
                        </>
                      ) : (
                        <>
                          <strong title={overlay.name}>{overlay.name || (overlay.kind === "video" ? "Video" : "Image")}</strong>
                          <div className="visual-overlay-layout-fields">
                            <label>Size <span>{Math.round(overlay.size ?? 62)}%</span>
                              <input type="range" min={OVERLAY_MEDIA_SIZE_MIN} max={Math.max(100, overlay.size ?? 0)} step="1" value={overlay.size ?? 62} onPointerDown={onOverlayEditStart} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onOverlayEditStart(); }} onChange={(event) => onUpdateOverlay(overlay.id, { size: Number(event.target.value) })} />
                            </label>
                            {overlay.kind === "video" && (
                              <label>Volume <span>{overlay.muted ? "Muted" : `${Math.round((overlay.volume ?? 1) * 100)}%`}</span>
                                <input type="range" min="0" max="1" step="0.05" disabled={overlay.muted} value={overlay.volume ?? 1} onPointerDown={onOverlayEditStart} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) onOverlayEditStart(); }} onChange={(event) => onUpdateOverlay(overlay.id, { volume: Number(event.target.value) })} />
                              </label>
                            )}
                          </div>
                          {overlay.kind === "video" && (
                            <button type="button" className="visual-overlay-mute" aria-pressed={Boolean(overlay.muted)} onClick={() => { onOverlayEditStart(); onUpdateOverlay(overlay.id, { muted: !overlay.muted }); }}>
                              {overlay.muted ? <VolumeX size={12} /> : <Volume2 size={12} />} {overlay.muted ? "Unmute" : "Mute"}
                            </button>
                          )}
                        </>
                      )}
                      <div className="visual-overlay-timing">
                        <label>In <input type="number" min="0" max={durationSeconds} step="0.1" value={overlay.start.toFixed(1)} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { start: Number(event.target.value) })} /></label>
                        <label>Out <input type="number" min={overlay.start + 0.1} max={durationSeconds} step="0.1" value={overlay.end.toFixed(1)} onFocus={onOverlayEditStart} onChange={(event) => onUpdateOverlay(overlay.id, { end: Number(event.target.value) })} /></label>
                      </div>
                    </div>
                    <button type="button" className="visual-overlay-delete" onClick={() => onDeleteOverlay(overlay.id)} aria-label="Delete overlay"><Trash2 size={11} /> Delete</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.overlays !== "text"}>
          <section className="editor-section overlay-tools-section">
            <div className="section-heading"><span className="section-icon coral"><Type size={15} /></span><div><h3>Text emphasis</h3><p>Select words from your transcript to create a timed callout.</p></div></div>
            <label className="field-label" htmlFor="overlay-transcript">Transcript phrase</label>
            <div className="select-wrap">
              <select
                id="overlay-transcript"
                value={overlayCaption?.id ?? ""}
                onChange={(event) => chooseOverlayCaption(event.target.value ? Number(event.target.value) : null)}
              >
                <option value="">Choose a transcript line</option>
                {orderedCaptions.map((item) => <option value={item.id} key={item.id}>{formatTimecode(item.start)} · {item.text}</option>)}
              </select>
            </div>
            {overlayCaption && (
              <div className="overlay-word-picker" aria-label="Select words to highlight">
                {overlayWords.map((word, index) => (
                  <button
                    type="button"
                    key={`${index}-${word}`}
                    className={selectedWordIndexes.includes(index) ? "selected" : ""}
                    aria-pressed={selectedWordIndexes.includes(index)}
                    onClick={() => toggleOverlayWord(index)}
                  >{word}</button>
                ))}
              </div>
            )}
            <label className="field-label" htmlFor="overlay-text">On-screen text</label>
            <textarea
              id="overlay-text"
              className="overlay-text-input"
              rows={2}
              value={overlayTextDraft}
              onChange={(event) => setOverlayTextDraft(event.target.value)}
              placeholder="Type a short phrase"
              style={{ fontFamily: getCaptionFont(overlayFont).family, fontWeight: getCaptionFont(overlayFont).weight, fontSize: 15 }}
            />
            <div className="overlay-style-row">
              <label>Text color <input type="color" value={overlayColor} onChange={(event) => setOverlayColor(event.target.value)} /></label>
              <label>Size <span>{overlayFontSize}%</span><input type="range" min={OVERLAY_FONT_SIZE_MIN} max={OVERLAY_FONT_SIZE_MAX} step={OVERLAY_FONT_SIZE_STEP} value={overlayFontSize} onChange={(event) => setOverlayFontSize(Number(event.target.value))} /></label>
            </div>
            <div className="overlay-layout-controls">
              <label>Preset
                <select value={overlayStyle} onChange={(event) => setOverlayStyle(event.target.value as VisualTextStyle)}>
                  <option value="standard">Standard text</option>
                  <option value="title">Animated title</option>
                  <option value="lower-third">Lower third</option>
                </select>
              </label>
              <label>Font
                <FontSelect value={overlayFont} onChange={(font) => setOverlayFont(font)} />
              </label>
              <label>Alignment
                <select value={overlayAlignment} onChange={(event) => setOverlayAlignment(event.target.value as NonNullable<VisualOverlay["alignment"]>)}>
                  <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                </select>
              </label>
              <label>Animation
                <select value={overlayAnimation} onChange={(event) => setOverlayAnimation(event.target.value as VisualTextAnimation)}>
                  <option value="none">None</option><option value="fade">Fade in</option><option value="slide-up">Slide up</option><option value="pop">Pop</option><option value="typewriter">Typewriter</option>
                </select>
              </label>
            </div>
            <button
              type="button"
              className="overlay-add-button"
              disabled={!overlayTextDraft.trim() || durationSeconds <= 0}
              onClick={() => {
                const timing = getOverlayTiming();
                if (timing.end > timing.start) onAddTextOverlay(overlayTextDraft.trim(), timing.start, timing.end, overlayColor, overlayFontSize, {
                  font: overlayFont,
                  style: overlayStyle,
                  animation: overlayAnimation,
                  alignment: overlayAlignment,
                });
              }}
            ><Type size={12} /> Add text overlay</button>
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.overlays !== "pictures"}>
          <section className="editor-section overlay-tools-section">
            <div className="section-heading"><span className="section-icon mint"><ImagePlus size={15} /></span><div><h3>Image timed to words</h3><p>Shows an image while the transcript phrase chosen under Text is spoken.</p></div></div>
            <input
              ref={overlayImageFileRef}
              className="visually-hidden"
              type="file"
              accept="image/*"
              aria-label="Choose an image overlay"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  const timing = getOverlayTiming();
                  if (timing.end > timing.start) onAddImageOverlay(file, timing.start, timing.end);
                }
                event.target.value = "";
              }}
            />
            <button
              type="button"
              className="overlay-add-button secondary"
              onClick={() => overlayImageFileRef.current?.click()}
              disabled={durationSeconds <= 0}
            ><ImagePlus size={12} /> Choose image</button>
          </section>
        </div>
        <div className="editor-group" hidden={openGroups.overlays !== "scenes"}>
          <section className="editor-section overlay-tools-section">
            <div className="section-heading"><span className="section-icon amber"><Sparkles size={15} /></span><div><h3>Intro &amp; outro</h3><p>Animated title scenes for the start, the end, or anywhere between.</p></div></div>
            <label className="field-label" htmlFor="scene-title">Title</label>
            <input id="scene-title" className="overlay-text-input scene-title-input" type="text" value={sceneTitle} onChange={(event) => setSceneTitle(event.target.value)} placeholder="Worship with me" />
            <div className="scene-grid" role="group" aria-label="Scene looks">
              {SCENES.map((scene) => (
                <button type="button" key={scene.id} className={sceneChoice === scene.id ? "selected" : ""} aria-pressed={sceneChoice === scene.id} title={scene.description} onClick={() => setSceneChoice(scene.id)}>
                  <LookPreview scene={scene.id} />
                  <span>{scene.name}</span>
                </button>
              ))}
            </div>
            <div className="scene-actions">
              <button type="button" className="overlay-add-button" disabled={durationSeconds <= 0} onClick={() => onAddScene(sceneChoice, "intro", sceneTitle)}>Add as intro</button>
              <button type="button" className="overlay-add-button" disabled={durationSeconds <= 0} onClick={() => onAddScene(sceneChoice, "outro", sceneTitle)}>Add as outro</button>
              <button type="button" className="overlay-add-button secondary" disabled={durationSeconds <= 0} onClick={() => onAddScene(sceneChoice, "between", sceneTitle)}>Add at playhead</button>
            </div>
          </section>
        </div>
      </div>

      <div className="editor-tab-content" id="editor-panel-media" role="tabpanel" aria-labelledby="editor-tab-media" tabIndex={0} hidden={activeTab !== "media"}>
        <GroupNav tab="media" value={openGroups.media} onChange={(group) => openGroup("media", group)} />
        <div className="editor-group" hidden={openGroups.media !== "library"}>
          <section className="editor-section">
            <div className="section-heading"><span className="section-icon mint"><Upload size={15} /></span><div><h3>Import</h3><p>Files stay on this device.</p></div></div>
            <div className="voice-track-actions">
              <button type="button" className="voice-track-button secondary" onClick={() => videoFileRef.current?.click()} disabled={!canImportMedia}><Upload size={13} /> Upload video</button>
              <button type="button" className="voice-track-button secondary" onClick={() => clipFileRef.current?.click()} disabled={!canImportMedia || durationSeconds <= 0} title="Adds videos after the last clip"><Film size={13} /> Add clips</button>
            </div>
            <input ref={videoFileRef} className="visually-hidden" type="file" accept="video/*" tabIndex={-1} aria-label="Choose a video to open" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onUploadVideo(file);
            }} />
            <input ref={clipFileRef} className="visually-hidden" type="file" accept="video/*" multiple tabIndex={-1} aria-label="Choose clips to add at the end" onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) onAddClips(files);
            }} />
          </section>
          <section className="editor-section">
            <div className="section-heading"><span className="section-icon purple"><Film size={15} /></span><div><h3>Your library</h3><p>Saved work and ready-made looks.</p></div></div><button type="button" className="tool-link" onClick={() => onToolAction("my-videos")}>My videos <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => onToolAction("templates")}>Templates <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => onToolAction("transitions")}>Transitions <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => openTool({ tab: "effects", group: "gallery" })}>Visual effects <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => openTool({ tab: "effects", group: "filters" })}>Filters <ChevronRight size={11} /></button></section>
        </div>
        <div className="editor-group" hidden={openGroups.media !== "ai"}>
          <AiMediaStudio onAttach={onAttachAiMedia} />
        </div>
      </div>

      <div className="editor-tab-content" id="editor-panel-ai" role="tabpanel" aria-labelledby="editor-tab-ai" tabIndex={0} hidden={activeTab !== "ai"}>
        <GroupNav tab="ai" value={openGroups.ai} onChange={(group) => openGroup("ai", group)} />
        <div className="editor-group" hidden={openGroups.ai !== "characters"}>
          <CharacterGallery {...characterGallery} />
        </div>
        <div className="editor-group" hidden={openGroups.ai !== "edit"}>
          <EditorAgent context={editorAgentContext} disabledReason={editorAgentDisabledReason} onApply={onApplyEditorAgentActions} />
        </div>
        <div className="editor-group" hidden={openGroups.ai !== "insights"}>
          <TranscriptAnalysisPanel transcriptText={transcriptText} />
        </div>
      </div>

      <div className="editor-tab-content" id="editor-panel-settings" role="tabpanel" aria-labelledby="editor-tab-settings" tabIndex={0} hidden={activeTab !== "settings"}>
        <section id="tool-project" className="editor-section">
          <div className="section-heading"><span className="section-icon coral"><Crop size={15} /></span><div><h3>Project & video</h3><p>The shape and picture of your finished video.</p></div></div>
          <label className="field-label" htmlFor="video-aspect-ratio">Output aspect ratio</label>
          <div className="select-wrap">
            <select id="video-aspect-ratio" value={videoTransform.aspectRatio} onFocus={onTransformEditStart} onChange={(event) => onVideoTransformChange({ ...videoTransform, aspectRatio: event.target.value as VideoTransform["aspectRatio"] })}>
              <option value="auto">Original / project default</option>
              <option value="9:16">9:16 · Shorts / Reels</option>
              <option value="16:9">16:9 · Widescreen</option>
              <option value="1:1">1:1 · Square</option>
              <option value="4:5">4:5 · Portrait feed</option>
            </select>
          </div>
          <div className="editor-settings-list">
          <div className="editor-setting-row">
            <div className="editor-setting-copy"><strong id="video-picture-title">Video picture</strong><small>Show or hide the video in your edit.</small></div>
            <button type="button" className="setting-switch" role="switch" aria-labelledby="video-picture-title" aria-checked={!videoDisabled} onClick={onVideoDisableToggle} />
          </div>
          </div>
        </section>
        <section className="editor-section">
          <div className="section-heading"><span className="section-icon mint"><Download size={15} /></span><div><h3>Output & export</h3><p>Recordings and edited exports use the same file type.</p></div></div>
          <p className="caption-list-hint">Current format: {outputFormat.toUpperCase()}</p>
          <button type="button" className="tool-link" onClick={() => onToolAction("recorder")}>Change format in the recorder <ChevronRight size={11} /></button><button type="button" className="tool-link" onClick={() => onToolAction("export")}>Export <ChevronRight size={11} /></button>
        </section>
        <section className="editor-section">
          <div className="section-heading"><span className="section-icon amber"><CircleHelp size={15} /></span><div><h3>App</h3><p>Languages are under Captions.</p></div></div><button type="button" className="tool-link" onClick={() => onToolAction("help")}>Help center <ChevronRight size={11} /></button>
        </section>
      </div>

    </aside>
  );
}
