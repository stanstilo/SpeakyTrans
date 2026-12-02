import { useEffect, useRef, useState } from "react";
import { Aperture, Captions, Maximize2, Mic2, Pause, Play, Shrink, Upload } from "lucide-react";
import type { CaptionStyle, VideoFilter } from "../types";
import type { TemplatePreset } from "../lib/templates";
import { resolveMediaDuration } from "../lib/renderEditedVideo";

type Props = {
  videoRef: React.RefObject<HTMLVideoElement>;
  mediaUrl: string;
  caption: string;
  translationEnabled: boolean;
  translationPending: boolean;
  template: TemplatePreset | null;
  captionStyle: CaptionStyle;
  videoFilter: VideoFilter;
  volume: number;
  videoDisabled: boolean;
  audioDisabled: boolean;
  orientation: "portrait" | "landscape";
  isCapturing: boolean;
  isRecording: boolean;
  showCaptionOverlay: boolean;
  onTimeChange: (seconds: number) => void;
  onDurationChange: (seconds: number) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
  onTogglePlayback: () => void;
  onUpload: (file: File) => void;
  onError: (message: string) => void;
};

export function VideoCanvas({
  videoRef,
  mediaUrl,
  caption,
  translationEnabled,
  translationPending,
  template,
  captionStyle,
  videoFilter,
  volume,
  videoDisabled,
  audioDisabled,
  orientation,
  isCapturing,
  isRecording,
  showCaptionOverlay,
  onTimeChange,
  onDurationChange,
  onPlaybackChange,
  onTogglePlayback,
  onUpload,
  onError,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const resolvingDuration = useRef(false);

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = Math.min(1, Math.max(0, volume));
  }, [videoRef, volume, mediaUrl]);

  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.srcObject = null;
    if (mediaUrl) video.src = mediaUrl;
    else video.removeAttribute("src");
    video.load();
    setPlaying(false);
    onPlaybackChange(false);
    onTimeChange(0);
    onDurationChange(0);
  }, [mediaUrl, onDurationChange, onPlaybackChange, onTimeChange, videoRef]);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (frameRef.current?.requestFullscreen) await frameRef.current.requestFullscreen();
      else onError("Fullscreen preview is not supported in this browser.");
    } catch (error) {
      onError(error instanceof Error ? `Could not open fullscreen preview: ${error.message}` : "Could not open fullscreen preview.");
    }
  }

  const activeText = caption || (translationEnabled && translationPending ? "Translating…" : "");
  const previewText = activeText || (!translationEnabled && !mediaUrl && !isCapturing
    ? template?.caption.join(" ") ?? "Your next story, beautifully understood."
    : "");
  const filterClass = `filter-${videoFilter}`;

  function handleTimeUpdate(video: HTMLVideoElement) {
    if (!resolvingDuration.current) onTimeChange(video.currentTime);
  }

  return (
    <section className="preview-column" aria-label="Video preview">
      <div className="preview-toolbar">
        <div className="preview-heading">
          <span className="preview-title">Preview</span>
          <span className="preview-live"><span />{isRecording ? "LIVE" : mediaUrl ? "VIDEO" : "READY"}</span>
          {template && <span className="active-template-indicator" title={`Recording template: ${template.name}`}><Captions size={11} />{template.name}</span>}
        </div>
        <div className="preview-tools">
          <button className="icon-button preview-upload" type="button" onClick={() => fileInputRef.current?.click()} aria-label="Upload a video">
            <Upload size={15} /><span>Upload</span>
          </button>
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            accept="video/*"
            aria-label="Choose a video to upload"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file);
              event.target.value = "";
            }}
          />
          <button className="icon-button square-button" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "Exit fullscreen preview" : "Fullscreen preview"} title={isFullscreen ? "Exit fullscreen" : "Fullscreen preview"}>
            {isFullscreen ? <Shrink size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      <div className="preview-stage">
        <div className="stage-glow" aria-hidden="true" />
        <div ref={frameRef} className={`video-frame ${filterClass}`} data-style={captionStyle} data-template={template?.id} data-orientation={orientation}>
          <video
            ref={videoRef}
            className={`preview-video${mediaUrl || isCapturing ? " visible" : ""}${videoDisabled ? " disabled" : ""}`}
            playsInline
            muted={!mediaUrl || isCapturing || audioDisabled}
            onTimeUpdate={(event) => handleTimeUpdate(event.currentTarget)}
            onPlay={() => {
              setPlaying(true);
              onPlaybackChange(true);
            }}
            onPause={() => {
              setPlaying(false);
              onPlaybackChange(false);
            }}
            onEnded={() => {
              setPlaying(false);
              onPlaybackChange(false);
            }}
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              onTimeChange(video.currentTime);
              if (Number.isFinite(video.duration)) onDurationChange(video.duration);
              else if (mediaUrl && !isCapturing) {
                // Browser-recorded WebM has no duration until scanned; resolve it so trim/cut/export work.
                resolvingDuration.current = true;
                void resolveMediaDuration(video).then((duration) => {
                  resolvingDuration.current = false;
                  if (duration > 0) onDurationChange(duration);
                  onTimeChange(0);
                });
              }
            }}
            onDurationChange={(event) => {
              const duration = event.currentTarget.duration;
              if (Number.isFinite(duration)) onDurationChange(duration);
            }}
            onError={(event) => {
              if (mediaUrl && event.currentTarget.currentSrc === mediaUrl) onError("This video could not be opened. Try another supported video file.");
            }}
          />
          {isFullscreen && <button className="fullscreen-exit" type="button" onClick={() => void toggleFullscreen()} aria-label="Exit fullscreen preview"><Shrink size={15} /></button>}
          {!mediaUrl && !isCapturing && (
            <div className={`preview-art${template ? ` scene-${template.scene} template-preview-art` : ""}`} aria-hidden="true">
              <div className="art-sun" />
              <div className="art-window"><span /><span /><span /><i /></div>
              <div className="art-person"><i /><span /><b /></div>
              <div className="art-plant"><i /><i /><i /><span /></div>
              <div className="art-table"><span /><i /></div>
            </div>
          )}
          {isRecording && <span className="camera-indicator"><span /> Recording</span>}
          {!isCapturing && !mediaUrl && <span className="sample-label"><Aperture size={12} /> Sample preview</span>}
          {showCaptionOverlay && previewText && <div className={`caption-overlay caption-${captionStyle}`} aria-live="polite">{previewText}</div>}
          {mediaUrl && !isCapturing && (
            <button type="button" className="video-play-button" onClick={onTogglePlayback} aria-label={playing ? "Pause video" : "Play video"}>
              {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
          )}
          {!mediaUrl && !isCapturing && <span className="camera-hint"><Mic2 size={12} /> Start recording to see yourself here</span>}
        </div>
      </div>

      <div className="preview-footer">
        <div className="preview-footer-left">{orientation === "landscape"
          ? <><span className="resolution-badge">16:9</span><span>Screen · original shape</span></>
          : <><span className="resolution-badge">9:16</span><span>Vertical · 720 × 1280</span></>}</div>
        <span className="preview-footer-right">{isRecording ? "Captions appear as you speak" : template ? `Ready to record · ${template.name}` : "Ready to create"}</span>
      </div>
    </section>
  );
}
