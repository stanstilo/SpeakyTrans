import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Aperture, Captions, Check, Maximize2, Mic2, Pause, Play, Shrink, Sparkles, Upload, WandSparkles, X } from "lucide-react";
import type { CaptionStyle, VideoEffectId, VideoFilter } from "../types";
import type { TemplatePreset } from "../lib/templates";
import { captionLines, loadScriptFont, SCRIPT_FONT } from "../lib/captionText";
import { resolveMediaDuration } from "../lib/renderEditedVideo";
import { getCombinedVideoFilter, getVideoEffectTransform, getVideoOverlayEffects, hasVideoEffect, VIDEO_EFFECTS, VIDEO_EFFECT_CATEGORIES, type VideoEffectCategory } from "../lib/videoEffects";

/** Seconds to hold words back during playback. Raise it if captions are still early. */
const CAPTION_SYNC_DELAY = 0.4;

type Props = {
  videoRef: React.RefObject<HTMLVideoElement>;
  mediaUrl: string;
  caption: string;
  captionStart: number | null;
  captionEnd: number | null;
  currentTime: number;
  translationEnabled: boolean;
  translationPending: boolean;
  template: TemplatePreset | null;
  captionStyle: CaptionStyle;
  videoFilter: VideoFilter;
  videoEffects: VideoEffectId[];
  effectsUnavailableReason: string | null;
  volume: number;
  videoDisabled: boolean;
  audioMuted: boolean;
  orientation: "portrait" | "landscape";
  isCapturing: boolean;
  isRecording: boolean;
  showCaptionOverlay: boolean;
  onTimeChange: (seconds: number) => void;
  onDurationChange: (seconds: number) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
  onTogglePlayback: () => void;
  onUpload: (file: File) => void;
  onVideoEffectsChange: (value: VideoEffectId[]) => void;
  onError: (message: string) => void;
};

