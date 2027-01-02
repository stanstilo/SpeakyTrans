import { waitForDurationScan } from "./lib/mediaDuration";
import { playMedia } from "./lib/playMedia";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine, ArrowLeft, ChevronDown, CircleHelp, Clapperboard, Download, FileText, Film, FolderOpen, LogOut,
  Globe2, Monitor, MoreHorizontal, Pause, PictureInPicture2, Play, RotateCcw, Settings2, Share2, Sparkles, Subtitles, Trash2, Video, X,
} from "lucide-react";
import { CAMERA_ZOOM_LEVELS, RECORDING_SOURCES, type CameraCorner, type RecordingSource } from "./lib/screenCapture";
import { CaptionTimeline, type TimelineSelection } from "./components/CaptionTimeline";
import { AuthPage } from "./components/AuthPage";
import { EditorPanel } from "./components/EditorPanel";
import { ExportPage } from "./components/ExportPage";
import { InfoPage } from "./components/InfoPage";
import { ShareLinkDialog } from "./components/ShareLinkDialog";
import { StudioSidebar } from "./components/StudioSidebar";
import { TemplatesPage } from "./components/TemplatesPage";
import { VideoCanvas } from "./components/VideoCanvas";
import { VideoLibrary } from "./components/VideoLibrary";
import { useMediaStudio } from "./hooks/useMediaStudio";
import { useVoiceoverTrack } from "./hooks/useVoiceoverTrack";
import { captionsToSrt, captionsToText } from "./lib/captions";
import { useVoiceCapture } from "./hooks/useVoiceCapture";
import type { ToolAction } from "./lib/toolCatalog";
import type { VoiceUse } from "./components/VoiceRecorder";
import { createDefaultCaptionCustomization } from "./lib/captionText";
import { getTranslationLanguageCode, TRANSLATION_LANGUAGES } from "./lib/languages";
import { APP_PATHS, getAppView, type AppView } from "./lib/routes";
import { TemplateDialog, type TemplateRequest } from "./components/TemplateDialog";
import { generateMusic, getLoopSeconds } from "./lib/generateMusic";
import { keepLevelsFor } from "./lib/videoEffects";
import { generateSyncedVoiceover } from "./lib/syncVoiceover";
import { atRecordedTime, followVoice, getCaptionShifts, type SpokenTiming } from "./lib/captionTiming";
import { matchPicture, matchPreview, pictureAt, voiceAt, type PicturePoint } from "./lib/pictureTiming";
import { getCharacter } from "./lib/characters";
import type { TimelineVoice } from "./lib/characterSwap";
import type { CharacterProgress, CharacterRequest } from "./components/CharacterGallery";
import { TEMPLATE_OVERLAY_PREFIX, buildMontage, buildTalkOverlays, getMontageDuration, getTemplateSpots, type VideoTemplate } from "./lib/templates";
import { getVideoOutputSize } from "./lib/videoTransform";
import { translateCaption } from "./lib/translate";
import { renderEditedVideo } from "./lib/renderEditedVideo";
import { mergeVideos } from "./lib/mergeVideos";
import { generateSoundEffect, type SoundEffectPreset } from "./lib/generateSoundEffect";
import { normalizeVideoTransform } from "./lib/videoTransform";
import { extractAudioFromVideo } from "./lib/extractAudioFromVideo";
import { transcribeRecording } from "./lib/transcribe";
import type { VideoTranscodeProgress } from "./lib/transcodeVideo";
import {
  captionsFromSource, clipSpeed, createShift, fitToFile, getTimelineTime, hasSpeedChange, insertClip, isArranged, layoutDuration,
  limitToSource, resolveTimelineSeek, setClockSegments,
} from "./lib/clipLayout";
import { MAX_CAPTION_SPEECH_SEGMENTS, separateAudioStem } from "./lib/voiceApi";
import type { AiMediaTask } from "./lib/mediaGeneration";
import type { EditorAgentAction } from "./lib/editorAgent";
import { openRecordingOverlay, type RecordingOverlayHandle } from "./lib/recordingOverlay";
import { revokeHostedVideo, uploadRecordingForSharing, type HostedVideoLink } from "./lib/sharing";
import {
  AUDIO_TRACK_NAMES,
  createId, findCaptionAt, findVoiceClipAt, resolvePlayableTime, sortCaptions,
} from "./lib/timeline";
import {
  continueAudio, detachedAudioClips, extractVideoSound, followPicture, hasLooseAudio, isDetachedAudioInPlace, renderAudioClips, renderMergedAudio,
} from "./lib/detachedAudio";
import { getDefaultMediaSize, readOverlayMedia, retimeOverlay, SCENE_DEFAULT_DURATION } from "./lib/visualOverlays";
import { getVideoAspectRatio } from "./lib/videoTransform";
import { describeEdits, detachedWholeVideo, editedPreviewKey, editSignature, hasEdits } from "./lib/savedEdits";
import { EditedPlayer } from "./components/EditedPlayer";
import { followPlayback, playOnAfterFileEnd, syncTrackAudio } from "./lib/playback";
import { useEditedPreviews, type EditedPreview } from "./hooks/useEditedPreviews";
import { DEFAULT_VIDEO_COLOR_GRADE, DEFAULT_VIDEO_TRANSFORM, type AudioTimelineTrack, type Caption, type FootageChanges, type HiddenTracks, type RecordedVideo, type RecordedVideoEdits, type SceneId, type ScenePlacement, type VideoColorGrade, type VideoEffectId, type VideoSegment, type VideoTransform, type VideoTransition, type VisualOverlay, type VoiceoverClip, type VoiceoverSelection, type VoiceoverTrack } from "./types";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "./lib/supabase";
import type { User } from "@supabase/supabase-js";


function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function seekVideoToTime(video: HTMLVideoElement, time: number) {
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener("loadedmetadata", onMetadata);
        video.removeEventListener("error", onError);
      };
      const onMetadata = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error(video.error?.message || "The video could not load its transcript timing."));
      };
      video.addEventListener("loadedmetadata", onMetadata, { once: true });
      video.addEventListener("error", onError, { once: true });
    });
  }
  if (Math.abs(video.currentTime - time) <= 0.01) return;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(video.error?.message || "The video could not seek to its transcript timing."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    try {
      video.currentTime = time;
      if (!video.seeking && Math.abs(video.currentTime - time) <= 0.01) onSeeked();
    } catch (caught) {
      cleanup();
      reject(caught instanceof Error ? caught : new Error("The video could not seek to its transcript timing."));
    }
  });
}

/** True when two recognizer texts are the same spoken line (interim text grows/revises but keeps its opening). */
function isSameUtterance(first: string, second: string): boolean {
  const opening = (text: string) => text.trim().toLowerCase().split(/\s+/).slice(0, 2).join(" ");
  const a = opening(first);
  const b = opening(second);
  return Boolean(a && b) && (a.startsWith(b) || b.startsWith(a));
}

