import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine, ArrowLeft, ChevronDown, CircleHelp, Clapperboard, Download, FileText, Film, FolderOpen,
  Globe2, MoreHorizontal, Play, Settings2, Sparkles, Subtitles, Trash2, Video, X,
} from "lucide-react";
import { CaptionTimeline } from "./components/CaptionTimeline";
import { EditorPanel } from "./components/EditorPanel";
import { ExportPage } from "./components/ExportPage";
import { InfoPage } from "./components/InfoPage";
import { StudioSidebar } from "./components/StudioSidebar";
import { TemplatesPage } from "./components/TemplatesPage";
import { VideoCanvas } from "./components/VideoCanvas";
import { VideoLibrary } from "./components/VideoLibrary";
import { useMediaStudio } from "./hooks/useMediaStudio";
import { useVoiceoverTrack } from "./hooks/useVoiceoverTrack";
import { captionsToSrt, captionsToText } from "./lib/captions";
import { getTranslationLanguageCode, TRANSLATION_LANGUAGES } from "./lib/languages";
import { APP_PATHS, getAppView, type AppView } from "./lib/routes";
import type { TemplatePreset } from "./lib/templates";
import { translateCaption } from "./lib/translate";
import { renderEditedVideo } from "./lib/renderEditedVideo";
import type { RecordedVideo } from "./types";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";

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