export function VideoCanvas({
  videoRef,
  mediaUrl,
  caption,
  captionStart,
  captionEnd,
  currentTime,
  translationEnabled,
  translationPending,
  template,
  captionStyle,
  videoFilter,
  videoEffects,
  effectsUnavailableReason,
  volume,
  videoDisabled,
  audioMuted,
  orientation,
  isCapturing,
  isRecording,
  showCaptionOverlay,
  onTimeChange,
  onDurationChange,
  onPlaybackChange,
  onTogglePlayback,
  onUpload,
  onVideoEffectsChange,
  onError,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [effectsGalleryOpen, setEffectsGalleryOpen] = useState(false);
  const [effectCategory, setEffectCategory] = useState<VideoEffectCategory | "All">("All");
  const [effectsGalleryPosition, setEffectsGalleryPosition] = useState<{ left: number; top: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const effectsTriggerRef = useRef<HTMLButtonElement>(null);
  const effectsPopoverRef = useRef<HTMLDivElement>(null);
  const captionViewportRef = useRef<HTMLDivElement>(null);
  const captionWordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const captionPositionUpdater = useRef<(time: number) => void>(() => {});
  const activeWordIndexRef = useRef(0);
  const effectsDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    width: number;
    height: number;
  } | null>(null);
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
    if (!effectsGalleryOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !effectsPopoverRef.current?.contains(event.target)) {
        setEffectsGalleryOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setEffectsGalleryOpen(false);
        effectsTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [effectsGalleryOpen]);

  function toggleEffectsGallery() {
    if (effectsGalleryOpen) {
      setEffectsGalleryOpen(false);
      return;
    }

    const triggerRect = effectsTriggerRef.current?.getBoundingClientRect();
    if (triggerRect) {
      const width = Math.min(440, window.innerWidth - 24);
      const left = Math.max(12, Math.min(triggerRect.right - width, window.innerWidth - width - 12));
      const top = Math.max(8, Math.min(triggerRect.bottom + 7, window.innerHeight - 290));
      setEffectsGalleryPosition({ left, top });
    }
    setEffectsGalleryOpen(true);
  }

  function startEffectsGalleryDrag(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
    const gallery = effectsPopoverRef.current?.querySelector(".effects-gallery");
    const rect = gallery?.getBoundingClientRect();
    if (!rect || !effectsGalleryPosition) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    effectsDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: effectsGalleryPosition.left,
      startTop: effectsGalleryPosition.top,
      width: rect.width,
      height: rect.height,
    };
  }

  function moveEffectsGallery(event: React.PointerEvent<HTMLElement>) {
    const drag = effectsDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const maxLeft = Math.max(8, window.innerWidth - drag.width - 8);
    const maxTop = Math.max(8, window.innerHeight - drag.height - 8);
    setEffectsGalleryPosition({
      left: Math.max(8, Math.min(maxLeft, drag.startLeft + event.clientX - drag.startX)),
      top: Math.max(8, Math.min(maxTop, drag.startTop + event.clientY - drag.startY)),
    });
  }

  function stopEffectsGalleryDrag(event: React.PointerEvent<HTMLElement>) {
    if (effectsDragRef.current?.pointerId === event.pointerId) effectsDragRef.current = null;
  }

  function moveEffectsGalleryWithKeyboard(event: React.KeyboardEvent<HTMLElement>) {
    const directions: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -20, y: 0 },
      ArrowRight: { x: 20, y: 0 },
      ArrowUp: { x: 0, y: -20 },
      ArrowDown: { x: 0, y: 20 },
    };
    const direction = directions[event.key];
    if (!direction || !effectsGalleryPosition) return;
    event.preventDefault();
    const rect = effectsPopoverRef.current?.querySelector(".effects-gallery")?.getBoundingClientRect();
    if (!rect) return;
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setEffectsGalleryPosition({
      left: Math.max(8, Math.min(maxLeft, effectsGalleryPosition.left + direction.x)),
      top: Math.max(8, Math.min(maxTop, effectsGalleryPosition.top + direction.y)),
    });
  }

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
  const scriptCaption = !translationEnabled && (captionStyle === "minimal" || captionStyle === "highlight");
  useEffect(() => loadScriptFont(), []);
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const captionWords = previewText.trim().split(/\s+/).filter(Boolean);
  const isLiveCapture = isRecording || isCapturing;
  const visibleWordIndex = isLiveCapture ? captionWords.length - 1 : activeWordIndex;
  const hasCaptionTiming = !isCapturing && !translationPending && captionStart !== null && captionEnd !== null && captionEnd > captionStart;
  const captionWordWeights = captionWords.map((word) => {
    const punctuationPause = /[.!?]$/.test(word) ? 4 : /[,;:]$/.test(word) ? 2 : 0;
    return Math.max(2, word.replace(/[.,!?;:]/g, "").length) + punctuationPause;
  });
  const totalWordWeight = captionWordWeights.reduce((total, weight) => total + weight, 0);
  function updateActiveWord(time: number) {
    if (!showCaptionOverlay || !previewText || captionWords.length === 0) return;
    if (!hasCaptionTiming || totalWordWeight === 0 || captionStart === null || captionEnd === null) {
      const lastIndex = captionWords.length - 1;
      if (activeWordIndexRef.current !== lastIndex) {
        activeWordIndexRef.current = lastIndex;
        setActiveWordIndex(lastIndex);
      }
      return;
    }

    const progress = Math.max(0, Math.min(1,
      (time - captionStart - CAPTION_SYNC_DELAY) /
      Math.max(0.3, captionEnd - captionStart - CAPTION_SYNC_DELAY),
    ));
    const targetWeight = progress * totalWordWeight;
    let wordIndex = captionWords.length - 1;
    let spokenWeight = 0;
    for (let index = 0; index < captionWords.length; index += 1) {
      const weight = captionWordWeights[index];
      if (targetWeight <= spokenWeight + weight || index === captionWords.length - 1) {
        wordIndex = index;
        break;
      }
      spokenWeight += weight;
    }

    if (activeWordIndexRef.current !== wordIndex) {
      activeWordIndexRef.current = wordIndex;
      setActiveWordIndex(wordIndex);
    }
  }

  useLayoutEffect(() => {
    if (playing) return;
    const time = videoRef.current?.currentTime;
    updateActiveWord(time !== undefined && Number.isFinite(time) ? time : currentTime);
  }, [captionEnd, captionStart, currentTime, hasCaptionTiming, isFullscreen, orientation, playing, previewText, showCaptionOverlay]);

  captionPositionUpdater.current = updateActiveWord;

  useEffect(() => {
    const video = videoRef.current;
    if (!playing || !hasCaptionTiming || !video) return;
    let frameId = 0;
    const updateFrame = () => {
      if (video.paused || video.ended) return;
      captionPositionUpdater.current(video.currentTime);
      frameId = requestAnimationFrame(updateFrame);
    };
    frameId = requestAnimationFrame(updateFrame);
    return () => {
      cancelAnimationFrame(frameId);
      if (video.paused || video.ended) captionPositionUpdater.current(video.currentTime);
    };
  }, [captionEnd, captionStart, hasCaptionTiming, mediaUrl, playing, previewText, videoRef]);

  useLayoutEffect(() => {
    const viewport = captionViewportRef.current;
    if (!viewport) return;
    const activeWordEl = captionWordRefs.current[visibleWordIndex];

    if ((!hasCaptionTiming && !isLiveCapture) || !activeWordEl) {
      viewport.scrollLeft = 0;
      return;
    }

    const wordLeft = activeWordEl.offsetLeft;
    const wordRight = wordLeft + activeWordEl.offsetWidth;

    if (isLiveCapture) {
      // Newest word sits at the right edge, so preceding words stay readable.
      viewport.scrollLeft = Math.max(0, wordRight - viewport.clientWidth + 16);
      return;
    }

    // Timed playback keeps the paging behaviour.
    if (wordLeft < viewport.scrollLeft + 12 || wordRight > viewport.scrollLeft + viewport.clientWidth - 16) {
      viewport.scrollLeft = Math.max(0, wordLeft - 12);
    }
  }, [captionEnd, captionStart, hasCaptionTiming, isFullscreen, isLiveCapture, captionStyle, orientation, previewText, showCaptionOverlay, visibleWordIndex]);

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
          <div className="effects-gallery-wrap" ref={effectsPopoverRef}>
            <button
              ref={effectsTriggerRef}
              className={`icon-button preview-effects-button${videoEffects.length > 0 ? " has-effects" : ""}`}
              type="button"
              onClick={toggleEffectsGallery}
              aria-expanded={effectsGalleryOpen}
              aria-controls="video-effects-gallery"
              title={effectsUnavailableReason ? `${effectsUnavailableReason} to apply effects` : "Open video effects"}
            >
              <WandSparkles size={14} /><span>Effects</span>{videoEffects.length > 0 && <b>{videoEffects.length}</b>}
            </button>
            {effectsGalleryOpen && (
              <section
                className="effects-gallery"
                id="video-effects-gallery"
                aria-labelledby="effects-gallery-title"
                style={effectsGalleryPosition ? { left: effectsGalleryPosition.left, top: effectsGalleryPosition.top } : undefined}
              >
                <header
                  className="effects-gallery-header"
                  onPointerDown={startEffectsGalleryDrag}
                  onPointerMove={moveEffectsGallery}
                  onPointerUp={stopEffectsGalleryDrag}
                  onPointerCancel={stopEffectsGalleryDrag}
                  onKeyDown={moveEffectsGalleryWithKeyboard}
                  role="group"
                  aria-label="Move effects panel with arrow keys or drag"
                  tabIndex={0}
                >
                  <div><span className="section-icon amber"><Sparkles size={14} /></span><div><h2 id="effects-gallery-title">Video effects</h2><p>Choose effects for your preview and export.</p></div></div>
                  <button type="button" className="effects-gallery-close" onClick={() => {
                    setEffectsGalleryOpen(false);
                    effectsTriggerRef.current?.focus();
                  }} aria-label="Close effects gallery"><X size={15} /></button>
                </header>
                <nav className="effects-category-tabs" aria-label="Effect categories">
                  <button type="button" className={effectCategory === "All" ? "active" : ""} onClick={() => setEffectCategory("All")} aria-pressed={effectCategory === "All"}>All</button>
                  {VIDEO_EFFECT_CATEGORIES.map((category) => <button type="button" key={category} className={effectCategory === category ? "active" : ""} onClick={() => setEffectCategory(category)} aria-pressed={effectCategory === category}>{category}</button>)}
                </nav>
                <div className="effects-gallery-grid" aria-label="Available video effects">
                  {VIDEO_EFFECTS.filter((effect) => effectCategory === "All" || effect.category === effectCategory).map((effect) => {
                    const selected = videoEffects.includes(effect.id);
                    return (
                      <button
                        type="button"
                        key={effect.id}
                        className={`effect-gallery-card${selected ? " selected" : ""}`}
                        disabled={Boolean(effectsUnavailableReason)}
                        title={effectsUnavailableReason ? `${effectsUnavailableReason} to apply effects` : effect.description}
                        onClick={() => onVideoEffectsChange(selected
                          ? videoEffects.filter((item) => item !== effect.id)
                          : [...videoEffects, effect.id])}
                        aria-pressed={selected}
                      >
                        <span className={`effect-gallery-preview effect-preview-${effect.id}`} aria-hidden="true"><i /></span>
                        <span className="effect-gallery-card-copy"><strong>{effect.name}</strong><small>{effect.description}</small></span>
                        <span className="effect-gallery-check" aria-hidden="true">{selected && <Check size={12} />}</span>
                      </button>
                    );
                  })}
                </div>
                <footer className="effects-gallery-footer">
                  <p>{videoEffects.length} selected. {effectsUnavailableReason ? `${effectsUnavailableReason} to apply effects. ` : "Effects are applied to preview and edited export. "}LUT imports, advanced distortions, AI/AR, tracking, speed ramps, and transitions aren’t included yet.</p>
                  <button type="button" onClick={() => onVideoEffectsChange([])} disabled={videoEffects.length === 0}>Clear all</button>
                </footer>
              </section>
            )}
          </div>
          <button className="icon-button square-button" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "Exit fullscreen preview" : "Fullscreen preview"} title={isFullscreen ? "Exit fullscreen" : "Fullscreen preview"}>
            {isFullscreen ? <Shrink size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      <div className="preview-stage">
        <div className="stage-glow" aria-hidden="true" />
        <div ref={frameRef} className={`video-frame ${filterClass}`} data-style={captionStyle} data-template={template?.id} data-orientation={orientation}>
          <div className={`video-effects-motion${playing && hasVideoEffect(videoEffects, "camera-shake") ? " camera-shake-active" : ""}`}>
            <video
              ref={videoRef}
              className={`preview-video${mediaUrl || isCapturing ? " visible" : ""}${videoDisabled ? " disabled" : ""}`}
              style={{
                filter: getCombinedVideoFilter(videoFilter, videoEffects),
                transform: getVideoEffectTransform(videoEffects) || undefined,
              }}
              playsInline
              muted={!mediaUrl || isCapturing || audioMuted}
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
          </div>
          {!videoDisabled && getVideoOverlayEffects(videoEffects).map((effect) => <div key={effect} className={`video-effect-overlay overlay-${effect}`} aria-hidden="true" />)}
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
          {showCaptionOverlay && previewText && (
            <div
              className={`caption-overlay caption-${captionStyle}${!mediaUrl && !isCapturing ? " caption-preview-placeholder" : ""}`}
              aria-live="polite"
              style={scriptCaption || captionStyle === "minimal" ? { background: "transparent", border: "none", boxShadow: "none", backdropFilter: "none" } : undefined}
            >
              {scriptCaption ? (
                <div style={{ width: "100%", textAlign: "center", color: "#fff", fontFamily: SCRIPT_FONT, fontWeight: 400, fontSize: isFullscreen ? "clamp(40px, 8vw, 110px)" : "clamp(32px, 3.6vw, 56px)", lineHeight: 1.2, transform: "rotate(-8deg)", textShadow: "0 2px 6px rgba(0,0,0,.6)" }}>
                  {captionWords[Math.max(0, Math.min(visibleWordIndex, captionWords.length - 1))]}
                </div>
              ) : captionStyle === "minimal" ? (
                <div style={{ width: "100%", textAlign: "center", color: "#fff", fontFamily: "Arial, sans-serif", fontWeight: 700, fontSize: isFullscreen ? "clamp(18px, 3vw, 40px)" : "clamp(13px, 1.3vw, 20px)", lineHeight: 1.25, textShadow: "0 1px 4px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.8)" }}>
                  {captionLines(captionWords, visibleWordIndex, isLiveCapture).map((line, index) => <div key={index}>{line}</div>)}
                </div>
              ) : (
              <div ref={captionViewportRef} className="caption-scroll-viewport">
                <span className="caption-text-row">
                  {captionWords.map((word, index) => (
                    <span
                      ref={(element) => { captionWordRefs.current[index] = element; }}
                      className="caption-word"
                      key={`${index}-${word}`}
                      style={{ visibility: index <= visibleWordIndex ? "visible" : "hidden" }}
                    >
                      {word}
                    </span>
                  ))}
                </span>
              </div>
              )}
            </div>
          )}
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