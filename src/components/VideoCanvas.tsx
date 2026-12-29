import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Aperture, Captions, Check, Maximize2, Mic2, Pause, Play, Shrink, Sparkles, Upload, WandSparkles, X } from "lucide-react";
import type { CaptionCustomization, CaptionStyle, VideoColorGrade, VideoEffectId, VideoFilter, VideoSegment, VideoTransform, VideoTransition, VisualOverlay } from "../types";
import type { TemplatePreset } from "../lib/templates";
import type { CameraBubblePosition, CameraCorner, RecordingSource } from "../lib/screenCapture";
import {
  getCaptionAccentIndexes,
  getCaptionBackgroundColor,
  getCaptionFont,
  getCaptionWordTiming,
  isCaptionWordEmphasized,
} from "../lib/captionText";
import { SceneLayer } from "./SceneLayer";
import { OVERLAY_FONT_SIZE_MAX, OVERLAY_FONT_SIZE_MIN, OVERLAY_FONT_SIZE_STEP } from "../lib/visualOverlays";
import { setAudioDelay } from "../lib/audioDelay";
import { drawForegroundFrame, ForegroundTracker, getPlaybackDelay, settlePlaybackDelay } from "../lib/backgroundRemoval";
import { resolveMediaDuration } from "../lib/renderEditedVideo";
import { applyVideoPixelEffects, getCombinedVideoFilter, getVideoEffectTransform, getVideoOverlayEffects, hasCanvasVideoEffects, hasVideoEffect, VIDEO_EFFECTS, VIDEO_EFFECT_CATEGORIES, type VideoEffectCategory } from "../lib/videoEffects";
import { drawVideoTransition, findActiveTransition, getTransitionDurationForJoin } from "../lib/videoTransitions";
import { getVideoAspectRatio, getVideoMotionAtTime } from "../lib/videoTransform";
import { applyVideoColorGrade, getColorGradeFilter, hasAdvancedColorGrade } from "../lib/colorGrading";

/** Seconds to hold words back during playback. Raise it if captions are still early. */
const CAPTION_SYNC_DELAY = 0;
const CAPTION_RESIZE_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type CaptionResizeHandle = typeof CAPTION_RESIZE_HANDLES[number];
type CaptionBounds = { left: number; top: number; width: number; height: number };
type CaptionResizeSession = {
  pointerId: number;
  handle: CaptionResizeHandle;
  startX: number;
  startY: number;
  frameWidth: number;
  frameHeight: number;
  initial: CaptionBounds;
};

function getPreviewVideoFilter(videoFilter: VideoFilter, effects: VideoEffectId[], colorGrade: VideoColorGrade) {
  const base = getCombinedVideoFilter(videoFilter, effects);
  return [base === "none" ? "" : base, getColorGradeFilter(colorGrade)].filter(Boolean).join(" ") || "none";
}

/**
 * Canvas pixels per CSS pixel, so the preview stays sharp on high-density screens. Pixel-by-pixel edits are
 * too slow for the extra detail.
 */