function timestamp(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

type EditSnapshot = {
  captions: Caption[];
  segments: VideoSegment[];
  transitions: VideoTransition[];
  overlays: VisualOverlay[];
  videoEffects: VideoEffectId[];
  videoTransform: VideoTransform;
  colorGrade: VideoColorGrade;
  voice: { trackId: string; clips: VoiceoverClip[] } | null;
  auxiliaryAudio: { trackId: string; clips: VoiceoverClip[] }[];
};

/** Everything needed to bring a project back after another video replaced it. */
type ProjectSnapshot = {
  recordingId: string | null;
  mediaFile: File | null;
  mediaName: string;
  title: string;
  duration: number;
  time: number;
  /** The browser can't play the original file, so it is converted again (and the edits reapplied) when restored. */
  converted: boolean;
  edit: EditSnapshot;
  history: { past: EditSnapshot[]; future: EditSnapshot[] };
  voice: VoiceoverTrack | null;
  music: VoiceoverTrack | null;
  soundEffects: VoiceoverTrack | null;
  sourceAudio: VoiceoverTrack | null;
  cleanedAudioBlob: Blob | null;
  captionStyle: ReturnType<typeof useMediaStudio>["captionStyle"];
  captionCustomization: ReturnType<typeof useMediaStudio>["captionCustomization"];
  videoFilter: ReturnType<typeof useMediaStudio>["videoFilter"];
  sourceLanguage: string;
  targetLanguage: string;
  translationEnabled: boolean;
  bilingualCaptions: boolean;
  originalVolume: number;
  masterVolume: number;
  audioDucking: boolean;
  videoDisabled: boolean;
  clipAudioMuted: boolean;
  hiddenTracks: HiddenTracks;
};

const HISTORY_LIMIT = 100;
/** How many replaced projects can be brought back with undo. */
const PROJECT_HISTORY_LIMIT = 5;
/** Keystrokes closer together than this are undone as one step. */
const TEXT_EDIT_GROUP_MS = 1500;

const STUDIO_CLEARED_KEY = "speakytrans-studio-cleared";

/** Remembers across refreshes that the studio was cleared, so the last recording isn't opened again. */
function setStudioCleared(cleared: boolean) {
  try {
    if (cleared) localStorage.setItem(STUDIO_CLEARED_KEY, "1");
    else localStorage.removeItem(STUDIO_CLEARED_KEY);
  } catch {
    // Without browser storage the studio still clears; it just isn't remembered.
  }
}

function wasStudioCleared(): boolean {
  try {
    return localStorage.getItem(STUDIO_CLEARED_KEY) !== null;
  } catch {
    return false;
  }
}

const NO_TRANSITIONS: VideoTransition[] = [];
const NO_OVERLAYS: VisualOverlay[] = [];

function App() {
  const studio = useMediaStudio();
  const voiceover = useVoiceoverTrack();
  const musicTrack = useVoiceoverTrack();
  const soundEffectsTrack = useVoiceoverTrack();
  /** The video's own sound once extracted. While it exists the video clip itself is silent. */
  const sourceAudioTrack = useVoiceoverTrack();
  const [mergingAudio, setMergingAudio] = useState(false);
  const voiceCapture = useVoiceCapture(studio.sourceLanguage);
  const voiceRecording = voiceCapture.status === "starting" || voiceCapture.status === "recording";
  const captureStateRef = useRef(studio.captureState);
  captureStateRef.current = studio.captureState;
  const location = useLocation();
  const navigate = useNavigate();
  const activeView = getAppView(location.pathname) ?? "Studio";
  const [projectTitle, setProjectTitle] = useState("Untitled video");
  const [chosenTemplate, setChosenTemplate] = useState<VideoTemplate | null>(null);
  /** The video that gets captions by itself once it has loaded, because a template needs them. */
  const [autoCaptionUrl, setAutoCaptionUrl] = useState("");
  /** A finished template plays by itself once it has loaded, because its first frame is often still dark. */
  const [autoPlayUrl, setAutoPlayUrl] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaName, setMediaName] = useState("");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [convertedMedia, setConvertedMedia] = useState<{ sourceUrl: string; url: string } | null>(null);
  const [videoTranscodeProgress, setVideoTranscodeProgress] = useState<{
    sourceUrl: string;
    progress: VideoTranscodeProgress;
  } | null>(null);
  const transcodeAbortRef = useRef<AbortController | null>(null);
  const transcodeSourceUrlRef = useRef<string | null>(null);
  const convertedMediaUrlRef = useRef("");
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const [loadedRecordingId, setLoadedRecordingId] = useState<string | null>(null);
  const [timelineTime, setTimelineTime] = useState(0);
  const [mediaDurationSeconds, setMediaDurationSeconds] = useState(0);
  const [segments, setSegments] = useState<VideoSegment[]>([]);
  const [transitions, setTransitions] = useState<VideoTransition[]>([]);
  const [visualOverlays, setVisualOverlays] = useState<VisualOverlay[]>([]);
  /** Increases on every overlay click, so the editor panel opens even when that overlay was already selected. */
  const [overlaySelectRequest, setOverlaySelectRequest] = useState(0);
  /** Increases whenever the user asks to edit an overlay's text, so the editor panel can focus it. */
  const [overlayEditRequest, setOverlayEditRequest] = useState(0);
  const [overlayAssetUrls, setOverlayAssetUrls] = useState<Record<string, string>>({});
  const overlayUrlsRef = useRef(new Map<Blob, string>());
  const [originalVolume, setOriginalVolume] = useState(1);
  const [masterVolume, setMasterVolume] = useState(1);
  const [audioDucking, setAudioDucking] = useState(false);
  const [videoDisabled, setVideoDisabled] = useState(false);
  const [clipAudioMuted, setClipAudioMuted] = useState(false);
  const [hiddenTracks, setHiddenTracks] = useState<HiddenTracks>({});
  const [videoEffects, setVideoEffects] = useState<VideoEffectId[]>([]);
  const [videoTransform, setVideoTransform] = useState<VideoTransform>(DEFAULT_VIDEO_TRANSFORM);
  const [colorGrade, setColorGrade] = useState<VideoColorGrade>(DEFAULT_VIDEO_COLOR_GRADE);
  const [extractingAudio, setExtractingAudio] = useState(false);
  const [videoTranscriptionStage, setVideoTranscriptionStage] = useState<"extracting" | "transcribing" | null>(null);
  const [cleanedAudioBlob, setCleanedAudioBlob] = useState<Blob | null>(null);
  const [cleanedAudioUrl, setCleanedAudioUrl] = useState("");
  const [cleanAudioProgress, setCleanAudioProgress] = useState<number | null>(null);
  const [isCleaningAudio, setIsCleaningAudio] = useState(false);
  const [cleanAudioError, setCleanAudioError] = useState("");
  const [voiceSeparationInProgress, setVoiceSeparationInProgress] = useState(false);
  const [selection, setSelection] = useState<TimelineSelection>(null);
  const [focusCaptionId, setFocusCaptionId] = useState<number | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVoiceTrackPlaying, setIsVoiceTrackPlaying] = useState(false);
  const [floatingOverlayOpen, setFloatingOverlayOpen] = useState(false);
  const [editedExportProgress, setEditedExportProgress] = useState<number | null>(null);
  const [targetLanguage, setTargetLanguage] = useState("es");
  const [translationEnabled, setTranslationEnabled] = useState(false);
  /** Spoken text on top, translation underneath. Only applies while translation is on. */
  const [bilingualCaptions, setBilingualCaptions] = useState(false);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [liveCaptionTranslation, setLiveCaptionTranslation] = useState<{ source: string; text: string } | null>(null);
  const [liveTranslationLoading, setLiveTranslationLoading] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [aiVoicePreviewPlaying, setAiVoicePreviewPlaying] = useState(false);
  /** How the video has to run to keep up with an AI voice that isn't attached yet. */
  const aiVoicePreviewPointsRef = useRef<PicturePoint[] | null>(null);
  const [automaticDubRequest, setAutomaticDubRequest] = useState<{ recordingId: string; voice: VoiceoverSelection } | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authInitializationError, setAuthInitializationError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState("");
  const [toastUndo, setToastUndo] = useState<EditSnapshot | null>(null);
  /** The replaced project the current toast offers to bring back. */
  const [toastProjectUndo, setToastProjectUndo] = useState<ProjectSnapshot | null>(null);
  const [toastConfirmation, setToastConfirmation] = useState<{ id: string; message: string; confirmLabel: string } | null>(null);
  const [effectsRequest, setEffectsRequest] = useState(0);
  const [transitionPickerRequest, setTransitionPickerRequest] = useState(0);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [revertTargetId, setRevertTargetId] = useState<string | null>(null);
  const [isReverting, setIsReverting] = useState(false);
  const editedPreviews = useEditedPreviews();
  /** The recording playing with its edits in the library. */
  const [playingRecordingId, setPlayingRecordingId] = useState<string | null>(null);
  /** Changes when the open recording's edits were replaced from outside the editor and must be loaded again. */
  const [editsReloadCount, setEditsReloadCount] = useState(0);
  /** The open video's length, while its edits are reloaded without the file itself changing. */
  const reloadDurationRef = useRef(0);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [sharingRecordingId, setSharingRecordingId] = useState<string | null>(null);
  const [shareUploadProgress, setShareUploadProgress] = useState(0);
  const [shareLinks, setShareLinks] = useState<Record<string, HostedVideoLink>>({});
  const [activeShare, setActiveShare] = useState<{ recordingId: string; title: string; link: HostedVideoLink } | null>(null);
  const translationRequests = useRef(new Map<number, AbortController>());
  const liveTranslationRequest = useRef<AbortController | null>(null);
  /** Translations already fetched, keyed by `source|target|text`, so finished lines reuse what live speech got. */
  const translationCache = useRef(new Map<string, string>());
  /** Newest live speech text plus the language pair it should be translated with. */
  const liveTranslationTarget = useRef({ text: "", source: "", target: "" });
  const toastTimer = useRef<number | null>(null);
  const toastConfirmationResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const voiceoverAudioRef = useRef<HTMLAudioElement>(null);
  const additionalAudioRefs = useRef(new Map<string, HTMLAudioElement>());
  const aiVoicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const aiVoicePreviewUrlRef = useRef("");
  const aiVoicePreviewStartRef = useRef(0);
  const aiVoicePreviewRequestIdRef = useRef(0);
  const aiVoicePreviewPendingRef = useRef(false);
  const selectedAiVoiceRef = useRef<VoiceoverSelection | null>(null);
  const selectedAiVoicePlaybackRef = useRef<(() => Promise<void>) | null>(null);
  const automaticDubAttemptedRef = useRef(new Set<string>());
  const cleanAudioAbortRef = useRef<AbortController | null>(null);
  const recordingOverlayRef = useRef<RecordingOverlayHandle | null>(null);
  const overlayRecordingStartedRef = useRef(false);
  const voicePlaybackClipIdRef = useRef<string | null>(null);
  const previousRecordingCount = useRef(0);
  const openedAtRef = useRef(Date.now());
  const mediaDurationRef = useRef(mediaDurationSeconds);
  mediaDurationRef.current = mediaDurationSeconds;
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const arranged = isArranged(segments);
  const timelineDuration = layoutDuration(segments, mediaDurationSeconds);
  const [clipImportProgress, setClipImportProgress] = useState<number | null>(null);
  const [characterProgress, setCharacterProgress] = useState<CharacterProgress | null>(null);
  const [characterError, setCharacterError] = useState("");
  /** The character in an uploaded video that isn't a saved recording. `url` is the video it belongs to. */
  const [uploadSwap, setUploadSwap] = useState<FootageChanges & { url: string } | null>(null);
  const clipImportAbortRef = useRef<AbortController | null>(null);
  /** Set while the project's file is swapped for one with an added clip, so the edits aren't reset. */
  /** Where the playhead goes once a newly loaded file is ready. The file's first frame may belong to a later clip. */
  const loadSeekRef = useRef<number | null>(null);
  const sourceSwapRef = useRef<{ url: string; duration: number; startAt: number } | null>(null);
  const transitionsRef = useRef(transitions);
  const shownTransitions = hiddenTracks.transitions ? NO_TRANSITIONS : transitions;
  transitionsRef.current = shownTransitions;
  // After merging or undoing, the audio stays loaded so redo works, but it is no longer part of the edit.
  const extractedAudio = sourceAudioTrack.track
    && (sourceAudioTrack.track.clips.length > 0 || segments.some((segment) => segment.audioDetached)) ? sourceAudioTrack.track : null;
  const additionalAudioTracks = useMemo<AudioTimelineTrack[]>(() => [
    ...(extractedAudio ? [{ ...extractedAudio, kind: "source" as const }] : []),
    ...(musicTrack.track ? [{ ...musicTrack.track, kind: "music" as const }] : []),
    ...(soundEffectsTrack.track ? [{ ...soundEffectsTrack.track, kind: "effects" as const }] : []),
  ], [musicTrack.track, soundEffectsTrack.track, extractedAudio]);
  const historyRef = useRef<{ past: EditSnapshot[]; future: EditSnapshot[] }>({ past: [], future: [] });
  /** Projects replaced by an upload, so undo and redo can switch between them. */
  const projectHistoryRef = useRef<{ past: ProjectSnapshot[]; future: ProjectSnapshot[] }>({ past: [], future: [] });
  /** The source file the project history belongs to. Opening anything else clears that history. */
  const projectSourceRef = useRef("");
  const projectRestoreRef = useRef<{ sourceUrl: string; project: ProjectSnapshot } | null>(null);
  const textEditSession = useRef<{ id: number; at: number } | null>(null);
  const editStateRef = useRef<EditSnapshot>({ captions: [], segments: [], transitions: [], overlays: [], videoEffects: [], videoTransform: DEFAULT_VIDEO_TRANSFORM, colorGrade: DEFAULT_VIDEO_COLOR_GRADE, voice: null, auxiliaryAudio: [] });
  editStateRef.current = {
    captions: studio.captions,
    segments,
    transitions,
    overlays: visualOverlays,
    videoEffects,
    videoTransform,
    colorGrade,
    voice: voiceover.track ? { trackId: voiceover.track.id, clips: voiceover.track.clips } : null,
    auxiliaryAudio: additionalAudioTracks.map((track) => ({ trackId: track.id, clips: track.clips })),
  };
  const selectedRecording = studio.recordings.find((recording) => recording.id === selectedRecordingId) ?? null;
  // Adding to a track that is switched off turns it back on, so the new item is visible.
  const trackCountsRef = useRef<{ project: string | null; captions: number; overlays: number; transitions: number } | null>(null);
  useEffect(() => {
    const previous = trackCountsRef.current;
    const counts = { project: loadedRecordingId, captions: studio.captions.length, overlays: visualOverlays.length, transitions: transitions.length };
    trackCountsRef.current = counts;
    if (!previous || previous.project !== counts.project) return;
    (["captions", "overlays", "transitions"] as const).forEach((track) => {
      if (counts[track] > previous[track]) setHiddenTracks((current) => (current[track] ? { ...current, [track]: false } : current));
    });
  }, [loadedRecordingId, studio.captions.length, visualOverlays.length, transitions.length]);
  const recordingsRef = useRef(studio.recordings);
  recordingsRef.current = studio.recordings;
  const selectedRecordingIdRef = useRef<string | null>(selectedRecording?.id ?? null);
  selectedRecordingIdRef.current = selectedRecording?.id ?? null;
  /** Whether the open recording's latest edits have reached browser storage. */
  const [editSaveState, setEditSaveState] = useState<"saved" | "saving" | "failed">("saved");
  /** The last finished render, so downloading or sharing it again doesn't render again. */
  const renderedRecordingRef = useRef<{ key: string; source: Blob; blob: Blob } | null>(null);
  /** Which version of a recording its share link shows. */
  const sharedVersionsRef = useRef(new Map<string, string>());
  const pendingEditSaveRef = useRef<{ recordingId: string; edits: RecordedVideoEdits } | null>(null);
  const activeSourceUrl = selectedRecording?.sourcePreviewUrl ?? selectedRecording?.previewUrl ?? mediaUrl;
  const activeSourceUrlRef = useRef(activeSourceUrl);
  activeSourceUrlRef.current = activeSourceUrl;
  const activeMediaUrl = convertedMedia?.sourceUrl === activeSourceUrl ? convertedMedia.url : activeSourceUrl;
  const activeMediaUrlRef = useRef(activeMediaUrl);
  activeMediaUrlRef.current = activeMediaUrl;
  // Screen recordings keep their own shape; camera recordings and uploads use the 9:16 frame.
  const previewOrientation = studio.captureState === "starting" || studio.captureState === "recording" || studio.captureState === "paused"
    ? studio.recordingSource === "camera" ? "portrait" : studio.captureOrientation
    : selectedRecording?.orientation ?? "portrait";

  const navigateToView = useCallback((view: AppView) => {
    setIsExportMenuOpen(false);
    navigate(APP_PATHS[view]);
  }, [navigate]);

  /** Pass the snapshot saved just before an edit to offer an Undo button for that edit. */
  const notify = useCallback((message: string, undoSnapshot: EditSnapshot | null = null, undoProject: ProjectSnapshot | null = null) => {
    setToast(message);
    setToastUndo(undoSnapshot);
    setToastProjectUndo(undoProject);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      toastTimer.current = null;
      setToast("");
      setToastUndo(null);
      setToastProjectUndo(null);
    }, undoSnapshot || undoProject ? 8000 : 3800);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
    setToast("");
    setToastUndo(null);
    setToastProjectUndo(null);
  }, []);

  const settleToastConfirmation = useCallback((confirmed: boolean) => {
    const resolve = toastConfirmationResolver.current;
    if (!resolve) return;
    toastConfirmationResolver.current = null;
    setToastConfirmation(null);
    resolve(confirmed);
  }, []);

  /** Asks a yes/no question in a toast that stays open until it is answered. A newer question cancels the older one. */
  const confirmWithToast = useCallback((message: string, confirmLabel: string) => {
    settleToastConfirmation(false);
    return new Promise<boolean>((resolve) => {
      toastConfirmationResolver.current = resolve;
      setToastConfirmation({ id: createId(), message, confirmLabel });
    });
  }, [settleToastConfirmation]);

  // Unlike window.confirm, a toast doesn't block the app, so cancel the question if what it refers to changes.
  const isExportingEdit = editedExportProgress !== null;
  useEffect(() => () => settleToastConfirmation(false), [
    activeMediaUrl, activeView, extractingAudio, isExportingEdit, selectedRecordingId, settleToastConfirmation,
    studio.captureState, studio.isTranscribing, videoTranscriptionStage, voiceRecording,
  ]);

  const openFloatingRecordingOverlay = useCallback(async () => {
    if (recordingOverlayRef.current) return;
    let overlay: RecordingOverlayHandle | null = null;
    try {
      overlay = await openRecordingOverlay({
        cameraStream: studio.cameraPreviewStream,
        cameraCorner: studio.cameraCorner,
        cameraPosition: studio.cameraPosition,
        onCameraPositionChange: studio.setCameraPosition,
        onClose: () => {
          if (!overlay || recordingOverlayRef.current === overlay) {
            recordingOverlayRef.current = null;
            setFloatingOverlayOpen(false);
          }
        },
        onError: (message) => notify(message),
      });
      recordingOverlayRef.current = overlay;
      overlay.setStatus(studio.captureState);
      setFloatingOverlayOpen(true);
    } catch (error) {
      notify(error instanceof Error
        ? error.message
        : "Could not open the floating camera overlay. Allow pop-up windows and try again.");
    }
  }, [
    notify, studio.cameraCorner, studio.cameraPosition, studio.cameraPreviewStream,
    studio.captureState, studio.setCameraPosition,
  ]);

  useEffect(() => {
    const overlay = recordingOverlayRef.current;
    if (!overlay) return;
    overlay.setCameraStream(studio.cameraPreviewStream);
    overlay.setStatus(studio.captureState);
    if (studio.captureState === "recording" || studio.captureState === "paused") {
      overlayRecordingStartedRef.current = true;
    } else if (studio.captureState === "idle" && overlayRecordingStartedRef.current) {
      overlayRecordingStartedRef.current = false;
      overlay.close();
    }
  }, [studio.cameraPreviewStream, studio.captureState]);

  useEffect(() => () => {
    recordingOverlayRef.current?.close();
    recordingOverlayRef.current = null;
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setAuthUser(session?.user ?? null);
      setAuthLoading(false);
      setAuthInitializationError("");
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthInitializationError(`Could not restore your sign-in: ${error.message}`);
      setAuthUser(data.session?.user ?? null);
      setAuthLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthInitializationError(error instanceof Error ? `Could not restore your sign-in: ${error.message}` : "Could not restore your sign-in.");
      setAuthLoading(false);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase || signingOut) return;
    if (studio.captureState !== "idle" || voiceRecording) {
      notify("Stop active video and voiceover recordings before signing out.");
      return;
    }
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      navigate(APP_PATHS.Auth, { replace: true });
    } catch (error) {
      notify(error instanceof Error ? `Could not sign out: ${error.message}` : "Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }, [navigate, notify, signingOut, studio.captureState, voiceRecording]);

  const checkpoint = useCallback(() => {
    const history = historyRef.current;
    history.past.push(editStateRef.current);
    if (history.past.length > HISTORY_LIMIT) history.past.shift();
    history.future = [];
    projectHistoryRef.current.future = [];
    setHistoryVersion((version) => version + 1);
  }, []);

  const resetHistory = useCallback(() => {
    historyRef.current = { past: [], future: [] };
    textEditSession.current = null;
    setHistoryVersion((version) => version + 1);
  }, []);

  const restoreSnapshot = useCallback((snapshot: EditSnapshot) => {
    studio.loadCaptions(snapshot.captions);
    setSegments(snapshot.segments);
    setTransitions(snapshot.transitions);
    setVisualOverlays(snapshot.overlays);
    setVideoEffects(snapshot.videoEffects);
    setVideoTransform(snapshot.videoTransform);
    setColorGrade(snapshot.colorGrade);
    if (snapshot.voice && voiceover.track?.id === snapshot.voice.trackId) voiceover.setClips(snapshot.voice.clips);
    if (!snapshot.auxiliaryAudio.some((item) => item.trackId === sourceAudioTrack.track?.id)) sourceAudioTrack.setClips([]);
    snapshot.auxiliaryAudio.forEach((item) => {
      if (musicTrack.track?.id === item.trackId) musicTrack.setClips(item.clips);
      if (soundEffectsTrack.track?.id === item.trackId) soundEffectsTrack.setClips(item.clips);
      if (sourceAudioTrack.track?.id === item.trackId) sourceAudioTrack.setClips(item.clips);
    });
    textEditSession.current = null;
  }, [musicTrack.setClips, musicTrack.track?.id, soundEffectsTrack.setClips, soundEffectsTrack.track?.id, sourceAudioTrack.setClips, sourceAudioTrack.track?.id, studio.loadCaptions, voiceover.setClips, voiceover.track?.id]);

  const captureProject = (): ProjectSnapshot | null => (!activeMediaUrl || (!selectedRecording && !mediaFile) ? null : {
    recordingId: selectedRecording?.id ?? null,
    mediaFile: selectedRecording ? null : mediaFile,
    mediaName,
    title: projectTitle,
    duration: mediaDurationSeconds,
    time: timelineTime,
    converted: activeMediaUrl !== activeSourceUrl,
    edit: editStateRef.current,
    history: historyRef.current,
    voice: voiceover.track,
    music: musicTrack.track,
    soundEffects: soundEffectsTrack.track,
    sourceAudio: sourceAudioTrack.track,
    cleanedAudioBlob,
    captionStyle: studio.captionStyle,
    captionCustomization: studio.captionCustomization,
    videoFilter: studio.videoFilter,
    sourceLanguage: studio.sourceLanguage,
    targetLanguage,
    translationEnabled,
    bilingualCaptions,
    originalVolume,
    masterVolume,
    audioDucking,
    videoDisabled,
    clipAudioMuted,
    hiddenTracks,
  });
  const captureProjectRef = useRef(captureProject);
  captureProjectRef.current = captureProject;

  /** Puts a whole project's edits in place. Its video must already be open, or be opening. */
  const applyProject = (project: ProjectSnapshot) => {
    const { edit } = project;
    // Tracks that were switched off stay off, even though their items reappear.
    trackCountsRef.current = null;
    historyRef.current = project.history;
    textEditSession.current = null;
    loadSeekRef.current = project.time;
    setTimelineTime(project.time);
    setMediaDurationSeconds(project.duration);
    studio.loadCaptions(edit.captions);
    // A new list, so the preview shows the right frame even when only the look changed.
    setSegments([...edit.segments]);
    setTransitions(edit.transitions);
    setVisualOverlays(edit.overlays);
    setVideoEffects(edit.videoEffects);
    setVideoTransform(edit.videoTransform);
    setColorGrade(edit.colorGrade);
    voiceover.loadTrack(project.voice);
    musicTrack.loadTrack(project.music);
    soundEffectsTrack.loadTrack(project.soundEffects);
    sourceAudioTrack.loadTrack(project.sourceAudio);
    setCleanedAudioBlob(project.cleanedAudioBlob);
    studio.setCaptionStyle(project.captionStyle);
    studio.setCaptionCustomization(project.captionCustomization);
    studio.setVideoFilter(project.videoFilter);
    studio.setSourceLanguage(project.sourceLanguage);
    setTargetLanguage(project.targetLanguage);
    setTranslationEnabled(project.translationEnabled);
    setBilingualCaptions(project.bilingualCaptions);
    setOriginalVolume(project.originalVolume);
    setMasterVolume(project.masterVolume);
    setAudioDucking(project.audioDucking);
    setVideoDisabled(project.videoDisabled);
    setClipAudioMuted(project.clipAudioMuted);
    setHiddenTracks(project.hiddenTracks);
    setSelection(null);
    setIsVideoPlaying(false);
    setIsVoiceTrackPlaying(false);
    voicePlaybackClipIdRef.current = null;
    setHistoryVersion((version) => version + 1);
  };

  /** Shows a project, loading its video first unless that is already open. */
  const openProject = (project: ProjectSnapshot, recording: RecordedVideo | null) => {
    cancelPendingTranslations();
    studio.videoRef.current?.pause();
    voiceoverAudioRef.current?.pause();
    setProjectTitle(project.title);
    studio.setMediaError("");
    setAutoCaptionUrl("");
    setAutoPlayUrl("");
    if (activeMediaUrl && (recording ? recording.id === selectedRecording?.id : !selectedRecording && project.mediaFile === mediaFile)) {
      applyProject(project);
      return activeSourceUrl;
    }
    const sourceUrl = recording ? recording.sourcePreviewUrl ?? recording.previewUrl : URL.createObjectURL(project.mediaFile!);
    // The edits are put back once the file has been swapped, in the effect that otherwise resets them.
    projectSourceRef.current = sourceUrl;
    projectRestoreRef.current = { sourceUrl, project };
    setMediaUrl(recording ? "" : sourceUrl);
    setMediaFile(project.mediaFile);
    setMediaName(project.mediaName);
    setSelectedRecordingId(project.recordingId);
    setHistoryVersion((version) => version + 1);
    return sourceUrl;
  };

  const isProjectBusy = () => studio.captureState !== "idle" || voiceRecording || studio.isTranscribing || videoTranscriptionStage !== null
    || editedExportProgress !== null || clipImportProgress !== null || characterProgress !== null || extractingAudio || mergingAudio
    || isCleaningAudio || voiceSeparationInProgress;

  /** Swaps the open project for the one before (or after) an upload replaced it. */
  const switchProject = (from: "past" | "future") => {
    const projects = projectHistoryRef.current;
    const target = projects[from][projects[from].length - 1];
    if (!target) return;
    if (isProjectBusy()) {
      notify("Wait for the current task to finish before switching back to the other video.");
      return;
    }
    const recording = target.recordingId ? studio.recordings.find((item) => item.id === target.recordingId) : null;
    if (target.recordingId ? !recording : !target.mediaFile) {
      projects[from].pop();
      setHistoryVersion((version) => version + 1);
      notify("That recording was deleted, so it can’t be brought back.");
      return;
    }
    const current = captureProject();
    projects[from].pop();
    if (current) projects[from === "past" ? "future" : "past"].push(current);
    openProject(target, recording ?? null);
    setHistoryVersion((version) => version + 1);
    notify(from === "past" ? "Previous video restored with its edits." : "Newer version opened again.");
  };
  const switchProjectRef = useRef(switchProject);
  switchProjectRef.current = switchProject;

  const undo = useCallback(() => {
    const history = historyRef.current;
    const previous = history.past.pop();
    if (!previous) {
      switchProjectRef.current("past");
      return;
    }
    history.future.push(editStateRef.current);
    restoreSnapshot(previous);
    setHistoryVersion((version) => version + 1);
  }, [restoreSnapshot]);

  const redo = useCallback(() => {
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next) {
      switchProjectRef.current("future");
      return;
    }
    history.past.push(editStateRef.current);
    restoreSnapshot(next);
    setHistoryVersion((version) => version + 1);
  }, [restoreSnapshot]);

  /** Moves the captions to an attached AI voice, or back to the recording. Undo doesn't remove the voice, so its steps move too. */
  const moveCaptionsToVoice = useCallback((spoken: SpokenTiming[] | null) => {
    const { captions } = editStateRef.current;
    const move = (items: Caption[]) => followVoice(items, spoken && getCaptionShifts(items, spoken));
    [...historyRef.current.past, ...historyRef.current.future].forEach((step) => { step.captions = move(step.captions); });
    if (spoken || captions.some((item) => item.voiceShift)) studio.loadCaptions(sortCaptions(move(captions)));
  }, [studio.loadCaptions]);

  const cancelPendingTranslations = useCallback(() => {
    translationRequests.current.forEach((request) => request.abort());
    translationRequests.current.clear();
    liveTranslationRequest.current?.abort();
    liveTranslationRequest.current = null;
    setTranslationLoading(false);
    setLiveTranslationLoading(false);
    setLiveCaptionTranslation(null);
  }, []);

  useEffect(() => () => {
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    transcodeAbortRef.current?.abort();
    transcodeAbortRef.current = null;
    if (convertedMediaUrlRef.current) URL.revokeObjectURL(convertedMediaUrlRef.current);
    convertedMediaUrlRef.current = "";
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    aiVoicePreviewAudioRef.current?.pause();
    aiVoicePreviewAudioRef.current = null;
    if (aiVoicePreviewUrlRef.current) URL.revokeObjectURL(aiVoicePreviewUrlRef.current);
    aiVoicePreviewUrlRef.current = "";
  }, [mediaUrl, selectedRecording?.id]);

  useEffect(() => {
    transcodeAbortRef.current?.abort();
    transcodeAbortRef.current = null;
    transcodeSourceUrlRef.current = null;
    setVideoTranscodeProgress(null);
    setConvertedMedia(null);
    if (convertedMediaUrlRef.current) URL.revokeObjectURL(convertedMediaUrlRef.current);
    convertedMediaUrlRef.current = "";
    return () => {
      transcodeAbortRef.current?.abort();
      transcodeAbortRef.current = null;
      if (convertedMediaUrlRef.current) URL.revokeObjectURL(convertedMediaUrlRef.current);
      convertedMediaUrlRef.current = "";
    };
  }, [activeSourceUrl]);

  useEffect(() => {
    const newest = studio.recordings[0];
    // A recording made just now always opens. Saved ones, restored on page load, stay closed if the studio was cleared.
    if (newest && studio.recordings.length > previousRecordingCount.current
      && (newest.createdAt >= openedAtRef.current || !wasStudioCleared())) {
      setSelectedRecordingId(newest.id);
    }
    previousRecordingCount.current = studio.recordings.length;
  }, [studio.recordings]);

  useEffect(() => {
    if (selectedRecording) setStudioCleared(false);
  }, [selectedRecording?.id]);

  useEffect(() => {
    if (!selectedRecording) {
      setLoadedRecordingId(null);
      setCleanedAudioBlob(null);
      setVisualOverlays([]);
      studio.setCaptionCustomization(createDefaultCaptionCustomization());
      setVideoDisabled(false);
      setClipAudioMuted(false);
      setHiddenTracks({});
      setVideoEffects([]);
      setVideoTransform(DEFAULT_VIDEO_TRANSFORM);
      setColorGrade(DEFAULT_VIDEO_COLOR_GRADE);
      setMasterVolume(1);
      setAudioDucking(false);
      musicTrack.loadTrack(null);
      soundEffectsTrack.loadTrack(null);
      sourceAudioTrack.loadTrack(null);
      voiceover.loadTrack(null);
      return;
    }

    const edits = selectedRecording.edits;
    studio.loadCaptions(edits?.captions ?? selectedRecording.captions ?? []);
    studio.setCaptionStyle(edits?.captionStyle ?? selectedRecording.captionStyle ?? "highlight");
    studio.setCaptionCustomization(edits?.captionCustomization ?? createDefaultCaptionCustomization());
    studio.setVideoFilter(edits?.videoFilter ?? selectedRecording.videoFilter ?? "none");
    studio.setSourceLanguage(edits?.sourceLanguage ?? "en-US");
    setOriginalVolume(edits?.originalVolume ?? 1);
    setMasterVolume(edits?.masterVolume ?? 1);
    setAudioDucking(Boolean(edits?.audioDucking));
    setVideoDisabled(Boolean(edits?.videoDisabled));
    setHiddenTracks(edits?.hiddenTracks ?? {});
    setClipAudioMuted(Boolean(edits?.clipAudioMuted ?? edits?.clipAudioDisabled) && !detachedWholeVideo(edits));
    setVideoEffects(edits?.videoEffects ?? []);
    setVideoTransform(normalizeVideoTransform(edits?.videoTransform));
    setColorGrade({ ...DEFAULT_VIDEO_COLOR_GRADE, ...edits?.colorGrade });
    setVisualOverlays(edits?.overlays ?? []);
    setCleanedAudioBlob(edits?.cleanedAudioBlob ?? null);
    musicTrack.loadTrack(edits?.audioTracks?.find((track) => track.kind === "music") ?? null);
    soundEffectsTrack.loadTrack(edits?.audioTracks?.find((track) => track.kind === "effects") ?? null);
    sourceAudioTrack.loadTrack(edits?.audioTracks?.find((track) => track.kind === "source") ?? null);
    setTranslationEnabled(edits?.translationEnabled ?? false);
    setBilingualCaptions(Boolean(edits?.translationEnabled && edits.bilingualCaptions));
    setTargetLanguage(edits?.targetLanguage ?? "es");
    voiceover.loadTrack(edits?.voiceover ?? null);
    setLoadedRecordingId(selectedRecording.id);
  }, [selectedRecording?.id, editsReloadCount, studio.loadCaptions, studio.setCaptionCustomization, studio.setCaptionStyle, studio.setVideoFilter, voiceover.loadTrack, musicTrack.loadTrack, soundEffectsTrack.loadTrack, sourceAudioTrack.loadTrack]);

  useEffect(() => {
    cleanAudioAbortRef.current?.abort();
    cleanAudioAbortRef.current = null;
    setCleanAudioProgress(null);
    setIsCleaningAudio(false);
    setCleanAudioError("");
    return () => cleanAudioAbortRef.current?.abort();
  }, [activeMediaUrl, selectedRecording?.id]);

  useEffect(() => {
    if (!cleanedAudioBlob) {
      setCleanedAudioUrl("");
      return;
    }
    const url = URL.createObjectURL(cleanedAudioBlob);
    setCleanedAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cleanedAudioBlob]);

  useEffect(() => {
    // Each file keeps one address while it is in use, so a playing video never reloads because of another edit.
    const known = overlayUrlsRef.current;
    const used = new Set<Blob>();
    const urls: Record<string, string> = {};
    visualOverlays.forEach(({ id, asset }) => {
      if (!asset) return;
      used.add(asset);
      let url = known.get(asset);
      if (!url) known.set(asset, url = URL.createObjectURL(asset));
      urls[id] = url;
    });
    known.forEach((url, asset) => {
      if (used.has(asset)) return;
      URL.revokeObjectURL(url);
      known.delete(asset);
    });
    setOverlayAssetUrls((current) => {
      const ids = Object.keys(urls);
      return ids.length === Object.keys(current).length && ids.every((id) => current[id] === urls[id]) ? current : urls;
    });
  }, [visualOverlays]);

  useEffect(() => () => {
    overlayUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    overlayUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    const swap = sourceSwapRef.current;
    sourceSwapRef.current = null;
    const sourceUrl = activeSourceUrlRef.current;
    if (swap && swap.url === activeMediaUrl) {
      projectSourceRef.current = sourceUrl;
      setMediaDurationSeconds(swap.duration);
      setTimelineTime(swap.startAt);
      loadSeekRef.current = swap.startAt;
      setIsVideoPlaying(false);
      setIsVoiceTrackPlaying(false);
      return;
    }
    if (projectSourceRef.current !== sourceUrl) {
      projectSourceRef.current = sourceUrl;
      projectHistoryRef.current = { past: [], future: [] };
    }
    clipImportAbortRef.current?.abort();
    const restore = projectRestoreRef.current;
    if (restore?.sourceUrl === sourceUrl) {
      const { project } = restore;
      // A file that needs converting loads twice: first the original, then the converted copy.
      if (!project.converted || activeMediaUrl !== sourceUrl) projectRestoreRef.current = null;
      applyProject(project);
      return;
    }
    projectRestoreRef.current = null;
    loadSeekRef.current = 0;
    setTimelineTime(0);
    setMediaDurationSeconds(0);
    setSegments([]);
    setTransitions([]);
    if (!selectedRecording) setVisualOverlays([]);
    setSelection(null);
    setIsVideoPlaying(false);
    setIsVoiceTrackPlaying(false);
    voicePlaybackClipIdRef.current = null;
    voiceoverAudioRef.current?.pause();
    resetHistory();
    // Recordings know their length, so the video track appears right away even if the
    // browser is slow (or fails) to report the file's duration.
    const knownDuration = reloadDurationRef.current || (selectedRecording?.durationSeconds ?? 0);
    reloadDurationRef.current = 0;
    if (knownDuration > 0) setMediaDurationSeconds(knownDuration);
    const savedSegments = selectedRecording?.edits?.segments;
    const savedTransitions = selectedRecording?.edits?.transitions;
    if (savedTransitions?.length) setTransitions(savedTransitions);
    if (savedSegments?.length) {
      setSegments(detachedWholeVideo(selectedRecording?.edits)
        ? savedSegments.map((segment) => ({ ...segment, audioDetached: true }))
        : savedSegments);
    } else if (knownDuration > 0) {
      setSegments([{ id: createId(), start: 0, end: knownDuration }]);
    }
  }, [activeMediaUrl, selectedRecording?.id, editsReloadCount, resetHistory]);

  // The video plays clips in timeline order, so it needs to know the current layout.
  useLayoutEffect(() => {
    if (studio.videoRef.current) setClockSegments(studio.videoRef.current, studio.captureState === "idle" ? segments : [], videoTransform.speed);
  });

  // Clips moved, were undone, or a new file loaded: show the frame that now belongs at the playhead.
  const timelineTimeRef = useRef(timelineTime);
  timelineTimeRef.current = timelineTime;
  useEffect(() => {
    const video = studio.videoRef.current;
    if (!video || !video.paused || !activeMediaUrl || studio.captureState !== "idle" || mediaDurationSeconds <= 0) return;
    let active = true;
    const show = async () => {
      // Moving the video while its length is being measured would give a wrong length.
      await waitForDurationScan(video);
      if (!active || !video.paused) return;
      const wanted = loadSeekRef.current ?? timelineTimeRef.current;
      loadSeekRef.current = null;
      const time = Math.min(wanted, layoutDuration(segments, mediaDurationSeconds));
      setTimelineTime(time);
      const source = resolveTimelineSeek(video, time);
      if (Math.abs(video.currentTime - source) > 0.001) video.currentTime = source;
    };
    void show();
    return () => { active = false; };
  }, [activeMediaUrl, mediaDurationSeconds, segments, studio.captureState, studio.videoRef]);

  useEffect(() => {
    if (
      !selectedRecording
      || loadedRecordingId !== selectedRecording.id
      || studio.captureState !== "idle"
    ) return;

    const edits: RecordedVideoEdits = {
      ...(mediaDurationSeconds > 0 ? { sourceDuration: mediaDurationSeconds } : {}),
      captions: studio.captions,
      segments,
      transitions,
      overlays: visualOverlays,
      voiceover: voiceover.track ? {
        id: voiceover.track.id,
        blob: voiceover.track.blob,
        name: voiceover.track.name,
        sourceDuration: voiceover.track.sourceDuration,
        volume: voiceover.track.volume,
        muted: voiceover.track.muted ?? false,
        clips: voiceover.track.clips,
      } : null,
      audioTracks: [
        ...(extractedAudio ? [{ id: extractedAudio.id, blob: extractedAudio.blob, name: extractedAudio.name, sourceDuration: extractedAudio.sourceDuration, volume: extractedAudio.volume, muted: extractedAudio.muted ?? false, clips: extractedAudio.clips, kind: "source" as const }] : []),
        ...(musicTrack.track ? [{ id: musicTrack.track.id, blob: musicTrack.track.blob, name: musicTrack.track.name, sourceDuration: musicTrack.track.sourceDuration, volume: musicTrack.track.volume, muted: musicTrack.track.muted ?? false, clips: musicTrack.track.clips, kind: "music" as const }] : []),
        ...(soundEffectsTrack.track ? [{ id: soundEffectsTrack.track.id, blob: soundEffectsTrack.track.blob, name: soundEffectsTrack.track.name, sourceDuration: soundEffectsTrack.track.sourceDuration, volume: soundEffectsTrack.track.volume, muted: soundEffectsTrack.track.muted ?? false, clips: soundEffectsTrack.track.clips, kind: "effects" as const }] : []),
      ],
      audioDucking,
      masterVolume,
      cleanedAudioBlob,
      captionStyle: studio.captionStyle,
      captionCustomization: studio.captionCustomization,
      videoFilter: studio.videoFilter,
      videoEffects,
      videoTransform,
      colorGrade,
      originalVolume,
      videoDisabled,
      clipAudioMuted,
      hiddenTracks,
      sourceLanguage: studio.sourceLanguage,
      translationEnabled,
      bilingualCaptions,
      targetLanguage,
    };
    const recordingId = selectedRecording.id;
    pendingEditSaveRef.current = { recordingId, edits };
    setEditSaveState("saving");
    const timer = window.setTimeout(() => {
      pendingEditSaveRef.current = null;
      void studio.persistRecordingEdits(recordingId, edits).then((saved) => {
        // A newer edit that is still waiting reports its own result.
        if (selectedRecordingIdRef.current === recordingId && !pendingEditSaveRef.current) setEditSaveState(saved ? "saved" : "failed");
      });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      const pending = pendingEditSaveRef.current;
      if (
        pending?.recordingId === recordingId
        && (selectedRecordingIdRef.current !== recordingId || captureStateRef.current !== "idle")
      ) {
        pendingEditSaveRef.current = null;
        void studio.persistRecordingEdits(pending.recordingId, pending.edits);
      }
    };
  }, [
    selectedRecording?.id, loadedRecordingId, editsReloadCount, mediaDurationSeconds, studio.captureState, studio.captions,
    studio.captionStyle, studio.captionCustomization, studio.videoFilter, studio.sourceLanguage, segments,
    transitions,
    visualOverlays,
    videoEffects,
    videoTransform,
    colorGrade,
    voiceover.track, cleanedAudioBlob, originalVolume, videoDisabled, clipAudioMuted, hiddenTracks, translationEnabled, bilingualCaptions, targetLanguage,
    musicTrack.track, soundEffectsTrack.track, extractedAudio, audioDucking, masterVolume,
    studio.persistRecordingEdits,
  ]);

  useEffect(() => () => {
    const pending = pendingEditSaveRef.current;
    if (!pending) return;
    pendingEditSaveRef.current = null;
    void studio.persistRecordingEdits(pending.recordingId, pending.edits);
  }, [studio.persistRecordingEdits]);

  // Drop the selection if the selected clip no longer exists (deleted, undone, or replaced).
  useEffect(() => {
    if (!selection) return;
    const exists = selection.kind === "caption"
      ? studio.captions.some((item) => item.id === selection.id)
      : selection.kind === "video"
        ? segments.some((item) => item.id === selection.id)
        : selection.kind === "overlay"
          ? visualOverlays.some((item) => item.id === selection.id)
          : selection.kind === "audio"
            ? additionalAudioTracks.some((track) => track.id === selection.trackId && track.clips.some((item) => item.id === selection.id))
          : Boolean(voiceover.track?.clips.some((item) => item.id === selection.id));
    if (!exists) setSelection(null);
  }, [selection, studio.captions, segments, visualOverlays, additionalAudioTracks, voiceover.track]);

  const voiceoverPreviewUrl = voiceover.track?.previewUrl;
  useEffect(() => {
    const audio = voiceoverAudioRef.current;
    if (!audio) return;
    audio.pause();
    audio.playbackRate = videoTransform.speed;
    if (voiceoverPreviewUrl) audio.src = voiceoverPreviewUrl;
    else {
      audio.removeAttribute("src");
      audio.load();
    }
  }, [voiceoverPreviewUrl, videoTransform.speed]);

  // Play whichever voiceover clip sits under the playhead, in sync with the video.
  useEffect(() => {
    const audio = voiceoverAudioRef.current;
    const track = voiceover.track;
    if (!audio) return;
    audio.muted = false;
    audio.volume = track?.muted ? 0 : (track?.volume ?? 1) * masterVolume;
    if (!track?.clips.length) {
      if (!audio.paused) audio.pause();
      if (isVoiceTrackPlaying) {
        setIsVoiceTrackPlaying(false);
        voicePlaybackClipIdRef.current = null;
      }
      return;
    }
    if (aiVoicePreviewPlaying) {
      audio.pause();
      return;
    }
    if (isVoiceTrackPlaying) return;
    const clip = findVoiceClipAt(track.clips, timelineTime);
    const desired = clip ? clip.offset + (timelineTime - clip.start) : 0;
    if (isVideoPlaying && clip) {
      if (Math.abs(audio.currentTime - desired) > 0.15) audio.currentTime = desired;
      if (audio.paused) {
        void playMedia(audio).catch((error: unknown) => {
          studio.setMediaError(error instanceof Error ? `Could not play the voiceover track: ${error.message}` : "Could not play the voiceover track.");
        });
      }
    } else {
      if (!audio.paused) audio.pause();
      if (clip && Math.abs(audio.currentTime - desired) > 0.05) audio.currentTime = desired;
    }
  }, [timelineTime, isVideoPlaying, isVoiceTrackPlaying, aiVoicePreviewPlaying, masterVolume, voiceover.track, studio.setMediaError]);

  useEffect(() => {
    const dialogueActive = Boolean(
      findVoiceClipAt(voiceover.track?.clips ?? [], timelineTime)
      || findCaptionAt(studio.captions, timelineTime),
    );
    additionalAudioTracks.forEach((track) => {
      const audio = additionalAudioRefs.current.get(track.id);
      if (!audio) return;
      audio.playbackRate = videoTransform.speed;
      audio.volume = track.muted
        ? 0
        : Math.min(1, track.volume * masterVolume
          * (audioDucking && track.kind === "music" && dialogueActive ? 0.25 : 1));
      syncTrackAudio(audio, track.clips, timelineTime, isVideoPlaying, (error) => {
        studio.setMediaError(error instanceof Error
          ? `Could not play ${AUDIO_TRACK_NAMES[track.kind].track.toLowerCase()}: ${error.message}`
          : `Could not play ${AUDIO_TRACK_NAMES[track.kind].track.toLowerCase()}.`);
      });
    });
  }, [
    additionalAudioTracks, audioDucking, isVideoPlaying, masterVolume, studio.captions,
    studio.setMediaError, timelineTime, videoTransform.speed, voiceover.track?.clips,
  ]);

  useEffect(() => {
    if (!aiVoicePreviewPlaying) return;
    const audio = aiVoicePreviewAudioRef.current;
    const video = studio.videoRef.current;
    if (!audio || !video) return;
    let frame = 0;
    let setRate = videoTransform.speed;
    const restoreRate = () => setClockSegments(video, segmentsRef.current, videoTransform.speed);
    const sync = () => {
      if (audio.ended) {
        restoreRate();
        return;
      }
      if (video.paused || video.ended) {
        frame = requestAnimationFrame(sync);
        return;
      }
      const now = getTimelineTime(video);
      const points = aiVoicePreviewPointsRef.current;
      if (points && !video.seeking) {
        // The voice sets the pace: the video speeds up or slows down so the mouth says the same words.
        const { from, speed } = pictureAt(points, aiVoicePreviewStartRef.current + audio.currentTime);
        if (Math.abs(from - now) < 1.5) {
          const rate = Math.max(0.07, Math.min(4, speed + (from - now) * 2)) * videoTransform.speed;
          if (Math.abs(rate - setRate) > 0.04) {
            setRate = rate;
            setClockSegments(video, segmentsRef.current, rate);
          }
          if (Math.abs(audio.playbackRate - videoTransform.speed) > 0.001) audio.playbackRate = videoTransform.speed;
          frame = requestAnimationFrame(sync);
          return;
        }
      }
      // The playhead was moved, so the voice goes there too.
      const expected = Math.max(0, (points ? voiceAt(points, now) : now) - aiVoicePreviewStartRef.current);
      // Small differences are caught up smoothly; a larger one, such as after the video stalls, needs a jump.
      if (expected < audio.duration && (video.seeking || Math.abs(expected - audio.currentTime) > 0.2)) {
        if (Math.abs(audio.currentTime - expected) > 0.2) audio.currentTime = expected;
        audio.playbackRate = videoTransform.speed;
      } else {
        const drift = expected - audio.currentTime;
        const correctedRate = Math.max(0.85, Math.min(1.15, videoTransform.speed * (1 + drift * 0.5)));
        if (Math.abs(audio.playbackRate - correctedRate) > 0.01) audio.playbackRate = correctedRate;
      }
      frame = requestAnimationFrame(sync);
    };
    frame = requestAnimationFrame(sync);
    return () => {
      cancelAnimationFrame(frame);
      restoreRate();
    };
  }, [aiVoicePreviewPlaying, studio.videoRef, videoTransform.speed]);

  // In audio-only projects, drive the timeline from the voiceover audio element.
  useEffect(() => {
    const audio = voiceoverAudioRef.current;
    const track = voiceover.track;
    if (!isVoiceTrackPlaying || isVideoPlaying || !audio || !track) return;
    let frame = 0;
    const tick = () => {
      const clip = track.clips.find((item) => item.id === voicePlaybackClipIdRef.current);
      if (!clip) {
        audio.pause();
        setIsVoiceTrackPlaying(false);
        voicePlaybackClipIdRef.current = null;
        return;
      }

      const clipEnd = clip.offset + clip.duration;
      if (audio.ended || audio.currentTime >= clipEnd - 0.015) {
        const nextClip = [...track.clips]
          .sort((first, second) => first.start - second.start)
          .find((item) => item.start >= clip.start + clip.duration - 0.001);
        if (nextClip) {
          voicePlaybackClipIdRef.current = nextClip.id;
          audio.currentTime = nextClip.offset;
          setTimelineTime(nextClip.start);
          if (audio.paused || audio.ended) {
            void playMedia(audio).catch((error: unknown) => {
              audio.pause();
              setIsVoiceTrackPlaying(false);
              studio.setMediaError(error instanceof Error ? `Could not play the voiceover track: ${error.message}` : "Could not play the voiceover track.");
            });
          }
          frame = requestAnimationFrame(tick);
          return;
        }
        audio.pause();
        setTimelineTime(clip.start + clip.duration);
        setIsVoiceTrackPlaying(false);
        voicePlaybackClipIdRef.current = null;
        return;
      }

      setTimelineTime(clip.start + Math.max(0, audio.currentTime - clip.offset));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isVoiceTrackPlaying, isVideoPlaying, studio.setMediaError, voiceover.track]);

  // While playing, follow the video every frame and skip over cut parts.
  useEffect(() => {
    const video = studio.videoRef.current;
    if (!isVideoPlaying || studio.captureState !== "idle" || !video) return;
    return followPlayback(video, () => ({ segments: segmentsRef.current, transitions: transitionsRef.current }), setTimelineTime);
  }, [isVideoPlaying, studio.captureState, studio.videoRef]);

  // The browser stops at the end of the file, but after rearranging that isn't always the last clip.
  useEffect(() => {
    const video = studio.videoRef.current;
    if (!video || !arranged || studio.captureState !== "idle") return;
    return playOnAfterFileEnd(video, () => ({ segments: segmentsRef.current, transitions: transitionsRef.current }), setTimelineTime);
  }, [activeMediaUrl, arranged, studio.captureState, studio.videoRef]);

  useEffect(() => {
    if (studio.captureState === "recording" || studio.captureState === "paused" || studio.captureState === "stopping") {
      setTimelineTime(studio.elapsedSeconds);
    }
  }, [studio.captureState, studio.elapsedSeconds]);

  useEffect(() => {
    if (!translationEnabled) return;
    const source = getTranslationLanguageCode(studio.sourceLanguage);
    if (source === targetLanguage) {
      setTranslationError("Choose a different language to translate these captions.");
      return;
    }

    const needsTranslation = (item: Caption) => Boolean(item.text.trim())
      && !(item.translation?.trim() && item.translationLanguage === targetLanguage)
      && !translationRequests.current.has(item.id);
    // Lines spoken live were usually translated already: apply those instantly.
    studio.captions.forEach((item) => {
      if (!needsTranslation(item)) return;
      const cached = translationCache.current.get(`${source}|${targetLanguage}|${item.text.trim()}`);
      if (cached) studio.updateCaptionTranslation(item.id, cached, targetLanguage);
    });
    const isLive = studio.captureState === "recording" || studio.captureState === "stopping";
    // Debounced so typing in a caption doesn't send a translation request per keystroke (not while recording).
    const debounce = window.setTimeout(() => studio.captions.forEach((item) => {
      if (!needsTranslation(item) || translationCache.current.has(`${source}|${targetLanguage}|${item.text.trim()}`)) return;
      const request = new AbortController();
      translationRequests.current.set(item.id, request);
      setTranslationLoading(true);
      setTranslationError("");
      void translateCaption(item.text, source, targetLanguage, request.signal)
        .then((translation) => {
          translationCache.current.set(`${source}|${targetLanguage}|${item.text.trim()}`, translation);
          if (translationRequests.current.get(item.id) === request) {
            studio.updateCaptionTranslation(item.id, translation, targetLanguage);
          }
        })
        .catch((error: unknown) => {
          if (!request.signal.aborted) {
            setTranslationError(error instanceof Error ? error.message : "Translation failed. Try again.");
          }
        })
        .finally(() => {
          if (translationRequests.current.get(item.id) === request) {
            translationRequests.current.delete(item.id);
            if (translationRequests.current.size === 0) setTranslationLoading(false);
          }
        });
    }), isLive ? 0 : 600);
    return () => window.clearTimeout(debounce);
  }, [translationEnabled, targetLanguage, studio.sourceLanguage, studio.captions, studio.captureState, studio.updateCaptionTranslation]);

  /**
   * Translates live speech continuously: one request in flight at a time, and as soon as it returns the
   * newest text is sent. The last translation stays on screen meanwhile, so it never stalls on "Translating...".
   */
  const pumpLiveTranslation = useCallback(() => {
    if (liveTranslationRequest.current) return;
    const { text, source, target } = liveTranslationTarget.current;
    if (!text || !source || source === target) return;
    const key = `${source}|${target}|${text}`;
    const cached = translationCache.current.get(key);
    if (cached) {
      setLiveCaptionTranslation({ source: text, text: cached });
      return;
    }
    const request = new AbortController();
    liveTranslationRequest.current = request;
    setLiveTranslationLoading(true);
    void translateCaption(text, source, target, request.signal)
      .then((translation) => {
        translationCache.current.set(key, translation);
        if (!request.signal.aborted) {
          setTranslationError("");
          setLiveCaptionTranslation({ source: text, text: translation });
        }
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) {
          setTranslationError(error instanceof Error ? error.message : "Translation failed. Try again.");
        }
      })
      .finally(() => {
        if (liveTranslationRequest.current !== request) return;
        liveTranslationRequest.current = null;
        setLiveTranslationLoading(false);
        const latest = liveTranslationTarget.current;
        if (!request.signal.aborted && (latest.text !== text || latest.target !== target || latest.source !== source)) {
          pumpLiveTranslation();
        }
      });
  }, []);

  // A language switch or turning translation off invalidates whatever is in flight.
  useEffect(() => {
    liveTranslationRequest.current?.abort();
    liveTranslationRequest.current = null;
    setLiveTranslationLoading(false);
    setLiveCaptionTranslation(null);
  }, [translationEnabled, targetLanguage, studio.sourceLanguage]);

  useEffect(() => {
    const text = translationEnabled ? studio.interimCaption?.text.trim() ?? "" : "";
    liveTranslationTarget.current = {
      text,
      source: getTranslationLanguageCode(studio.sourceLanguage),
      target: targetLanguage,
    };
    if (!text) setLiveCaptionTranslation(null);
    pumpLiveTranslation();
  }, [translationEnabled, targetLanguage, studio.sourceLanguage, studio.interimCaption?.text, pumpLiveTranslation]);

  const handleUpload = useCallback((file: File) => {
    if (!file.type.startsWith("video/")) {
      studio.setMediaError("Choose a supported video file to import.");
      return;
    }
    const replaced = captureStateRef.current === "idle" ? captureProjectRef.current() : null;
    projectHistoryRef.current = {
      past: replaced ? [...projectHistoryRef.current.past, replaced].slice(-PROJECT_HISTORY_LIMIT) : [],
      future: [],
    };
    // The replaced video's captions don't belong on the new one. Undo brings them back.
    if (replaced) studio.loadCaptions([]);
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    const url = URL.createObjectURL(file);
    projectSourceRef.current = url;
    setMediaUrl(url);
    setMediaName(file.name);
    setMediaFile(file);
    setSelectedRecordingId(null);
    setCleanedAudioBlob(null);
    setVideoDisabled(false);
    setClipAudioMuted(false);
    setHiddenTracks({});
    setVideoEffects([]);
    voiceover.deleteTrack();
    sourceAudioTrack.deleteTrack();
    setProjectTitle(file.name.replace(/\.[^.]+$/, "") || "Untitled video");
    studio.setMediaError("");
    if (replaced) notify("Video opened in place of the previous one. Undo brings the previous video back.", null, replaced);
    else notify("Video added. Your file stays on this device.");
  }, [mediaUrl, notify, sourceAudioTrack.deleteTrack, studio, voiceover.deleteTrack]);

  const handleUnsupportedVideo = useCallback((sourceUrl: string) => {
    if (sourceUrl !== activeMediaUrl) return false;
    if (convertedMedia?.url === sourceUrl) {
      studio.setMediaError("The converted video still cannot be played by this browser.");
      return true;
    }
    if (sourceUrl !== activeSourceUrl) return false;

    const sourceBlob = selectedRecording
      ? selectedRecording.sourceBlob ?? selectedRecording.blob
      : mediaFile;
    if (!sourceBlob) return false;
    const sourceFile = sourceBlob instanceof File
      ? sourceBlob
      : new File(
        [sourceBlob],
        `recording.${sourceBlob.type.toLowerCase().includes("mp4") ? "mp4" : "webm"}`,
        { type: sourceBlob.type },
      );
    if (transcodeAbortRef.current && transcodeSourceUrlRef.current === sourceUrl) return true;

    transcodeAbortRef.current?.abort();
    const controller = new AbortController();
    transcodeAbortRef.current = controller;
    transcodeSourceUrlRef.current = sourceUrl;
    setVideoTranscodeProgress({ sourceUrl, progress: { phase: "preparing", percentage: 0 } });
    studio.setMediaError("");

    void import("./lib/transcodeVideo")
      .then(({ transcodeToBrowserCompatibleWebm }) => transcodeToBrowserCompatibleWebm(
        sourceFile,
        controller.signal,
        (progress) => {
          if (!controller.signal.aborted && activeSourceUrlRef.current === sourceUrl) {
            setVideoTranscodeProgress({ sourceUrl, progress });
          }
        },
      ))
      .then((blob) => {
        if (controller.signal.aborted || activeSourceUrlRef.current !== sourceUrl) return;
        const url = URL.createObjectURL(blob);
        convertedMediaUrlRef.current = url;
        setConvertedMedia({ sourceUrl, url });
        setVideoTranscodeProgress(null);
        notify("Video converted locally for playback. Your original file is unchanged.");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || activeSourceUrlRef.current !== sourceUrl) return;
        const details = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 180) : "Unknown conversion error.";
        studio.setMediaError(`Could not convert this video on your device. It may be damaged or use an unsupported format. ${details}`);
      })
      .finally(() => {
        if (transcodeAbortRef.current === controller) {
          transcodeAbortRef.current = null;
          transcodeSourceUrlRef.current = null;
          setVideoTranscodeProgress(null);
        }
      });

    return true;
  }, [activeMediaUrl, activeSourceUrl, convertedMedia?.url, mediaFile, notify, selectedRecording, studio]);

  const cancelVideoTranscode = useCallback(() => {
    transcodeAbortRef.current?.abort();
    transcodeAbortRef.current = null;
    transcodeSourceUrlRef.current = null;
    setVideoTranscodeProgress(null);
    studio.setMediaError("Video conversion was canceled. Choose a standard MP4 or WebM file to continue.");
  }, [studio]);

  const handlePreviewTimeChange = useCallback((seconds: number) => {
    if (captureStateRef.current === "idle") setTimelineTime(Math.max(0, seconds));
  }, []);

  const handlePreviewDurationChange = useCallback((seconds: number) => {
    const duration = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    if (duration <= 0) {
      // Keep a duration we already know (e.g. from the recording) instead of resetting to zero.
      return;
    }
    const previousDuration = mediaDurationRef.current;
    setMediaDurationSeconds(duration);
    setSegments((current) => {
      // An untouched single clip follows the real file length.
      if (current.length === 1 && current[0].start === 0 && !isArranged(current) && Math.abs(current[0].end - previousDuration) < 0.01) {
        return [{ ...current[0], end: duration }];
      }
      const fitted = fitToFile(current, duration);
      return fitted.length > 0 ? fitted : [{ id: createId(), start: 0, end: duration }];
    });
  }, []);

  const stopAiVoicePreview = useCallback((pauseVideo = true) => {
    aiVoicePreviewRequestIdRef.current += 1;
    aiVoicePreviewPendingRef.current = false;
    aiVoicePreviewAudioRef.current?.pause();
    aiVoicePreviewAudioRef.current = null;
    if (aiVoicePreviewUrlRef.current) URL.revokeObjectURL(aiVoicePreviewUrlRef.current);
    aiVoicePreviewUrlRef.current = "";
    aiVoicePreviewStartRef.current = 0;
    aiVoicePreviewPointsRef.current = null;
    setAiVoicePreviewPlaying(false);
    if (pauseVideo) studio.videoRef.current?.pause();
  }, [studio.videoRef]);

  const clearStudio = useCallback(() => {
    if (
      !selectedRecording
      || studio.captureState !== "idle"
      || voiceRecording
      || studio.isTranscribing
      || editedExportProgress !== null
      || extractingAudio
      || isCleaningAudio
      || voiceSeparationInProgress
    ) return;

    cancelPendingTranslations();
    stopAiVoicePreview();
    studio.videoRef.current?.pause();
    voiceoverAudioRef.current?.pause();
    voiceover.loadTrack(null);
    studio.loadCaptions([]);
    studio.setMediaError("");
    setMediaUrl("");
    setMediaFile(null);
    setMediaName("");
    setSelectedRecordingId(null);
    setStudioCleared(true);
    setProjectTitle("Untitled video");
    setSelection(null);
    setFocusCaptionId(null);
    setIsVideoPlaying(false);
    setIsVoiceTrackPlaying(false);
    voicePlaybackClipIdRef.current = null;
    setTranslationEnabled(false);
    setBilingualCaptions(false);
    setTranslationError("");
    setLiveCaptionTranslation(null);
    setOriginalVolume(1);
    studio.setCaptionStyle("highlight");
    studio.setCaptionCustomization(createDefaultCaptionCustomization());
    studio.setVideoFilter("none");
    studio.setSourceLanguage("en-US");
    setTargetLanguage("es");
    resetHistory();
    notify("Studio cleared. Your saved recording and captions are still in My Videos.");
  }, [
    cancelPendingTranslations, editedExportProgress, extractingAudio, isCleaningAudio, notify, resetHistory,
    selectedRecording?.id, stopAiVoicePreview, studio, voiceSeparationInProgress, voiceRecording, voiceover.loadTrack,
  ]);

  const handlePreviewPlaybackChange = useCallback((isPlaying: boolean) => {
    setIsVideoPlaying(isPlaying);
    if (!isPlaying && aiVoicePreviewAudioRef.current) stopAiVoicePreview(false);
  }, [stopAiVoicePreview]);

  const toggleTimelinePlayback = useCallback(async (voiceOnly = false, forceVideo = false) => {
    const video = studio.videoRef.current;
    if (studio.captureState !== "idle") return;
    if (voiceOnly || !activeMediaUrl || !video || (!forceVideo && selection?.kind === "voice")) {
      const audio = voiceoverAudioRef.current;
      const track = voiceover.track;
      if (!audio || !track?.clips.length) return;
      if (isVoiceTrackPlaying) {
        audio.pause();
        setIsVoiceTrackPlaying(false);
        return;
      }

      if (video && !video.paused) {
        video.pause();
        setIsVideoPlaying(false);
      }

      const clips = [...track.clips].sort((first, second) => first.start - second.start);
      const selectedClip = selection?.kind === "voice"
        ? clips.find((item) => item.id === selection.id)
        : undefined;
      const clip = selectedClip
        ?? findVoiceClipAt(clips, timelineTime)
        ?? clips.find((item) => item.start > timelineTime)
        ?? clips[0];
      const start = timelineTime >= clip.start && timelineTime < clip.start + clip.duration
        ? timelineTime
        : clip.start;
      voicePlaybackClipIdRef.current = clip.id;
      audio.currentTime = clip.offset + (start - clip.start);
      setTimelineTime(start);
      setIsVoiceTrackPlaying(true);
      try {
        await playMedia(audio);
        if (audio.paused) setIsVoiceTrackPlaying(false);
      } catch (error) {
        setIsVoiceTrackPlaying(false);
        voicePlaybackClipIdRef.current = null;
        studio.setMediaError(error instanceof Error ? `Could not play the voiceover track: ${error.message}` : "Could not play the voiceover track.");
      }
      return;
    }
    if (video.paused && selectedAiVoiceRef.current && selectedAiVoicePlaybackRef.current) {
      await selectedAiVoicePlaybackRef.current();
      return;
    }
    if (isVoiceTrackPlaying) {
      voiceoverAudioRef.current?.pause();
      setIsVoiceTrackPlaying(false);
      voicePlaybackClipIdRef.current = null;
    }
    if (video.paused) {
      // Playing while the file's length is still being measured would start from the wrong place.
      await waitForDurationScan(video);
      if (captureStateRef.current !== "idle") return;
      const currentSegments = segmentsRef.current;
      const firstStart = currentSegments[0]?.start ?? 0;
      const from = video.ended && !isArranged(currentSegments) ? firstStart : getTimelineTime(video);
      const startAt = resolvePlayableTime(currentSegments, from, transitionsRef.current) ?? firstStart;
      const source = resolveTimelineSeek(video, startAt);
      if (Math.abs(source - video.currentTime) > 0.001) video.currentTime = source;
      try {
        await playMedia(video);
      } catch (error) {
        studio.setMediaError(error instanceof Error ? `Could not play this video: ${error.message}` : "Could not play this video.");
      }
    } else {
      video.pause();
    }
  }, [activeMediaUrl, isVoiceTrackPlaying, selection, studio.captureState, studio.setMediaError, studio.videoRef, timelineTime, voiceover.track]);

  const handleVoicePreview = useCallback(async (audioBlob: Blob | null, start: number, spoken?: SpokenTiming[]) => {
    if (!audioBlob) {
      if (aiVoicePreviewAudioRef.current || aiVoicePreviewPendingRef.current) {
        stopAiVoicePreview();
        return;
      }
      await toggleTimelinePlayback(false, true);
      return;
    }

    const video = studio.videoRef.current;
    if (!activeMediaUrl || !video || studio.captureState !== "idle") {
      throw new Error("Load a video and finish recording before previewing an AI voice.");
    }

    stopAiVoicePreview(false);
    if (isVoiceTrackPlaying) {
      voiceoverAudioRef.current?.pause();
      setIsVoiceTrackPlaying(false);
      voicePlaybackClipIdRef.current = null;
    }
    if (!video.paused) video.pause();

    const previewStart = Math.max(0, Math.min(start, timelineDuration || start));
    const requestId = ++aiVoicePreviewRequestIdRef.current;
    aiVoicePreviewPendingRef.current = true;
    aiVoicePreviewStartRef.current = previewStart;
    try {
      await seekVideoToTime(video, resolveTimelineSeek(video, previewStart));
      if (requestId !== aiVoicePreviewRequestIdRef.current) return;
      setTimelineTime(previewStart);
      const previewUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(previewUrl);
      audio.preload = "auto";
      aiVoicePreviewUrlRef.current = previewUrl;
      aiVoicePreviewAudioRef.current = audio;
      audio.onerror = () => {
        stopAiVoicePreview();
        studio.setMediaError("The selected AI voice preview could not be played.");
      };

      const { captions } = editStateRef.current;
      aiVoicePreviewPointsRef.current = spoken ? matchPreview(captions, getCaptionShifts(captions, spoken), timelineDuration) : null;
      setAiVoicePreviewPlaying(true);
      video.muted = true;
      await Promise.all([video.play(), audio.play()]);
    } catch (error) {
      if (requestId !== aiVoicePreviewRequestIdRef.current) return;
      stopAiVoicePreview();
      studio.setMediaError(error instanceof Error
        ? `Could not play the AI voice preview: ${error.message}`
        : "Could not play the AI voice preview.");
    } finally {
      if (requestId === aiVoicePreviewRequestIdRef.current) aiVoicePreviewPendingRef.current = false;
    }
  }, [
    activeMediaUrl, aiVoicePreviewPlaying, isVoiceTrackPlaying, timelineDuration, stopAiVoicePreview,
    studio.captureState, studio.setMediaError, studio.videoRef, toggleTimelinePlayback,
  ]);

  const seekTimeline = useCallback((seconds: number) => {
    if (studio.captureState !== "idle") return;
    let targetTime = Math.max(0, seconds);
    const video = studio.videoRef.current;
    if (activeMediaUrl && video) {
      const length = layoutDuration(segmentsRef.current, video.duration);
      if (Number.isFinite(length)) targetTime = Math.min(targetTime, length);
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        try {
          video.currentTime = resolveTimelineSeek(video, targetTime);
        } catch (error) {
          studio.setMediaError(error instanceof Error ? `Could not seek to this time: ${error.message}` : "Could not seek to this time.");
          return;
        }
      }
    }
    setTimelineTime(targetTime);
  }, [activeMediaUrl, studio.captureState, studio.setMediaError, studio.videoRef]);

  const startVideoRecording = useCallback(() => {
    if (studio.recordingSource === "screen-camera" && !recordingOverlayRef.current) {
      void openFloatingRecordingOverlay();
    }
    const selectedVoice = selectedAiVoiceRef.current;
    void studio.startRecording(selectedVoice ? (recording) => {
      setAutomaticDubRequest({ recordingId: recording.id, voice: selectedVoice });
    } : undefined);
  }, [openFloatingRecordingOverlay, studio.recordingSource, studio.startRecording]);

  const handleAiVoiceSelectionChange = useCallback((selection: VoiceoverSelection | null) => {
    selectedAiVoiceRef.current = selection;
  }, []);

  const handleAiVoicePlaybackHandlerChange = useCallback((handler: (() => Promise<void>) | null) => {
    selectedAiVoicePlaybackRef.current = handler;
  }, []);

  const exportEditedVideo = useCallback(async () => {
    if (!activeMediaUrl || !mediaDurationSeconds) {
      notify("Load a video before exporting an edited version.");
      return;
    }
    if (studio.captureState !== "idle" || voiceRecording) {
      notify("Stop video and voiceover recording before exporting.");
      return;
    }
    const exportSegments = segments.length > 0 ? segments : [{ id: "full", start: 0, end: mediaDurationSeconds }];
    const exportCaptions = hiddenTracks.captions ? [] : studio.captions;
    const captionsInRange = exportCaptions.filter((item) => item.text.trim() && exportSegments.some((segment) => (
      item.end > segment.start && item.start < segment.end
    )));
    if (translationEnabled && captionsInRange.some((item) => (
      !item.translation?.trim() || item.translationLanguage !== targetLanguage
    ))) {
      notify(translationLoading || liveTranslationLoading
        ? "Wait for caption translation to finish before exporting."
        : "Some captions still need translation. Retry translation before exporting.");
      return;
    }
    if (clipImportAbortRef.current) {
      notify("Wait for the new clip to finish adding before exporting.");
      return;
    }
    setIsExportMenuOpen(false);
    setEditedExportProgress(0);
    try {
      const blob = await renderEditedVideo({
        sourceUrl: activeMediaUrl,
        segments: exportSegments,
        transitions: shownTransitions,
        originalVolume: clipAudioMuted ? 0 : originalVolume,
        videoDisabled,
        keepSourceShape: previewOrientation === "landscape",
        captions: exportCaptions,
        overlays: hiddenTracks.overlays ? [] : visualOverlays,
        translationEnabled,
        bilingualCaptions,
        targetLanguage,
        captionStyle: studio.captionStyle,
        captionCustomization: studio.captionCustomization,
        videoFilter: studio.videoFilter,
        videoEffects,
        videoTransform,
        colorGrade,
        voiceover: voiceover.track,
        audioTracks: additionalAudioTracks,
        audioDucking,
        masterVolume,
        cleanedAudioBlob,
        format: studio.recordingFormat,
        onProgress: setEditedExportProgress,
      });
      downloadFile(blob, `${projectTitle.trim().replace(/[\\/:*?"<>|]+/g, "-") || "speakytrans-edit"}.${studio.recordingFormat}`);
      notify("Edited video exported with your trims, transitions, captions, and voiceover.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not export the edited video.";
      studio.setMediaError(message);
      // The Export page can start this too, and it doesn't show Studio's error message.
      notify(`Could not export the video: ${message}`);
    } finally {
      setEditedExportProgress(null);
    }
  }, [
    activeMediaUrl, mediaDurationSeconds, studio.captureState, studio.captions, studio.captionStyle, studio.captionCustomization,
    studio.videoFilter, studio.recordingFormat, studio.setMediaError, voiceRecording,
    voiceover.track, notify, segments, shownTransitions, hiddenTracks, originalVolume, videoDisabled, clipAudioMuted, projectTitle,
    additionalAudioTracks, audioDucking, masterVolume,
    translationEnabled, bilingualCaptions, translationLoading, liveTranslationLoading, videoEffects,
    videoTransform,
    colorGrade,
    targetLanguage, previewOrientation,
    cleanedAudioBlob,
    visualOverlays,
  ]);

  const abortCaptionTranslation = useCallback((id: number) => {
    translationRequests.current.get(id)?.abort();
    translationRequests.current.delete(id);
    if (translationRequests.current.size === 0) setTranslationLoading(false);
  }, []);

  /** Adds a caption at the playhead, fitted into the free gap so it never overlaps a neighbour. */
  const addManualCaption = useCallback(() => {
    const isLive = studio.captureState === "recording" || studio.captureState === "paused";
    const ordered = sortCaptions(studio.captions);
    let start = isLive ? studio.elapsedSeconds : timelineTime;
    let covering = findCaptionAt(ordered, start);
    while (covering) {
      start = covering.end;
      covering = findCaptionAt(ordered, start);
    }
    const nextStart = ordered.find((item) => item.start >= start)?.start ?? Number.POSITIVE_INFINITY;
    const end = Math.min(start + 2.5, nextStart);
    if (end - start < 0.3) {
      notify("There's no room for a caption here. Move the playhead to a gap or shorten a nearby caption.");
      return;
    }
    if (!isLive) checkpoint();
    const id = studio.addCaption("New caption", start, end);
    if (id !== null && !isLive) {
      setSelection({ kind: "caption", id });
      setFocusCaptionId(id);
    }
  }, [checkpoint, notify, studio.addCaption, studio.captions, studio.captureState, studio.elapsedSeconds, timelineTime]);

  const addTextOverlay = useCallback((
    text: string,
    start: number,
    end: number,
    color: string,
    fontSize: number,
    options: Pick<VisualOverlay, "font" | "style" | "animation" | "alignment">,
  ) => {
    const safeStart = Math.max(0, Math.min(start, Math.max(0, timelineDuration - 0.1)));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(end, timelineDuration));
    if (!text.trim() || safeEnd <= safeStart) return;
    checkpoint();
    const style = options.style ?? "standard";
    const id = createId();
    setSelection({ kind: "overlay", id });
    setVisualOverlays((current) => [...current, {
      id,
      kind: "text",
      start: safeStart,
      end: safeEnd,
      text: text.trim(),
      color,
      fontSize,
      ...options,
      positionX: style === "lower-third" ? 22 : 50,
      positionY: style === "lower-third" ? 78 : style === "title" ? 32 : 20,
    }]);
  }, [checkpoint, timelineDuration]);

  const addScene = useCallback((scene: SceneId, placement: ScenePlacement, title: string) => {
    if (timelineDuration <= 0) return;
    const ordered = [...segments].sort((first, second) => first.start - second.start);
    const first = ordered[0]?.start ?? 0;
    const last = ordered[ordered.length - 1]?.end ?? timelineDuration;
    const start = placement === "intro" ? first
      : placement === "outro" ? Math.max(first, last - SCENE_DEFAULT_DURATION)
        : Math.max(first, Math.min(timelineTime, last - 1));
    const end = Math.min(last, start + SCENE_DEFAULT_DURATION);
    if (end - start < 0.5) {
      notify("This video is too short for an intro or outro scene.");
      return;
    }
    checkpoint();
    const id = createId();
    setVisualOverlays((current) => [
      // One intro and one outro at a time: adding another replaces it.
      ...current.filter((item) => item.kind !== "scene" || placement === "between" || item.placement !== placement),
      { id, kind: "scene", scene, placement, start, end, text: title.trim(), color: "#ffffff", fontSize: 9, font: "impact", positionX: 50, positionY: 74 },
    ]);
    setSelection({ kind: "overlay", id });
    notify(placement === "intro" ? "Intro added at the start. Press play to see it."
      : placement === "outro" ? "Outro added at the end." : "Scene added at the playhead.");
  }, [checkpoint, timelineDuration, notify, segments, timelineTime]);

  const applyEditorAgentActions = useCallback((actions: EditorAgentAction[]) => {
    if (!actions.length) return;
    checkpoint();
    for (const action of actions) {
      if (action.type === "color") {
        setColorGrade((current) => ({ ...current, ...action.values }));
      } else if (action.type === "effect") {
        setVideoEffects((current) => action.enabled
          ? current.includes(action.id) ? current : [...current, action.id]
          : current.filter((effect) => effect !== action.id));
      } else if (action.type === "add-title") {
        const start = Math.max(0, Math.min(action.start, Math.max(0, timelineDuration - 0.1)));
        const end = Math.min(timelineDuration, action.end);
        if (end - start < 0.1) continue;
        setVisualOverlays((current) => [...current, {
          id: createId(),
          kind: "text",
          text: action.text,
          start,
          end,
          color: "#ffffff",
          fontSize: 8,
          font: "manrope",
          style: "title",
          animation: "fade",
          alignment: "center",
          positionX: 50,
          positionY: 32,
        }]);
      } else {
        const start = Math.max(0, Math.min(action.start, Math.max(0, timelineDuration - 0.1)));
        const end = Math.min(timelineDuration, action.end);
        if (end - start < 0.1) continue;
        const id = studio.addCaption(action.text, start, end);
        if (id !== null) {
          setSelection({ kind: "caption", id });
          setFocusCaptionId(id);
        }
      }
    }
    notify(`${actions.length} AI edit${actions.length === 1 ? "" : "s"} added to the editable project.`);
  }, [checkpoint, timelineDuration, notify, studio.addCaption]);

  const getFrameAspect = useCallback(() => {
    const [width, height] = getVideoAspectRatio(videoTransform.aspectRatio, previewOrientation).split(":").map(Number);
    return width / height;
  }, [previewOrientation, videoTransform.aspectRatio]);

  const addImageOverlay = useCallback(async (file: File, start: number, end: number) => {
    if (!file.type.startsWith("image/")) {
      notify("Choose an image file for a visual overlay.");
      return;
    }
    const safeStart = Math.max(0, Math.min(start, Math.max(0, timelineDuration - 0.1)));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(end, timelineDuration));
    if (safeEnd <= safeStart) return;
    const media = await readOverlayMedia(file, "image").catch((error: Error) => { notify(error.message); return null; });
    if (!media) return;
    checkpoint();
    const id = createId();
    setSelection({ kind: "overlay", id });
    setVisualOverlays((current) => [...current, {
      id,
      kind: "image",
      start: safeStart,
      end: safeEnd,
      asset: file,
      name: file.name,
      aspect: media.aspect,
      size: getDefaultMediaSize("image", media.aspect, getFrameAspect()),
      positionX: 50,
      positionY: 50,
    }]);
  }, [checkpoint, getFrameAspect, timelineDuration, notify]);

  /** Adds a picture-in-picture video at the playhead. */
  const addVideoOverlay = useCallback(async (file: File) => {
    if (timelineDuration <= 0) return;
    const at = timelineTime;
    const media = await readOverlayMedia(file, "video").catch((error: Error) => { notify(error.message); return null; });
    if (!media) return;
    // Near the end of the timeline there may be no room left, so start earlier.
    const start = timelineDuration - at >= Math.min(1, media.duration) ? at : Math.max(0, timelineDuration - media.duration);
    checkpoint();
    const id = createId();
    setSelection({ kind: "overlay", id });
    setVisualOverlays((current) => [...current, {
      id,
      kind: "video",
      start,
      end: Math.min(timelineDuration, start + media.duration),
      asset: file,
      name: file.name,
      aspect: media.aspect,
      size: getDefaultMediaSize("video", media.aspect, getFrameAspect()),
      positionX: 75,
      positionY: 20,
      sourceOffset: 0,
      sourceDuration: media.duration,
      volume: 1,
    }]);
    notify("Video overlay added at the playhead. Drag it on the video to move it, or drag its corner to resize it.");
  }, [checkpoint, getFrameAspect, timelineDuration, timelineTime, notify]);

  const attachAiMedia = useCallback(async (file: File, task: AiMediaTask) => {
    if (task === "music-generation") {
      if (musicTrack.track && !await confirmWithToast("Replace the current background-music track with this generated music?", "Replace")) return false;
      if (!await musicTrack.uploadAudio(file, timelineTime)) throw new Error("Could not add the generated music to the timeline.");
      notify("AI-generated music added to the background-music track.");
      return true;
    }
    if (task === "sound-effects") {
      if (soundEffectsTrack.track && !await confirmWithToast("Replace the current sound-effects track with this generated sound effect?", "Replace")) return false;
      if (!await soundEffectsTrack.uploadAudio(file, timelineTime)) throw new Error("Could not add the generated sound effect to the timeline.");
      notify("AI-generated sound effect added to the timeline.");
      return true;
    }
    if (task === "text-to-image" || task === "scene-generation" || task === "visual-enhancement") {
      if (timelineDuration <= timelineTime) throw new Error("Load a video with remaining timeline duration before adding an image.");
      const end = Math.min(timelineDuration, timelineTime + 3);
      void addImageOverlay(file, timelineTime, end);
      notify("AI-generated image added as a timed visual overlay.");
      return true;
    }
    return false;
  }, [addImageOverlay, confirmWithToast, timelineDuration, musicTrack.track, musicTrack.uploadAudio, notify, soundEffectsTrack.track, soundEffectsTrack.uploadAudio, timelineTime]);

  /** Applies a new clip layout and brings captions, overlays, voiceover and sound effects along with their footage. */
  const applyLayout = useCallback((before: VideoSegment[], after: VideoSegment[]) => {
    if (after.length === 0) return;
    const shift = createShift(before, after);
    const speedChanged = hasSpeedChange(before, after);
    // Sound and overlay videos keep their own speed, so when a clip is slowed they stay where they begin.
    const shiftOf = (start: number, end: number) => shift(speedChanged ? start : (start + end) / 2);
    const first = after[0].start;
    const last = after[after.length - 1].end;
    studio.captions.forEach((item) => {
      const delta = shift((item.start + item.end) / 2);
      if (speedChanged) studio.updateCaptionTiming(item.id, item.start + shift(item.start), item.end + shift(item.end));
      else if (Math.abs(delta) > 1e-6) studio.updateCaptionTiming(item.id, item.start + delta, item.end + delta);
    });
    setVisualOverlays((current) => current.map((item) => {
      // An intro stays at the very start and an outro at the very end.
      const delta = item.kind === "scene" && item.placement === "intro" ? first - item.start
        : item.kind === "scene" && item.placement === "outro" ? last - item.end
          : shiftOf(item.start, item.end);
      if (speedChanged && (item.kind === "text" || item.kind === "image")) {
        return { ...item, start: item.start + shift(item.start), end: item.end + shift(item.end) };
      }
      return Math.abs(delta) > 1e-6 ? { ...item, start: Math.max(0, item.start + delta), end: Math.max(0, item.start + delta) + item.end - item.start } : item;
    }));
    const shiftClips = (clips: VoiceoverClip[]) => clips.map((clip) => (
      { ...clip, start: Math.max(0, clip.start + shiftOf(clip.start, clip.start + clip.duration)) }
    ));
    if (voiceover.track) voiceover.setClips(shiftClips(voiceover.track.clips));
    if (soundEffectsTrack.track) soundEffectsTrack.setClips(shiftClips(soundEffectsTrack.track.clips));
    if (sourceAudioTrack.track) {
      const { clips, sourceDuration } = sourceAudioTrack.track;
      // Extracted audio that wasn't edited stays under its picture.
      sourceAudioTrack.setClips(followPicture(clips, before, after, sourceDuration) ?? shiftClips(clips));
    }
    setSegments(after);
    // A transition only makes sense between two clips that are still next to each other.
    setTransitions((current) => current.filter((item) => after.some((segment, index) => (
      segment.id === item.fromSegmentId && after[index + 1]?.id === item.toSegmentId
    ))));
  }, [soundEffectsTrack.setClips, soundEffectsTrack.track, sourceAudioTrack.setClips, sourceAudioTrack.track, studio.captions, studio.updateCaptionTiming, voiceover.setClips, voiceover.track]);

  /** Trims, splits and deletes that leave the other clips where they are. */
  const changeSegments = useCallback((after: VideoSegment[]) => {
    const before = segmentsRef.current;
    if (sourceAudioTrack.track) {
      const { clips, sourceDuration } = sourceAudioTrack.track;
      // Starting over with one fresh clip also gives the video its own sound back.
      const startedOver = !after.some((segment) => before.some((item) => item.id === segment.id));
      const next = startedOver && after.length > 0 ? [] : followPicture(clips, before, after, sourceDuration);
      if (next) sourceAudioTrack.setClips(next);
    }
    setSegments(after);
  }, [sourceAudioTrack.setClips, sourceAudioTrack.track]);
  const applyLayoutRef = useRef(applyLayout);
  applyLayoutRef.current = applyLayout;

  const changeClipLayout = useCallback((after: VideoSegment[]) => {
    checkpoint();
    applyLayout(segmentsRef.current, after);
  }, [applyLayout, checkpoint]);

  /** Joins new videos onto the project's file, then places them on the timeline as clips. */
  const addVideoClips = useCallback(async (files: File[], time: number) => {
    const videos = files.filter((file) => file.type.startsWith("video/"));
    if (!videos.length) {
      notify("Choose a video file to add as a clip.");
      return;
    }
    if (!activeMediaUrl || mediaDurationRef.current <= 0) {
      handleUpload(videos[0]);
      return;
    }
    if (clipImportAbortRef.current || studio.captureState !== "idle" || editedExportProgress !== null || isCleaningAudio) {
      notify("Finish the current recording, export or audio cleanup before adding a clip.");
      return;
    }
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecording?.id ?? null;
    const controller = new AbortController();
    clipImportAbortRef.current = controller;
    setClipImportProgress(0);
    studio.setMediaError("");
    try {
      const { joinVideos } = await import("./lib/joinVideos");
      const project = await (await fetch(sourceUrl)).blob();
      const { blob, parts } = await joinVideos([project, ...videos], controller.signal, setClipImportProgress);
      controller.signal.throwIfAborted();
      if (activeMediaUrlRef.current !== sourceUrl || selectedRecordingIdRef.current !== recordingId || captureStateRef.current !== "idle") return;

      checkpoint();
      const limit = (items: VideoSegment[]) => limitToSource(items, parts[0].duration);
      // Undo and redo keep working because the project's own footage stays at the start of the new file.
      const history = historyRef.current;
      history.past = history.past.map((item) => ({ ...item, segments: limit(item.segments) }));
      history.future = history.future.map((item) => ({ ...item, segments: limit(item.segments) }));
      const before = limit(segmentsRef.current);
      const ids: string[] = [];
      let after = before;
      let at = time;
      parts.slice(1).forEach((part) => {
        const id = createId();
        ids.push(id);
        // Start just inside the new footage so rounding can't show the last frame of the video before it.
        after = insertClip(after, { id, sourceMin: part.start + 0.002, sourceMax: part.start + part.duration }, at);
        at = after.find((segment) => segment.id === id)?.end ?? at;
      });
      const added = after.find((segment) => segment.id === ids[0]);
      const duration = parts.reduce((sum, part) => sum + part.duration, 0);
      const url = URL.createObjectURL(blob);
      sourceSwapRef.current = { url, duration, startAt: added?.start ?? 0 };
      applyLayoutRef.current(before, after);
      setSelection({ kind: "video", id: ids[0] });
      if (recordingId) {
        void studio.replaceRecordingSource(recordingId, blob, url, duration);
      } else {
        setMediaUrl(url);
        setMediaFile(new File([blob], `${mediaName.replace(/\.[^.]+$/, "") || "video"}.mp4`, { type: blob.type }));
        window.setTimeout(() => URL.revokeObjectURL(mediaUrl), 1000);
      }
      const hadCleanedAudio = Boolean(cleanedAudioBlob);
      setCleanedAudioBlob(null);
      notify(`${ids.length === 1 ? "Clip" : `${ids.length} clips`} added. Drag it along the timeline to move it.${hadCleanedAudio ? " Clean the audio again to include it." : ""}`);
    } catch (error) {
      if (!controller.signal.aborted) {
        studio.setMediaError(error instanceof Error ? `Could not add the clip: ${error.message}` : "Could not add the clip.");
      }
    } finally {
      if (clipImportAbortRef.current === controller) {
        clipImportAbortRef.current = null;
        setClipImportProgress(null);
      }
    }
  }, [activeMediaUrl, checkpoint, cleanedAudioBlob, editedExportProgress, handleUpload, isCleaningAudio, mediaName, mediaUrl, notify, selectedRecording?.id, studio]);

  const characterSwap = selectedRecording ? selectedRecording.characterSwap : uploadSwap?.url === activeMediaUrl ? uploadSwap.character : undefined;

  const voiceFit = selectedRecording ? selectedRecording.voiceFit : uploadSwap?.url === activeMediaUrl ? uploadSwap.voiceFit : undefined;

  /** Puts other footage of the same length under the edits, leaving clips, captions and undo as they are. */
  const swapFootage = (blob: Blob, duration: number, changes: FootageChanges) => {
    const url = URL.createObjectURL(blob);
    sourceSwapRef.current = { url, duration, startAt: timelineTimeRef.current };
    if (selectedRecordingIdRef.current) {
      void studio.replaceRecordingSource(selectedRecordingIdRef.current, blob, url, duration, changes);
      return;
    }
    const previousUrl = mediaUrl;
    setMediaUrl(url);
    setMediaFile(new File([blob], `${mediaName.replace(/\.[^.]+$/, "") || "video"}.${blob.type.includes("webm") ? "webm" : "mp4"}`, { type: blob.type }));
    setUploadSwap({ ...changes, url });
    window.setTimeout(() => URL.revokeObjectURL(previousUrl), 1000);
  };

  /** Shows footage with its own timing, re-timed first when an AI voice is speaking. */
  const showFootage = async (
    blob: Blob, duration: number, character: FootageChanges["character"], points: PicturePoint[] | undefined, signal: AbortSignal,
    isCurrent: () => boolean, voice?: TimelineVoice,
  ) => {
    if (points && voice && character?.mode === "animated" && character.movement === "voice") {
      // This character speaks from sound, so it can say the new words instead of having its old movements re-timed.
      const { createVoiceCharacterVideo } = await import("./lib/characterSwap");
      const label = "Moving the lips to the AI voice…";
      setCharacterProgress({ label, percentage: 0 });
      const spoken = await createVoiceCharacterVideo(character.blob, character.characterId, character.durationSeconds, signal, (percentage) => {
        if (!signal.aborted) setCharacterProgress({ label, percentage });
      }, { voice, shape: getFrameAspect() });
      signal.throwIfAborted();
      if (!isCurrent()) return false;
      swapFootage(spoken.blob, spoken.duration, { character, voiceFit: { blob, durationSeconds: duration, points } });
      return true;
    }
    if (!points) {
      swapFootage(blob, duration, { character });
      return true;
    }
    const { retimePicture } = await import("./lib/retimePicture");
    const label = "Matching the mouth to the AI voice…";
    setCharacterProgress({ label, percentage: 0 });
    const fitted = await retimePicture(blob, points, { signal, onProgress: (percentage) => {
      if (!signal.aborted) setCharacterProgress({ label, percentage });
    } });
    signal.throwIfAborted();
    if (!isCurrent()) return false;
    swapFootage(fitted.blob, fitted.duration, { character, voiceFit: { blob, durationSeconds: duration, points } });
    return true;
  };

  /** Re-times the picture so the mouth follows the attached AI voice, or puts its own timing back. */
  const fitPictureToVoice = async (captions: Caption[] | null, voice?: Omit<TimelineVoice, "segments">) => {
    if (!captions) {
      if (voiceFit) swapFootage(voiceFit.blob, voiceFit.durationSeconds, { character: characterSwap });
      return;
    }
    if (!activeMediaUrl || mediaDurationRef.current <= 0) return;
    if (clipImportAbortRef.current) throw new Error("Another task is still changing the video.");
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecordingIdRef.current;
    const duration = voiceFit?.durationSeconds ?? mediaDurationRef.current;
    const controller = new AbortController();
    clipImportAbortRef.current = controller;
    setCharacterProgress({ label: "Matching the mouth to the AI voice…", percentage: 0 });
    try {
      const footage = voiceFit?.blob ?? await (await fetch(sourceUrl)).blob();
      const { findQuiet } = await import("./lib/retimePicture");
      const points = matchPicture(captions, segmentsRef.current, duration, await findQuiet(footage));
      controller.signal.throwIfAborted();
      await showFootage(footage, duration, characterSwap, points, controller.signal, () => (
        activeMediaUrlRef.current === sourceUrl && selectedRecordingIdRef.current === recordingId && captureStateRef.current === "idle"
      ), voice && { ...voice, segments: segmentsRef.current });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (clipImportAbortRef.current === controller) clipImportAbortRef.current = null;
      setCharacterProgress(null);
    }
  };
  const fitPictureRef = useRef(fitPictureToVoice);
  fitPictureRef.current = fitPictureToVoice;

  const replaceWithCharacter = async (request: CharacterRequest) => {
    if (!activeMediaUrl || mediaDurationRef.current <= 0) return;
    if (clipImportAbortRef.current || isProjectBusy()) {
      notify("Finish the current recording, export or other task first.");
      return;
    }
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecording?.id ?? null;
    const before = characterSwap;
    const duration = mediaDurationRef.current;
    const controller = new AbortController();
    clipImportAbortRef.current = controller;
    setCharacterError("");
    setCharacterProgress({ label: "Getting ready…", percentage: 0 });
    try {
      const { createCharacterVideo } = await import("./lib/characterSwap");
      // Changing character starts again from the real person, not from the character shown now.
      const footage = before?.blob ?? voiceFit?.blob ?? await (await fetch(sourceUrl)).blob();
      const result = await createCharacterVideo(footage, request, controller.signal, (label, percentage) => {
        if (!controller.signal.aborted) setCharacterProgress({ label, percentage });
      }, before?.durationSeconds ?? voiceFit?.durationSeconds ?? duration, Boolean(voiceFit), getFrameAspect());
      controller.signal.throwIfAborted();
      const isCurrent = () => activeMediaUrlRef.current === sourceUrl && selectedRecordingIdRef.current === recordingId && captureStateRef.current === "idle";
      if (!isCurrent()) return;
      const shown = await showFootage(result.blob, result.duration, {
        characterId: request.characterId, mode: request.mode, movement: request.mode === "animated" ? request.movement : undefined, blob: footage, durationSeconds: before?.durationSeconds ?? voiceFit?.durationSeconds ?? duration,
      }, voiceFit?.points, controller.signal, isCurrent, voiceover.track ? { blob: voiceover.track.blob, clips: voiceover.track.clips, segments: segmentsRef.current } : undefined);
      if (shown) notify(`${getCharacter(request.characterId)?.name ?? "The character"} is now in your video, speaking with ${voiceFit ? "the AI voice" : "your voice"}.`);
    } catch (error) {
      if (!controller.signal.aborted) setCharacterError(error instanceof Error ? error.message : "The person could not be replaced.");
    } finally {
      if (clipImportAbortRef.current === controller) clipImportAbortRef.current = null;
      setCharacterProgress(null);
    }
  };

  const restorePerson = async () => {
    if (!characterSwap || !activeMediaUrl) return;
    if (clipImportAbortRef.current || isProjectBusy()) {
      notify("Finish the current recording, export or other task first.");
      return;
    }
    setCharacterError("");
    const sourceUrl = activeMediaUrl;
    const controller = new AbortController();
    clipImportAbortRef.current = controller;
    try {
      const shown = await showFootage(characterSwap.blob, characterSwap.durationSeconds, undefined, voiceFit?.points, controller.signal,
        () => activeMediaUrlRef.current === sourceUrl && captureStateRef.current === "idle");
      if (shown) notify("The original person is back in your video.");
    } catch (error) {
      if (!controller.signal.aborted) setCharacterError(error instanceof Error ? error.message : "The original person could not be brought back.");
    } finally {
      if (clipImportAbortRef.current === controller) clipImportAbortRef.current = null;
      setCharacterProgress(null);
    }
  };

  const handleTimelineAssetDrop = useCallback(async (files: File[], time: number) => {
    const videoFiles = files.filter((file) => file.type.startsWith("video/"));
    if (videoFiles.length > 0 && activeMediaUrl) {
      await addVideoClips(videoFiles, time);
      return;
    }
    if (videoFiles.length > 1) {
      try {
        notify("Combining video clips on this device…");
        const merged = await mergeVideos(videoFiles);
        handleUpload(new File([merged], "merged-clips.webm", { type: merged.type || "video/webm" }));
        notify(`${videoFiles.length} video clips merged into one timeline clip.`);
      } catch (error) {
        studio.setMediaError(error instanceof Error ? error.message : "Could not merge the selected video clips.");
      }
      return;
    }
    const file = files[0];
    if (!file) return;
    if (file.type.startsWith("video/")) {
      handleUpload(file);
      return;
    }
    if (file.type.startsWith("image/")) {
      const start = Math.max(0, Math.min(time, timelineDuration));
      const end = Math.min(timelineDuration, start + 3);
      if (end <= start) {
        notify("Load a video with a known duration before adding an image to the timeline.");
        return;
      }
      void addImageOverlay(file, start, end);
      notify(`Image added to the timeline at ${start.toFixed(1)} seconds.`);
      return;
    }
    if (file.type.startsWith("audio/")) {
      void musicTrack.uploadAudio(file, Math.max(0, time)).then((added) => {
        if (added) notify(`Background music added at ${Math.max(0, time).toFixed(1)} seconds.`);
      });
      return;
    }
    notify("Drop a video, image, or audio file onto the timeline.");
  }, [activeMediaUrl, addImageOverlay, addVideoClips, handleUpload, timelineDuration, musicTrack.uploadAudio, notify, studio.setMediaError]);

  const generateSoundEffectAtPlayhead = useCallback(async (preset: SoundEffectPreset, duration: number) => {
    try {
      const blob = await generateSoundEffect(preset, duration);
      const file = new File([blob], `${preset}-sound-effect.wav`, { type: blob.type });
      if (await soundEffectsTrack.uploadAudio(file, timelineTime)) {
        notify(`${preset[0].toUpperCase()}${preset.slice(1)} sound effect added at ${timelineTime.toFixed(1)} seconds.`);
      }
    } catch (error) {
      studio.setMediaError(error instanceof Error ? error.message : "Could not generate the sound effect.");
    }
  }, [notify, soundEffectsTrack.uploadAudio, studio.setMediaError, timelineTime]);

  const updateOverlay = useCallback((id: string, update: Partial<VisualOverlay>) => {
    setVisualOverlays((current) => current.map((overlay) => {
      if (overlay.id !== id) return overlay;
      if (update.start === undefined && update.end === undefined) return { ...overlay, ...update };
      return { ...overlay, ...update, ...retimeOverlay(overlay, update.start ?? overlay.start, update.end ?? overlay.end, timelineDuration) };
    }));
  }, [timelineDuration]);

  const deleteOverlay = useCallback((id: string) => {
    checkpoint();
    setVisualOverlays((current) => current.filter((overlay) => overlay.id !== id));
  }, [checkpoint]);

  const changeCaptionText = useCallback((id: number, text: string) => {
    const now = performance.now();
    const session = textEditSession.current;
    if (!session || session.id !== id || now - session.at > TEXT_EDIT_GROUP_MS) checkpoint();
    textEditSession.current = { id, at: now };
    abortCaptionTranslation(id);
    studio.updateCaptionText(id, text);
  }, [abortCaptionTranslation, checkpoint, studio.updateCaptionText]);

  const deleteCaption = useCallback((id: number) => {
    checkpoint();
    abortCaptionTranslation(id);
    studio.removeCaption(id);
  }, [abortCaptionTranslation, checkpoint, studio.removeCaption]);

  const deleteCaptions = useCallback((ids: number[]) => {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return;
    checkpoint();
    uniqueIds.forEach((id) => {
      abortCaptionTranslation(id);
      studio.removeCaption(id);
    });
    if (selection?.kind === "caption" && uniqueIds.includes(selection.id)) setSelection(null);
    const { past } = historyRef.current;
    notify(`${uniqueIds.length} ${uniqueIds.length === 1 ? "caption" : "captions"} deleted.`, past[past.length - 1]);
  }, [abortCaptionTranslation, checkpoint, notify, selection, studio.removeCaption]);

  const splitCaptionAt = useCallback((id: number, at: number) => {
    checkpoint();
    abortCaptionTranslation(id);
    const secondId = studio.splitCaption(id, at);
    if (secondId !== undefined) setSelection({ kind: "caption", id: secondId });
  }, [abortCaptionTranslation, checkpoint, studio.splitCaption]);

  const changeSelection = useCallback((next: TimelineSelection) => {
    setSelection(next);
    setFocusCaptionId(null);
  }, []);

  // The microphone and timeline belong to one job at a time.
  const voiceCaptureDisabled = studio.captureState !== "idle" || editedExportProgress !== null
    || extractingAudio || videoTranscriptionStage !== null;
  useEffect(() => {
    if (studio.captureState !== "idle") voiceCapture.stop();
  }, [studio.captureState, voiceCapture.stop]);
  // A position remembered on one video means nothing on another.
  useEffect(() => voiceCapture.clearStart(), [activeMediaUrl, voiceCapture.clearStart]);

  /** Puts the recorded voice, its transcript, or both on the timeline where recording began, or at the playhead. */
  const placeVoiceCapture = useCallback(async (use: VoiceUse) => {
    const { take, captions } = voiceCapture;
    if (!take || voiceCaptureDisabled) return;
    const at = take.start ?? timelineTime;
    const added = use === "voiceover" ? [] : captions.map((item) => ({ ...item, start: item.start + at, end: item.end + at }));
    const first = Math.min(...added.map((item) => item.start));
    const last = Math.max(...added.map((item) => item.end));
    // Only captions in the same stretch of the timeline have to make way.
    const replaced = added.length ? studio.captions.filter((item) => item.start < last && item.end > first) : [];
    const losses = [
      ...(use !== "transcript" && voiceover.track ? ["the current voiceover"] : []),
      ...(replaced.length ? [`${replaced.length} ${replaced.length === 1 ? "caption" : "captions"} at this spot`] : []),
    ];
    if (losses.length && !await confirmWithToast(`Replace ${losses.join(" and ")}?`, "Replace")) return;
    if (use !== "transcript" && !await voiceover.uploadAudio(take.file, at, take.duration)) {
      studio.setMediaError("Could not add the voice to the timeline.");
      return;
    }
    // Captions that followed a replaced AI voice belong with the video again.
    if (use !== "transcript") {
      moveCaptionsToVoice(null);
      void fitPictureRef.current(null);
    }
    if (added.length) {
      checkpoint();
      const editCaptions = use === "transcript" ? studio.captions : followVoice(studio.captions, null);
      const replacedIds = new Set(replaced.map((item) => item.id));
      replaced.forEach((item) => abortCaptionTranslation(item.id));
      studio.loadCaptions(sortCaptions([...editCaptions.filter((item) => !replacedIds.has(item.id)), ...added]));
      setSelection(null);
      setFocusCaptionId(null);
    }
    notify(use === "both" ? "Transcript and voice added to the timeline."
      : use === "transcript" ? "Transcript added to the timeline." : "Voice added to the timeline as a voiceover.");
  }, [abortCaptionTranslation, checkpoint, confirmWithToast, moveCaptionsToVoice, notify, studio.captions, studio.loadCaptions, studio.setMediaError, timelineTime, voiceCapture, voiceCaptureDisabled, voiceover.track, voiceover.uploadAudio]);

  const downloadVoiceCapture = useCallback((kind: "voice" | "transcript") => {
    const { take, captions } = voiceCapture;
    if (kind === "voice" && take) downloadFile(take.file, take.file.name);
    if (kind === "transcript" && captions.length) {
      downloadFile(new Blob([captionsToText(captions)], { type: "text/plain;charset=utf-8" }), "voice-transcript.txt");
    }
  }, [voiceCapture]);

  // The selected clip, or every clip when none is selected.
  const selectedVideoClip = selection?.kind === "video" ? segments.find((segment) => segment.id === selection.id) : undefined;
  const extractTargets = (selectedVideoClip ? [selectedVideoClip] : segments).filter((segment) => !segment.audioDetached);
  const extractLabel = selectedVideoClip && segments.length > 1
    ? `Extract clip ${segments.indexOf(selectedVideoClip) + 1} audio`
    : "Extract video audio";
  const canExtractAudio = Boolean(activeMediaUrl) && mediaDurationSeconds > 0 && studio.captureState === "idle" && !isCleaningAudio
    && !voiceRecording && !extractingAudio && !mergingAudio && editedExportProgress === null && clipImportProgress === null && characterProgress === null && extractTargets.length > 0;

  /** Moves the sound of the chosen clips onto its own timeline track and leaves those clips silent. */
  const extractSourceAudio = async () => {
    if (!activeMediaUrl || !canExtractAudio) return;
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecording?.id ?? null;
    const targetIds = new Set(extractTargets.map((segment) => segment.id));
    const isCurrent = () => activeMediaUrlRef.current === sourceUrl && selectedRecordingIdRef.current === recordingId;
    setExtractingAudio(true);
    studio.setMediaError("");
    try {
      const existing = extractedAudio;
      // Sound extracted earlier is reused, unless a clip was added to the project since then.
      if (!existing || existing.sourceDuration < mediaDurationSeconds - 0.05) {
        // Cleaned audio is what the clip currently plays, so that is what moves to the track.
        const sound = cleanedAudioBlob ?? await extractVideoSound(sourceUrl);
        if (existing) {
          const blob = await continueAudio(existing.blob, sound, existing.sourceDuration, mediaDurationSeconds);
          if (!isCurrent()) return;
          sourceAudioTrack.loadTrack({ ...existing, blob, sourceDuration: mediaDurationSeconds });
        } else {
          if (!isCurrent()) return;
          const extension = sound.type.includes("mp4") ? "m4a" : "webm";
          const name = `${mediaName.replace(/\.[^.]+$/, "") || "video"}-audio.${extension}`;
          // Keeping the same id lets undo and redo still find the track after a merge.
          sourceAudioTrack.loadTrack({
            id: sourceAudioTrack.track?.id ?? createId(), blob: sound, name, sourceDuration: mediaDurationSeconds,
            volume: originalVolume, muted: false, clips: [],
          });
        }
      }
      const added = detachedAudioClips(
        segmentsRef.current.filter((segment) => targetIds.has(segment.id)).map((segment) => ({ ...segment, audioDetached: true })),
        mediaDurationSeconds,
      );
      checkpoint();
      sourceAudioTrack.setClips([...(existing?.clips ?? []), ...added]);
      setSegments((current) => current.map((segment) => (targetIds.has(segment.id) ? { ...segment, audioDetached: true } : segment)));
      const sped = segmentsRef.current.some((segment) => targetIds.has(segment.id) && clipSpeed(segment) !== 1);
      notify(sped
        ? "Audio extracted to its own track. It plays at normal speed, so it won't match clips whose speed you changed."
        : `Audio extracted to the track under the video. ${targetIds.size === 1 ? "That clip is" : "Those clips are"} now silent.`);
    } catch (error) {
      studio.setMediaError(error instanceof Error ? error.message : "Could not extract audio from the video.");
    } finally {
      setExtractingAudio(false);
    }
  };

  const downloadExtractedAudio = async () => {
    if (!extractedAudio?.clips.length) {
      notify("The extracted audio was deleted, so there is nothing to download.");
      return;
    }
    try {
      const blob = await renderAudioClips(extractedAudio.blob, extractedAudio.clips);
      downloadFile(blob, `${extractedAudio.name.replace(/\.[^.]+$/, "")}.m4a`);
    } catch (error) {
      studio.setMediaError(error instanceof Error ? `Could not save the audio: ${error.message}` : "Could not save the audio.");
    }
  };

  /** Gives the extracted audio, with any edits made to it, back to the video clips. */
  const mergeSourceAudio = async () => {
    const track = extractedAudio;
    if (!track || !activeMediaUrl || mergingAudio || extractingAudio) return;
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecording?.id ?? null;
    const layout = segmentsRef.current;
    const allDetached = layout.every((segment) => segment.audioDetached);
    // With every clip merged the track's volume becomes the source volume; otherwise it is mixed into the sound.
    const gain = allDetached || originalVolume <= 0 ? 1 : track.volume / originalVolume;
    const edited = !isDetachedAudioInPlace(track.clips, layout, track.sourceDuration);
    const canKeepEdits = track.clips.length > 0 && layout.every((segment) => clipSpeed(segment) === 1);
    if (edited && track.clips.length > 0) {
      const warning = !canKeepEdits ? "Some clips play at another speed, so merging will restore the original sound and drop your changes to the extracted audio."
        : hasLooseAudio(track.clips, layout) ? "Extracted audio with no video clip above it will be removed." : "";
      if (warning && !await confirmWithToast(warning, "Merge")) return;
    }
    setMergingAudio(true);
    try {
      if (canKeepEdits && (edited || Math.abs(gain - 1) > 0.01)) {
        const base = cleanedAudioBlob ?? await extractVideoSound(sourceUrl);
        const merged = await renderMergedAudio(base, track.blob, track.clips, layout, mediaDurationSeconds, gain);
        if (activeMediaUrlRef.current !== sourceUrl || selectedRecordingIdRef.current !== recordingId) return;
        setCleanedAudioBlob(merged);
      }
      checkpoint();
      if (allDetached) setOriginalVolume(track.volume);
      setSegments((current) => current.map((segment) => ({ ...segment, audioDetached: undefined })));
      sourceAudioTrack.setClips([]);
      notify(edited && canKeepEdits ? "Audio merged back into the video with your changes." : "Audio merged back into the video.");
    } catch (error) {
      studio.setMediaError(error instanceof Error ? `Could not merge the audio: ${error.message}` : "Could not merge the audio.");
    } finally {
      setMergingAudio(false);
    }
  };

  const transcribeLoadedVideo = useCallback(async () => {
    if (!activeMediaUrl || studio.captureState !== "idle" || studio.isTranscribing || voiceRecording
      || editedExportProgress !== null || extractingAudio || videoTranscriptionStage) return;
    if (studio.captions.length > 0 && !await confirmWithToast("Replace the current captions with a new transcript of this video?", "Replace")) return;
    const sourceUrl = activeMediaUrl;
    const recordingId = selectedRecording?.id ?? null;
    const requestIsCurrent = () => activeMediaUrlRef.current === sourceUrl && selectedRecordingIdRef.current === recordingId;
    setVideoTranscriptionStage("extracting");
    studio.setMediaError("");
    try {
      const audio = await extractVideoSound(sourceUrl);
      if (!requestIsCurrent()) return;
      setVideoTranscriptionStage("transcribing");
      const captions = await transcribeRecording(audio, studio.sourceLanguage);
      if (!requestIsCurrent()) return;
      if (captions.length === 0) throw new Error("No speech was recognized in this video.");
      checkpoint();
      studio.loadCaptions(captionsFromSource(captions, segmentsRef.current));
      setSelection(null);
      setFocusCaptionId(null);
      notify(`Generated ${captions.length} editable caption segments from the video.`);
    } catch (error) {
      studio.setMediaError(error instanceof Error
        ? `Video transcription failed: ${error.message}`
        : "Video transcription failed.");
    } finally {
      setVideoTranscriptionStage(null);
    }
  }, [
    activeMediaUrl, checkpoint, confirmWithToast, notify, studio.captureState, studio.captions.length, studio.isTranscribing,
    selectedRecording?.id, studio.loadCaptions, studio.setMediaError, studio.sourceLanguage, voiceRecording,
    editedExportProgress, extractingAudio, videoTranscriptionStage,
  ]);

  useEffect(() => {
    if (!autoCaptionUrl || autoCaptionUrl !== activeSourceUrl || mediaDurationSeconds <= 0 || videoTranscodeProgress) return;
    setAutoCaptionUrl("");
    void transcribeLoadedVideo();
  }, [activeSourceUrl, autoCaptionUrl, mediaDurationSeconds, transcribeLoadedVideo, videoTranscodeProgress]);

  const playTimelineRef = useRef(toggleTimelinePlayback);
  playTimelineRef.current = toggleTimelinePlayback;
  useEffect(() => {
    const video = studio.videoRef.current;
    if (!autoPlayUrl || autoPlayUrl !== activeSourceUrl || !video || activeView !== "Studio") return;
    const start = () => {
      setAutoPlayUrl("");
      if (video.paused) void playTimelineRef.current(false, true);
    };
    if (video.currentSrc === autoPlayUrl && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      start();
      return;
    }
    video.addEventListener("canplay", start, { once: true });
    return () => video.removeEventListener("canplay", start);
  }, [activeSourceUrl, activeView, autoPlayUrl, studio.videoRef]);

  /** Builds a video from a template and opens it in Studio. Undo goes back to what was open before. */
  const createFromTemplate = async (request: TemplateRequest, signal: AbortSignal, onProgress: (percentage: number) => void) => {
    const { template, texts } = request;
    if (isProjectBusy()) throw new Error("Finish the current recording, export or other task first.");
    const before = captureProject();
    const customization = createDefaultCaptionCustomization();
    const look = {
      videoFilter: template.filter,
      videoEffects: template.effects,
      videoTransform: { ...DEFAULT_VIDEO_TRANSFORM, aspectRatio: template.aspect },
    };
    const createMusic = async (seconds: number, fadeOut: number, clips: VoiceoverClip[]): Promise<VoiceoverTrack | null> => (
      template.music && request.music ? {
        id: createId(), blob: await generateMusic(template.music.style, seconds, fadeOut), previewUrl: "", name: `${template.name} music`,
        sourceDuration: seconds, volume: template.music.volume, muted: false, clips,
      } : null);
    const fresh = {
      time: 0, converted: false, history: { past: [], future: [] }, voice: null, soundEffects: null, sourceAudio: null, cleanedAudioBlob: null,
      videoFilter: look.videoFilter, sourceLanguage: request.spokenLanguage, targetLanguage: request.targetLanguage,
      originalVolume: 1, masterVolume: 1, videoDisabled: false, hiddenTracks: {},
    };

    let project: ProjectSnapshot;
    let needsCaptions = false;
    if (template.kind === "montage") {
      const { spots } = getTemplateSpots(template);
      const { composeClips } = await import("./lib/composeClips");
      const { blob, parts } = await composeClips(
        request.clips.map((clip, index) => ({ ...clip, seconds: spots[index].end - spots[index].start })),
        getVideoOutputSize(template.aspect, 0, 0, false), signal, onProgress,
      );
      const montage = buildMontage(template, texts, parts);
      const music = await createMusic(getMontageDuration(template), 1, montage.musicClips);
      project = {
        ...fresh,
        recordingId: null,
        mediaFile: new File([blob], `${template.name}.mp4`, { type: blob.type }),
        mediaName: `${template.name}.mp4`,
        title: template.name,
        duration: parts.reduce((sum, part) => sum + part.duration, 0),
        edit: {
          captions: [], segments: montage.segments, transitions: montage.transitions, overlays: montage.overlays,
          videoEffects: look.videoEffects, videoTransform: look.videoTransform, colorGrade: DEFAULT_VIDEO_COLOR_GRADE, voice: null, auxiliaryAudio: [],
        },
        music, captionStyle: "highlight", captionCustomization: customization,
        translationEnabled: false, bilingualCaptions: false, audioDucking: false, clipAudioMuted: !request.keepClipSound,
      };
    } else {
      const base = request.source ? null : before;
      if (!request.source && !base) throw new Error("Open a video in Studio first, or choose one here.");
      const duration = request.source?.duration ?? base!.duration;
      const segments = base?.edit.segments.length ? base.edit.segments : [{ id: createId(), start: 0, end: duration }];
      const first = Math.min(...segments.map((segment) => segment.start));
      const last = Math.max(...segments.map((segment) => segment.end));
      const loop = getLoopSeconds(template.music?.style ?? "soft", Math.min(24, last - first));
      const loops: VoiceoverClip[] = [];
      for (let at = first; at < last - 0.1; at += loop) loops.push({ id: createId(), start: at, offset: 0, duration: Math.min(loop, last - at) });
      const music = await createMusic(loop, 0, loops);
      const captions = base?.edit.captions ?? [];
      needsCaptions = !captions.some((item) => item.text.trim());
      project = {
        ...fresh,
        ...base,
        time: 0,
        history: { past: [], future: [] },
        recordingId: base?.recordingId ?? null,
        mediaFile: request.source?.file ?? base!.mediaFile,
        mediaName: request.source?.file.name ?? base!.mediaName,
        title: request.source ? request.source.file.name.replace(/\.[^.]+$/, "") || template.name : base!.title,
        duration,
        edit: {
          captions, segments, transitions: base?.edit.transitions ?? [],
          overlays: [
            ...(base?.edit.overlays ?? []).filter((overlay) => !overlay.id.startsWith(TEMPLATE_OVERLAY_PREFIX)),
            ...buildTalkOverlays(template, texts, first, last),
          ],
          videoEffects: look.videoEffects, videoTransform: { ...look.videoTransform, speed: base?.edit.videoTransform.speed ?? 1 },
          colorGrade: { ...(base?.edit.colorGrade ?? DEFAULT_VIDEO_COLOR_GRADE), effectLevels: undefined }, voice: null, auxiliaryAudio: [],
        },
        // Without template music, whatever music the video already had stays.
        music: music ?? base?.music ?? null,
        videoFilter: look.videoFilter,
        captionStyle: template.captions.style,
        captionCustomization: { ...customization, ...template.captions.customization },
        sourceLanguage: request.spokenLanguage,
        targetLanguage: request.targetLanguage,
        translationEnabled: template.bilingual,
        bilingualCaptions: template.bilingual,
        audioDucking: music ? true : base?.audioDucking ?? false,
        clipAudioMuted: base?.clipAudioMuted ?? false,
        hiddenTracks: {},
      };
    }
    signal.throwIfAborted();
    if (activeMediaUrlRef.current !== activeMediaUrl || captureStateRef.current !== "idle") {
      throw new Error("The video in Studio changed while this was being built. Try again.");
    }

    projectHistoryRef.current = {
      past: before ? [...projectHistoryRef.current.past, before].slice(-PROJECT_HISTORY_LIMIT) : [],
      future: [],
    };
    const recording = project.recordingId ? studio.recordings.find((item) => item.id === project.recordingId) ?? null : null;
    const sourceUrl = openProject(project, recording);
    if (needsCaptions) setAutoCaptionUrl(sourceUrl);
    if (template.kind === "montage") setAutoPlayUrl(sourceUrl);
    setChosenTemplate(null);
    navigateToView("Studio");
    notify(needsCaptions ? `${template.name} is ready. Captions are being written now.` : `${template.name} is ready. Press play, then change anything you like.`, null, before);
  };

  const cleanSourceAudio = useCallback(async () => {
    if (!activeMediaUrl || !Number.isFinite(mediaDurationSeconds) || mediaDurationSeconds <= 0) {
      setCleanAudioError("Load a video with a known duration before cleaning its audio.");
      return;
    }

    cleanAudioAbortRef.current?.abort();
    const controller = new AbortController();
    cleanAudioAbortRef.current = controller;
    setCleanAudioError("");
    setCleanAudioProgress(0);
    setIsCleaningAudio(true);
    try {
      const { cleanAudioFromVideo } = await import("./lib/cleanAudioFromVideo");
      const blob = await cleanAudioFromVideo(
        activeMediaUrl,
        mediaDurationSeconds,
        (progress) => {
          setCleanAudioProgress(Number.isFinite(progress)
            ? Math.min(100, Math.max(0, progress))
            : null);
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setCleanedAudioBlob(blob);
      notify("Noise-reduced audio is ready. Your original audio and voiceover are preserved.");
    } catch (error) {
      if (!controller.signal.aborted) {
        setCleanAudioError(error instanceof Error ? error.message : "Could not clean the video's audio.");
      }
    } finally {
      if (cleanAudioAbortRef.current === controller) {
        cleanAudioAbortRef.current = null;
        setCleanAudioProgress(null);
        setIsCleaningAudio(false);
      }
    }
  }, [activeMediaUrl, mediaDurationSeconds, notify]);

  const deleteVoiceover = useCallback(() => {
    if (clipImportAbortRef.current) {
      notify("Wait for the current task to finish before deleting the voiceover.");
      return;
    }
    moveCaptionsToVoice(null);
    void fitPictureRef.current(null);
    voiceover.deleteTrack();
  }, [moveCaptionsToVoice, notify, voiceover.deleteTrack]);

  const handleAiVoiceoverGenerated = useCallback(async (
    audio: Blob,
    spoken: SpokenTiming[],
    voiceName: string,
    start: number,
    preserveBackground: boolean,
    expectedRecordingId?: string,
  ) => {
    if (expectedRecordingId && selectedRecordingIdRef.current !== expectedRecordingId) {
      throw new Error("The selected recording changed before the AI voiceover could be attached.");
    }
    let accompaniment: Blob | null = null;
    if (preserveBackground) {
      if (!activeMediaUrl) throw new Error("Load a video before separating its original vocals.");
      setVoiceSeparationInProgress(true);
      try {
        const sourceAudio = await extractAudioFromVideo(activeMediaUrl);
        accompaniment = await separateAudioStem(sourceAudio, selectedRecordingId ?? undefined);
      } finally {
        setVoiceSeparationInProgress(false);
      }
    }

    if (expectedRecordingId && selectedRecordingIdRef.current !== expectedRecordingId) {
      throw new Error("The selected recording changed before the AI voiceover could be attached.");
    }
    const voiceFile = new File([audio], `AI voiceover - ${voiceName}.${audio.type.includes("mp4") ? "m4a" : "mp3"}`, { type: audio.type || "audio/mpeg" });
    const attached = await voiceover.uploadAudio(voiceFile, start);
    if (!attached) throw new Error("Could not attach the generated audio to the voiceover timeline.");
    const { captions } = editStateRef.current;
    const moved = followVoice(captions, getCaptionShifts(captions, spoken));
    moveCaptionsToVoice(spoken);
    if (accompaniment) {
      setCleanedAudioBlob(accompaniment);
      if (sourceAudioTrack.track) {
        // The extracted audio still has the original voice, so the separated sound takes its place.
        sourceAudioTrack.setClips([]);
        setSegments((current) => current.map((segment) => ({ ...segment, audioDetached: undefined })));
      }
      setCleanAudioError("");
    }
    if (activeMediaUrl) {
      notify("AI voiceover attached. Matching the mouth in the video to it…");
      try {
        await fitPictureRef.current(moved, { blob: voiceFile, clips: [{ start, offset: 0, duration: Number.POSITIVE_INFINITY }] });
      } catch (error) {
        studio.setMediaError(`The AI voice was attached, but the mouth could not be matched to it: ${error instanceof Error ? error.message : "the video could not be changed."}`);
        return;
      }
    }
    notify(preserveBackground
      ? "AI voiceover attached. Original vocals were separated while music and system audio were kept."
      : "AI voiceover attached. The original audio track remains unchanged.");
  }, [activeMediaUrl, moveCaptionsToVoice, notify, selectedRecordingId, sourceAudioTrack.setClips, sourceAudioTrack.track, studio.setMediaError, voiceover.uploadAudio]);

  useEffect(() => {
    if (!automaticDubRequest
      || studio.captureState !== "idle"
      || selectedRecording?.id !== automaticDubRequest.recordingId
      || loadedRecordingId !== automaticDubRequest.recordingId
      || studio.isTranscribing
      || automaticDubAttemptedRef.current.has(automaticDubRequest.recordingId)) return;

    const { recordingId, voice } = automaticDubRequest;
    automaticDubAttemptedRef.current.add(recordingId);
    setAutomaticDubRequest(null);
    const savedRecording = studio.recordings.find((recording) => recording.id === recordingId);
    const captions = sortCaptions(savedRecording?.edits?.captions ?? savedRecording?.captions ?? studio.captions).map(atRecordedTime)
      .filter((caption) => caption.text.trim());
    if (captions.length === 0) {
      studio.setMediaError("The selected AI voice could not be applied because this recording has no captions or transcript.");
      return;
    }

    const groupSize = Math.ceil(captions.length / MAX_CAPTION_SPEECH_SEGMENTS);
    const segments = Array.from({ length: Math.ceil(captions.length / groupSize) }, (_, index) => {
      const group = captions.slice(index * groupSize, (index + 1) * groupSize);
      return {
        text: group.map((caption) => translationEnabled
          && caption.translationLanguage === targetLanguage
          && caption.translation?.trim()
          ? caption.translation.trim()
          : caption.text.trim()).join(" "),
        start: group[0].start,
        end: group[group.length - 1].end,
      };
    });
    const characterCount = segments.reduce((total, segment) => total + segment.text.length, 0);
    if (characterCount > 5_000) {
      studio.setMediaError("The selected AI voice could not be applied because the recording transcript exceeds 5,000 characters.");
      return;
    }

    notify(`Applying ${voice.voiceName} to the new recording…`);
    void (async () => {
      try {
        const result = await generateSyncedVoiceover({
          provider: voice.provider,
          voiceId: voice.voiceId,
          language: voice.language,
          segments,
          projectId: recordingId,
          pace: voice.pace,
        });
        await handleAiVoiceoverGenerated(
          result.audio,
          result.spoken,
          voice.voiceName,
          segments[0].start,
          voice.preserveBackground,
          recordingId,
        );
      } catch (error) {
        studio.setMediaError(error instanceof Error
          ? `Could not apply the selected AI voice to the new recording: ${error.message}`
          : "Could not apply the selected AI voice to the new recording.");
      }
    })();
  }, [
    automaticDubRequest, handleAiVoiceoverGenerated, loadedRecordingId, notify, selectedRecording?.id,
    studio.captions, studio.captureState, studio.isTranscribing, studio.recordings, studio.setMediaError,
    targetLanguage, translationEnabled,
  ]);

  const exportTranscript = useCallback(() => {
    if (studio.captions.length === 0) {
      notify("Add or record captions before exporting your transcript.");
      return;
    }
    downloadFile(new Blob([captionsToText(studio.captions)], { type: "text/plain;charset=utf-8" }), "speakytrans-transcript.txt");
    setIsExportMenuOpen(false);
    notify("Transcript downloaded.");
  }, [notify, studio.captions]);

  const exportSubtitles = useCallback(() => {
    if (studio.captions.length === 0) {
      notify("Add or record captions before exporting subtitles.");
      return;
    }
    // When the video was trimmed or cut, subtitle times follow the edited output.
    const outputSegments = activeMediaUrl && mediaDurationSeconds > 0 ? segments : [];
    downloadFile(new Blob([captionsToSrt(studio.captions, outputSegments, shownTransitions, outputSegments.length ? videoTransform.speed : 1)], { type: "text/srt;charset=utf-8" }), "speakytrans-captions.srt");
    setIsExportMenuOpen(false);
    notify("SRT subtitles downloaded.");
  }, [activeMediaUrl, mediaDurationSeconds, notify, segments, shownTransitions, studio.captions, videoTransform.speed]);

  const latestEdits = (recording: RecordedVideo) => (pendingEditSaveRef.current?.recordingId === recording.id
    ? pendingEditSaveRef.current.edits : recording.edits);

  /** Renders the given edits of a recording, either as the whole video or as one picture of it. */
  const renderEdits = async (recording: RecordedVideo, edits: RecordedVideoEdits, onProgress: (progress: number) => void, posterOnly = false) => {
    const isOpen = selectedRecordingId === recording.id;
    const hidden = edits.hiddenTracks ?? {};
    const wholeVideoDetached = detachedWholeVideo(edits);
    const duration = recording.durationSeconds ?? 0;
    // The renderer trims this to the file's real length.
    const segments = edits.segments.length ? edits.segments : [{ id: "full", start: 0, end: duration > 0 ? duration : Number.MAX_SAFE_INTEGER }];
    const urls: string[] = [];
    const withUrl = <T extends { blob: Blob }>(track: T) => {
      const previewUrl = URL.createObjectURL(track.blob);
      urls.push(previewUrl);
      return { ...track, previewUrl };
    };
    try {
      return await renderEditedVideo({
        sourceUrl: isOpen && activeMediaUrl ? activeMediaUrl : recording.sourcePreviewUrl ?? recording.previewUrl,
        segments: wholeVideoDetached ? segments.map((segment) => ({ ...segment, audioDetached: true })) : segments,
        transitions: hidden.transitions ? [] : edits.transitions ?? [],
        originalVolume: (edits.clipAudioMuted ?? edits.clipAudioDisabled) && !wholeVideoDetached ? 0 : edits.originalVolume,
        videoDisabled: Boolean(edits.videoDisabled),
        keepSourceShape: recording.orientation === "landscape",
        captions: hidden.captions ? [] : edits.captions,
        overlays: hidden.overlays ? [] : edits.overlays ?? [],
        translationEnabled: edits.translationEnabled,
        bilingualCaptions: Boolean(edits.bilingualCaptions),
        targetLanguage: edits.targetLanguage,
        captionStyle: edits.captionStyle,
        captionCustomization: edits.captionCustomization ?? createDefaultCaptionCustomization(),
        videoFilter: edits.videoFilter,
        videoEffects: edits.videoEffects ?? [],
        videoTransform: normalizeVideoTransform(edits.videoTransform),
        colorGrade: { ...DEFAULT_VIDEO_COLOR_GRADE, ...edits.colorGrade },
        voiceover: edits.voiceover ? withUrl(edits.voiceover) : null,
        audioTracks: (edits.audioTracks ?? []).map(withUrl),
        audioDucking: Boolean(edits.audioDucking),
        masterVolume: edits.masterVolume ?? 1,
        cleanedAudioBlob: edits.cleanedAudioBlob ?? null,
        format: studio.recordingFormat,
        onProgress,
        posterOnly,
      });
    } finally {
      urls.forEach((url) => URL.revokeObjectURL(url));
    }
  };

  /** Renders a recording with its latest saved edits, whether or not it is open. Returns null if it can't start yet. */
  const renderRecording = async (recording: RecordedVideo): Promise<Blob | null> => {
    const edits = latestEdits(recording);
    if (!edits) return recording.blob;
    const source = recording.sourceBlob ?? recording.blob;
    const key = `${recording.id}|${studio.recordingFormat}|${editSignature(edits)}`;
    const rendered = renderedRecordingRef.current;
    if (rendered?.key === key && rendered.source === source) return rendered.blob;
    if (studio.captureState !== "idle" || voiceRecording) {
      notify("Stop video and voiceover recording before exporting.");
      return null;
    }
    if (editedExportProgress !== null || clipImportAbortRef.current) {
      notify("Wait for the current task to finish before exporting.");
      return null;
    }
    const captions = edits.hiddenTracks?.captions ? [] : edits.captions;
    if (edits.translationEnabled && captions.some((item) => (
      item.text.trim() && (!item.translation?.trim() || item.translationLanguage !== edits.targetLanguage)
    ))) {
      notify("Some captions still need translation. Open this recording in Studio, let the translation finish, then export.");
      return null;
    }
    setEditedExportProgress(0);
    try {
      const blob = await renderEdits(recording, edits, setEditedExportProgress);
      renderedRecordingRef.current = { key, source, blob };
      return blob;
    } catch (error) {
      notify(error instanceof Error ? `Could not export the video: ${error.message}` : "Could not export the video.");
      return null;
    } finally {
      setEditedExportProgress(null);
    }
  };

  /** The stored picture of a recording's current edits. Null if the recording has no edits. */
  const getEditedPreview = (recording: RecordedVideo): Partial<EditedPreview> | null => {
    if (!recording.edits || !hasEdits(recording)) return null;
    const preview = editedPreviews.previews.get(recording.id);
    return preview?.key === editedPreviewKey(recording, recording.edits) ? preview : {};
  };

  // Make the missing pictures for the library, one at a time and only while nothing else needs the computer.
  const makePosterRef = useRef<(recording: RecordedVideo) => Promise<void>>(async () => undefined);
  const failedPostersRef = useRef(new Set<string>());
  makePosterRef.current = async (recording) => {
    const preview = getEditedPreview(recording);
    if (!preview || preview.poster || !recording.edits) return;
    const key = editedPreviewKey(recording, recording.edits);
    if (failedPostersRef.current.has(key)) return;
    try {
      const poster = await renderEdits(recording, recording.edits, () => undefined, true);
      if (recordingsRef.current.find((item) => item.id === recording.id)?.edits === recording.edits) {
        editedPreviews.savePreview(recording.id, key, poster);
      }
    } catch {
      // The card still offers to play the edited version, which reports what went wrong.
      failedPostersRef.current.add(key);
    }
  };
  useEffect(() => {
    if (activeView !== "My videos" || studio.captureState !== "idle" || isExportingEdit || playingRecordingId || !editedPreviews.isLoaded) return;
    let cancelled = false;
    void (async () => {
      for (const recording of studio.recordings) {
        if (cancelled) return;
        await makePosterRef.current(recording);
      }
    })();
    return () => { cancelled = true; };
  }, [activeView, editedPreviews.isLoaded, isExportingEdit, playingRecordingId, studio.captureState, studio.recordings]);

  const exportLatestRecording = async (recording: RecordedVideo) => {
    const blob = await renderRecording(recording);
    if (!blob) return;
    downloadFile(blob, `speakytrans-${recording.id}.${blob.type.toLowerCase().includes("mp4") ? "mp4" : "webm"}`);
    notify("Video downloaded with your latest edits.");
  };

  const exportRecording = useCallback((recording: RecordedVideo) => {
    const extension = recording.blob.type.toLowerCase().includes("mp4") ? "mp4" : "webm";
    downloadFile(recording.blob, `speakytrans-recording-${recording.id}.${extension}`);
    setIsExportMenuOpen(false);
    notify("Original recording downloaded, without later edits.");
  }, [notify]);

  const shareRecording = async (recording: RecordedVideo) => {
    setIsExportMenuOpen(false);
    if (sharingRecordingId) return;
    const cachedLink = shareLinks[recording.id];
    const edits = latestEdits(recording);
    const version = edits ? editSignature(edits) : "";
    if (cachedLink && (sharedVersionsRef.current.get(recording.id) === version
      || !await confirmWithToast("You edited this video after sharing it. Create a new link with the latest edits? The old link will stop working.", "Create new link"))) {
      setActiveShare({ recordingId: recording.id, title: "Watch my SpeakyTrans recording", link: cachedLink });
      return;
    }
    const blob = await renderRecording(recording);
    if (!blob) return;

    setSharingRecordingId(recording.id);
    setShareUploadProgress(0);
    notify("Uploading your recording to create a public share link…");
    try {
      const title = "Watch my SpeakyTrans recording";
      const link = await uploadRecordingForSharing({ ...recording, blob }, title, setShareUploadProgress);
      sharedVersionsRef.current.set(recording.id, version);
      setShareLinks((current) => ({ ...current, [recording.id]: link }));
      setActiveShare({ recordingId: recording.id, title, link });
      if (cachedLink) {
        await revokeHostedVideo(cachedLink).catch(() => notify("The new link is ready, but the old one couldn’t be turned off."));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "The recording couldn’t be uploaded for sharing. Please try again.");
    } finally {
      setSharingRecordingId(null);
      setShareUploadProgress(0);
    }
  };

  const revokeShareLink = useCallback(async () => {
    if (!activeShare) return;
    try {
      await revokeHostedVideo(activeShare.link);
      setShareLinks((current) => {
        const next = { ...current };
        delete next[activeShare.recordingId];
        return next;
      });
      setActiveShare(null);
      notify("Public share link revoked.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The public link couldn’t be revoked. Please try again.");
    }
  }, [activeShare, notify]);

  const exportVideo = useCallback(() => {
    if (studio.captureState !== "idle") {
      notify("Stop recording before exporting the original video.");
      return;
    }
    if (selectedRecording) {
      exportRecording(selectedRecording);
      return;
    }
    if (mediaFile) {
      downloadFile(mediaFile, mediaFile.name);
      setIsExportMenuOpen(false);
      notify("Original video downloaded.");
      return;
    }
    notify("Load or record a video before exporting.");
  }, [exportRecording, mediaFile, notify, selectedRecording, studio.captureState]);

  const deleteRecording = useCallback(async () => {
    if (!deleteTargetId) return;
    const wasSelected = selectedRecordingId === deleteTargetId;
    const nextRecording = studio.recordings.find((recording) => recording.id !== deleteTargetId) ?? null;
    const nextSelection = nextRecording?.id ?? null;
    const deletion = await studio.deleteRecording(deleteTargetId);
    if (!deletion.ok) {
      notify(deletion.message);
      return;
    }
    editedPreviews.forgetPreview(deleteTargetId);
    if (wasSelected) {
      setSelectedRecordingId(nextSelection);
      if (nextRecording) {
        setProjectTitle(`Recording ${studio.recordings.length - studio.recordings.indexOf(nextRecording)}`);
      } else {
        setProjectTitle(mediaName ? mediaName.replace(/\.[^.]+$/, "") || "Untitled video" : "Untitled video");
      }
    }
    setDeleteTargetId(null);
    setIsDeleteConfirmOpen(false);
    notify("Recording permanently deleted from this browser.");
    window.setTimeout(() => {
      if (activeView === "My videos") document.getElementById("video-library-title")?.focus();
      else exportButtonRef.current?.focus();
    }, 0);
  }, [activeView, deleteTargetId, editedPreviews.forgetPreview, mediaName, notify, selectedRecordingId, studio]);

  const requestDeleteRecording = useCallback((recordingId: string) => {
    setDeleteTargetId(recordingId);
    setIsDeleteConfirmOpen(true);
  }, []);

  const closeDeleteConfirm = useCallback(() => {
    setIsDeleteConfirmOpen(false);
    setDeleteTargetId(null);
    window.setTimeout(() => exportButtonRef.current?.focus(), 0);
  }, []);

  const openInStudio = (recordingId: string) => {
    const recordingIndex = studio.recordings.findIndex((recording) => recording.id === recordingId);
    setSelectedRecordingId(recordingId);
    setProjectTitle(`Recording ${studio.recordings.length - recordingIndex}`);
    navigateToView("Studio");
  };

  const playingRecording = activeView === "My videos" ? studio.recordings.find((recording) => recording.id === playingRecordingId) : undefined;
  const closePlayer = () => {
    setPlayingRecordingId(null);
    window.setTimeout(() => document.getElementById(`play-edited-${playingRecordingId}`)?.focus(), 0);
  };
  // Leaving the library, for example with the browser's Back button, also closes the player.
  useEffect(() => {
    if (activeView !== "My videos") setPlayingRecordingId(null);
  }, [activeView]);

  const focusLibraryTitle = () => window.setTimeout(() => document.getElementById("video-library-title")?.focus(), 0);

  const closeRevertConfirm = () => {
    if (isReverting) return;
    setRevertTargetId(null);
    focusLibraryTitle();
  };

  const revertRecording = async () => {
    const recording = studio.recordings.find((item) => item.id === revertTargetId);
    if (!recording || isReverting) return;
    if (isProjectBusy() || sharingRecordingId) {
      setRevertTargetId(null);
      notify("Wait for the current task to finish before reverting this recording.");
      return;
    }
    const isOpen = selectedRecording?.id === recording.id;
    if (pendingEditSaveRef.current?.recordingId === recording.id) pendingEditSaveRef.current = null;
    setIsReverting(true);
    const result = await studio.revertRecording(recording.id);
    setIsReverting(false);
    setRevertTargetId(null);
    if (!result.ok) {
      notify(result.message);
      return;
    }
    editedPreviews.forgetPreview(recording.id);
    if (renderedRecordingRef.current?.key.startsWith(`${recording.id}|`)) renderedRecordingRef.current = null;
    if (isOpen) {
      cancelPendingTranslations();
      reloadDurationRef.current = recording.originalSource ? 0 : mediaDurationRef.current;
      setEditsReloadCount((count) => count + 1);
    }
    notify("Edits removed. Your original recording is back.");
    focusLibraryTitle();
  };

  // Playback stops at the last segment's end, which can be earlier than the file's duration or the caption's end.
  const playbackEnd = studio.captureState === "idle" && activeMediaUrl
    ? segments[segments.length - 1]?.end ?? timelineDuration
    : 0;
  // Look just inside the end so the last caption stays on screen when playback finishes.
  const foundCaption = findCaptionAt(
    studio.captions,
    playbackEnd > 0 && timelineTime >= playbackEnd - 0.001 ? playbackEnd - 0.002 : timelineTime,
  );
  const latestCaption = foundCaption && playbackEnd > 0
    ? { ...foundCaption, end: Math.min(foundCaption.end, playbackEnd) }
    : foundCaption;
  const liveCaptionText = studio.captureState === "recording" ? studio.interimCaption?.text.trim() ?? "" : "";
  // Keep showing the newest translation of the current utterance while a fresher one is fetched.
  const liveOverlayTranslation = liveCaptionText && liveCaptionTranslation && isSameUtterance(liveCaptionTranslation.source, liveCaptionText)
    ? liveCaptionTranslation.text
    : "";
  const committedTranslation = latestCaption?.translationLanguage === targetLanguage && latestCaption.translation?.trim()
    ? latestCaption.translation
    : studio.captureState === "recording" && latestCaption && liveCaptionTranslation
      && isSameUtterance(liveCaptionTranslation.source, latestCaption.text)
      ? liveCaptionTranslation.text
      : "";
  const spokenCaption = liveCaptionText || latestCaption?.text || "";
  const translatedCaption = liveCaptionText ? liveOverlayTranslation : committedTranslation;
  const showBothLanguages = translationEnabled && bilingualCaptions;
  const overlayCaption = translationEnabled && !showBothLanguages ? translatedCaption : spokenCaption;
  const translationPending = translationEnabled
    && !translationError
    && (liveCaptionText ? !liveOverlayTranslation : Boolean(latestCaption && !committedTranslation));
  useEffect(() => {
    studio.setCaptionTranslationOverlay(translationEnabled, translatedCaption, showBothLanguages);
  }, [studio.setCaptionTranslationOverlay, translationEnabled, translatedCaption, showBothLanguages]);
  const disableCapture = studio.captureState === "starting" || studio.captureState === "stopping";
  const showCaptionOverlay = studio.captureState === "starting" || studio.captureState === "recording" || studio.captureState === "paused" || Boolean(activeMediaUrl) || !selectedRecording;
  const canPlayback = Boolean(activeMediaUrl || voiceover.track?.clips.length || additionalAudioTracks.some((track) => track.clips.length)) && studio.captureState === "idle";
  const canDeleteRecording = Boolean(selectedRecording) && studio.captureState === "idle";
  const canClearStudio = Boolean(selectedRecording)
    && studio.captureState === "idle"
    && !voiceRecording
    && !studio.isTranscribing
    && editedExportProgress === null
    && !extractingAudio
    && !isCleaningAudio
    && !voiceSeparationInProgress;
  const effectsUnavailableReason = studio.captureState !== "idle"
    ? "Stop recording"
    : !activeMediaUrl ? "Load a video" : null;
  const handleToolAction = (action: ToolAction) => {
    if (action === "my-videos") navigateToView("My videos");
    else if (action === "templates") navigateToView("Templates");
    else if (action === "export") navigateToView("Export");
    else if (action === "help") navigateToView("Help");
    else if (action === "transitions") setTransitionPickerRequest((current) => current + 1);
    else {
      const recorder = document.getElementById("tool-recorder");
      recorder?.scrollIntoView({ block: "center" });
      recorder?.classList.add("tool-found");
      window.setTimeout(() => recorder?.classList.remove("tool-found"), 1600);
    }
  };
  const changeVideoEffects = (next: VideoEffectId[]) => {
    if (next.length === videoEffects.length && next.every((effect) => videoEffects.includes(effect))) return;
    checkpoint();
    setVideoEffects(next);
    // An effect that is added again starts at its normal strength.
    setColorGrade((current) => ({ ...current, effectLevels: keepLevelsFor(next, current.effectLevels) }));
  };

  if (authLoading) {
    return <main className="auth-loading" role="status">Checking your sign-in…</main>;
  }

  if (!authUser) {
    return (
      <Routes>
        <Route path={APP_PATHS.Auth} element={<AuthPage configurationError={authInitializationError} />} />
        <Route path="*" element={<Navigate to={APP_PATHS.Auth} replace state={{ from: location.pathname }} />} />
      </Routes>
    );
  }

  return (
    <div className="app-shell">
      <StudioSidebar activeView={activeView} recordingCount={studio.recordings.length} onChangeView={navigateToView} userEmail={authUser.email ?? "Signed in"} />

      <main className="main-workspace">
        <header className="topbar">
          <div className="breadcrumb">
            {activeView === "Studio" ? (
              <>
                <button type="button" className="back-button" onClick={() => navigateToView("Studio")} aria-label="Back to studio"><ArrowLeft size={16} /></button>
                <span className="breadcrumb-divider">/</span>
                <Clapperboard size={15} className="crumb-icon" />
                <span className="crumb-label">My studio</span>
                <span className="breadcrumb-divider">/</span>
                <input className="project-title-input" aria-label="Project name" value={projectTitle} onChange={(event) => setProjectTitle(event.target.value)} />
                <span className="saved-state" role="status" title={selectedRecording ? "Edits save automatically in this browser" : "Uploaded videos and their edits are lost when this page closes or refreshes"}><span /> {!selectedRecording ? "In this tab" : editSaveState === "saving" ? "Saving…" : editSaveState === "failed" ? "Edits not saved" : "All edits saved"}</span>
              </>
            ) : (
              <>
                {activeView === "My videos" ? <Film size={15} className="crumb-icon" /> : activeView === "Export" ? <Download size={15} className="crumb-icon" /> : activeView === "Templates" ? <FolderOpen size={15} className="crumb-icon" /> : activeView === "Help" ? <CircleHelp size={15} className="crumb-icon" /> : <Settings2 size={15} className="crumb-icon" />}
                <span className="crumb-label">{activeView}</span>
                {activeView === "My videos" && <span className="saved-state"><span /> {studio.recordings.length} saved locally</span>}
              </>
            )}
          </div>
          <div className="topbar-actions">
            <span role="status" style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
              {studio.isTranscribing ? "Transcribing…" : ""}
            </span>
            {activeView !== "Studio" ? (
              <button type="button" className="export-button" onClick={() => navigateToView("Studio")}><Clapperboard size={15} /><span>Open studio</span></button>
            ) : (
              <>
                <button type="button" className="help-button" aria-label="Help center" onClick={() => navigateToView("Help")}><CircleHelp size={16} /><span>Help</span></button>
                <button type="button" className="more-button" aria-label="More project options" onClick={() => notify("Recordings and their edits save automatically in this browser. Uploaded videos stay in this tab only.")}><MoreHorizontal size={19} /></button>
                <div className="export-menu-wrap">
                  <button ref={exportButtonRef} type="button" className="export-button" onClick={() => setIsExportMenuOpen((open) => !open)} aria-expanded={isExportMenuOpen} aria-haspopup="menu">
                    <ArrowDownToLine size={15} /><span>Export</span><ChevronDown size={13} className="export-chevron" />
                  </button>
                  {isExportMenuOpen && (
                    <div className="export-menu" role="menu" aria-label="Export your project">
                      <div className="export-menu-title">Download your work</div>
                      <button type="button" role="menuitem" onClick={exportVideo} disabled={(!selectedRecording && !mediaFile) || studio.captureState !== "idle"}><Video size={15} /><span><strong>Original video</strong><small>{selectedRecording ? "The recording without later edits" : mediaFile ? mediaName : "Load or record a video first"}</small></span><Download size={14} /></button>
                      {selectedRecording && <button type="button" role="menuitem" disabled={sharingRecordingId !== null || editedExportProgress !== null} onClick={() => void shareRecording(selectedRecording)}><Share2 size={15} /><span><strong>{sharingRecordingId === selectedRecording.id ? `Uploading · ${shareUploadProgress}%` : "Share video"}</strong><small>Uploads your latest edits, then choose a social app</small></span></button>}
                      <button type="button" role="menuitem" onClick={() => void exportEditedVideo()} disabled={!activeMediaUrl || mediaDurationSeconds <= 0 || studio.captureState !== "idle" || voiceRecording || editedExportProgress !== null}>
                        <Sparkles size={15} />
                        <span><strong>{editedExportProgress === null ? "Export edited video" : `Rendering video · ${Math.round(editedExportProgress)}%`}</strong><small>Trim · corrected captions · voiceover · {studio.recordingFormat.toUpperCase()}</small></span>
                        <Download size={14} />
                      </button>
                      <button type="button" role="menuitem" onClick={exportSubtitles}><Subtitles size={15} /><span><strong>Subtitles</strong><small>SRT · timed captions</small></span><Download size={14} /></button>
                      <button type="button" role="menuitem" onClick={exportTranscript}><FileText size={15} /><span><strong>Transcript</strong><small>TXT · plain text</small></span><Download size={14} /></button>
                      {selectedRecording && canDeleteRecording && <button className="delete-recording-item" type="button" role="menuitem" onClick={() => {
                        setIsExportMenuOpen(false);
                        requestDeleteRecording(selectedRecording.id);
                      }}><Trash2 size={15} /><span><strong>Delete recorded video</strong><small>Remove this recording from the tab</small></span></button>}
                      <button type="button" role="menuitem" onClick={() => navigateToView("Export")}><ArrowDownToLine size={15} /><span><strong>Open export page</strong><small>Manage downloads for all recordings</small></span></button>
                      <p>Shared video links are public to anyone who has them.</p>
                    </div>
                  )}
                  <button type="button" className="account-button" onClick={() => void signOut()} disabled={signingOut || studio.captureState !== "idle" || voiceRecording} aria-label={signingOut ? "Signing out" : "Sign out"} title={studio.captureState !== "idle" || voiceRecording ? "Stop active recordings before signing out" : `Sign out ${authUser.email ?? ""}`}>
                    <LogOut size={14} /><span>{signingOut ? "Signing out…" : "Sign out"}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        {editedExportProgress !== null && (
          <div className="render-progress" role="status" aria-live="polite">
            <div><Sparkles size={14} /><span>Rendering your video with its latest edits. Keep this tab open.</span><strong>{Math.round(editedExportProgress)}%</strong></div>
            <progress value={editedExportProgress} max="100" aria-label="Edited video export progress" />
          </div>
        )}
        {sharingRecordingId !== null && (
          <div className="render-progress share-upload-progress" role="status" aria-live="polite">
            <div><Share2 size={14} /><span>Uploading recording to create a shareable link</span><strong>{shareUploadProgress}%</strong></div>
            <progress value={shareUploadProgress} max="100" aria-label="Video share upload progress" />
          </div>
        )}

        <Routes>
          <Route path="/" element={<Navigate to={APP_PATHS.Studio} replace />} />
          <Route path={APP_PATHS.Auth} element={<Navigate to={APP_PATHS.Studio} replace />} />
          <Route path={APP_PATHS.Studio} element={null} />
          <Route path={APP_PATHS["My videos"]} element={
            <VideoLibrary
              recordings={studio.recordings}
              isRecordingsLoading={studio.isRecordingsLoading}
              recordingsLoadError={studio.recordingsLoadError}
              recordingsSaveError={studio.recordingsSaveError}
              onRetryLoadRecordings={studio.loadPersistedRecordings}
              isCaptureBusy={studio.captureState !== "idle"}
              onOpenInStudio={openInStudio}
              onExport={(recording) => void exportLatestRecording(recording)}
              isExporting={editedExportProgress !== null}
              onShare={(recording) => void shareRecording(recording)}
              sharingRecordingId={sharingRecordingId}
              onDelete={requestDeleteRecording}
              getEditedPreview={getEditedPreview}
              onPlayEdited={(recordingId) => {
                studio.videoRef.current?.pause();
                voiceoverAudioRef.current?.pause();
                setPlayingRecordingId(recordingId);
              }}
              onRevert={setRevertTargetId}
              onCreateRecording={() => navigateToView("Studio")}
            />
          } />
          <Route path="/my-videos" element={<Navigate to={APP_PATHS["My videos"]} replace />} />
          <Route path={APP_PATHS.Export} element={
            <ExportPage
              recordings={studio.recordings}
              captionCount={studio.captions.length}
              onExportVideo={(recording) => void exportLatestRecording(recording)}
              onExportOriginal={exportRecording}
              openRecordingId={selectedRecording?.id ?? null}
              openUpload={!selectedRecording && mediaFile && activeMediaUrl && mediaDurationSeconds > 0 ? {
                title: projectTitle.trim() || mediaName,
                summary: describeEdits({
                  segments, transitions, captions: studio.captions, overlays: visualOverlays, voiceover: voiceover.track,
                  audioTracks: additionalAudioTracks, videoTransform, hiddenTracks,
                }),
                onExport: () => void exportEditedVideo(),
                onExportOriginal: exportVideo,
              } : null}
              onOpenStudio={() => navigateToView("Studio")}
              exportFormat={studio.recordingFormat}
              isExporting={editedExportProgress !== null}
              onShareVideo={(recording) => void shareRecording(recording)}
              sharingRecordingId={sharingRecordingId}
              onExportTranscript={exportTranscript}
              onExportSubtitles={exportSubtitles}
            />
          } />
          <Route path={APP_PATHS.Templates} element={
            <TemplatesPage onChooseTemplate={setChosenTemplate} />
          } />
          <Route path={APP_PATHS.Help} element={<InfoPage page="Help" onNavigate={navigateToView} />} />
          <Route path={APP_PATHS.Settings} element={<InfoPage page="Settings" onNavigate={navigateToView} />} />
          <Route path="*" element={<Navigate to={APP_PATHS.Studio} replace />} />
        </Routes>
        <div className="studio-content" hidden={activeView !== "Studio"}>
          <div className="studio-heading-row">
            <div><div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><Sparkles size={12} /></span> A LITTLE MORE YOU, IN EVERY LANGUAGE</div><h1>Make something <span>understood.</span></h1><p>Record it. Say it. Let your words travel further.</p></div>
            <div className="project-meta"><span className="meta-icon"><Globe2 size={14} /></span><span>Private by default</span><span className="meta-divider" /><span>{selectedRecording ? "Recorded video" : mediaName ? "Imported video" : "Untitled project"}</span></div>
          </div>

          <div className="editor-workspace">
            <div className="preview-panel">
              <VideoCanvas
                videoRef={studio.videoRef}
                mediaUrl={activeMediaUrl}
                cleanedAudioUrl={cleanedAudioUrl}
                caption={overlayCaption}
                translatedCaption={showBothLanguages ? translatedCaption : null}
                captionStart={latestCaption?.start ?? null}
                captionEnd={latestCaption?.end ?? null}
                currentTime={timelineTime}
                translationEnabled={translationEnabled}
                translationPending={translationPending}
                captionStyle={studio.captionStyle}
                captionCustomization={studio.captionCustomization}
                captionId={latestCaption?.id ?? null}
                videoFilter={studio.videoFilter}
                videoEffects={videoEffects}
                colorGrade={colorGrade}
                videoTransform={videoTransform}
                segments={segments}
                transitions={shownTransitions}
                overlays={hiddenTracks.overlays && studio.captureState === "idle" ? NO_OVERLAYS : visualOverlays}
                overlayAssetUrls={overlayAssetUrls}
                selectedOverlayId={selection?.kind === "overlay" ? selection.id : null}
                onOverlayPositionChange={(id, positionX, positionY) => updateOverlay(id, { positionX, positionY })}
                onOverlayEditStart={checkpoint}
                onOverlaySelect={(id) => {
                  setSelection({ kind: "overlay", id });
                  setOverlaySelectRequest((current) => current + 1);
                }}
                onOverlayEdit={(id) => {
                  setSelection({ kind: "overlay", id });
                  setOverlayEditRequest((current) => current + 1);
                }}
                onOverlayDelete={deleteOverlay}
                onOverlayUpdate={updateOverlay}
                overlayVolume={aiVoicePreviewPlaying ? 0 : masterVolume}
                volume={clipAudioMuted || aiVoicePreviewPlaying ? 0 : originalVolume * masterVolume}
                videoDisabled={videoDisabled}
                audioMuted={clipAudioMuted || aiVoicePreviewPlaying}
                orientation={previewOrientation}
                recordingSource={studio.recordingSource}
                isCapturing={studio.captureState === "starting" || studio.captureState === "recording" || studio.captureState === "paused"}
                isRecording={studio.captureState === "recording"}
                isScreenCameraRecording={studio.captureState === "recording" && studio.recordingSource === "screen-camera"}
                cameraPreviewStream={studio.cameraPreviewStream}
                cameraCorner={studio.cameraCorner}
                cameraPosition={studio.cameraPosition}
                onCameraPositionChange={studio.setCameraPosition}
                showCaptionOverlay={showCaptionOverlay && !(hiddenTracks.captions && studio.captureState === "idle")}
                onTimeChange={handlePreviewTimeChange}
                onDurationChange={handlePreviewDurationChange}
                onPlaybackChange={handlePreviewPlaybackChange}
                onTogglePlayback={() => void toggleTimelinePlayback()}
                onUpload={handleUpload}
                onOpenEffects={() => setEffectsRequest((current) => current + 1)}
                onError={studio.setMediaError}
                onUnsupportedMedia={handleUnsupportedVideo}
              />
              <div className="capture-controls" id="tool-recorder" role="group" aria-labelledby="recorder-title">
                <h2 className="recorder-title" id="recorder-title">Recorder</h2>
                <div className="capture-info">
                  <span className={`capture-dot${studio.captureState === "recording" ? " recording" : ""}`} />
                  <span>{studio.captureState === "paused"
                    ? "Recording paused"
                    : studio.captureState === "recording"
                    ? studio.recordingSource === "camera" ? "Recording in progress" : "Recording your screen"
                    : studio.captureState === "starting"
                      ? studio.recordingSource === "camera" ? "Starting camera…" : "Choose what to share…"
                      : studio.captureState === "stopping" ? "Finishing your video…"
                      : RECORDING_SOURCES.find((option) => option.id === studio.recordingSource)?.description}</span>
                  <span className="capture-time">{timestamp(studio.elapsedSeconds)}</span>
                </div>
                <div className="recording-source-control">
                  <div className="recording-source-options" role="radiogroup" aria-label="What to record">
                    {RECORDING_SOURCES.map((option) => {
                      const needsScreen = option.id !== "camera";
                      const unavailable = needsScreen && !studio.screenCaptureSupported;
                      const Icon = option.id === "camera" ? Video : option.id === "screen" ? Monitor : PictureInPicture2;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={studio.recordingSource === option.id}
                          className={`recording-source-option${studio.recordingSource === option.id ? " selected" : ""}`}
                          disabled={studio.captureState !== "idle" || unavailable}
                          title={unavailable ? "Screen recording isn't supported in this browser" : option.description}
                          onClick={() => studio.setRecordingSource(option.id as RecordingSource)}
                        >
                          <Icon size={13} /><span>{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {studio.recordingSource === "camera" && (
                    <label className="camera-zoom-control">
                      <span>Zoom</span>
                      <select
                        value={studio.cameraZoom}
                        disabled={studio.captureState !== "idle"}
                        onChange={(event) => {
                          const zoom = CAMERA_ZOOM_LEVELS.find((level) => level === Number(event.currentTarget.value));
                          if (zoom !== undefined) studio.setCameraZoom(zoom);
                        }}
                        aria-label="Camera zoom level"
                      >
                        {CAMERA_ZOOM_LEVELS.map((zoom) => <option value={zoom} key={zoom}>{zoom}x</option>)}
                      </select>
                    </label>
                  )}
                  {studio.recordingSource === "screen-camera" && (
                    <label className="camera-corner-control" title="Where your camera bubble sits — you can change it while recording">
                      <span className="visually-hidden">Camera bubble position</span>
                      <select value={studio.cameraCorner} onChange={(event) => studio.setCameraCorner(event.target.value as CameraCorner)} aria-label="Camera bubble position">
                        <option value="bottom-right">Camera ↘</option>
                        <option value="bottom-left">Camera ↙</option>
                        <option value="top-right">Camera ↗</option>
                        <option value="top-left">Camera ↖</option>
                      </select>
                    </label>
                  )}
                </div>
                <label className="recording-format-control" htmlFor="recording-format">
                  <span>Format</span>
                  <select
                    id="recording-format"
                    aria-label="Recording video format"
                    value={studio.recordingFormat}
                    disabled={studio.captureState !== "idle" || studio.availableRecordingFormats.length === 0}
                    onChange={(event) => {
                      const selected = studio.availableRecordingFormats.find((format) => format.id === event.target.value);
                      if (selected) studio.setRecordingFormat(selected.id);
                    }}
                  >
                    {studio.availableRecordingFormats.map((format) => <option value={format.id} key={format.id}>{format.label}</option>)}
                    {studio.availableRecordingFormats.length === 0 && <option value="webm">Unavailable</option>}
                  </select>
                </label>
                {studio.captureState === "recording" || studio.captureState === "paused" ? (
                  <div className="capture-actions">
                    {studio.recordingSource === "screen-camera" && !floatingOverlayOpen && (
                      <button
                        type="button"
                        className="record-button capture-pause-button floating-overlay-button"
                        onClick={() => void openFloatingRecordingOverlay()}
                        title="Reopen the floating camera and recording-status overlay"
                      >
                        <PictureInPicture2 size={11} /> Show floating overlay
                      </button>
                    )}
                    <button
                      type="button"
                      className="record-button capture-pause-button"
                      onClick={studio.captureState === "recording" ? studio.pauseRecording : studio.resumeRecording}
                    >
                      {studio.captureState === "recording" ? <Pause size={11} /> : <Play size={11} />}
                      {studio.captureState === "recording" ? "Pause recording" : "Resume recording"}
                    </button>
                    <button type="button" className="record-button is-recording" onClick={studio.stopRecording}>
                      <span className="stop-square" /> Stop recording
                    </button>
                  </div>
                ) : (
                  <div className="capture-actions">
                    {studio.recordingSource === "screen-camera" && (
                      <button
                        type="button"
                        className="record-button capture-pause-button floating-overlay-button"
                        onClick={() => void openFloatingRecordingOverlay()}
                        disabled={floatingOverlayOpen}
                        aria-pressed={floatingOverlayOpen}
                        title="Open the floating camera and recording-status overlay"
                      >
                        <PictureInPicture2 size={11} />
                        {floatingOverlayOpen ? "Floating overlay open" : "Open floating overlay"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="record-button"
                      onClick={startVideoRecording}
                      disabled={disableCapture || studio.availableRecordingFormats.length === 0}
                    >
                      {studio.captureState === "starting" || studio.captureState === "stopping"
                        ? null
                        : <span className="record-icon" />}
                      {studio.captureState === "starting" ? "Preparing…" : studio.captureState === "stopping" ? "Saving…" : "Start recording"}
                    </button>
                    {canClearStudio && (
                      <button
                        type="button"
                        className="record-button capture-pause-button"
                        onClick={clearStudio}
                        title="Clear the current preview and captions. Saved recordings and their captions stay in My Videos."
                      >
                        <X size={11} /> Clear studio
                      </button>
                    )}
                  </div>
                )}
              </div>
              {clipImportProgress !== null && (
                <div className="media-transcode-status" role="status" aria-live="polite">
                  <div className="media-transcode-heading">
                    <span>Adding your clip on this device…</span>
                    <span>{Math.round(clipImportProgress)}%</span>
                  </div>
                  <progress max={100} value={clipImportProgress} />
                  <div className="media-transcode-footer">
                    <span>Keep this tab open. Your files aren’t uploaded.</span>
                    <button type="button" onClick={() => clipImportAbortRef.current?.abort()}>Cancel</button>
                  </div>
                </div>
              )}
              {videoTranscodeProgress?.sourceUrl === activeSourceUrl && (
                <div className="media-transcode-status" role="status" aria-live="polite">
                  <div className="media-transcode-heading">
                    <span>{videoTranscodeProgress.progress.phase === "preparing" ? "Preparing the local video converter…" : "Converting video on this device…"}</span>
                    {videoTranscodeProgress.progress.phase === "converting" && <span>{Math.round(videoTranscodeProgress.progress.percentage)}%</span>}
                  </div>
                  {videoTranscodeProgress.progress.phase === "converting" && <progress max={100} value={videoTranscodeProgress.progress.percentage} />}
                  <div className="media-transcode-footer">
                    <small>Your video stays on this device. Codec components download only when needed.</small>
                    <button type="button" onClick={cancelVideoTranscode}>Cancel</button>
                  </div>
                </div>
              )}
              {studio.mediaError && <div className="media-error" role="alert"><span>{studio.mediaError}</span><button type="button" onClick={() => studio.setMediaError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
              {!studio.recognitionSupported && <p className="compatibility-note">Live speech recognition isn’t available in this browser. You can still import a video and add captions manually.</p>}
              <CaptionTimeline
                videoRef={studio.videoRef}
                mediaUrl={activeMediaUrl}
                captions={studio.captions}
                interimCaption={studio.interimCaption}
                currentTime={timelineTime}
                durationSeconds={studio.captureState === "idle" ? arranged ? timelineDuration : Math.max(studio.elapsedSeconds, mediaDurationSeconds) : studio.elapsedSeconds}
                isCaptureActive={studio.captureState !== "idle"}
                isCaptureRecording={studio.captureState === "recording"}
                canPlayback={canPlayback}
                isPlaying={isVideoPlaying || isVoiceTrackPlaying}
                hasVideo={studio.captureState === "idle" && Boolean(activeMediaUrl) && mediaDurationSeconds > 0}
                segments={segments}
                transitions={transitions}
                overlays={visualOverlays}
                voiceoverTrack={voiceover.track}
                audioTracks={additionalAudioTracks}
                selection={selection}
                focusCaptionId={focusCaptionId}
                shortcutsEnabled={activeView === "Studio" && !isDeleteConfirmOpen}
                canUndo={historyVersion >= 0 && (historyRef.current.past.length > 0 || projectHistoryRef.current.past.length > 0)}
                canRedo={historyVersion >= 0 && (historyRef.current.future.length > 0 || projectHistoryRef.current.future.length > 0)}
                onUndo={undo}
                onRedo={redo}
                onCheckpoint={checkpoint}
                onNotify={notify}
                onSelectionChange={(next) => {
                  changeSelection(next);
                  if (next?.kind === "overlay") setOverlaySelectRequest((current) => current + 1);
                }}
                onAddCaption={addManualCaption}
                onSeek={seekTimeline}
                onTogglePlayback={() => void toggleTimelinePlayback()}
                onSegmentsChange={changeSegments}
                onTransitionsChange={setTransitions}
                onVoiceClipsChange={voiceover.setClips}
                onAudioClipsChange={(trackId, clips) => {
                  if (musicTrack.track?.id === trackId) musicTrack.setClips(clips);
                  if (soundEffectsTrack.track?.id === trackId) soundEffectsTrack.setClips(clips);
                  if (sourceAudioTrack.track?.id === trackId) sourceAudioTrack.setClips(clips);
                }}
                clipsSilent={clipAudioMuted}
                pictureOff={videoDisabled}
                hiddenTracks={hiddenTracks}
                onPictureToggle={() => setVideoDisabled((disabled) => !disabled)}
                onClipSoundToggle={() => setClipAudioMuted((muted) => !muted)}
                onHiddenTrackToggle={(track) => setHiddenTracks((current) => ({ ...current, [track]: !current[track] }))}
                onVoiceToggle={() => voiceover.setMuted(!voiceover.track?.muted)}
                onAudioTrackToggle={(trackId) => {
                  [musicTrack, soundEffectsTrack, sourceAudioTrack].forEach((item) => {
                    if (item.track?.id === trackId) item.setMuted(!item.track.muted);
                  });
                }}
                mergingAudio={mergingAudio}
                canExtractAudio={canExtractAudio}
                extractingAudio={extractingAudio}
                extractLabel={extractLabel}
                onExtractAudio={() => void extractSourceAudio()}
                onDownloadExtractedAudio={() => void downloadExtractedAudio()}
                onMergeExtractedAudio={() => void mergeSourceAudio()}
                onVoiceVolumeChange={voiceover.setVolume}
                onCaptionChange={changeCaptionText}
                onCaptionTimingChange={studio.updateCaptionTiming}
                onSplitCaption={splitCaptionAt}
                onDeleteCaption={deleteCaption}
                onDeleteAllCaptions={() => deleteCaptions(studio.captions.map((item) => item.id))}
                fileDurationSeconds={mediaDurationSeconds}
                onClipLayoutChange={changeClipLayout}
                onAddVideoClips={(files, time) => void addVideoClips(files, time)}
                addingClip={clipImportProgress !== null}
                transitionPickerRequest={transitionPickerRequest}
                onAssetDrop={handleTimelineAssetDrop}
                onOverlayTimingChange={(id, start, end) => updateOverlay(id, { start, end })}
                onOverlayDelete={deleteOverlay}
              />
            </div>
            <EditorPanel
              videoEffects={videoEffects}
              effectsUnavailableReason={effectsUnavailableReason}
              onVideoEffectsChange={changeVideoEffects}
              effectsRequest={effectsRequest}
              canImportMedia={studio.captureState === "idle" && clipImportProgress === null && characterProgress === null}
              onUploadVideo={handleUpload}
              onAddClips={(files) => void addVideoClips(files, Number.MAX_SAFE_INTEGER)}
              outputFormat={studio.recordingFormat}
              onToolAction={handleToolAction}
              captions={studio.captions}
              canTranscribeVideo={Boolean(activeMediaUrl)
                && mediaDurationSeconds > 0
                && studio.captureState === "idle"
                && !studio.isTranscribing
                && !voiceRecording
                && editedExportProgress === null
                && !extractingAudio
                && videoTranscriptionStage === null}
              videoTranscriptionStage={videoTranscriptionStage}
              onTranscribeVideo={() => void transcribeLoadedVideo()}
              voiceCapture={voiceCapture}
              voiceCaptureDisabled={voiceCaptureDisabled}
              onVoiceCaptureUse={(use) => void placeVoiceCapture(use)}
              onVoiceCaptureDownload={downloadVoiceCapture}
              overlays={visualOverlays}
              overlayAssetUrls={overlayAssetUrls}
              durationSeconds={timelineDuration}
              sourceLanguage={studio.sourceLanguage}
              liveCaptionsEnabled={studio.liveCaptionsEnabled}
              liveCaptionsSupported={studio.recognitionSupported}
              targetLanguage={targetLanguage}
              translationEnabled={translationEnabled}
              bilingualCaptions={showBothLanguages}
              translationLoading={translationLoading || liveTranslationLoading}
              translationError={translationError}
              captionStyle={studio.captionStyle}
              captionCustomization={studio.captionCustomization}
              onCaptionCustomizationChange={studio.setCaptionCustomization}
              videoFilter={studio.videoFilter}
              colorGrade={colorGrade}
              videoRef={studio.videoRef}
              onColorGradeChange={setColorGrade}
              onColorGradeEditStart={checkpoint}
              editorAgentContext={{
                duration: timelineDuration,
                playhead: timelineTime,
                captions: studio.captions.slice(0, 40).map(({ text, start, end }) => ({ text, start, end })),
                effects: videoEffects,
              }}
              editorAgentDisabledReason={studio.captureState !== "idle"
                ? "Finish recording to create an edit plan."
                : editedExportProgress !== null
                  ? "Wait for the export to finish to create an edit plan."
                  : !activeMediaUrl ? "Import or record a video to create an edit plan." : ""}
              onApplyEditorAgentActions={applyEditorAgentActions}
              characterGallery={{
                current: characterSwap ?? null,
                progress: characterProgress,
                error: characterError,
                duration: mediaDurationSeconds,
                disabledReason: !activeMediaUrl || mediaDurationSeconds <= 0
                  ? "Import or record a video first."
                  : isProjectBusy() ? "Wait for the current task to finish." : "",
                onReplace: (request) => void replaceWithCharacter(request),
                onRestore: () => void restorePerson(),
                onCancel: () => clipImportAbortRef.current?.abort(),
              }}
              transcriptText={captionsToText(studio.captions)}
              onExportTranscript={exportTranscript}
              onExportSubtitles={exportSubtitles}
              videoTransform={videoTransform}
              onVideoTransformChange={(update) => setVideoTransform((current) => normalizeVideoTransform({ ...current, ...update }))}
              onTransformEditStart={checkpoint}
              voiceTrackPlaying={isVoiceTrackPlaying}
              voiceTrackPlaybackEnabled={studio.captureState === "idle"}
              voicePreviewPlaying={aiVoicePreviewPlaying}
              canPreviewVoiceover={Boolean(activeMediaUrl) && studio.captureState === "idle"}
              playhead={timelineTime}
              onPreviewVoiceover={handleVoicePreview}
              onVoicePlaybackHandlerChange={handleAiVoicePlaybackHandlerChange}
              onVoiceSelectionChange={handleAiVoiceSelectionChange}
              voiceoverTrack={voiceover.track}
              musicTrack={musicTrack.track}
              soundEffectsTrack={soundEffectsTrack.track}
              extractedAudioTrack={extractedAudio}
              mergingAudio={mergingAudio}
              onExtractedAudioVolumeChange={sourceAudioTrack.setVolume}
              onExtractedAudioMuteToggle={() => sourceAudioTrack.setMuted(!sourceAudioTrack.track?.muted)}
              onDownloadExtractedAudio={() => void downloadExtractedAudio()}
              onMergeExtractedAudio={() => void mergeSourceAudio()}
              onMusicUpload={(file) => { void musicTrack.uploadAudio(file, timelineTime); }}
              onSoundEffectsUpload={(file) => { void soundEffectsTrack.uploadAudio(file, timelineTime); }}
              onGenerateSoundEffect={(preset, duration) => { void generateSoundEffectAtPlayhead(preset, duration); }}
              onMusicVolumeChange={musicTrack.setVolume}
              onSoundEffectsVolumeChange={soundEffectsTrack.setVolume}
              audioDucking={audioDucking}
              onAudioDuckingChange={setAudioDucking}
              masterVolume={masterVolume}
              onMasterVolumeChange={setMasterVolume}
              voiceRecording={voiceRecording}
              voiceoverError={voiceover.error}
              originalVolume={originalVolume}
              videoDisabled={videoDisabled}
              clipAudioMuted={clipAudioMuted}
              voiceoverMuted={Boolean(voiceover.track?.muted)}
              canExtractAudio={canExtractAudio}
              extractLabel={extractLabel}
              extractingAudio={extractingAudio}
              canCleanAudio={Boolean(activeMediaUrl) && Number.isFinite(mediaDurationSeconds) && mediaDurationSeconds > 0 && studio.captureState === "idle" && !voiceRecording && editedExportProgress === null && !extractingAudio && !extractedAudio}
              cleaningAudioProgress={cleanAudioProgress}
              isCleaningAudio={isCleaningAudio}
              cleanAudioError={cleanAudioError}
              hasCleanedAudio={Boolean(cleanedAudioBlob)}
              voiceGenerationEnabled={Boolean(activeMediaUrl)
                && studio.captureState === "idle"
                && !voiceRecording
                && editedExportProgress === null}
              voiceSeparationInProgress={voiceSeparationInProgress}
              projectId={selectedRecordingId ?? projectTitle}
              selectedCaptionId={selection?.kind === "caption" ? selection.id : null}
              activeCaptionId={latestCaption?.id ?? null}
              onOriginalVolumeChange={setOriginalVolume}
              onMusicMuteToggle={() => musicTrack.setMuted(!musicTrack.track?.muted)}
              onSoundEffectsMuteToggle={() => soundEffectsTrack.setMuted(!soundEffectsTrack.track?.muted)}
              onVideoDisableToggle={() => setVideoDisabled((disabled) => !disabled)}
              onClipAudioMuteToggle={() => setClipAudioMuted((muted) => !muted)}
              onVoiceoverVolumeChange={voiceover.setVolume}
              onVoiceoverMuteToggle={() => voiceover.setMuted(!voiceover.track?.muted)}
              onExtractAudio={() => void extractSourceAudio()}
              onCleanAudio={() => void cleanSourceAudio()}
              onClearCleanedAudio={() => {
                cleanAudioAbortRef.current?.abort();
                setCleanedAudioBlob(null);
                setCleanAudioProgress(null);
                setIsCleaningAudio(false);
                setCleanAudioError("");
                notify("Cleaned audio removed. The original video audio will be used.");
              }}
              onLiveCaptionsToggle={studio.setLiveCaptionsEnabled}
              onSelectCaption={(id) => {
                changeSelection({ kind: "caption", id });
                const item = studio.captions.find((caption) => caption.id === id);
                if (item && (timelineTime < item.start || timelineTime >= item.end)) seekTimeline(item.start);
              }}
              onSourceLanguageChange={(language) => {
                studio.setSourceLanguage(language);
                cancelPendingTranslations();
                studio.clearCaptionTranslations();
                const sourceCode = getTranslationLanguageCode(language);
                if (sourceCode === targetLanguage) {
                  const fallbackTarget = TRANSLATION_LANGUAGES.find((option) => option.code === "en" && option.code !== sourceCode)
                    ?? TRANSLATION_LANGUAGES.find((option) => option.code !== sourceCode);
                  if (fallbackTarget) setTargetLanguage(fallbackTarget.code);
                }
              }}
              onTargetLanguageChange={(language) => {
                setTargetLanguage(language);
                cancelPendingTranslations();
                studio.clearCaptionTranslations();
                setTranslationError("");
              }}
              onTranslationToggle={(enabled) => {
                cancelPendingTranslations();
                setTranslationEnabled(enabled);
                if (!enabled) setBilingualCaptions(false);
                setTranslationError("");
              }}
              onBilingualCaptionsToggle={(enabled) => {
                setBilingualCaptions(enabled);
                // Showing both languages needs the translation, so turn it on too.
                if (enabled) setTranslationEnabled(true);
              }}
              onCaptionStyleChange={studio.setCaptionStyle}
              onVideoFilterChange={studio.setVideoFilter}
              onVoiceTrackPlaybackToggle={() => void toggleTimelinePlayback(true)}
              onVoiceoverDelete={deleteVoiceover}
              onVoiceoverErrorDismiss={() => voiceover.setError("")}
              onAiVoiceoverGenerated={handleAiVoiceoverGenerated}
              onCaptionChange={changeCaptionText}
              onCaptionDelete={deleteCaption}
              onCaptionBulkDelete={deleteCaptions}
              onAddCaption={addManualCaption}
              onAddTextOverlay={addTextOverlay}
              onAddScene={addScene}
              selectedOverlayId={selection?.kind === "overlay" ? selection.id : null}
              overlayEditRequest={overlayEditRequest}
              overlaySelectRequest={overlaySelectRequest}
              onAddImageOverlay={(file, start, end) => void addImageOverlay(file, start, end)}
              onAddVideoOverlay={(file) => void addVideoOverlay(file)}
              onUpdateOverlay={updateOverlay}
              onDeleteOverlay={deleteOverlay}
              onOverlayEditStart={checkpoint}
              onAttachAiMedia={attachAiMedia}
            />
          </div>
          <footer className="workspace-footer"><span><span className="footer-spark">✳</span> Made for the way you speak.</span><span>Local by default <span className="footer-lock">·</span> <button type="button" onClick={() => notify("Recordings stay in this browser unless you share one. Sharing uploads a copy to public storage, where anyone with the link can watch it. Translation sends caption text online only when enabled.")}>A note on privacy</button></span></footer>
        </div>
      </main>
      {isDeleteConfirmOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeDeleteConfirm();
        }}>
          <section
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-recording-title"
            aria-describedby="delete-recording-description"
            onKeyDown={(event) => {
              if (event.key === "Escape") closeDeleteConfirm();
            }}
          >
            <span className="confirm-icon"><Trash2 size={18} /></span>
            <h2 id="delete-recording-title">Delete this recording?</h2>
            <p id="delete-recording-description">This recording and its browser-stored copy will be removed. This can’t be undone.</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" autoFocus onClick={closeDeleteConfirm}>Keep video</button>
              <button type="button" className="confirm-delete" onClick={deleteRecording}>Delete video</button>
            </div>
          </section>
        </div>
      )}
      {playingRecording?.edits && (
        <EditedPlayer
          key={playingRecording.id}
          recording={playingRecording}
          edits={playingRecording.edits}
          mediaUrl={playingRecording.id === selectedRecording?.id && activeMediaUrl
            ? activeMediaUrl : playingRecording.sourcePreviewUrl ?? playingRecording.previewUrl}
          title={`Recording ${studio.recordings.length - studio.recordings.indexOf(playingRecording)}`}
          onOpenInStudio={() => openInStudio(playingRecording.id)}
          onClose={closePlayer}
        />
      )}
      {revertTargetId && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeRevertConfirm();
        }}>
          <section
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="revert-recording-title"
            aria-describedby="revert-recording-description"
            onKeyDown={(event) => {
              if (event.key === "Escape") closeRevertConfirm();
            }}
          >
            <span className="confirm-icon"><RotateCcw size={18} /></span>
            <h2 id="revert-recording-title">Revert to the original?</h2>
            <p id="revert-recording-description">This removes every edit to this recording: trims, added clips, caption changes, effects and extra audio. Your original recording is kept. This can’t be undone.</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" autoFocus onClick={closeRevertConfirm} disabled={isReverting}>Keep edits</button>
              <button type="button" className="confirm-delete" onClick={() => void revertRecording()} disabled={isReverting}>{isReverting ? "Reverting…" : "Revert to original"}</button>
            </div>
          </section>
        </div>
      )}
      {chosenTemplate && <TemplateDialog
        key={chosenTemplate.id}
        template={chosenTemplate}
        openVideo={studio.captureState === "idle" && activeMediaUrl && mediaDurationSeconds > 0 ? {
          title: selectedRecording && projectTitle === "Untitled video" ? "Your recording" : projectTitle.trim() || mediaName || "Open video",
          load: async () => {
            const blob = await (await fetch(activeMediaUrl)).blob();
            return new File([blob], mediaName || "studio-video", { type: blob.type || "video/mp4" });
          },
        } : null}
        spokenLanguage={studio.sourceLanguage}
        targetLanguage={targetLanguage}
        onCreate={createFromTemplate}
        onClose={() => setChosenTemplate(null)}
      />}
      {activeShare && <ShareLinkDialog
        link={activeShare.link}
        title={activeShare.title}
        onClose={() => setActiveShare(null)}
        onRevoke={() => void revokeShareLink()}
      />}
      <div className="toast-stack">
        {toast && (
          <div className="toast-message" role="status">
            <span className="toast-check">✓</span>
            <span className="toast-text">{toast}</span>
            {/* Hidden once another edit is made, so it can only undo the edit it was shown for. */}
            {toastUndo && historyRef.current.past[historyRef.current.past.length - 1] === toastUndo && (
              <button type="button" className="toast-action primary" onClick={() => { undo(); dismissToast(); }}>Undo</button>
            )}
            {toastProjectUndo && historyRef.current.past.length === 0
              && projectHistoryRef.current.past[projectHistoryRef.current.past.length - 1] === toastProjectUndo && (
              <button type="button" className="toast-action primary" onClick={() => { dismissToast(); undo(); }}>Undo</button>
            )}
            <button type="button" className="toast-close" onClick={dismissToast} aria-label="Dismiss notification" title="Dismiss">
              <X size={13} />
            </button>
          </div>
        )}
        {toastConfirmation && (
          <div
            key={toastConfirmation.id}
            className="toast-message"
            role="alertdialog"
            aria-labelledby="toast-confirmation-text"
            onKeyDown={(event) => {
              if (event.key === "Escape") settleToastConfirmation(false);
            }}
          >
            <span className="toast-text" id="toast-confirmation-text">{toastConfirmation.message}</span>
            <button type="button" className="toast-action" autoFocus onClick={() => settleToastConfirmation(false)}>Cancel</button>
            <button type="button" className="toast-action primary" onClick={() => settleToastConfirmation(true)}>{toastConfirmation.confirmLabel}</button>
          </div>
        )}
      </div>
      <audio ref={voiceoverAudioRef} className="visually-hidden" preload="auto" aria-hidden="true" />
      {additionalAudioTracks.map((track) => (
        <audio
          key={track.id}
          ref={(element) => {
            if (element) additionalAudioRefs.current.set(track.id, element);
            else additionalAudioRefs.current.delete(track.id);
          }}
          className="visually-hidden"
          src={track.previewUrl}
          preload="auto"
          aria-hidden="true"
        />
      ))}
      <button type="button" className="help-fab" aria-label="Quick help" onClick={() => notify("Start a recording or import video. Then style, translate, and export your captions.")}><Play size={13} fill="currentColor" /></button>
    </div>
  );
}

export default App;