function timestamp(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

function App() {
  const studio = useMediaStudio();
  const voiceover = useVoiceoverTrack();
  const captureStateRef = useRef(studio.captureState);
  captureStateRef.current = studio.captureState;
  const location = useLocation();
  const navigate = useNavigate();
  const activeView = getAppView(location.pathname) ?? "Studio";
  const [projectTitle, setProjectTitle] = useState("Untitled video");
  const [selectedTemplate, setSelectedTemplate] = useState<TemplatePreset | null>(null);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaName, setMediaName] = useState("");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const [timelineTime, setTimelineTime] = useState(0);
  const [mediaDurationSeconds, setMediaDurationSeconds] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [editedExportProgress, setEditedExportProgress] = useState<number | null>(null);
  const [targetLanguage, setTargetLanguage] = useState("es");
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [liveCaptionTranslation, setLiveCaptionTranslation] = useState<{ source: string; text: string } | null>(null);
  const [liveTranslationLoading, setLiveTranslationLoading] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [voiceoverPlaying, setVoiceoverPlaying] = useState(false);
  const [toast, setToast] = useState("");
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const translationRequests = useRef(new Map<number, AbortController>());
  const liveTranslationRequest = useRef<AbortController | null>(null);
  const toastTimer = useRef<number | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const voiceoverAudioRef = useRef<HTMLAudioElement>(null);
  const previousRecordingCount = useRef(0);
  const selectedRecording = studio.recordings.find((recording) => recording.id === selectedRecordingId) ?? null;
  const activeMediaUrl = selectedRecording?.sourcePreviewUrl ?? selectedRecording?.previewUrl ?? mediaUrl;

  const navigateToView = useCallback((view: AppView) => {
    setIsExportMenuOpen(false);
    navigate(APP_PATHS[view]);
  }, [navigate]);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3800);
  }, []);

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
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    window.speechSynthesis?.cancel();
  }, [mediaUrl]);

  useEffect(() => {
    if (studio.recordings.length > previousRecordingCount.current && studio.recordings[0]) {
      setSelectedRecordingId(studio.recordings[0].id);
    }
    previousRecordingCount.current = studio.recordings.length;
  }, [studio.recordings]);

  useEffect(() => {
    if (!selectedRecording) return;
    studio.loadCaptions(selectedRecording.captions ?? []);
    if (selectedRecording.captionStyle) studio.setCaptionStyle(selectedRecording.captionStyle);
    if (selectedRecording.videoFilter) studio.setVideoFilter(selectedRecording.videoFilter);
  }, [selectedRecording?.id]);

  useEffect(() => {
    setTimelineTime(0);
    setMediaDurationSeconds(0);
    setTrimStart(0);
    setTrimEnd(0);
    setIsVideoPlaying(false);
  }, [activeMediaUrl]);

  useEffect(() => {
    const audio = voiceoverAudioRef.current;
    if (!audio) return;
    audio.pause();
    if (voiceover.track) audio.src = voiceover.track.previewUrl;
    else {
      audio.removeAttribute("src");
      audio.load();
    }
  }, [voiceover.track]);

  useEffect(() => {
    const audio = voiceoverAudioRef.current;
    const track = voiceover.track;
    if (!audio || !track) return;
    const offset = timelineTime - track.start;
    if (isVideoPlaying && offset >= 0 && offset < track.duration) {
      if (Math.abs(audio.currentTime - offset) > 0.35) audio.currentTime = offset;
      void audio.play().catch((error: unknown) => {
        studio.setMediaError(error instanceof Error ? `Could not play the voiceover track: ${error.message}` : "Could not play the voiceover track.");
      });
    } else {
      audio.pause();
      audio.currentTime = Math.max(0, Math.min(track.duration, offset));
    }
  }, [timelineTime, isVideoPlaying, voiceover.track, studio.setMediaError]);

  useEffect(() => {
    if (studio.captureState === "recording" || studio.captureState === "stopping") {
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

    studio.captions.forEach((item) => {
      if (
        !item.text.trim()
        || (item.translation?.trim() && item.translationLanguage === targetLanguage)
        || translationRequests.current.has(item.id)
      ) return;
      const request = new AbortController();
      translationRequests.current.set(item.id, request);
      setTranslationLoading(true);
      setTranslationError("");
      void translateCaption(item.text, source, targetLanguage, request.signal)
        .then((translation) => {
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
    });
  }, [translationEnabled, targetLanguage, studio.sourceLanguage, studio.captions, studio.updateCaptionTranslation]);

  useEffect(() => {
    liveTranslationRequest.current?.abort();
    liveTranslationRequest.current = null;
    setLiveCaptionTranslation(null);
    setLiveTranslationLoading(false);
    const text = studio.caption.trim();
    if (!translationEnabled || !text) return;

    const source = getTranslationLanguageCode(studio.sourceLanguage);
    if (source === targetLanguage) return;
    const request = new AbortController();
    liveTranslationRequest.current = request;
    const debounce = window.setTimeout(() => {
      setTranslationError("");
      setLiveTranslationLoading(true);
      void translateCaption(text, source, targetLanguage, request.signal)
        .then((translation) => {
          if (liveTranslationRequest.current === request) setLiveCaptionTranslation({ source: text, text: translation });
        })
        .catch((error: unknown) => {
          if (!request.signal.aborted) {
            setTranslationError(error instanceof Error ? error.message : "Translation failed. Try again.");
          }
        })
        .finally(() => {
          if (liveTranslationRequest.current === request) {
            liveTranslationRequest.current = null;
            setLiveTranslationLoading(false);
          }
        });
    }, 500);

    return () => {
      window.clearTimeout(debounce);
      request.abort();
      if (liveTranslationRequest.current === request) {
        liveTranslationRequest.current = null;
        setLiveTranslationLoading(false);
      }
    };
  }, [translationEnabled, targetLanguage, studio.sourceLanguage, studio.caption]);

  const handleUpload = useCallback((file: File) => {
    if (!file.type.startsWith("video/")) {
      studio.setMediaError("Choose a supported video file to import.");
      return;
    }
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    setMediaUrl(URL.createObjectURL(file));
    setMediaName(file.name);
    setMediaFile(file);
    setSelectedRecordingId(null);
    voiceover.deleteTrack();
    setProjectTitle(file.name.replace(/\.[^.]+$/, "") || "Untitled video");
    studio.setMediaError("");
    notify("Video added. Your file stays on this device.");
  }, [mediaUrl, notify, studio, voiceover.deleteTrack]);

  const handleVoiceover = useCallback(() => {
    if (!window.speechSynthesis) {
      studio.setMediaError("Voiceover preview is not supported in this browser.");
      return;
    }
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      setVoiceoverPlaying(false);
      return;
    }
    const activeCaption = studio.captions.find((item) => timelineTime >= item.start && timelineTime <= item.end);
    const text = translationEnabled
      ? studio.caption.trim()
        ? liveCaptionTranslation?.source === studio.caption.trim() ? liveCaptionTranslation.text : ""
        : activeCaption?.translationLanguage === targetLanguage ? activeCaption.translation : ""
      : studio.caption || activeCaption?.text;
    if (!text?.trim()) {
      notify(translationEnabled ? "Wait for a translated caption before previewing its voiceover." : "Add or record a caption first to preview its voiceover.");
      return;
    }
    const voiceLanguage = translationEnabled ? targetLanguage : studio.sourceLanguage;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voiceLanguage;
    const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith(voiceLanguage.toLowerCase()));
    if (voice) utterance.voice = voice;
    utterance.onstart = () => setVoiceoverPlaying(true);
    utterance.onend = () => setVoiceoverPlaying(false);
    utterance.onerror = () => {
      setVoiceoverPlaying(false);
      studio.setMediaError("The device could not play this voiceover. Try another browser voice.");
    };
    window.speechSynthesis.speak(utterance);
  }, [notify, studio, targetLanguage, timelineTime, translationEnabled, liveCaptionTranslation]);

  const handlePreviewTimeChange = useCallback((seconds: number) => {
    if (captureStateRef.current === "idle") setTimelineTime(Math.max(0, seconds));
  }, []);

  const handlePreviewDurationChange = useCallback((seconds: number) => {
    const duration = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    setMediaDurationSeconds(duration);
    if (duration > 0) setTrimEnd((current) => current === 0 ? duration : Math.min(current, duration));
  }, []);

  const handlePreviewPlaybackChange = useCallback((isPlaying: boolean) => {
    setIsVideoPlaying(isPlaying);
  }, []);

  const toggleTimelinePlayback = useCallback(async () => {
    const video = studio.videoRef.current;
    if (!video || !activeMediaUrl || studio.captureState !== "idle") return;
    if (video.paused) {
      if (video.ended || video.currentTime < trimStart || video.currentTime >= trimEnd) video.currentTime = trimStart;
      try {
        await video.play();
      } catch (error) {
        studio.setMediaError(error instanceof Error ? `Could not play this video: ${error.message}` : "Could not play this video.");
      }
    } else {
      video.pause();
    }
  }, [activeMediaUrl, studio.captureState, studio.setMediaError, studio.videoRef, trimStart, trimEnd]);

  const seekTimeline = useCallback((seconds: number) => {
    if (studio.captureState !== "idle") return;
    let targetTime = Math.max(0, seconds);
    const video = studio.videoRef.current;
    if (activeMediaUrl && video) {
      if (Number.isFinite(video.duration)) targetTime = Math.min(targetTime, video.duration);
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        try {
          video.currentTime = targetTime;
        } catch (error) {
          studio.setMediaError(error instanceof Error ? `Could not seek to this time: ${error.message}` : "Could not seek to this time.");
          return;
        }
      }
    }
    setTimelineTime(targetTime);
  }, [activeMediaUrl, studio.captureState, studio.setMediaError, studio.videoRef]);

  const changeTrimRange = useCallback((start: number, end: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const safeStart = Math.max(0, Math.min(mediaDurationSeconds - 0.1, start));
    const safeEnd = Math.min(mediaDurationSeconds, Math.max(safeStart + 0.1, end));
    setTrimStart(safeStart);
    setTrimEnd(safeEnd);
    const video = studio.videoRef.current;
    if (video && (video.currentTime < safeStart || video.currentTime > safeEnd)) {
      video.currentTime = safeStart;
      setTimelineTime(safeStart);
    }
  }, [mediaDurationSeconds, studio.videoRef]);

  const exportEditedVideo = useCallback(async () => {
    if (!activeMediaUrl || !mediaDurationSeconds) {
      notify("Load a video before exporting an edited version.");
      return;
    }
    if (studio.captureState !== "idle" || voiceover.isRecording) {
      notify("Stop video and voiceover recording before exporting.");
      return;
    }
    const selectedTrimEnd = trimEnd || mediaDurationSeconds;
    const captionsInRange = studio.captions.filter((item) => item.end >= trimStart && item.start <= selectedTrimEnd);
    if (translationEnabled && captionsInRange.some((item) => (
      !item.translation?.trim() || item.translationLanguage !== targetLanguage
    ))) {
      notify(translationLoading || liveTranslationLoading
        ? "Wait for caption translation to finish before exporting."
        : "Some captions still need translation. Retry translation before exporting.");
      return;
    }
    setIsExportMenuOpen(false);
    setEditedExportProgress(0);
    try {
      const blob = await renderEditedVideo({
        sourceUrl: activeMediaUrl,
        trimStart,
        trimEnd: selectedTrimEnd,
        captions: studio.captions,
        translationEnabled,
        targetLanguage,
        captionStyle: studio.captionStyle,
        videoFilter: studio.videoFilter,
        voiceover: voiceover.track,
        format: studio.recordingFormat,
        onProgress: setEditedExportProgress,
      });
      downloadFile(blob, `${projectTitle.trim().replace(/[\\/:*?"<>|]+/g, "-") || "speakytrans-edit"}.${studio.recordingFormat}`);
      notify("Edited video exported with the selected trim, captions, and voiceover.");
    } catch (error) {
      studio.setMediaError(error instanceof Error ? error.message : "Could not export the edited video.");
    } finally {
      setEditedExportProgress(null);
    }
  }, [
    activeMediaUrl, mediaDurationSeconds, studio.captureState, studio.captions, studio.captionStyle,
    studio.videoFilter, studio.recordingFormat, studio.setMediaError, voiceover.isRecording,
    voiceover.track, notify, trimStart, trimEnd, projectTitle,
    translationEnabled, translationLoading, liveTranslationLoading,
    targetLanguage,
  ]);

  const addManualCaption = useCallback(() => {
    const start = studio.captureState === "recording" ? studio.elapsedSeconds : timelineTime;
    studio.addCaption("Write your caption…", start, start + 2.5);
  }, [studio.addCaption, studio.captureState, studio.elapsedSeconds, timelineTime]);

  const startVoiceoverRecording = useCallback(() => {
    void voiceover.startRecording(timelineTime);
  }, [timelineTime, voiceover.startRecording]);

  const uploadVoiceover = useCallback((file: File) => {
    void voiceover.uploadAudio(file, timelineTime);
  }, [timelineTime, voiceover.uploadAudio]);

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
    downloadFile(new Blob([captionsToSrt(studio.captions)], { type: "text/srt;charset=utf-8" }), "speakytrans-captions.srt");
    setIsExportMenuOpen(false);
    notify("SRT subtitles downloaded.");
  }, [notify, studio.captions]);

  const exportRecording = useCallback((recording: RecordedVideo) => {
    const extension = recording.blob.type.toLowerCase().includes("mp4") ? "mp4" : "webm";
    downloadFile(recording.blob, `speakytrans-recording-${recording.id}.${extension}`);
    setIsExportMenuOpen(false);
    notify("Your captioned video is ready.");
  }, [notify]);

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

  const deleteRecording = useCallback(() => {
    if (!deleteTargetId) return;
    const wasSelected = selectedRecordingId === deleteTargetId;
    const nextRecording = studio.recordings.find((recording) => recording.id !== deleteTargetId) ?? null;
    const nextSelection = nextRecording?.id ?? null;
    studio.deleteRecording(deleteTargetId);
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
    notify("Recording deleted from this tab.");
    window.setTimeout(() => {
      if (activeView === "My videos") document.getElementById("video-library-title")?.focus();
      else exportButtonRef.current?.focus();
    }, 0);
  }, [activeView, deleteTargetId, mediaName, notify, selectedRecordingId, studio]);

  const requestDeleteRecording = useCallback((recordingId: string) => {
    setDeleteTargetId(recordingId);
    setIsDeleteConfirmOpen(true);
  }, []);

  const closeDeleteConfirm = useCallback(() => {
    setIsDeleteConfirmOpen(false);
    setDeleteTargetId(null);
    window.setTimeout(() => exportButtonRef.current?.focus(), 0);
  }, []);

  const latestCaption = studio.captions.find((item) => timelineTime >= item.start && timelineTime <= item.end);
  const liveOverlayTranslation = liveCaptionTranslation?.source === studio.caption.trim()
    ? liveCaptionTranslation.text
    : "";
  const overlayCaption = translationEnabled
    ? studio.caption.trim()
      ? liveOverlayTranslation
      : latestCaption?.translationLanguage === targetLanguage ? latestCaption.translation ?? "" : ""
    : studio.caption || latestCaption?.text || "";
  const translationPending = translationEnabled
    && !translationError
    && (studio.caption.trim()
      ? !liveOverlayTranslation
      : Boolean(latestCaption && (
        !latestCaption.translation?.trim() || latestCaption.translationLanguage !== targetLanguage
      )));
  useEffect(() => {
    studio.setCaptionTranslationOverlay(translationEnabled, overlayCaption);
  }, [studio.setCaptionTranslationOverlay, translationEnabled, overlayCaption]);
  const disableCapture = studio.captureState === "starting" || studio.captureState === "stopping";
  const showCaptionOverlay = studio.captureState === "starting" || studio.captureState === "recording" || Boolean(activeMediaUrl) || !selectedRecording;
  const canPlayback = Boolean(activeMediaUrl) && studio.captureState === "idle";
  const canDeleteRecording = Boolean(selectedRecording) && studio.captureState === "idle";

  return (
    <div className="app-shell">
      <StudioSidebar activeView={activeView} recordingCount={studio.recordings.length} onChangeView={navigateToView} />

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
                <span className="saved-state"><span /> In this tab</span>
              </>
            ) : (
              <>
                {activeView === "My videos" ? <Film size={15} className="crumb-icon" /> : activeView === "Export" ? <Download size={15} className="crumb-icon" /> : activeView === "Templates" ? <FolderOpen size={15} className="crumb-icon" /> : activeView === "Help" ? <CircleHelp size={15} className="crumb-icon" /> : <Settings2 size={15} className="crumb-icon" />}
                <span className="crumb-label">{activeView}</span>
                {activeView === "My videos" && <span className="saved-state"><span /> {studio.recordings.length} in this tab</span>}
              </>
            )}
          </div>
          <div className="topbar-actions">
            {activeView !== "Studio" ? (
              <button type="button" className="export-button" onClick={() => navigateToView("Studio")}><Clapperboard size={15} /><span>Open studio</span></button>
            ) : (
              <>
                <button type="button" className="help-button" aria-label="Help center" onClick={() => navigateToView("Help")}><CircleHelp size={16} /><span>Help</span></button>
                <button type="button" className="more-button" aria-label="More project options" onClick={() => notify("Your project is saved in this browser tab only.")}><MoreHorizontal size={19} /></button>
                <div className="export-menu-wrap">
                  <button ref={exportButtonRef} type="button" className="export-button" onClick={() => setIsExportMenuOpen((open) => !open)} aria-expanded={isExportMenuOpen} aria-haspopup="menu">
                    <ArrowDownToLine size={15} /><span>Export</span><ChevronDown size={13} className="export-chevron" />
                  </button>
                  {isExportMenuOpen && (
                    <div className="export-menu" role="menu" aria-label="Export your project">
                      <div className="export-menu-title">Download your work</div>
                      <button type="button" role="menuitem" onClick={exportVideo} disabled={(!selectedRecording && !mediaFile) || studio.captureState !== "idle"}><Video size={15} /><span><strong>Original video</strong><small>{selectedRecording ? "Download the original camera recording" : mediaFile ? mediaName : "Load or record a video first"}</small></span><Download size={14} /></button>
                      <button type="button" role="menuitem" onClick={() => void exportEditedVideo()} disabled={!activeMediaUrl || mediaDurationSeconds <= 0 || studio.captureState !== "idle" || voiceover.isRecording || editedExportProgress !== null}>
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
                      <p>Downloads are created on your device.</p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </header>

        {editedExportProgress !== null && (
          <div className="render-progress" role="status" aria-live="polite">
            <div><Sparkles size={14} /><span>Rendering trimmed video with captions and voiceover</span><strong>{Math.round(editedExportProgress)}%</strong></div>
            <progress value={editedExportProgress} max="100" aria-label="Edited video export progress" />
          </div>
        )}

        <Routes>
          <Route path="/" element={<Navigate to={APP_PATHS.Studio} replace />} />
          <Route path={APP_PATHS.Studio} element={null} />
          <Route path={APP_PATHS["My videos"]} element={
            <VideoLibrary
              recordings={studio.recordings}
              isCaptureBusy={studio.captureState !== "idle"}
              onOpenInStudio={(recordingId) => {
                const recordingIndex = studio.recordings.findIndex((recording) => recording.id === recordingId);
                setSelectedRecordingId(recordingId);
                setProjectTitle(`Recording ${studio.recordings.length - recordingIndex}`);
                navigateToView("Studio");
              }}
              onExport={exportRecording}
              onDelete={requestDeleteRecording}
              onCreateRecording={() => navigateToView("Studio")}
            />
          } />
          <Route path="/my-videos" element={<Navigate to={APP_PATHS["My videos"]} replace />} />
          <Route path={APP_PATHS.Export} element={
            <ExportPage
              recordings={studio.recordings}
              captionCount={studio.captions.length}
              onExportVideo={exportRecording}
              onExportTranscript={exportTranscript}
              onExportSubtitles={exportSubtitles}
            />
          } />
          <Route path={APP_PATHS.Templates} element={
            <TemplatesPage onUseTemplate={(template) => {
              setSelectedTemplate(template);
              studio.setCaptionStyle(template.style);
              studio.setVideoFilter(template.filter);
              navigateToView("Studio");
            }} />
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
                caption={overlayCaption}
                translationEnabled={translationEnabled}
                translationPending={translationPending}
                template={selectedTemplate}
                captionStyle={studio.captionStyle}
                videoFilter={studio.videoFilter}
                trimStart={trimStart}
                trimEnd={trimEnd || mediaDurationSeconds}
                isCapturing={studio.captureState === "starting" || studio.captureState === "recording"}
                isRecording={studio.captureState === "recording"}
                showCaptionOverlay={showCaptionOverlay}
                onTimeChange={handlePreviewTimeChange}
                onDurationChange={handlePreviewDurationChange}
                onPlaybackChange={handlePreviewPlaybackChange}
                onUpload={handleUpload}
                onError={studio.setMediaError}
              />
              <div className="capture-controls">
                <div className="capture-info">
                  <span className={`capture-dot${studio.captureState === "recording" ? " recording" : ""}`} />
                  <span>{studio.captureState === "recording" ? "Recording in progress" : studio.captureState === "starting" ? "Starting camera…" : studio.captureState === "stopping" ? "Finishing your video…" : "Camera & microphone"}</span>
                  <span className="capture-time">{timestamp(studio.elapsedSeconds)}</span>
                </div>
                <label className="recording-format-control" htmlFor="recording-format">
                  <span>Next recording</span>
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
                <button
                  type="button"
                  className={`record-button${studio.captureState === "recording" ? " is-recording" : ""}`}
                  onClick={() => studio.captureState === "recording" ? studio.stopRecording() : void studio.startRecording()}
                  disabled={disableCapture || studio.availableRecordingFormats.length === 0}
                >
                  {studio.captureState === "recording" ? <span className="stop-square" /> : <span className="record-icon" />}
                  {studio.captureState === "recording" ? "Stop recording" : studio.captureState === "starting" ? "Preparing…" : studio.captureState === "stopping" ? "Saving…" : "Start recording"}
                </button>
              </div>
              {studio.mediaError && <div className="media-error" role="alert"><span>{studio.mediaError}</span><button type="button" onClick={() => studio.setMediaError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
              {!studio.recognitionSupported && <p className="compatibility-note">Live speech recognition isn’t available in this browser. You can still import a video and add captions manually.</p>}
              <CaptionTimeline
                captions={studio.captions}
                currentTime={timelineTime}
                durationSeconds={Math.max(studio.elapsedSeconds, mediaDurationSeconds)}
                isCaptureActive={studio.captureState !== "idle"}
                canPlayback={canPlayback}
                isPlaying={isVideoPlaying}
                hasVideo={Boolean(activeMediaUrl) && mediaDurationSeconds > 0}
                trimStart={trimStart}
                trimEnd={trimEnd || mediaDurationSeconds}
                voiceoverTrack={voiceover.track}
                onAddCaption={addManualCaption}
                onSeek={seekTimeline}
                onTogglePlayback={() => void toggleTimelinePlayback()}
                onTrimChange={changeTrimRange}
                onVoiceoverTimingChange={voiceover.updateTrackStart}
                onCaptionChange={(id, text) => {
                  translationRequests.current.get(id)?.abort();
                  translationRequests.current.delete(id);
                  if (translationRequests.current.size === 0) setTranslationLoading(false);
                  studio.updateCaptionText(id, text);
                }}
                onCaptionTimingChange={studio.updateCaptionTiming}
                onSplitCaption={(id, at) => {
                  translationRequests.current.get(id)?.abort();
                  translationRequests.current.delete(id);
                  if (translationRequests.current.size === 0) setTranslationLoading(false);
                  studio.splitCaption(id, at);
                }}
                onDeleteCaption={(id) => {
                  translationRequests.current.get(id)?.abort();
                  translationRequests.current.delete(id);
                  if (translationRequests.current.size === 0) setTranslationLoading(false);
                  studio.removeCaption(id);
                }}
              />
            </div>
            <EditorPanel
              captions={studio.captions}
              sourceLanguage={studio.sourceLanguage}
              targetLanguage={targetLanguage}
              translationEnabled={translationEnabled}
              translationLoading={translationLoading || liveTranslationLoading}
              translationError={translationError}
              captionStyle={studio.captionStyle}
              videoFilter={studio.videoFilter}
              voiceoverPlaying={voiceoverPlaying}
              voiceoverTrack={voiceover.track}
              voiceoverRecording={voiceover.isRecording}
              voiceoverError={voiceover.error}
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
                setTranslationError("");
              }}
              onCaptionStyleChange={studio.setCaptionStyle}
              onVideoFilterChange={studio.setVideoFilter}
              onVoiceover={handleVoiceover}
              onVoiceoverRecord={startVoiceoverRecording}
              onVoiceoverStop={voiceover.stopRecording}
              onVoiceoverUpload={uploadVoiceover}
              onVoiceoverDelete={voiceover.deleteTrack}
              onVoiceoverErrorDismiss={() => voiceover.setError("")}
              onCaptionChange={(id, text) => {
                translationRequests.current.get(id)?.abort();
                translationRequests.current.delete(id);
                if (translationRequests.current.size === 0) setTranslationLoading(false);
                studio.updateCaptionText(id, text);
              }}
              onCaptionDelete={(id) => {
                translationRequests.current.get(id)?.abort();
                translationRequests.current.delete(id);
                if (translationRequests.current.size === 0) setTranslationLoading(false);
                studio.removeCaption(id);
              }}
              onAddCaption={addManualCaption}
            />
          </div>
          <footer className="workspace-footer"><span><span className="footer-spark">✳</span> Made for the way you speak.</span><span>No media upload <span className="footer-lock">·</span> <button type="button" onClick={() => notify("Your work stays in this tab. Browser speech recognition may use its own service; translation sends caption text online only when enabled.")}>A note on privacy</button></span></footer>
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
            <p id="delete-recording-description">This recording will be removed from this tab. This can’t be undone.</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" autoFocus onClick={closeDeleteConfirm}>Keep video</button>
              <button type="button" className="confirm-delete" onClick={deleteRecording}>Delete video</button>
            </div>
          </section>
        </div>
      )}
      {toast && <div className="toast-message" role="status"><span className="toast-check">✓</span>{toast}</div>}
      <audio ref={voiceoverAudioRef} className="visually-hidden" preload="auto" aria-hidden="true" />
      <button type="button" className="help-fab" aria-label="Quick help" onClick={() => notify("Start a recording or import video. Then style, translate, and export your captions.")}><Play size={13} fill="currentColor" /></button>
    </div>
  );
}

export default App;