function getPreviewPixelRatio(readsPixels: boolean) {
  return readsPixels ? 1 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

/** Canvas filters measure blur in canvas pixels, so scale it to look the same at any pixel ratio. */
function scaleFilterLengths(filter: string, ratio: number) {
  return ratio === 1 ? filter : filter.replace(/([\d.]+)px/g, (_, length: string) => `${Number(length) * ratio}px`);
}

type Props = {
  videoRef: React.RefObject<HTMLVideoElement>;
  mediaUrl: string;
  cleanedAudioUrl: string;
  caption: string;
  captionStart: number | null;
  captionEnd: number | null;
  currentTime: number;
  translationEnabled: boolean;
  translationPending: boolean;
  template: TemplatePreset | null;
  captionStyle: CaptionStyle;
  captionCustomization: CaptionCustomization;
  captionId: number | null;
  videoFilter: VideoFilter;
  colorGrade: VideoColorGrade;
  videoEffects: VideoEffectId[];
  videoTransform: VideoTransform;
  segments: VideoSegment[];
  transitions: VideoTransition[];
  overlays: VisualOverlay[];
  overlayAssetUrls: Record<string, string>;
  selectedOverlayId: string | null;
  onOverlayPositionChange: (id: string, positionX: number, positionY: number) => void;
  onOverlayEditStart: () => void;
  onOverlaySelect: (id: string) => void;
  onOverlayEdit: (id: string) => void;
  onOverlayDelete: (id: string) => void;
  onOverlayFontSizeChange: (id: string, fontSize: number) => void;
  effectsUnavailableReason: string | null;
  volume: number;
  videoDisabled: boolean;
  audioMuted: boolean;
  orientation: "portrait" | "landscape";
  recordingSource: RecordingSource;
  isCapturing: boolean;
  isRecording: boolean;
  isScreenCameraRecording: boolean;
  cameraPreviewStream: MediaStream | null;
  cameraCorner: CameraCorner;
  cameraPosition: CameraBubblePosition | null;
  onCameraPositionChange: (position: CameraBubblePosition) => void;
  showCaptionOverlay: boolean;
  onTimeChange: (seconds: number) => void;
  onDurationChange: (seconds: number) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
  onTogglePlayback: () => void;
  onUpload: (file: File) => void;
  onVideoEffectsChange: (value: VideoEffectId[]) => void;
  onError: (message: string) => void;
  onUnsupportedMedia: (sourceUrl: string) => boolean;
};

/** Keeps one tracker per loaded video so re-renders never drop its current cutout. */
function getForegroundTracker(
  ref: { current: { mediaUrl: string; tracker: ForegroundTracker } | null },
  mediaUrl: string,
  video: HTMLVideoElement,
) {
  if (ref.current?.mediaUrl !== mediaUrl) {
    ref.current?.tracker.reset();
    ref.current = { mediaUrl, tracker: new ForegroundTracker(video, 1280) };
  }
  return ref.current.tracker;
}

export function VideoCanvas({
  videoRef,
  mediaUrl,
  cleanedAudioUrl,
  caption,
  captionStart,
  captionEnd,
  currentTime,
  translationEnabled,
  translationPending,
  template,
  captionStyle,
  captionCustomization,
  captionId,
  videoFilter,
  colorGrade,
  videoEffects,
  videoTransform,
  segments,
  transitions,
  overlays,
  overlayAssetUrls,
  selectedOverlayId,
  onOverlayPositionChange,
  onOverlayEditStart,
  onOverlaySelect,
  onOverlayEdit,
  onOverlayDelete,
  onOverlayFontSizeChange,
  effectsUnavailableReason,
  volume,
  videoDisabled,
  audioMuted,
  orientation,
  recordingSource,
  isCapturing,
  isRecording,
  isScreenCameraRecording,
  cameraPreviewStream,
  cameraCorner,
  cameraPosition,
  onCameraPositionChange,
  showCaptionOverlay,
  onTimeChange,
  onDurationChange,
  onPlaybackChange,
  onTogglePlayback,
  onUpload,
  onVideoEffectsChange,
  onError,
  onUnsupportedMedia,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenExitVisible, setFullscreenExitVisible] = useState(false);
  const [replacementBackground, setReplacementBackground] = useState<HTMLImageElement | null>(null);
  const [effectsGalleryOpen, setEffectsGalleryOpen] = useState(false);
  const [backgroundRemovalLoading, setBackgroundRemovalLoading] = useState(false);
  const [effectCategory, setEffectCategory] = useState<VideoEffectCategory | "All">("All");
  const [effectsGalleryPosition, setEffectsGalleryPosition] = useState<{ left: number; top: number } | null>(null);
  const [captionBounds, setCaptionBounds] = useState<CaptionBounds | null>(null);
  const [captionZoom, setCaptionZoom] = useState(1);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const overlayDragRef = useRef<{ id: string; pointerId: number; startX: number; startY: number; moved: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const fullscreenExitRef = useRef<HTMLButtonElement>(null);
  const transitionCanvasRef = useRef<HTMLCanvasElement>(null);
  const backgroundRemovalCanvasRef = useRef<HTMLCanvasElement>(null);
  /** Outlives preview re-renders so play, pause, or a settings change never drops the current cutout. */
  const foregroundTrackerRef = useRef<{ mediaUrl: string; tracker: ForegroundTracker } | null>(null);
  const incomingTrackerRef = useRef<{ mediaUrl: string; tracker: ForegroundTracker } | null>(null);
  const transitionVideoRef = useRef<HTMLVideoElement>(null);
  const transitionTailVideoRef = useRef<HTMLVideoElement>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement>(null);
  const cameraDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    maxLeft: number;
    maxTop: number;
  } | null>(null);
  const effectsTriggerRef = useRef<HTMLButtonElement>(null);
  const effectsPopoverRef = useRef<HTMLDivElement>(null);
  const captionViewportRef = useRef<HTMLDivElement>(null);
  const captionWordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const captionPositionUpdater = useRef<(time: number) => void>(() => {});
  const activeWordIndexRef = useRef(0);
  const cleanedAudioRef = useRef<HTMLAudioElement>(null);
  const cleanedIncomingAudioRef = useRef<HTMLAudioElement>(null);
  const cleanedTailAudioRef = useRef<HTMLAudioElement>(null);
  const cleanedAudioMixRef = useRef(1);
  const captionResizeRef = useRef<CaptionResizeSession | null>(null);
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
  const removeBackground = hasVideoEffect(videoEffects, "remove-background");
  const advancedColorGrade = hasAdvancedColorGrade(colorGrade);
  // Choosing a replacement always removes the original first, even while the new image is still loading.
  const usesCutout = removeBackground || Boolean(colorGrade.backgroundImage);
  // Pixel-level edits read every frame back, which needs a CPU canvas. A canvas can't switch modes after its
  // first use, so this is also the React key that swaps in a new element.
  const readsPixels = advancedColorGrade || hasCanvasVideoEffects(videoEffects);
  const canvasMode = readsPixels ? "cpu" : "gpu";
  const processedCanvasActive = usesCutout || readsPixels
    || hasVideoEffect(videoEffects, "stop-motion");
  const motion = getVideoMotionAtTime(videoTransform, currentTime, videoRef.current?.duration ?? 0);

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = Math.min(1, Math.max(0, volume));
  }, [videoRef, volume, mediaUrl]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = videoTransform.speed;
  }, [mediaUrl, videoRef, videoTransform.speed]);

  useEffect(() => {
    const file = colorGrade.backgroundImage;
    if (!file) {
      setReplacementBackground(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => setReplacementBackground(image);
    image.onerror = () => onError("The background-replacement image could not be opened.");
    image.src = url;
    return () => {
      URL.revokeObjectURL(url);
      setReplacementBackground(null);
    };
  }, [colorGrade.backgroundImage, onError]);

  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  // Show the exit control only around user activity so it never lingers over the captions.
  useEffect(() => {
    if (!isFullscreen) return;
    let hideTimer = 0;
    const reveal = () => {
      setFullscreenExitVisible(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        if (!fullscreenExitRef.current?.matches(":hover")) setFullscreenExitVisible(false);
      }, 2500);
    };
    reveal();
    document.addEventListener("pointermove", reveal);
    document.addEventListener("pointerdown", reveal);
    document.addEventListener("keydown", reveal);
    return () => {
      window.clearTimeout(hideTimer);
      document.removeEventListener("pointermove", reveal);
      document.removeEventListener("pointerdown", reveal);
      document.removeEventListener("keydown", reveal);
    };
  }, [isFullscreen]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const updateSize = () => setFrameSize({ width: frame.clientWidth, height: frame.clientHeight });
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = cameraPreviewRef.current;
    if (!video) return;
    video.srcObject = cameraPreviewStream;
    if (cameraPreviewStream) {
      void video.play().catch((error: unknown) => {
        onError(error instanceof Error
          ? `Could not display the live camera bubble: ${error.message}`
          : "Could not display the live camera bubble.");
      });
    }
    return () => {
      video.pause();
      if (video.srcObject === cameraPreviewStream) video.srcObject = null;
    };
  }, [cameraPreviewStream, onError]);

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

  function startCaptionResize(event: React.PointerEvent<HTMLButtonElement>, handle: CaptionResizeHandle) {
    if (event.button !== 0) return;
    const frame = frameRef.current;
    const overlay = event.currentTarget.parentElement;
    const frameRect = frame?.getBoundingClientRect();
    const overlayRect = overlay?.getBoundingClientRect();
    if (!frameRect || !overlayRect || frameRect.width <= 0 || frameRect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    captionResizeRef.current = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      frameWidth: frameRect.width,
      frameHeight: frameRect.height,
      initial: {
        left: (overlayRect.left - frameRect.left) / frameRect.width,
        top: (overlayRect.top - frameRect.top) / frameRect.height,
        width: overlayRect.width / frameRect.width,
        height: overlayRect.height / frameRect.height,
      },
    };
  }

  function moveCaptionResize(event: React.PointerEvent<HTMLButtonElement>) {
    const resize = captionResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;

    const dx = (event.clientX - resize.startX) / resize.frameWidth;
    const dy = (event.clientY - resize.startY) / resize.frameHeight;
    const { initial, handle } = resize;
    let left = initial.left;
    let top = initial.top;
    let width = initial.width;
    let height = initial.height;
    const right = initial.left + initial.width;
    const bottom = initial.top + initial.height;
    const minWidth = Math.min(1, 150 / resize.frameWidth);
    const minHeight = Math.min(1, 42 / resize.frameHeight);

    if (handle.includes("w")) {
      left = Math.max(0, Math.min(right - minWidth, initial.left + dx));
      width = right - left;
    } else if (handle.includes("e")) {
      width = Math.max(minWidth, Math.min(1 - left, initial.width + dx));
    }

    if (handle.includes("n")) {
      top = Math.max(0, Math.min(bottom - minHeight, initial.top + dy));
      height = bottom - top;
    } else if (handle.includes("s")) {
      height = Math.max(minHeight, Math.min(1 - top, initial.height + dy));
    }

    setCaptionBounds({ left, top, width, height });
  }

  function stopCaptionResize(event: React.PointerEvent<HTMLButtonElement>) {
    if (captionResizeRef.current?.pointerId === event.pointerId) captionResizeRef.current = null;
  }

  function resizeCaptionWithKeyboard(event: React.KeyboardEvent<HTMLButtonElement>, handle: CaptionResizeHandle) {
    const frameRect = frameRef.current?.getBoundingClientRect();
    const overlayRect = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!frameRect || !overlayRect || frameRect.width <= 0 || frameRect.height <= 0) return;

    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    if ((!horizontal || (!handle.includes("w") && !handle.includes("e")))
      && (!vertical || (!handle.includes("n") && !handle.includes("s")))) return;
    event.preventDefault();

    const step = event.shiftKey ? 30 : 10;
    const dx = horizontal ? (event.key === "ArrowRight" ? step : -step) / frameRect.width : 0;
    const dy = vertical ? (event.key === "ArrowDown" ? step : -step) / frameRect.height : 0;
    const initial = captionBounds ?? {
      left: (overlayRect.left - frameRect.left) / frameRect.width,
      top: (overlayRect.top - frameRect.top) / frameRect.height,
      width: overlayRect.width / frameRect.width,
      height: overlayRect.height / frameRect.height,
    };
    const right = initial.left + initial.width;
    const bottom = initial.top + initial.height;
    const minWidth = Math.min(1, 150 / frameRect.width);
    const minHeight = Math.min(1, 42 / frameRect.height);
    let left = initial.left;
    let top = initial.top;
    let width = initial.width;
    let height = initial.height;

    if (handle.includes("w")) {
      left = Math.max(0, Math.min(right - minWidth, initial.left + dx));
      width = right - left;
    } else if (handle.includes("e")) {
      width = Math.max(minWidth, Math.min(1 - left, initial.width + dx));
    }
    if (handle.includes("n")) {
      top = Math.max(0, Math.min(bottom - minHeight, initial.top + dy));
      height = bottom - top;
    } else if (handle.includes("s")) {
      height = Math.max(minHeight, Math.min(1 - top, initial.height + dy));
    }

    setCaptionBounds({ left, top, width, height });
  }

  function zoomCaption(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const zoomFactor = Math.exp(-event.deltaY * 0.001);
    setCaptionZoom((current) => Math.min(1.8, Math.max(0.7, current * zoomFactor)));
  }

  function startCameraBubbleDrag(event: React.PointerEvent<HTMLVideoElement>) {
    const frame = frameRef.current;
    if (!isScreenCameraRecording || event.button !== 0 || !frame) return;
    const frameRect = frame.getBoundingClientRect();
    const bubbleRect = event.currentTarget.getBoundingClientRect();
    const maxLeft = Math.max(0, frame.clientWidth - bubbleRect.width);
    const maxTop = Math.max(0, frame.clientHeight - bubbleRect.height);

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    cameraDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: bubbleRect.left - frameRect.left - frame.clientLeft,
      startTop: bubbleRect.top - frameRect.top - frame.clientTop,
      maxLeft,
      maxTop,
    };
  }

  function moveCameraBubble(event: React.PointerEvent<HTMLVideoElement>) {
    const drag = cameraDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const left = Math.min(drag.maxLeft, Math.max(0, drag.startLeft + event.clientX - drag.startX));
    const top = Math.min(drag.maxTop, Math.max(0, drag.startTop + event.clientY - drag.startY));
    onCameraPositionChange({
      x: drag.maxLeft > 0 ? left / drag.maxLeft : 0,
      y: drag.maxTop > 0 ? top / drag.maxTop : 0,
    });
  }

  function stopCameraBubbleDrag(event: React.PointerEvent<HTMLVideoElement>) {
    if (cameraDragRef.current?.pointerId === event.pointerId) cameraDragRef.current = null;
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

  useEffect(() => {
    const video = videoRef.current;
    const canvas = backgroundRemovalCanvasRef.current;
    if (!processedCanvasActive || !mediaUrl || isCapturing || videoDisabled || !video || !canvas) {
      setBackgroundRemovalLoading(false);
      return;
    }

    const context = canvas.getContext("2d", { willReadFrequently: readsPixels });
    if (!context) {
      onError("Could not create the background-removal preview.");
      return;
    }
    let active = true;
    let frameId = 0;
    let failed = false;
    let segmentationFailed = false;
    let lastStopMotionTime = -1;
    const tracker = usesCutout ? getForegroundTracker(foregroundTrackerRef, mediaUrl, video) : null;
    const renderPaused = () => {
      if (playing) return;
      lastStopMotionTime = -1;
      renderFrame();
    };
    const renderFrame = () => {
      if (!active) return;
      if (hasVideoEffect(videoEffects, "stop-motion") && video.currentTime >= lastStopMotionTime
        && video.currentTime - lastStopMotionTime < 0.125) {
        if (playing) frameId = requestAnimationFrame(renderFrame);
        return;
      }
      lastStopMotionTime = video.currentTime;
      const pixelRatio = getPreviewPixelRatio(readsPixels);
      const width = Math.max(1, Math.round(frameSize.width * pixelRatio));
      const height = Math.max(1, Math.round(frameSize.height * pixelRatio));
      tracker?.present(playing ? getPlaybackDelay() : 0);
      // Without a finished cutout, show only the new background, never the original one.
      drawForegroundFrame(canvas, tracker ? tracker.cutout : video, {
        width,
        height,
        contain: orientation === "landscape",
        filter: scaleFilterLengths(getPreviewVideoFilter(videoFilter, videoEffects, colorGrade), pixelRatio),
        correction: tracker?.correction,
        background: replacementBackground,
      });
      if (!failed) {
        try {
          applyVideoColorGrade(context, canvas, colorGrade);
          applyVideoPixelEffects(context, canvas, videoEffects, video.currentTime);
        } catch (error) {
          failed = true;
          onError(error instanceof Error
            ? `Could not render the color grade and video effects in preview: ${error.message}`
            : "Could not render the color grade and video effects in preview.");
        }
      }

      if (tracker && !segmentationFailed) {
        if (!tracker.ready) setBackgroundRemovalLoading(true);
        // While playing, the tracker picks its own frames.
        if (!playing) void tracker.request(0.001)?.catch(() => undefined); // Reported to the subscription below.
      }

      if (playing) frameId = requestAnimationFrame(renderFrame);
    };

    const unsubscribe = tracker?.subscribe((error) => {
      if (error) segmentationFailed = true;
      if (error || tracker.ready) setBackgroundRemovalLoading(false);
      renderPaused();
      if (error) onError(`Could not separate you from the background: ${error.message}`);
    });
    const renderOnSeek = () => {
      cancelAnimationFrame(frameId);
      tracker?.invalidate();
      lastStopMotionTime = -1;
      renderFrame();
    };
    const renderOnLoad = () => {
      cancelAnimationFrame(frameId);
      tracker?.reset();
      renderFrame();
    };
    video.addEventListener("seeked", renderOnSeek);
    video.addEventListener("loadeddata", renderOnLoad);
    renderFrame();
    return () => {
      active = false;
      cancelAnimationFrame(frameId);
      unsubscribe?.();
      video.removeEventListener("seeked", renderOnSeek);
      video.removeEventListener("loadeddata", renderOnLoad);
      setBackgroundRemovalLoading(false);
    };
  }, [
    frameSize, isCapturing, mediaUrl, onError, orientation, playing, processedCanvasActive, readsPixels, usesCutout,
    replacementBackground, videoDisabled, videoEffects, videoFilter, colorGrade, videoRef,
  ]);

  // Cutouts are shown slightly late, so hold the sound back to match and keep speech in sync with the lips.
  useEffect(() => {
    if (!mediaUrl || isCapturing) return;
    const getElements = () => [
      videoRef.current, transitionVideoRef.current, transitionTailVideoRef.current,
      cleanedAudioRef.current, cleanedIncomingAudioRef.current, cleanedTailAudioRef.current,
    ];
    if (!usesCutout || videoDisabled) {
      setAudioDelay(getElements(), 0);
      return;
    }
    if (playing) settlePlaybackDelay();
    const update = () => setAudioDelay(getElements(), getPlaybackDelay());
    update();
    if (!playing) return;
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [cleanedAudioUrl, isCapturing, mediaUrl, playing, usesCutout, videoDisabled, videoRef]);

  useEffect(() => {
    const video = transitionVideoRef.current;
    if (!video) return;
    video.pause();
    video.muted = true;
    video.volume = 0;
    if (mediaUrl) video.src = mediaUrl;
    else video.removeAttribute("src");
    video.load();
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [mediaUrl]);

  useEffect(() => {
    const video = transitionTailVideoRef.current;
    if (!video) return;
    video.pause();
    video.muted = true;
    video.volume = 0;
    if (mediaUrl) video.src = mediaUrl;
    else video.removeAttribute("src");
    video.load();
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [mediaUrl]);

  useEffect(() => {
    const mainVideo = videoRef.current;
    const incomingVideo = transitionVideoRef.current;
    const tailVideo = transitionTailVideoRef.current;
    const cleanedAudio = cleanedAudioRef.current;
    const cleanedIncomingAudio = cleanedIncomingAudioRef.current;
    const cleanedTailAudio = cleanedTailAudioRef.current;
    const canvas = transitionCanvasRef.current;
    const frame = frameRef.current;
    if (!mainVideo || !incomingVideo || !tailVideo || !canvas || !frame || !mediaUrl || transitions.length === 0 || isCapturing || videoDisabled) return;
    const mainTracker = usesCutout ? getForegroundTracker(foregroundTrackerRef, mediaUrl, mainVideo) : null;
    const incomingTracker = usesCutout ? getForegroundTracker(incomingTrackerRef, mediaUrl, incomingVideo) : null;
    const outgoingLayer = document.createElement("canvas");
    const incomingLayer = document.createElement("canvas");
    type ShownTransition = { type: VideoTransition["type"]; progress: number };
    /** What the picture should show at each moment, because cutouts are shown later than the video plays. */
    let timeline: Array<{ at: number; transition: ShownTransition | null }> = [];
    let shownTransition: ShownTransition | null = null;
    const drawTransition = (transition: ShownTransition | null) => {
      const context = canvas.getContext("2d", { willReadFrequently: readsPixels });
      if (!transition || !context || incomingVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        canvas.style.opacity = "0";
        return;
      }
      const pixelRatio = getPreviewPixelRatio(readsPixels);
      const width = Math.round(frame.clientWidth * pixelRatio);
      const height = Math.round(frame.clientHeight * pixelRatio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const filter = scaleFilterLengths(getPreviewVideoFilter(videoFilter, videoEffects, colorGrade), pixelRatio);
      if (mainTracker && incomingTracker) {
        const layerOptions = { width, height, filter, contain: orientation === "landscape", background: replacementBackground };
        for (const tracker of [mainTracker, incomingTracker]) {
          tracker.present(playing ? getPlaybackDelay() : 0);
          if (!playing) void tracker.request(0.001)?.catch(() => undefined); // The main preview reports errors.
        }
        drawForegroundFrame(outgoingLayer, mainTracker.cutout, { ...layerOptions, correction: mainTracker.correction });
        drawForegroundFrame(incomingLayer, incomingTracker.cutout, { ...layerOptions, correction: incomingTracker.correction });
        // Stay on the current clip until the next one has a cutout, so the person never disappears.
        const progress = incomingTracker.cutout ? transition.progress : 0;
        drawVideoTransition(context, outgoingLayer, incomingLayer, transition.type, progress, width, height);
      } else {
        context.filter = filter;
        drawVideoTransition(context, mainVideo, incomingVideo, transition.type, transition.progress, width, height);
        context.filter = "none";
      }
      try {
        applyVideoColorGrade(context, canvas, colorGrade);
        applyVideoPixelEffects(context, canvas, videoEffects, mainVideo.currentTime);
      } catch (error) {
        onError(error instanceof Error
          ? `Could not render the color grade and video effects in preview: ${error.message}`
          : "Could not render the color grade and video effects in preview.");
      }
      canvas.style.opacity = "1";
    };
    let frameId = 0;
    let incomingPlayPending = false;
    let incomingPlayRejected = false;
    let tailPlayPending = false;
    let tailPlayRejected = false;
    let cleanIncomingPlayPending = false;
    let cleanIncomingPlayRejected = false;
    let cleanTailPlayPending = false;
    let cleanTailPlayRejected = false;
    const previewVolume = audioMuted || cleanedAudioUrl ? 0 : volume;
    const cleanedPreviewVolume = audioMuted ? 0 : volume;
    const paint = () => {
      const active = findActiveTransition(segments, transitions, mainVideo.currentTime);
      const ordered = [...segments].sort((first, second) => first.start - second.start);
      const audioTail = ordered.slice(0, -1).map((from, index) => {
        const to = ordered[index + 1];
        const transition = transitions.find((item) => item.fromSegmentId === from.id && item.toSegmentId === to.id);
        if (transition?.type !== "j-l-cut" || transition.audioMode !== "l-cut") return null;
        const duration = getTransitionDurationForJoin(transitions, from, to);
        const start = to.start + duration;
        const progress = (mainVideo.currentTime - start) / duration;
        return duration > 0 && progress >= 0 && progress < 1 ? { from, to, duration, progress } : null;
      }).find(Boolean);
      const transitionVisible = active && frame.clientWidth > 0 && frame.clientHeight > 0
        ? { type: active.transition.type, progress: active.progress }
        : null;
      if (active && frame.clientWidth > 0 && frame.clientHeight > 0) {
        const duration = getTransitionDurationForJoin(transitions, active.from, active.to);
        const incomingTime = duration > 0 ? active.to.start + active.progress * duration : active.to.start;
        if (incomingVideo.readyState >= HTMLMediaElement.HAVE_METADATA
          && Math.abs(incomingVideo.currentTime - incomingTime) > (playing ? 0.18 : 0.015)) {
          incomingVideo.currentTime = incomingTime;
        }
        const incomingMix = active.transition.type === "j-l-cut" && active.transition.audioMode === "l-cut"
          ? 0
          : active.progress;
        const cleanedMainMix = active.transition.type === "j-l-cut" && active.transition.audioMode === "l-cut"
          ? 1
          : 1 - active.progress;
        cleanedAudioMixRef.current = cleanedMainMix;
        if (cleanedAudio) cleanedAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume * cleanedMainMix));
        mainVideo.volume = Math.max(0, Math.min(1, previewVolume * (1 - active.progress)));
        incomingVideo.muted = previewVolume === 0;
        incomingVideo.volume = Math.max(0, Math.min(1, previewVolume * incomingMix));
        if (cleanedIncomingAudio && cleanedAudioUrl && cleanedIncomingAudio.readyState >= HTMLMediaElement.HAVE_METADATA) {
          const desiredCleanTime = active.to.start + active.progress * getTransitionDurationForJoin(transitions, active.from, active.to);
          if (Math.abs(cleanedIncomingAudio.currentTime - desiredCleanTime) > (playing ? 0.18 : 0.015)) cleanedIncomingAudio.currentTime = desiredCleanTime;
          cleanedIncomingAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume * incomingMix));
          if (playing && incomingMix > 0 && cleanedIncomingAudio.paused && !cleanIncomingPlayPending && !cleanIncomingPlayRejected) {
            cleanIncomingPlayPending = true;
            void cleanedIncomingAudio.play().then(() => {
              cleanIncomingPlayPending = false;
            }, (error: unknown) => {
              cleanIncomingPlayPending = false;
              cleanIncomingPlayRejected = true;
              onError(error instanceof Error ? `Could not preview cleaned transition audio: ${error.message}` : "Could not preview cleaned transition audio.");
            });
          }
        }
        if (playing && incomingVideo.paused && !incomingPlayPending && !incomingPlayRejected) {
          incomingPlayPending = true;
          void incomingVideo.play().then(() => {
            incomingPlayPending = false;
          }, (error: unknown) => {
            incomingPlayPending = false;
            incomingPlayRejected = true;
            onError(error instanceof Error ? `Could not preview the transition: ${error.message}` : "Could not preview the transition.");
          });
        } else if (!playing && !incomingVideo.paused) incomingVideo.pause();
        tailVideo.muted = true;
        tailVideo.volume = 0;
        if (!tailVideo.paused) tailVideo.pause();
        if (cleanedTailAudio) {
          cleanedTailAudio.volume = 0;
          if (!cleanedTailAudio.paused) cleanedTailAudio.pause();
        }
      } else if (audioTail) {
        const tailProgress = audioTail.progress;
        mainVideo.volume = Math.max(0, Math.min(1, previewVolume * tailProgress));
        cleanedAudioMixRef.current = tailProgress;
        if (cleanedAudio) cleanedAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume * tailProgress));
        incomingVideo.volume = 0;
        incomingVideo.muted = true;
        if (!incomingVideo.paused) incomingVideo.pause();
        if (cleanedIncomingAudio) {
          cleanedIncomingAudio.volume = 0;
          if (!cleanedIncomingAudio.paused) cleanedIncomingAudio.pause();
        }
        if (cleanedTailAudio && cleanedAudioUrl && cleanedTailAudio.readyState >= HTMLMediaElement.HAVE_METADATA) {
          const tailTime = audioTail.from.end + tailProgress * audioTail.duration;
          if (Math.abs(cleanedTailAudio.currentTime - tailTime) > (playing ? 0.18 : 0.015)) cleanedTailAudio.currentTime = tailTime;
          cleanedTailAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume * (1 - tailProgress)));
          if (playing && cleanedTailAudio.paused && !cleanTailPlayPending && !cleanTailPlayRejected) {
            cleanTailPlayPending = true;
            void cleanedTailAudio.play().then(() => {
              cleanTailPlayPending = false;
            }, (error: unknown) => {
              cleanTailPlayPending = false;
              cleanTailPlayRejected = true;
              onError(error instanceof Error ? `Could not preview cleaned L-cut audio: ${error.message}` : "Could not preview cleaned L-cut audio.");
            });
          }
        }
        const tailTime = audioTail.from.end + tailProgress * audioTail.duration;
        if (tailVideo.readyState >= HTMLMediaElement.HAVE_METADATA
          && Math.abs(tailVideo.currentTime - tailTime) > (playing ? 0.18 : 0.015)) tailVideo.currentTime = tailTime;
        tailVideo.muted = previewVolume === 0;
        tailVideo.volume = Math.max(0, Math.min(1, previewVolume * (1 - tailProgress)));
        if (playing && tailVideo.paused && !tailPlayPending && !tailPlayRejected) {
          tailPlayPending = true;
          void tailVideo.play().then(() => {
            tailPlayPending = false;
          }, (error: unknown) => {
            tailPlayPending = false;
            tailPlayRejected = true;
            onError(error instanceof Error ? `Could not preview the L-cut audio tail: ${error.message}` : "Could not preview the L-cut audio tail.");
          });
        } else if (!playing && !tailVideo.paused) tailVideo.pause();
      } else {
        cleanedAudioMixRef.current = 1;
        if (cleanedAudio) cleanedAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume));
        mainVideo.volume = Math.max(0, Math.min(1, volume));
        incomingVideo.volume = 0;
        incomingVideo.muted = true;
        if (!incomingVideo.paused) incomingVideo.pause();
        tailVideo.volume = 0;
        tailVideo.muted = true;
        if (!tailVideo.paused) tailVideo.pause();
        if (cleanedIncomingAudio) {
          cleanedIncomingAudio.volume = 0;
          if (!cleanedIncomingAudio.paused) cleanedIncomingAudio.pause();
        }
        if (cleanedTailAudio) {
          cleanedTailAudio.volume = 0;
          if (!cleanedTailAudio.paused) cleanedTailAudio.pause();
        }
      }
      if (playing && mainTracker) {
        const now = performance.now();
        // Keep the transition up until the main video has jumped to the next clip, or the old clip would flash back.
        if (transitionVisible || !mainVideo.seeking) timeline.push({ at: now, transition: transitionVisible });
        // Queue the incoming clip's frames from the start of the transition, before they are due on screen.
        if (transitionVisible) incomingTracker?.present(getPlaybackDelay());
        while (timeline.length && timeline[0].at <= now - getPlaybackDelay() * 1000) shownTransition = timeline.shift()!.transition;
      } else {
        timeline = [];
        shownTransition = transitionVisible;
      }
      drawTransition(shownTransition);
      if (playing || (active && incomingVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)) {
        frameId = requestAnimationFrame(paint);
      }
    };
    const repaint = () => {
      cancelAnimationFrame(frameId);
      paint();
    };
    const repaintPaused = (error: Error | null) => {
      if (!playing && !error) repaint();
    };
    const handleIncomingSeek = () => {
      incomingTracker?.invalidate();
      if (!playing) repaint();
    };
    const unsubscribeMain = mainTracker?.subscribe(repaintPaused);
    const unsubscribeIncoming = incomingTracker?.subscribe(repaintPaused);
    paint();
    mainVideo.addEventListener("seeked", repaint);
    incomingVideo.addEventListener("seeked", handleIncomingSeek);
    return () => {
      cancelAnimationFrame(frameId);
      unsubscribeMain?.();
      unsubscribeIncoming?.();
      mainVideo.removeEventListener("seeked", repaint);
      incomingVideo.removeEventListener("seeked", handleIncomingSeek);
      incomingVideo.pause();
      tailVideo.pause();
      mainVideo.volume = Math.max(0, Math.min(1, volume));
      incomingVideo.volume = 0;
      incomingVideo.muted = true;
      tailVideo.volume = 0;
      tailVideo.muted = true;
      cleanedAudioMixRef.current = 1;
      if (cleanedAudio) cleanedAudio.volume = Math.max(0, Math.min(1, cleanedPreviewVolume));
      if (cleanedIncomingAudio) {
        cleanedIncomingAudio.pause();
        cleanedIncomingAudio.volume = 0;
      }
      if (cleanedTailAudio) {
        cleanedTailAudio.pause();
        cleanedTailAudio.volume = 0;
      }
      canvas.style.opacity = "0";
    };
  }, [mediaUrl, playing, segments, transitions, isCapturing, videoDisabled, videoEffects, videoFilter, colorGrade, audioMuted, cleanedAudioUrl, volume, onError, videoRef, frameSize, orientation, readsPixels, usesCutout, replacementBackground]);

  useEffect(() => {
    const video = videoRef.current;
    const audio = cleanedAudioRef.current;
    if (!video || !audio || !cleanedAudioUrl || isCapturing) {
      audio?.pause();
      return;
    }

    let frameId = 0;
    let playRejected = false;
    let playStarting = false;
    const alignAudio = () => {
      if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
      const maxTime = Number.isFinite(audio.duration) ? Math.max(0, audio.duration - 0.02) : video.currentTime;
      const targetTime = Math.min(video.currentTime, maxTime);
      if (Math.abs(audio.currentTime - targetTime) > 0.12) audio.currentTime = targetTime;
    };
    const syncWhilePlaying = () => {
      if (video.paused || video.ended) {
        audio.pause();
        alignAudio();
        return;
      }

      alignAudio();
      audio.volume = Math.min(1, Math.max(0, volume * cleanedAudioMixRef.current));
      audio.muted = audioMuted;
      audio.playbackRate = video.playbackRate;
      if (audio.paused && !playRejected && !playStarting) {
        playStarting = true;
        void audio.play().then(() => {
          playStarting = false;
        }, (error: unknown) => {
          playStarting = false;
          playRejected = true;
          onError(error instanceof Error
            ? `Could not play cleaned audio: ${error.message}`
            : "Could not play cleaned audio in this browser.");
        });
      }
      frameId = requestAnimationFrame(syncWhilePlaying);
    };
    const syncPlaybackState = () => {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      if (video.paused || video.ended) {
        audio.pause();
        alignAudio();
      } else {
        syncWhilePlaying();
      }
    };
    const handlePlay = () => {
      playRejected = false;
      syncPlaybackState();
    };

    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", syncPlaybackState);
    video.addEventListener("ended", syncPlaybackState);
    video.addEventListener("seeked", syncPlaybackState);
    audio.addEventListener("loadedmetadata", syncPlaybackState);
    syncPlaybackState();
    return () => {
      if (frameId) cancelAnimationFrame(frameId);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", syncPlaybackState);
      video.removeEventListener("ended", syncPlaybackState);
      video.removeEventListener("seeked", syncPlaybackState);
      audio.removeEventListener("loadedmetadata", syncPlaybackState);
      audio.pause();
    };
  }, [audioMuted, cleanedAudioUrl, isCapturing, mediaUrl, onError, videoRef, volume]);

  async function toggleFullscreen() {
    const exitingFullscreen = Boolean(document.fullscreenElement);
    try {
      if (exitingFullscreen) await document.exitFullscreen();
      else if (frameRef.current?.requestFullscreen) await frameRef.current.requestFullscreen();
      else onError("Fullscreen preview is not supported in this browser.");
    } catch (error) {
      const action = exitingFullscreen ? "exit" : "open";
      onError(error instanceof Error
        ? `Could not ${action} fullscreen preview: ${error.message}`
        : `Could not ${action} fullscreen preview.`);
    }
  }

  const activeText = caption || (translationEnabled && translationPending ? "Translating…" : "");
  const previewText = activeText || (!translationEnabled && !mediaUrl && !isCapturing
    ? template?.caption.join(" ") ?? "Your next story, beautifully understood."
    : "");
  const filterClass = `filter-${videoFilter}`;
  const captionFont = getCaptionFont(captionCustomization.font);
  const viewportWidth = window.innerWidth;
  const normalCaptionBaseSize = viewportWidth <= 420
    ? Math.min(12, Math.max(10, viewportWidth * 0.028))
    : viewportWidth <= 700
      ? Math.min(14, Math.max(11, viewportWidth * 0.027))
      : Math.min(16, Math.max(12, viewportWidth * 0.0125));
  const normalCaptionFontSize = normalCaptionBaseSize * captionZoom * captionCustomization.fontSize / 100;
  const presetCaptionBackground = captionStyle === "classic"
    ? "rgba(18, 17, 20, .78)"
    : captionStyle === "highlight" ? "#bca8ff" : "transparent";
  const captionViewportStyle: React.CSSProperties = {
    background: captionCustomization.backgroundMode === "custom"
      ? getCaptionBackgroundColor(captionCustomization.backgroundColor, captionCustomization.backgroundOpacity)
      : captionCustomization.backgroundMode === "none" ? "transparent" : presetCaptionBackground,
    borderRadius: "8px",
    padding: captionCustomization.backgroundMode === "none" && captionStyle === "minimal" ? "4px 0" : "4px 8px",
  };
  const captionOverlayStyle: React.CSSProperties = {
    fontSize: `${normalCaptionFontSize}px`,
    fontFamily: captionFont.family,
    fontWeight: captionFont.weight,
    background: "transparent",
    border: "none",
    boxShadow: "none",
    backdropFilter: "none",
    ...(captionBounds ? {
      left: `${captionBounds.left * 100}%`,
      top: `${captionBounds.top * 100}%`,
      right: "auto",
      bottom: "auto",
      width: `${captionBounds.width * 100}%`,
      height: `${captionBounds.height * 100}%`,
      minHeight: 0,
      maxHeight: "100%",
      maxWidth: "100%",
      overflow: "auto",
    } : {}),
  };
  const cameraBubbleDiameter = Math.min(frameSize.width, frameSize.height) * 0.26;
  const cameraBubbleMargin = Math.min(frameSize.width, frameSize.height) * 0.035;
  const cameraBubbleMaxLeft = Math.max(0, frameSize.width - cameraBubbleDiameter);
  const cameraBubbleMaxTop = Math.max(0, frameSize.height - cameraBubbleDiameter);
  const cameraBubbleStyle: React.CSSProperties = {
    height: cameraBubbleDiameter,
    left: cameraPosition
      ? cameraPosition.x * cameraBubbleMaxLeft
      : cameraCorner.endsWith("left") ? cameraBubbleMargin : cameraBubbleMaxLeft - cameraBubbleMargin,
    top: cameraPosition
      ? cameraPosition.y * cameraBubbleMaxTop
      : cameraCorner.startsWith("top") ? cameraBubbleMargin : cameraBubbleMaxTop - cameraBubbleMargin,
    visibility: cameraBubbleDiameter > 0 ? "visible" : "hidden",
    width: cameraBubbleDiameter,
  };
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const captionWords = previewText.trim().split(/\s+/).filter(Boolean);
  const isLiveCapture = isRecording || isCapturing;
  const visibleWordIndex = isLiveCapture ? captionWords.length - 1 : activeWordIndex;
  const accentWordIndexes = getCaptionAccentIndexes(
    captionWords.length,
    captionCustomization.accentPlacement,
    captionCustomization.accentWordCount,
    captionId === null ? [] : captionCustomization.manualWordSelections[captionId] ?? [],
  );
  const hasCaptionTiming = !isCapturing && !translationPending && captionStart !== null && captionEnd !== null && captionEnd > captionStart;
  function updateActiveWord(time: number) {
    if (!showCaptionOverlay || !previewText || captionWords.length === 0) return;
    if (!hasCaptionTiming || captionStart === null || captionEnd === null) {
      const lastIndex = captionWords.length - 1;
      if (activeWordIndexRef.current !== lastIndex) {
        activeWordIndexRef.current = lastIndex;
        setActiveWordIndex(lastIndex);
      }
      return;
    }

    const wordIndex = getCaptionWordTiming(previewText, time - CAPTION_SYNC_DELAY, captionStart, captionEnd).index;
    if (activeWordIndexRef.current !== wordIndex) {
      activeWordIndexRef.current = wordIndex;
      setActiveWordIndex(wordIndex);
    }
  }

  useLayoutEffect(() => {
    if (playing) return;
    const time = videoRef.current?.currentTime;
    updateActiveWord(time !== undefined && Number.isFinite(time) ? time : currentTime);
  }, [captionEnd, captionStart, captionCustomization.fontSize, currentTime, hasCaptionTiming, isFullscreen, orientation, playing, previewText, showCaptionOverlay]);

  captionPositionUpdater.current = updateActiveWord;

  useEffect(() => {
    const video = videoRef.current;
    if (!playing || !hasCaptionTiming || !video) return;
    let frameId = 0;
    const updateFrame = () => {
      if (video.paused || video.ended) return;
      captionPositionUpdater.current(video.currentTime - (usesCutout ? getPlaybackDelay() : 0));
      frameId = requestAnimationFrame(updateFrame);
    };
    frameId = requestAnimationFrame(updateFrame);
    return () => {
      cancelAnimationFrame(frameId);
      if (video.paused || video.ended) captionPositionUpdater.current(video.currentTime);
    };
  }, [captionEnd, captionStart, hasCaptionTiming, mediaUrl, playing, previewText, usesCutout, videoRef]);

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
  }, [captionCustomization, captionEnd, captionStart, hasCaptionTiming, isFullscreen, isLiveCapture, captionStyle, captionBounds, captionZoom, orientation, previewText, showCaptionOverlay, visibleWordIndex]);

  function startOverlayDrag(event: React.PointerEvent<HTMLDivElement>, id: string) {
    if (event.button !== 0 || isCapturing || !frameRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    onOverlaySelect(id);
    overlayDragRef.current = { id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveOverlayDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = overlayDragRef.current;
    const frame = frameRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !frame) return;
    if (!drag.moved) {
      // A click only selects; dragging starts after a small movement.
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
      drag.moved = true;
      onOverlayEditStart();
    }
    const bounds = frame.getBoundingClientRect();
    const positionX = Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100));
    const positionY = Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100));
    onOverlayPositionChange(drag.id, positionX, positionY);
  }

  function renderOverlayToolbar(overlay: VisualOverlay, positionY: number) {
    if (selectedOverlayId !== overlay.id || isCapturing) return null;
    const size = overlay.fontSize ?? 7;
    // Keep the whole toolbar inside the frame when the overlay is near a side.
    const center = frameSize.width * (overlay.positionX ?? (overlay.style === "lower-third" ? 22 : 50)) / 100;
    const halfWidth = Math.min(frameSize.width / 2, overlay.kind === "text" ? 104 : 38);
    const shift = Math.max(halfWidth, Math.min(frameSize.width - halfWidth, center)) - center;
    const resize = (change: number) => {
      onOverlayEditStart();
      onOverlayFontSizeChange(overlay.id, Math.min(OVERLAY_FONT_SIZE_MAX, Math.max(OVERLAY_FONT_SIZE_MIN, size + change)));
    };
    return (
      <div
        className={`visual-overlay-toolbar${positionY > 60 ? " above" : ""}`}
        role="toolbar"
        aria-label="Selected overlay"
        style={{ marginLeft: shift }}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {overlay.kind === "text" && <>
          <button type="button" onClick={() => onOverlayEdit(overlay.id)}>Edit</button>
          <button type="button" onClick={() => resize(-OVERLAY_FONT_SIZE_STEP)} disabled={size <= OVERLAY_FONT_SIZE_MIN} aria-label="Smaller text">A−</button>
          <span>{size}%</span>
          <button type="button" onClick={() => resize(OVERLAY_FONT_SIZE_STEP)} disabled={size >= OVERLAY_FONT_SIZE_MAX} aria-label="Larger text">A+</button>
        </>}
        <button type="button" className="danger" onClick={() => onOverlayDelete(overlay.id)}>Delete</button>
      </div>
    );
  }

  function stopOverlayDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (overlayDragRef.current?.pointerId === event.pointerId) overlayDragRef.current = null;
  }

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
                  <p>{videoEffects.length} selected. {effectsUnavailableReason ? `${effectsUnavailableReason} to apply effects. ` : "Effects and timeline transitions are applied to preview and edited export. "}{backgroundRemovalLoading ? "Loading the background-removal model… " : ""}Tracking and speed ramps aren’t included yet.</p>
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
        <div ref={frameRef} className={`video-frame ${filterClass}`} data-style={captionStyle} data-template={template?.id} data-orientation={orientation} data-aspect={getVideoAspectRatio(videoTransform.aspectRatio, orientation)}>
          <div className={`video-effects-motion${playing && hasVideoEffect(videoEffects, "camera-shake") ? " camera-shake-active" : ""}`}>
            <video
              ref={videoRef}
              className={`preview-video${mediaUrl || isCapturing ? " visible" : ""}${videoDisabled ? " disabled" : ""}`}
              style={{
                filter: getPreviewVideoFilter(videoFilter, videoEffects, colorGrade),
                transform: [
                  `perspective(900px) translate(${motion.panX - videoTransform.cropX * 12}%, ${motion.panY - videoTransform.cropY * 12}%) rotateX(${motion.rotateX}deg) rotateY(${motion.rotateY}deg) rotateZ(${motion.rotateZ}deg) scale(${videoTransform.cropZoom * motion.zoom * (videoTransform.stabilization ? 1.08 : 1)})`,
                  getVideoEffectTransform(videoEffects),
                ].filter(Boolean).join(" "),
                visibility: processedCanvasActive && mediaUrl && !isCapturing && !videoDisabled ? "hidden" : undefined,
              }}
              playsInline
              muted={!mediaUrl || isCapturing || audioMuted || Boolean(cleanedAudioUrl)}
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
                const video = event.currentTarget;
                if (!mediaUrl || video.currentSrc !== mediaUrl || video.error?.code === MediaError.MEDIA_ERR_ABORTED) return;
                if (video.error?.code === MediaError.MEDIA_ERR_DECODE) {
                  if (onUnsupportedMedia(mediaUrl)) return;
                  onError("Your browser could not decode this video. Try a standard MP4 (H.264/AAC) or WebM (VP8/VP9) file, and verify that the file is not damaged.");
                } else if (video.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
                  if (onUnsupportedMedia(mediaUrl)) return;
                  onError("This video format or codec is not supported by your browser. Try a standard MP4 (H.264/AAC) or WebM (VP8/VP9) file.");
                } else if (video.error?.code === MediaError.MEDIA_ERR_NETWORK) {
                  onError("The video file could not be read. Re-select the file and try again.");
                } else {
                  onError("This video could not be opened. Try another supported video file.");
                }
              }}
            />
            <canvas
              key={canvasMode}
              ref={backgroundRemovalCanvasRef}
              className={`background-removal-preview${processedCanvasActive && mediaUrl && !isCapturing && !videoDisabled ? " active" : ""}`}
              style={{
                transform: [
                  `perspective(900px) translate(${motion.panX - videoTransform.cropX * 12}%, ${motion.panY - videoTransform.cropY * 12}%) rotateX(${motion.rotateX}deg) rotateY(${motion.rotateY}deg) rotateZ(${motion.rotateZ}deg) scale(${videoTransform.cropZoom * motion.zoom * (videoTransform.stabilization ? 1.08 : 1)})`,
                  getVideoEffectTransform(videoEffects),
                ].filter(Boolean).join(" "),
              }}
              aria-hidden="true"
            />
          </div>
          <canvas key={canvasMode} ref={transitionCanvasRef} className="transition-preview-canvas" aria-hidden="true" />
          <video ref={transitionVideoRef} className="transition-source-video" playsInline aria-hidden="true" />
          <video ref={transitionTailVideoRef} className="transition-source-video" playsInline aria-hidden="true" />
          <audio
            ref={cleanedAudioRef}
            className="visually-hidden"
            src={cleanedAudioUrl || undefined}
            preload="auto"
            aria-hidden="true"
          />
          <audio ref={cleanedIncomingAudioRef} className="visually-hidden" src={cleanedAudioUrl || undefined} preload="auto" aria-hidden="true" />
          <audio ref={cleanedTailAudioRef} className="visually-hidden" src={cleanedAudioUrl || undefined} preload="auto" aria-hidden="true" />
          {cameraPreviewStream && (
            <video
              ref={cameraPreviewRef}
              className={`camera-bubble-preview${isScreenCameraRecording ? "" : " is-hidden"}`}
              style={cameraBubbleStyle}
              autoPlay
              muted
              playsInline
              aria-hidden="true"
              title="Drag to reposition the camera bubble"
              onPointerDown={startCameraBubbleDrag}
              onPointerMove={moveCameraBubble}
              onPointerUp={stopCameraBubbleDrag}
              onPointerCancel={stopCameraBubbleDrag}
              onLostPointerCapture={stopCameraBubbleDrag}
            />
          )}
          {!videoDisabled && getVideoOverlayEffects(videoEffects).map((effect) => <div key={effect} className={`video-effect-overlay overlay-${effect}`} aria-hidden="true" />)}
          {backgroundRemovalLoading && <div className="background-removal-status" role="status">Preparing background…</div>}
          {!isCapturing && mediaUrl && overlays.some((overlay) => overlay.kind === "scene") && (
            <SceneLayer
              scenes={overlays.filter((overlay) => overlay.kind === "scene")}
              videoRef={videoRef}
              processedCanvasRef={backgroundRemovalCanvasRef}
              transitionCanvasRef={transitionCanvasRef}
              processed={processedCanvasActive}
              playing={playing}
              videoDisabled={videoDisabled}
              contain={orientation === "landscape"}
              filter={scaleFilterLengths(getPreviewVideoFilter(videoFilter, videoEffects, colorGrade), getPreviewPixelRatio(false))}
              width={frameSize.width}
              height={frameSize.height}
              pixelRatio={getPreviewPixelRatio(false)}
              getDelay={() => (usesCutout ? getPlaybackDelay() : 0)}
            />
          )}
          {isFullscreen && isCapturing && recordingSource !== "camera" && (
            <div className="screen-capture-preview-cover" role="status">
              Live screen preview hidden in fullscreen to prevent screen-recording flicker.
            </div>
          )}
          {isFullscreen && (
            <button
              ref={fullscreenExitRef}
              className={`fullscreen-exit${fullscreenExitVisible ? " is-visible" : ""}`}
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="Exit fullscreen preview"
              aria-keyshortcuts="Escape"
              title="Press Esc to exit fullscreen"
            >
              <Shrink size={16} />
              <span>Exit full screen</span>
              <kbd>Esc</kbd>
            </button>
          )}
          {!mediaUrl && !isCapturing && (
            <div className={`preview-art${template ? ` scene-${template.scene} template-preview-art` : ""}`} aria-hidden="true">
              <div className="art-sun" />
              <div className="art-window"><span /><span /><span /><i /></div>
              <div className="art-person"><i /><span /><b /></div>
              <div className="art-plant"><i /><i /><i /><span /></div>
              <div className="art-table"><span /><i /></div>
            </div>
          )}
          {overlays.filter((overlay) => currentTime >= overlay.start && currentTime < overlay.end).map((overlay) => {
            const selected = selectedOverlayId === overlay.id;
            const style = overlay.style ?? "standard";
            const animation = overlay.animation ?? "none";
            const positionX = overlay.positionX ?? (style === "lower-third" ? 22 : 50);
            const positionY = overlay.positionY ?? (style === "lower-third" ? 78 : style === "title" ? 32 : 20);
            const interactionProps = {
              onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => startOverlayDrag(event, overlay.id),
              onPointerMove: moveOverlayDrag,
              onPointerUp: stopOverlayDrag,
              onPointerCancel: stopOverlayDrag,
              onLostPointerCapture: stopOverlayDrag,
            };
            const placementStyle = {
              left: `${positionX}%`,
              top: `${positionY}%`,
              transform: "translate(-50%, -50%)",
            };
            if (overlay.kind === "image" && overlayAssetUrls[overlay.id]) {
              return (
                <div
                  key={overlay.id}
                  className={`visual-overlay-target visual-overlay-image-wrapper${selected ? " selected" : ""}`}
                  style={placementStyle}
                  {...interactionProps}
                >
                  {renderOverlayToolbar(overlay, positionY)}
                  <img className="visual-overlay-image" src={overlayAssetUrls[overlay.id]} alt={overlay.name || "Visual emphasis"} />
                </div>
              );
            }
            if (overlay.kind !== "text" || !overlay.text) return null;
            // Text being edited is shown in full, because its entrance animation starts out invisible.
            const progress = selected && !playing
              ? 1
              : Math.max(0, Math.min(1, (currentTime - overlay.start) / Math.max(0.01, overlay.end - overlay.start)));
            const text = animation === "typewriter"
              ? Array.from(overlay.text).slice(0, Math.ceil(Array.from(overlay.text).length * progress)).join("")
              : overlay.text;
            const font = getCaptionFont(overlay.font ?? "manrope");
            const animationProgress = Math.min(1, progress / 0.3);
            const animationOffset = animation === "slide-up" ? (1 - animationProgress) * frameSize.height * 0.035 : 0;
            const animationScale = animation === "pop" ? 0.78 + 0.22 * Math.min(1, progress / 0.25) : 1;
            return (
              <div
                key={overlay.id}
                className={`visual-overlay-target visual-overlay-text visual-overlay-${style}${selected ? " selected" : ""}`}
                style={{
                  ...placementStyle,
                  transform: `translate(-50%, calc(-50% + ${animationOffset}px)) scale(${animationScale})`,
                  opacity: animation === "fade" ? Math.min(1, progress / 0.25) : 1,
                  color: overlay.color ?? "#ffffff",
                  fontFamily: font.family,
                  fontSize: `${frameSize.height * (overlay.fontSize ?? 7) / 100 * (style === "title" ? 1.35 : 1)}px`,
                  fontWeight: style === "title" ? font.titleWeight ?? font.weight : font.weight,
                  textAlign: overlay.alignment ?? (style === "lower-third" ? "left" : "center"),
                }}
                {...interactionProps}
                onDoubleClick={() => onOverlayEdit(overlay.id)}
                title="Click to select, drag to move, double-click to edit"
              >{text}{renderOverlayToolbar(overlay, positionY)}</div>
            );
          })}
          {isRecording && <span className="camera-indicator"><span /> Recording</span>}
          {!isCapturing && !mediaUrl && <span className="sample-label"><Aperture size={12} /> Sample preview</span>}
          {showCaptionOverlay && previewText && (
            <div
              className={`caption-overlay caption-${captionStyle}${captionBounds ? " caption-resized" : ""}${!mediaUrl && !isCapturing ? " caption-preview-placeholder" : ""}`}
              aria-live="polite"
              aria-label="Video captions. Drag a resize handle to resize the caption box, or use the mouse wheel to zoom the text."
              title="Drag the edge handles to resize; scroll to zoom the text."
              onWheel={zoomCaption}
              style={captionOverlayStyle}
            >
              <div ref={captionViewportRef} className="caption-scroll-viewport" style={captionViewportStyle}>
                <span className="caption-text-row">
                  {captionWords.map((word, index) => {
                    const emphasized = isCaptionWordEmphasized(word, captionCustomization);
                    const active = index === visibleWordIndex;
                    const pill = active && captionCustomization.activeHighlight === "pill";
                    const fill = active && captionCustomization.activeHighlight === "fill";
                    const underline = active && captionCustomization.activeHighlight === "underline";
                    const accented = accentWordIndexes.has(index) || fill;
                    const revealClass = active && captionCustomization.revealAnimation !== "none"
                      ? ` caption-reveal-${captionCustomization.revealAnimation}`
                      : "";
                    return (
                    <span
                      ref={(element) => { captionWordRefs.current[index] = element; }}
                      className={`caption-word${active ? " caption-word-active" : ""}${revealClass}`}
                      key={`${index}-${word}`}
                      style={{
                        visibility: index <= visibleWordIndex ? "visible" : "hidden",
                        color: pill ? captionCustomization.primaryColor : accented ? captionCustomization.secondaryColor : captionCustomization.primaryColor,
                        backgroundColor: pill ? captionCustomization.secondaryColor : "transparent",
                        borderBottom: underline ? `0.12em solid ${captionCustomization.secondaryColor}` : "none",
                        borderRadius: pill ? "0.22em" : undefined,
                        padding: pill ? "0.02em 0.16em" : undefined,
                        fontFamily: captionFont.family,
                        fontSize: `${normalCaptionFontSize * (emphasized && captionCustomization.emphasisStyle === "scale" ? 1.14 : 1)}px`,
                        fontWeight: emphasized && captionCustomization.emphasisStyle === "bold" ? 900 : captionFont.weight,
                        textTransform: emphasized && captionCustomization.emphasisStyle === "uppercase" ? "uppercase" : undefined,
                        textShadow: emphasized && captionCustomization.emphasisStyle === "glow"
                          ? `0 0 0.45em ${captionCustomization.secondaryColor}`
                          : captionCustomization.shadow ? "0 2px 6px rgba(0,0,0,.7)" : "none",
                        WebkitTextStroke: captionCustomization.strokeWidth > 0
                          ? `${captionCustomization.strokeWidth}px ${captionCustomization.strokeColor}`
                          : undefined,
                        transition: "color .16s ease, background-color .16s ease",
                        ...(active && captionCustomization.revealAnimation === "typewriter"
                          ? { animationTimingFunction: `steps(${Math.max(1, Array.from(word).length)}, end)` }
                          : {}),
                      }}
                    >
                      {word}
                    </span>
                    );
                  })}
                </span>
              </div>
              <span className="caption-interaction-hint" aria-hidden="true">Drag to resize · scroll to zoom</span>
              {CAPTION_RESIZE_HANDLES.map((handle) => (
                <button
                  type="button"
                  key={handle}
                  className={`caption-resize-handle resize-${handle}`}
                  aria-label={`Resize caption box from ${handle.replace("n", "top ").replace("s", "bottom ").replace("w", "left ").replace("e", "right ").trim()}`}
                  onPointerDown={(event) => startCaptionResize(event, handle)}
                  onPointerMove={moveCaptionResize}
                  onPointerUp={stopCaptionResize}
                  onPointerCancel={stopCaptionResize}
                  onLostPointerCapture={stopCaptionResize}
                  onKeyDown={(event) => resizeCaptionWithKeyboard(event, handle)}
                />
              ))}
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
        <div className="preview-footer-left">
          <span className="resolution-badge">{getVideoAspectRatio(videoTransform.aspectRatio, orientation)}</span>
          <span>{videoTransform.speed === 1 ? "Preview" : `${videoTransform.speed}× playback`}</span>
        </div>
        <span className="preview-footer-right">{isRecording ? "Captions appear as you speak" : template ? `Ready to record · ${template.name}` : "Ready to create"}</span>
      </div>
    </section>
  );
}