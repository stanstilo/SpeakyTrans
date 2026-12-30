import {
  ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, Gauge, AudioLines, ChevronLeft, ChevronRight, Combine, Download, Eye, EyeOff, Film, Keyboard,
  Magnet, Minus, Pause, Play, Plus, Redo2, Scissors, SkipBack, Trash2, Undo2, Volume2, VolumeX, X,
} from "lucide-react";
import {
  useEffect, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AUDIO_TRACK_NAMES, clamp, createId, findCaptionAt, formatTimecode, FRAME_STEP, MIN_CAPTION_DURATION, MIN_SEGMENT_DURATION,
  MIN_VOICE_CLIP_DURATION, outputDuration, parseTimecode, pickRulerStep, snapTime, sortCaptions,
} from "../lib/timeline";
import { ClipWaveform } from "./ClipWaveform";
import { clipBounds, clipSpeed, closeGaps, setClipSpeed, isArranged, moveClip, sourceStart, toSourceTime, trimClip } from "../lib/clipLayout";
import type { HiddenTracks, AudioTimelineTrack, Caption, VideoSegment, VideoTransition, VideoTransitionId, VisualOverlay, VoiceoverClip, VoiceoverTrack } from "../types";
import {
  TRANSITION_DEFAULT_DURATION, TRANSITION_MAX_DURATION, TRANSITION_MIN_DURATION,
  getTransitionDurationForJoin, VIDEO_TRANSITIONS, type VideoTransitionCategory,
} from "../lib/videoTransitions";
import { SCENES } from "../lib/cinematicLooks";
import { LookPreview } from "./LookPreview";

export type TimelineSelection =
  | { kind: "caption"; id: number }
  | { kind: "video"; id: string }
  | { kind: "overlay"; id: string }
  | { kind: "voice"; id: string }
  | { kind: "audio"; id: string; trackId: string }
  | null;

type Props = {
  videoRef: React.RefObject<HTMLVideoElement>;
  mediaUrl: string;
  captions: Caption[];
  interimCaption: Caption | null;
  currentTime: number;
  durationSeconds: number;
  isCaptureActive: boolean;
  isCaptureRecording: boolean;
  canPlayback: boolean;
  isPlaying: boolean;
  hasVideo: boolean;
  segments: VideoSegment[];
  transitions: VideoTransition[];
  overlays: VisualOverlay[];
  voiceoverTrack: VoiceoverTrack | null;
  audioTracks: AudioTimelineTrack[];
  selection: TimelineSelection;
  focusCaptionId: number | null;
  shortcutsEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Saves an undo point. Called once before each drag or committed edit. */
  onCheckpoint: () => void;
  onNotify: (message: string) => void;
  onSelectionChange: (selection: TimelineSelection) => void;
  onAddCaption: () => void;
  onSeek: (seconds: number) => void;
  onTogglePlayback: () => void;
  onSegmentsChange: (segments: VideoSegment[]) => void;
  onTransitionsChange: (transitions: VideoTransition[]) => void;
  onVoiceClipsChange: (clips: VoiceoverClip[]) => void;
  onAudioClipsChange: (trackId: string, clips: VoiceoverClip[]) => void;
  /** The video clips have no sound of their own, for example because it was extracted. */
  clipsSilent: boolean;
  pictureOff: boolean;
  hiddenTracks: HiddenTracks;
  onPictureToggle: () => void;
  onClipSoundToggle: () => void;
  onHiddenTrackToggle: (track: keyof HiddenTracks) => void;
  onVoiceToggle: () => void;
  onAudioTrackToggle: (trackId: string) => void;
  canExtractAudio: boolean;
  extractingAudio: boolean;
  extractLabel: string;
  onExtractAudio: () => void;
  mergingAudio: boolean;
  onDownloadExtractedAudio: () => void;
  onMergeExtractedAudio: () => void;
  onVoiceVolumeChange: (volume: number) => void;
  onCaptionChange: (id: number, text: string) => void;
  onCaptionTimingChange: (id: number, start: number, end: number) => void;
  onSplitCaption: (id: number, at: number) => void;
  onDeleteCaption: (id: number) => void;
  onDeleteAllCaptions: () => void;
  onOverlayTimingChange: (id: string, start: number, end: number) => void;
  onOverlayDelete: (id: string) => void;
  onAssetDrop: (files: File[], time: number) => void;
  /** Length of the video file itself, which can be longer than the timeline. */
  fileDurationSeconds: number;
  onClipLayoutChange: (segments: VideoSegment[]) => void;
  onAddVideoClips: (files: File[], time: number) => void;
  addingClip: boolean;
  /** Goes up each time the transition library is asked for from elsewhere. */
  transitionPickerRequest: number;
};

type EdgeMode = "move" | "start" | "end";
type DragBase = { pointerId: number; startX: number; moved: boolean; bounds: [number, number]; snaps: number[] };
type TransitionJoin = { fromSegmentId: string; toSegmentId: string };
type TransitionResize = { pointerId: number; startX: number; startDuration: number; side: "left" | "right"; join: TransitionJoin };
type DragState =
  | { type: "scrub"; pointerId: number }
  | (DragBase & { type: "caption"; id: number; mode: EdgeMode; start: number; end: number })
  | (DragBase & { type: "segment"; id: string; edge: "start" | "end"; start: number; end: number })
  | (DragBase & { type: "segment-move"; id: string; start: number; end: number; clickTime: number; startScroll: number })
  | (DragBase & { type: "overlay"; id: string; mode: EdgeMode; start: number; end: number })
  | (DragBase & { type: "audio"; id: string; trackId: string; mode: EdgeMode; clip: VoiceoverClip })
  | (DragBase & { type: "voice"; id: string; mode: EdgeMode; clip: VoiceoverClip });

const SNAP_PIXELS = 8;
const DRAG_THRESHOLD_PIXELS = 3;
const EDGE_SCROLL_PIXELS = 48;
const MIN_PIXELS_PER_SECOND = 48;
const MIN_ZOOM = 1;
const MAX_ZOOM = 24;

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName);
}

/** Sliders, checkboxes and file pickers have no text of their own to undo, so Ctrl+Z there still undoes edits. */
function hasTextUndo(target: EventTarget | null): boolean {
  if (!isTypingTarget(target)) return false;
  const element = target as HTMLElement;
  if (element.tagName === "SELECT") return false;
  return !(element instanceof HTMLInputElement) || !["range", "checkbox", "radio", "file", "color", "button"].includes(element.type);
}

/** Snaps a moving clip by whichever of its edges is closest to a snap point. */
function snapMovingRange(start: number, duration: number, snap: (value: number) => number): number {
  const byStart = snap(start);
  const byEnd = snap(start + duration) - duration;
  const startMoved = byStart !== start;
  const endMoved = Math.abs(byEnd - start) > 1e-9;
  if (startMoved && (!endMoved || Math.abs(byStart - start) <= Math.abs(byEnd - start))) return byStart;
  if (endMoved) return byEnd;
  return start;
}

type VideoFrame = {
  time: number;
  src: string;
};

function captureVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): string | null {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
  const width = video.videoWidth * scale;
  const height = video.videoHeight * scale;
  context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  try {
    return canvas.toDataURL("image/jpeg", 0.55);
  } catch {
    return null;
  }
}

type TimecodeFieldProps = {
  label: string;
  value: number;
  disabled?: boolean;
  onCommit: (seconds: number) => void;
};

/** Closer than this (seconds), the playhead counts as already being on a caption edge. */
const PLAYHEAD_TOLERANCE = 0.02;

/** A time input that accepts `12.5` or `00:12.50`, commits on Enter/blur, and nudges with ↑/↓ (Shift = 1s). */
function TimecodeField({ label, value, disabled, onCommit }: TimecodeFieldProps) {
  const [draft, setDraft] = useState(formatTimecode(value));
  const [editing, setEditing] = useState(false);
  const skipCommit = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(formatTimecode(value));
  }, [value, editing]);

  const commit = () => {
    const parsed = parseTimecode(draft);
    if (parsed === null) setDraft(formatTimecode(value));
    else if (Math.abs(parsed - value) > 1e-4) onCommit(parsed);
    else setDraft(formatTimecode(value));
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      skipCommit.current = true;
      setDraft(formatTimecode(value));
      event.currentTarget.blur();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const step = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowUp" ? 1 : -1);
      onCommit(Math.max(0, value + step));
    }
  };

  return (
    <label className="timecode-field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        spellCheck={false}
        value={draft}
        disabled={disabled}
        onFocus={(event) => {
          setEditing(true);
          event.currentTarget.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setEditing(false);
          if (skipCommit.current) skipCommit.current = false;
          else commit();
        }}
        onKeyDown={handleKeyDown}
        aria-label={`${label} time, minutes and seconds`}
        title="Type seconds (12.5) or mm:ss.cc. Use ↑/↓ to nudge by 0.1s, Shift for 1s."
      />
    </label>
  );
}

export function CaptionTimeline(props: Props) {
  const {
    videoRef, mediaUrl, captions, interimCaption, currentTime, durationSeconds, isCaptureActive, canPlayback, isPlaying,
    isCaptureRecording, hasVideo, segments, transitions, overlays,
    voiceoverTrack, selection, focusCaptionId, shortcutsEnabled, canUndo, canRedo, onUndo, onRedo, onCheckpoint,
    audioTracks,
    clipsSilent, pictureOff, hiddenTracks, onPictureToggle, onClipSoundToggle, onHiddenTrackToggle, onVoiceToggle, onAudioTrackToggle,
    canExtractAudio, extractingAudio, extractLabel, onExtractAudio,
    mergingAudio,
    onDownloadExtractedAudio,
    onMergeExtractedAudio,
    onNotify, onSelectionChange, onAddCaption, onSeek, onTogglePlayback, onSegmentsChange, onTransitionsChange, onVoiceClipsChange,
    onVoiceVolumeChange, onCaptionChange, onCaptionTimingChange, onSplitCaption, onDeleteCaption, onDeleteAllCaptions,
    onAssetDrop, fileDurationSeconds, onClipLayoutChange, onAddVideoClips, addingClip, onOverlayTimingChange, onOverlayDelete,
    onAudioClipsChange,
  } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const captionTextRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const transitionResizeRef = useRef<TransitionResize | null>(null);
  const [viewportWidth, setViewportWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTransitionPicker, setShowTransitionPicker] = useState(false);
  useEffect(() => {
    if (props.transitionPickerRequest === 0) return;
    if (!props.hasVideo || props.segments.length < 2) {
      props.onNotify("Transitions go between clips. Split your video or add another clip first.");
      return;
    }
    setShowTransitionPicker(true);
    requestAnimationFrame(() => document.querySelector(".transition-picker")?.scrollIntoView({ block: "center" }));
  }, [props.transitionPickerRequest]);
  const [transitionCategory, setTransitionCategory] = useState<VideoTransitionCategory | "All">("Cinematic");
  /** While a video clip is dragged: where it is under the pointer, and the layout it would drop into. */
  const [clipMove, setClipMove] = useState<{ id: string; start: number; layout: VideoSegment[] } | null>(null);
  const dragPointer = useRef({ x: 0, snapping: true });
  const edgeScrollFrame = useRef(0);
  const [showAddClip, setShowAddClip] = useState(false);
  const addClipInputRef = useRef<HTMLInputElement>(null);
  const addClipTimeRef = useRef(0);
  const heldContentEnd = useRef(0);
  const [selectedJoin, setSelectedJoin] = useState<TransitionJoin | null>(null);
  const [videoFrames, setVideoFrames] = useState<VideoFrame[]>([]);
  const liveElapsedRef = useRef(currentTime);
  const liveCaptureRef = useRef(isCaptureRecording);
  const durationRef = useRef(durationSeconds);
  const lastLiveFrameTime = useRef(-1);
  const liveFrameInterval = useRef(1);
  liveElapsedRef.current = currentTime;
  liveCaptureRef.current = isCaptureRecording;
  durationRef.current = durationSeconds;

  useEffect(() => {
    let cancelled = false;
    setVideoFrames([]);
    lastLiveFrameTime.current = -1;
    liveFrameInterval.current = 1;

    if (isCaptureActive) {
      const video = videoRef.current;
      if (!video) return;
      const canvas = document.createElement("canvas");
      canvas.width = 120;
      canvas.height = 54;
      const context = canvas.getContext("2d");
      if (!context) return;

      let frameCount = 0;
      const capture = () => {
        if (!liveCaptureRef.current) return;
        const time = liveElapsedRef.current;
        if (time - lastLiveFrameTime.current < liveFrameInterval.current) return;
        const src = captureVideoFrame(video, canvas, context);
        if (!src) return;
        lastLiveFrameTime.current = time;
        frameCount += 1;
        if (frameCount > 60 && frameCount % 60 === 1) liveFrameInterval.current *= 2;
        setVideoFrames((frames) => frames.length >= 60
          ? [...frames.filter((_, index) => index % 2 === 0), { time, src }]
          : [...frames, { time, src }]);
      };
      capture();
      const timer = window.setInterval(capture, 500);
      return () => {
        cancelled = true;
        window.clearInterval(timer);
      };
    }

    if (!mediaUrl) return;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 54;
    const context = canvas.getContext("2d");
    if (!context) return;

    const waitForSeek = (time: number) => new Promise<boolean>((resolve) => {
      let timeout = 0;
      const finish = (success: boolean) => {
        window.clearTimeout(timeout);
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("error", onError);
        resolve(success);
      };
      const onSeeked = () => finish(true);
      const onError = () => finish(false);
      if (Math.abs(video.currentTime - time) < 0.02) {
        resolve(true);
        return;
      }
      video.addEventListener("seeked", onSeeked, { once: true });
      video.addEventListener("error", onError, { once: true });
      timeout = window.setTimeout(() => finish(false), 5000);
      video.currentTime = time;
    });

    const extractFrames = async () => {
      const duration = Number.isFinite(video.duration) ? video.duration : durationRef.current;
      if (duration <= 0) return;
      const count = Math.min(24, Math.max(6, Math.ceil(duration / 2)));
      const frames: VideoFrame[] = [];
      for (let index = 0; index < count && !cancelled; index += 1) {
        const time = duration * (index + 0.5) / count;
        if (!await waitForSeek(time)) continue;
        const src = captureVideoFrame(video, canvas, context);
        if (src) frames.push({ time, src });
      }
      if (!cancelled) setVideoFrames(frames);
    };

    video.addEventListener("loadedmetadata", () => void extractFrames(), { once: true });
    video.src = mediaUrl;
    video.load();
    return () => {
      cancelled = true;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [isCaptureActive, mediaUrl, videoRef]);

  const framesForRange = (start: number, end: number) => {
    const inRange = videoFrames.filter((frame) => frame.time >= start && frame.time <= end);
    if (inRange.length > 0) return inRange;
    if (videoFrames.length === 0) return [];
    const middle = (start + end) / 2;
    return [videoFrames.reduce((nearest, frame) =>
      Math.abs(frame.time - middle) < Math.abs(nearest.time - middle) ? frame : nearest
    )];
  };
  const renderFilmstrip = (start: number, end: number) => (
    <span className={`tl-filmstrip${videoFrames.length === 0 ? " is-placeholder" : ""}`} aria-hidden="true">
      {framesForRange(start, end).map((frame) => <img key={`${frame.time}-${frame.src.length}`} src={frame.src} alt="" draggable={false} />)}
    </span>
  );

  const orderedCaptions = sortCaptions(captions);
  const voiceClips = voiceoverTrack?.clips ?? [];
  const maxCaptionEnd = captions.reduce((latest, item) => Math.max(latest, item.end), 0);
  const voiceEnd = voiceClips.reduce((latest, clip) => Math.max(latest, clip.start + clip.duration), 0);
  const additionalAudioEnd = audioTracks.reduce((latest, track) => Math.max(
    latest, ...track.clips.map((clip) => clip.start + clip.duration), 0,
  ), 0);
  const overlayEnd = overlays.reduce((latest, overlay) => Math.max(latest, overlay.end), 0);
  const naturalEnd = Math.max(durationSeconds, maxCaptionEnd, voiceEnd, additionalAudioEnd, overlayEnd, currentTime, 5);
  // Keep the scale steady under the pointer while a video clip is dragged or trimmed.
  const contentEnd = dragRef.current?.type.startsWith("segment") ? Math.max(naturalEnd, heldContentEnd.current) : naturalEnd;
  heldContentEnd.current = contentEnd;
  const timelineDuration = contentEnd + Math.max(1, contentEnd * 0.04);
  const basePixelsPerSecond = Math.max(viewportWidth / timelineDuration, MIN_PIXELS_PER_SECOND);
  const contentWidth = Math.max(viewportWidth, timelineDuration * basePixelsPerSecond * zoom);
  const pixelsPerSecond = contentWidth / timelineDuration;
  const rulerStep = pickRulerStep(pixelsPerSecond);
  const rulerTicks = Array.from({ length: Math.floor(timelineDuration / rulerStep) + 1 }, (_, index) => index * rulerStep);
  const percent = (seconds: number) => `${(seconds / timelineDuration) * 100}%`;
  const transitionPairs = segments.slice(0, -1).map((from, index) => ({ from, to: segments[index + 1] }));
  const selectedTransition = selectedJoin
    ? transitions.find((item) => item.fromSegmentId === selectedJoin.fromSegmentId && item.toSegmentId === selectedJoin.toSegmentId) ?? null
    : null;
  const selectedJoinMaximum = selectedJoin
    ? (() => {
      const from = segments.find((item) => item.id === selectedJoin.fromSegmentId);
      const to = segments.find((item) => item.id === selectedJoin.toSegmentId);
      return from && to ? Math.max(TRANSITION_MIN_DURATION, Math.min(TRANSITION_MAX_DURATION, (from.end - from.start) / 2, (to.end - to.start) / 2)) : TRANSITION_MAX_DURATION;
    })()
    : TRANSITION_MAX_DURATION;
  useEffect(() => {
    if (!selectedJoin) return;
    const stillAdjacent = segments.some((item, index) =>
      item.id === selectedJoin.fromSegmentId && segments[index + 1]?.id === selectedJoin.toSegmentId);
    if (!stillAdjacent) setSelectedJoin(null);
  }, [segments, selectedJoin]);
  const selectedCaption = selection?.kind === "caption" ? captions.find((item) => item.id === selection.id) ?? null : null;
  const selectedSegment = selection?.kind === "video" ? segments.find((item) => item.id === selection.id) ?? null : null;
  const selectedVoiceClip = selection?.kind === "voice" ? voiceClips.find((item) => item.id === selection.id) ?? null : null;
  const transitionOverlap = transitionPairs.reduce((total, pair) =>
    total + getTransitionDurationForJoin(transitions, pair.from, pair.to), 0);
  const keptDuration = hasVideo ? Math.max(0, outputDuration(segments) - transitionOverlap) : 0;
  const hasCuts = hasVideo && Math.abs(keptDuration - durationSeconds) > 0.05;
  const arranged = isArranged(segments);
  const cutRanges = hasVideo && !clipMove ? (() => {
    const ranges: { start: number; end: number }[] = [];
    let cursor = 0;
    segments.forEach((segment) => {
      if (segment.start - cursor > 0.01) ranges.push({ start: cursor, end: segment.start });
      cursor = Math.max(cursor, segment.end);
    });
    if (durationSeconds - cursor > 0.01) ranges.push({ start: cursor, end: durationSeconds });
    return ranges;
  })() : [];

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const update = () => setViewportWidth(element.clientWidth || 600);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Keep the playhead visible while playing or after zooming.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || contentWidth <= element.clientWidth) return;
    const x = (currentTime / timelineDuration) * contentWidth;
    if (x < element.scrollLeft + 24 || x > element.scrollLeft + element.clientWidth - 24) {
      element.scrollLeft = Math.max(0, x - element.clientWidth * (isPlaying ? 0.15 : 0.5));
    }
  }, [currentTime, zoom, contentWidth, timelineDuration, isPlaying]);

  useEffect(() => {
    if (focusCaptionId === null || selectedCaption?.id !== focusCaptionId) return;
    const textarea = captionTextRef.current;
    if (!textarea) return;
    textarea.focus();
    textarea.select();
  }, [focusCaptionId, selectedCaption?.id]);

  function timeFromClientX(clientX: number): number {
    const content = contentRef.current;
    if (!content) return 0;
    const bounds = content.getBoundingClientRect();
    return clamp(((clientX - bounds.left) / bounds.width) * timelineDuration, 0, timelineDuration);
  }

  function collectSnapPoints(excludeKey: string): number[] {
    const points = [0, currentTime];
    if (hasVideo) points.push(durationSeconds);
    captions.forEach((item) => {
      if (`caption:${item.id}` !== excludeKey) points.push(item.start, item.end);
    });
    segments.forEach((item) => {
      if (`video:${item.id}` !== excludeKey) points.push(item.start, item.end);
    });
    voiceClips.forEach((item) => {
      if (`voice:${item.id}` !== excludeKey) points.push(item.start, item.start + item.duration);
    });
    audioTracks.forEach((track) => track.clips.forEach((item) => {
      if (`audio:${track.id}:${item.id}` !== excludeKey) points.push(item.start, item.start + item.duration);
    }));
    overlays.forEach((item) => {
      if (`overlay:${item.id}` !== excludeKey) points.push(item.start, item.end);
    });
    return points;
  }

  function captionBounds(item: Caption): [number, number] {
    const others = captions.filter((other) => other.id !== item.id);
    const previousEnd = others.filter((other) => other.start <= item.start).reduce((latest, other) => Math.max(latest, other.end), 0);
    const nextStart = others.filter((other) => other.start > item.start).reduce((earliest, other) => Math.min(earliest, other.start), Number.POSITIVE_INFINITY);
    // Existing overlaps are tolerated rather than forcing a jump.
    return [Math.min(previousEnd, item.start), Math.max(nextStart, item.end)];
  }

  function segmentBounds(item: VideoSegment): [number, number] {
    return clipBounds(segments, item.id, fileDurationSeconds);
  }

  function voiceBounds(item: VoiceoverClip): [number, number] {
    const index = voiceClips.findIndex((clip) => clip.id === item.id);
    const previous = voiceClips[index - 1];
    const next = voiceClips[index + 1];
    return [
      Math.min(previous ? previous.start + previous.duration : 0, item.start),
      Math.max(next ? next.start : Number.POSITIVE_INFINITY, item.start + item.duration),
    ];
  }

  function edgeFromEvent(event: ReactPointerEvent<HTMLElement>): EdgeMode {
    const edge = (event.target as HTMLElement).closest<HTMLElement>("[data-edge]")?.dataset.edge;
    return edge === "start" || edge === "end" ? edge : "move";
  }

  function beginDrag(event: ReactPointerEvent<HTMLElement>, next: DragState) {
    event.stopPropagation();
    dragRef.current = next;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleContentPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isCaptureActive || event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".tl-lane")) onSelectionChange(null);
    dragRef.current = { type: "scrub", pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSeek(timeFromClientX(event.clientX));
  }

  /** Places the dragged video clip under the pointer, including any scrolling since the drag began. */
  function dragClipToPointer() {
    const drag = dragRef.current;
    if (drag?.type !== "segment-move") return;
    const scrolled = (scrollRef.current?.scrollLeft ?? 0) - drag.startScroll;
    const wanted = drag.start + (dragPointer.current.x - drag.startX + scrolled) / pixelsPerSecond;
    const threshold = SNAP_PIXELS / pixelsPerSecond;
    const start = clamp(snapMovingRange(wanted, drag.end - drag.start, (value) => (
      dragPointer.current.snapping ? snapTime(value, drag.snaps, threshold) : value
    )), 0, contentEnd);
    setClipMove({ id: drag.id, start, layout: moveClip(segments, drag.id, start) });
  }

  /** Scrolls the timeline while a video clip is held near its left or right side. */
  function scrollAtEdges() {
    edgeScrollFrame.current = 0;
    const element = scrollRef.current;
    if (!element || dragRef.current?.type !== "segment-move") return;
    const bounds = element.getBoundingClientRect();
    const { x } = dragPointer.current;
    const speed = x > bounds.right - EDGE_SCROLL_PIXELS ? Math.min(1, (x - bounds.right + EDGE_SCROLL_PIXELS) / EDGE_SCROLL_PIXELS)
      : x < bounds.left + EDGE_SCROLL_PIXELS ? -Math.min(1, (bounds.left + EDGE_SCROLL_PIXELS - x) / EDGE_SCROLL_PIXELS) : 0;
    const before = element.scrollLeft;
    if (speed) element.scrollLeft += speed * 14;
    if (element.scrollLeft !== before) dragClipToPointer();
    edgeScrollFrame.current = requestAnimationFrame(scrollAtEdges);
  }

  /** Moves a clip one second, or swaps it with the clip it touches on that side. */
  function nudgeClip(item: VideoSegment, direction: -1 | 1) {
    const index = segments.findIndex((segment) => segment.id === item.id);
    const neighbour = segments[index + direction];
    const length = item.end - item.start;
    let start = Math.max(0, item.start + direction);
    if (neighbour && direction < 0) start = item.start - neighbour.end < 0.01 ? neighbour.start : Math.max(start, neighbour.end);
    if (neighbour && direction > 0) start = neighbour.start - item.end < 0.01 ? neighbour.end - length : Math.min(start, neighbour.start - length);
    const layout = moveClip(segments, item.id, start);
    const placed = layout.find((segment) => segment.id === item.id);
    if (!placed || placed.start === item.start) return;
    onClipLayoutChange(layout);
    onSeek(placed.start);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.type === "scrub") {
      onSeek(timeFromClientX(event.clientX));
      return;
    }
    const deltaPixels = event.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaPixels) < DRAG_THRESHOLD_PIXELS) return;
      drag.moved = true;
      // Moving a video clip is applied, and saved for undo, when it is dropped.
      if (drag.type !== "segment-move") onCheckpoint();
    }
    const delta = deltaPixels / pixelsPerSecond;
    const threshold = snapEnabled && !event.altKey ? SNAP_PIXELS / pixelsPerSecond : 0;
    const snap = (value: number) => (threshold > 0 ? snapTime(value, drag.snaps, threshold) : value);
    const [low, high] = drag.bounds;

    if (drag.type === "caption") {
      if (drag.mode === "move") {
        const length = drag.end - drag.start;
        const start = clamp(snapMovingRange(drag.start + delta, length, snap), low, high - length);
        onCaptionTimingChange(drag.id, start, start + length);
      } else if (drag.mode === "start") {
        onCaptionTimingChange(drag.id, clamp(snap(drag.start + delta), low, drag.end - MIN_CAPTION_DURATION), drag.end);
      } else {
        onCaptionTimingChange(drag.id, drag.start, clamp(snap(drag.end + delta), drag.start + MIN_CAPTION_DURATION, high));
      }
      return;
    }

    if (drag.type === "segment-move") {
      dragPointer.current = { x: event.clientX, snapping: threshold > 0 };
      dragClipToPointer();
      if (!edgeScrollFrame.current) edgeScrollFrame.current = requestAnimationFrame(scrollAtEdges);
      return;
    }

    if (drag.type === "segment") {
      const updated = segments.map((segment) => {
        if (segment.id !== drag.id) return segment;
        if (drag.edge === "start") return trimClip(segment, "start", clamp(snap(drag.start + delta), low, drag.end - MIN_SEGMENT_DURATION));
        return { ...segment, end: clamp(snap(drag.end + delta), drag.start + MIN_SEGMENT_DURATION, high) };
      });
      onSegmentsChange(updated);
      const edited = updated.find((segment) => segment.id === drag.id);
      if (edited) onSeek(drag.edge === "start" ? edited.start : Math.max(edited.start, edited.end - FRAME_STEP));
      return;
    }

    if (drag.type === "overlay") {
      const length = drag.end - drag.start;
      const start = drag.mode === "move"
        ? clamp(snapMovingRange(drag.start + delta, length, snap), 0, Math.max(0, durationSeconds - length))
        : drag.mode === "start"
          ? clamp(snap(drag.start + delta), 0, drag.end - 0.1)
          : drag.start;
      const end = drag.mode === "end"
        ? clamp(snap(drag.end + delta), drag.start + 0.1, durationSeconds)
        : drag.mode === "move" ? start + length : drag.end;
      onOverlayTimingChange(drag.id, start, end);
      return;
    }

    if (drag.type === "audio") {
      const track = audioTracks.find((item) => item.id === drag.trackId);
      if (!track) return;
      const clipEnd = drag.clip.start + drag.clip.duration;
      const sourceDuration = track.sourceDuration;
      let updated: VoiceoverClip;
      if (drag.mode === "move") {
        const start = clamp(snapMovingRange(drag.clip.start + delta, drag.clip.duration, snap), 0, Math.max(0, contentEnd - drag.clip.duration));
        updated = { ...drag.clip, start };
      } else if (drag.mode === "start") {
        const start = clamp(snap(drag.clip.start + delta), Math.max(0, drag.clip.start - drag.clip.offset), clipEnd - MIN_VOICE_CLIP_DURATION);
        updated = { ...drag.clip, start, offset: drag.clip.offset + start - drag.clip.start, duration: clipEnd - start };
      } else {
        const end = clamp(snap(clipEnd + delta), drag.clip.start + MIN_VOICE_CLIP_DURATION, Math.min(contentEnd, drag.clip.start + sourceDuration - drag.clip.offset));
        updated = { ...drag.clip, duration: end - drag.clip.start };
      }
      onAudioClipsChange(track.id, track.clips.map((clip) => clip.id === updated.id ? updated : clip));
      return;
    }

    const { clip } = drag;
    const clipEnd = clip.start + clip.duration;
    let next: VoiceoverClip;
    if (drag.mode === "move") {
      const start = clamp(snapMovingRange(clip.start + delta, clip.duration, snap), Math.max(0, low), high - clip.duration);
      next = { ...clip, start };
    } else if (drag.mode === "start") {
      const minimum = Math.max(low, clip.start - clip.offset);
      const start = clamp(snap(clip.start + delta), minimum, clipEnd - MIN_VOICE_CLIP_DURATION);
      next = { ...clip, start, offset: clip.offset + (start - clip.start), duration: clipEnd - start };
    } else {
      const sourceDuration = voiceoverTrack?.sourceDuration ?? clip.offset + clip.duration;
      const maximum = Math.min(high, clip.start + (sourceDuration - clip.offset));
      const end = clamp(snap(clipEnd + delta), clip.start + MIN_VOICE_CLIP_DURATION, maximum);
      next = { ...clip, duration: end - clip.start };
    }
    onVoiceClipsChange(voiceClips.map((item) => (item.id === clip.id ? next : item)));
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const target = event.target as HTMLElement;
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
    if (drag.type === "segment-move") {
      setClipMove(null);
      if (event.type !== "pointerup") return;
      if (!drag.moved) {
        onSeek(clamp(drag.clickTime, drag.start, drag.end));
      } else if (clipMove) {
        const placed = clipMove.layout.find((item) => item.id === drag.id);
        if (clipMove.layout.some((item) => segments.find((other) => other.id === item.id)?.start !== item.start)) {
          onClipLayoutChange(clipMove.layout);
          if (placed) onSeek(placed.start);
        }
      }
      return;
    }
    if (drag.type === "caption" && !drag.moved && event.type === "pointerup") {
      // A plain click on a caption previews it, unless the playhead is already inside it.
      const item = captions.find((caption) => caption.id === drag.id);
      if (item && (currentTime < item.start || currentTime >= item.end)) onSeek(item.start);
    }
  }

  function splitAtPlayhead() {
    if (isCaptureActive) return;
    const time = currentTime;
    if (selection?.kind === "overlay") {
      onNotify("Select a video, voiceover, or caption clip to split.");
      return;
    }
    if (selection?.kind === "caption") {
      const captionToSplit = captions.find((item) => item.id === selection.id);
      if (captionToSplit && time > captionToSplit.start + 0.05 && time < captionToSplit.end - 0.05) onSplitCaption(captionToSplit.id, time);
      else onNotify("Move the playhead inside the selected caption to split it.");
      return;
    }
    if (selection?.kind === "voice") {
      const clip = voiceClips.find((item) => item.id === selection.id);
      if (!clip || time <= clip.start + MIN_VOICE_CLIP_DURATION || time >= clip.start + clip.duration - MIN_VOICE_CLIP_DURATION) {
        onNotify("Move the playhead inside the selected voiceover clip to split it.");
        return;
      }
      onCheckpoint();
      const firstDuration = time - clip.start;
      onVoiceClipsChange(voiceClips.flatMap((item) => (item.id === clip.id
        ? [
            { ...item, duration: firstDuration },
            { id: createId(), start: time, offset: item.offset + firstDuration, duration: item.duration - firstDuration },
          ]
        : [item])));
      return;
    }
    if (selection?.kind === "audio") {
      const track = audioTracks.find((item) => item.id === selection.trackId);
      const clip = track?.clips.find((item) => item.id === selection.id);
      if (!track || !clip || time <= clip.start + MIN_VOICE_CLIP_DURATION || time >= clip.start + clip.duration - MIN_VOICE_CLIP_DURATION) {
        onNotify("Move the playhead inside the selected audio clip to split it.");
        return;
      }
      onCheckpoint();
      const firstDuration = time - clip.start;
      onAudioClipsChange(track.id, track.clips.flatMap((item) => (item.id === clip.id
        ? [
            { ...item, duration: firstDuration },
            { id: createId(), start: time, offset: item.offset + firstDuration, duration: item.duration - firstDuration },
          ]
        : [item])));
      return;
    }
    const segment = hasVideo
      ? segments.find((item) => time > item.start + MIN_SEGMENT_DURATION && time < item.end - MIN_SEGMENT_DURATION)
      : undefined;
    if (segment) {
      onCheckpoint();
      const secondId = createId();
      onSegmentsChange(segments.flatMap((item) => (item.id === segment.id
        ? [{ ...item, end: time }, { ...trimClip(item, "start", time), id: secondId }]
        : [item])));
      onSelectionChange({ kind: "video", id: secondId });
      return;
    }
    const caption = findCaptionAt(captions, time);
    if (caption && time > caption.start + 0.05 && time < caption.end - 0.05) {
      onSplitCaption(caption.id, time);
      return;
    }
    onNotify(hasVideo ? "Move the playhead over a clip to split it." : "Load a video or select a caption to split.");
  }

  function deleteSelection() {
    if (isCaptureActive || !selection) return;
    if (selection.kind === "caption") {
      onDeleteCaption(selection.id);
      onSelectionChange(null);
    } else if (selection.kind === "video") {
      if (segments.length <= 1) {
        onNotify("Keep at least one video clip. Drag its edges to trim it instead.");
        return;
      }
      onCheckpoint();
      onSegmentsChange(segments.filter((item) => item.id !== selection.id));
      onSelectionChange(null);
    } else if (selection.kind === "overlay") {
      onOverlayDelete(selection.id);
      onSelectionChange(null);
    } else if (selection.kind === "audio") {
      const track = audioTracks.find((item) => item.id === selection.trackId);
      if (track) {
        onCheckpoint();
        onAudioClipsChange(track.id, track.clips.filter((item) => item.id !== selection.id));
      }
      onSelectionChange(null);
    } else {
      onCheckpoint();
      onVoiceClipsChange(voiceClips.filter((item) => item.id !== selection.id));
      onSelectionChange(null);
    }
  }

  function selectNeighbourCaption(direction: 1 | -1) {
    const index = selectedCaption ? orderedCaptions.findIndex((item) => item.id === selectedCaption.id) : -1;
    const next = orderedCaptions[index + direction];
    if (!next) return;
    onSelectionChange({ kind: "caption", id: next.id });
    onSeek(next.start);
  }

  function changeZoom(next: number) {
    setZoom(clamp(Math.round(next * 100) / 100, MIN_ZOOM, MAX_ZOOM));
  }

  function commitCaptionTiming(item: Caption, start: number, end: number) {
    const [low, high] = captionBounds(item);
    const safeStart = clamp(start, low, Math.max(low, high - MIN_CAPTION_DURATION));
    const safeEnd = clamp(end, safeStart + MIN_CAPTION_DURATION, high);
    if (safeStart !== start || safeEnd !== end) onNotify("Captions can't overlap, so the time was fitted between its neighbours.");
    onCheckpoint();
    onCaptionTimingChange(item.id, safeStart, safeEnd);
  }

  /** Moves one edge of a caption to the playhead, shortening the caption next to it when the two touch. */
  function moveCaptionEdgeToPlayhead(item: Caption, edge: "start" | "end") {
    const index = orderedCaptions.findIndex((other) => other.id === item.id);
    const previous = orderedCaptions[index - 1];
    const next = orderedCaptions[index + 1];
    let { start, end } = item;
    if (edge === "end") {
      end = Math.max(currentTime, start + MIN_CAPTION_DURATION);
    } else {
      start = currentTime;
      // With the playhead past the caption's end, move the whole caption there instead of leaving it with no length.
      if (start > end - MIN_CAPTION_DURATION) end = start + (item.end - item.start);
    }
    const trimPrevious = Boolean(previous && start < item.start && previous.end > start);
    const trimNext = Boolean(next && end > item.end && next.start < end);
    if ((trimPrevious && start < previous.start + MIN_CAPTION_DURATION) || (trimNext && end > next.end - MIN_CAPTION_DURATION)) {
      onNotify("Another caption is in the way. Move the playhead closer to this caption.");
      return;
    }
    onCheckpoint();
    if (trimPrevious) onCaptionTimingChange(previous.id, previous.start, start);
    if (trimNext) onCaptionTimingChange(next.id, end, next.end);
    onCaptionTimingChange(item.id, start, end);
    if (trimPrevious || trimNext) onNotify(`The ${trimPrevious ? "previous" : "next"} caption was shortened to make room.`);
  }

  function goToCaptionStart(item: Caption) {
    if (Math.abs(currentTime - item.start) < PLAYHEAD_TOLERANCE) onNotify("The playhead is already at the start of this caption.");
    // Browsers can round a seek down slightly, which would land on the caption before.
    onSeek(item.start + 0.001);
    const element = scrollRef.current;
    if (!element) return;
    const x = (item.start / timelineDuration) * contentWidth;
    if (x < element.scrollLeft || x > element.scrollLeft + element.clientWidth - 24) {
      element.scrollLeft = Math.max(0, x - element.clientWidth * 0.5);
    }
  }

  function commitSegmentEdge(item: VideoSegment, edge: "start" | "end", value: number) {
    const [low, high] = segmentBounds(item);
    onCheckpoint();
    onSegmentsChange(segments.map((segment) => (segment.id !== item.id ? segment : edge === "start"
      ? trimClip(segment, "start", clamp(value, low, segment.end - MIN_SEGMENT_DURATION))
      : { ...segment, end: clamp(value, segment.start + MIN_SEGMENT_DURATION, high) })));
  }

  function applyTransition(join: TransitionJoin, type: VideoTransitionId) {
    const from = segments.find((item) => item.id === join.fromSegmentId);
    const to = segments.find((item) => item.id === join.toSegmentId);
    if (!from || !to) return;
    const otherTransitionStyles = new Set(transitions
      .filter((item) => item.fromSegmentId !== join.fromSegmentId || item.toSegmentId !== join.toSegmentId)
      .map((item) => item.type)
      .filter((item) => item !== "hard-cut" && item !== "match-cut"));
    if (type !== "hard-cut" && type !== "match-cut" && !otherTransitionStyles.has(type) && otherTransitionStyles.size >= 2) {
      onNotify("Tip: videos usually look best with no more than two transition styles.");
    }
    const maxDuration = Math.min(TRANSITION_MAX_DURATION, (from.end - from.start) / 2, (to.end - to.start) / 2);
    if (type !== "hard-cut" && type !== "match-cut" && maxDuration < TRANSITION_MIN_DURATION) {
      onNotify("These clips are too short for a transition. Extend them to at least 0.4 seconds each.");
      return;
    }
    const existing = transitions.find((item) => item.fromSegmentId === join.fromSegmentId && item.toSegmentId === join.toSegmentId);
    onCheckpoint();
    onTransitionsChange([
      ...transitions.filter((item) => item.fromSegmentId !== join.fromSegmentId || item.toSegmentId !== join.toSegmentId),
      {
        id: existing?.id ?? createId(),
        ...join,
        type,
        duration: type === "hard-cut" || type === "match-cut"
          ? 0
          : Math.min(VIDEO_TRANSITIONS.find((item) => item.id === type)?.duration ?? TRANSITION_DEFAULT_DURATION, maxDuration),
        ...(type === "j-l-cut" ? { audioMode: existing?.audioMode ?? "j-cut" as const } : {}),
      },
    ]);
    setSelectedJoin(join);
  }

  function resizeTransition(event: ReactPointerEvent<HTMLElement>, join: TransitionJoin, transition: VideoTransition, side: "left" | "right") {
    if (event.button !== 0 || transition.type === "hard-cut" || transition.type === "match-cut") return;
    event.preventDefault();
    event.stopPropagation();
    onCheckpoint();
    setSelectedJoin(join);
    transitionResizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startDuration: transition.duration,
      side,
      join,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveTransitionResize(event: ReactPointerEvent<HTMLElement>) {
    const drag = transitionResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const from = segments.find((item) => item.id === drag.join.fromSegmentId);
    const to = segments.find((item) => item.id === drag.join.toSegmentId);
    if (!from || !to) return;
    const direction = drag.side === "left" ? -1 : 1;
    const delta = (event.clientX - drag.startX) / pixelsPerSecond * direction * 2;
    const maximum = Math.max(TRANSITION_MIN_DURATION, Math.min(TRANSITION_MAX_DURATION, (from.end - from.start) / 2, (to.end - to.start) / 2));
    const duration = clamp(drag.startDuration + delta, TRANSITION_MIN_DURATION, maximum);
    onTransitionsChange(transitions.map((item) => item.fromSegmentId === drag.join.fromSegmentId
      && item.toSegmentId === drag.join.toSegmentId ? { ...item, duration } : item));
  }

  function endTransitionResize(event: ReactPointerEvent<HTMLElement>) {
    if (transitionResizeRef.current?.pointerId === event.pointerId) transitionResizeRef.current = null;
  }

  function dropTransition(event: React.DragEvent<HTMLElement>, join: TransitionJoin) {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/x-speakytrans-transition");
    if (VIDEO_TRANSITIONS.some((item) => item.id === type)) applyTransition(join, type as VideoTransitionId);
  }

  function commitVoiceStart(item: VoiceoverClip, start: number) {
    const [low, high] = voiceBounds(item);
    onCheckpoint();
    onVoiceClipsChange(voiceClips.map((clip) => (clip.id === item.id
      ? { ...clip, start: clamp(start, Math.max(0, low), high - clip.duration) }
      : clip)));
  }

  // Keyboard shortcuts, read through a ref so the listener always sees fresh props.
  const shortcutHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  shortcutHandler.current = (event: KeyboardEvent) => {
    if (!shortcutsEnabled || isCaptureActive || event.defaultPrevented) return;
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const isUndoKey = modifier && (key === "z" || key === "y");
    if (isUndoKey ? hasTextUndo(event.target) : isTypingTarget(event.target)) return;
    if (modifier && key === "z") {
      event.preventDefault();
      if (event.shiftKey) onRedo();
      else onUndo();
    } else if (modifier && key === "y") {
      event.preventDefault();
      onRedo();
    } else if ((modifier && key === "b") || (!modifier && key === "s")) {
      event.preventDefault();
      splitAtPlayhead();
    } else if (!modifier && (event.key === "Delete" || event.key === "Backspace")) {
      if (!selection) return;
      event.preventDefault();
      deleteSelection();
    } else if (!modifier && event.key === " ") {
      if (!canPlayback) return;
      event.preventDefault();
      onTogglePlayback();
    } else if (!modifier && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      if (event.altKey && selectedSegment && !isCaptureActive) {
        nudgeClip(selectedSegment, event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      const step = (event.shiftKey ? 1 : FRAME_STEP) * (event.key === "ArrowLeft" ? -1 : 1);
      onSeek(clamp(currentTime + step, 0, timelineDuration));
    } else if (!modifier && event.key === "Home") {
      event.preventDefault();
      onSeek(hasVideo && segments[0] ? segments[0].start : 0);
    } else if (!modifier && event.key === "End") {
      event.preventDefault();
      onSeek(hasVideo && segments.length ? segments[segments.length - 1].end : contentEnd);
    } else if (event.key === "Escape") {
      onSelectionChange(null);
    } else if (!modifier && (event.key === "=" || event.key === "+")) {
      changeZoom(zoom * 1.5);
    } else if (!modifier && event.key === "-") {
      changeZoom(zoom / 1.5);
    }
  };

  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcutHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // The timeline captures the wheel so its horizontal scale can be adjusted without modifier keys.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0015);
      setZoom((current) => clamp(current * factor, MIN_ZOOM, MAX_ZOOM));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const playheadLeft = percent(clamp(currentTime, 0, timelineDuration));
  const canSplit = !isCaptureActive && (hasVideo || captions.length > 0 || voiceClips.length > 0);

  /** The on/off button beside a track. Switched-off tracks keep their content but are left out of the preview and export. */
  const renderTrackSwitch = (name: string, on: boolean, onToggle: () => void, kind: "picture" | "sound", unavailable = "") => {
    const Icon = kind === "sound" ? on ? Volume2 : VolumeX : on ? Eye : EyeOff;
    return (
      <button
        type="button"
        className={`tl-track-switch${on ? "" : " off"}`}
        aria-label={name}
        aria-pressed={on}
        title={unavailable || `Turn ${name.toLowerCase()} ${on ? "off" : "on"}`}
        onClick={onToggle}
        disabled={isCaptureActive || Boolean(unavailable)}
      ><Icon size={12} aria-hidden="true" /></button>
    );
  };
  const allClipsExtracted = segments.length > 0 && segments.every((segment) => segment.audioDetached);
  const renderAudioLabel = (track: AudioTimelineTrack) => (
    <span className={`tl-label audio-${track.kind}-label`} key={track.id}>{AUDIO_TRACK_NAMES[track.kind].short}{renderTrackSwitch(AUDIO_TRACK_NAMES[track.kind].track, !track.muted, () => onAudioTrackToggle(track.id), "sound")}</span>
  );
  const renderAudioLane = (track: AudioTimelineTrack) => (
    <div className={`tl-lane tl-voice-lane tl-${track.kind}-lane${track.muted ? " track-off" : ""}`} role="group" aria-label={`${AUDIO_TRACK_NAMES[track.kind].track} track`} key={track.id}>
      {track.kind === "source" && track.clips.length === 0 && <div className="tl-empty">The extracted audio was deleted. Undo, or merge to bring back the video's sound.</div>}
      {track.clips.map((clip) => (
        <button
          type="button"
          key={clip.id}
          className={`tl-clip voiceover-clip${selection?.kind === "audio" && selection.trackId === track.id && selection.id === clip.id ? " selected" : ""}`}
          aria-pressed={selection?.kind === "audio" && selection.trackId === track.id && selection.id === clip.id}
          style={{ left: percent(clip.start), width: percent(clip.duration) }}
          onPointerDown={(event) => {
            if (isCaptureActive || event.button !== 0) return;
            onSelectionChange({ kind: "audio", id: clip.id, trackId: track.id });
            beginDrag(event, {
              type: "audio", pointerId: event.pointerId, startX: event.clientX, moved: false,
              id: clip.id, trackId: track.id, mode: edgeFromEvent(event), clip,
              bounds: [0, contentEnd], snaps: collectSnapPoints(`audio:${track.id}:${clip.id}`),
            });
          }}
          aria-label={`${AUDIO_TRACK_NAMES[track.kind].clip} clip at ${formatTimecode(clip.start)}, ${clip.duration.toFixed(1)} seconds. Drag to move, drag edges to trim.`}
          title={`${track.name} · ${formatTimecode(clip.start)} · drag to move or trim`}
        >
          <i className="tl-handle left" data-edge="start" aria-hidden="true" />
          {track.kind === "source" && <ClipWaveform blob={track.blob} offset={clip.offset} duration={clip.duration} />}
          <strong>{track.name}</strong>
          <i className="tl-handle right" data-edge="end" aria-hidden="true" />
        </button>
      ))}
    </div>
  );

  return (
    <section className="timeline-section" aria-label="Video editing timeline">
      <div className="timeline-header">
        <div className="timeline-title">
          <span>Timeline</span><span className="timeline-divider" />
          <span className="timeline-clock" aria-live="off"><span className="clock-dot" /><strong>{formatTimecode(currentTime)}</strong> / {formatTimecode(hasVideo ? durationSeconds : contentEnd)}</span>
          {hasCuts && <span className="timeline-output-length" title="Length after trims and cuts">Output {formatTimecode(keptDuration, 1)}</span>}
        </div>
        <div className="timeline-actions">
          <button className="tl-tool" type="button" onClick={onUndo} disabled={!canUndo || isCaptureActive} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 size={13} /></button>
          <button className="tl-tool" type="button" onClick={onRedo} disabled={!canRedo || isCaptureActive} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 size={13} /></button>
          <span className="timeline-divider" />
          <button className="tl-tool" type="button" onClick={splitAtPlayhead} disabled={!canSplit} aria-label="Split at playhead" title="Split at playhead (S or Ctrl+B)"><Scissors size={13} /></button>
          <button className="tl-tool" type="button" onClick={deleteSelection} disabled={!selection || isCaptureActive} aria-label="Delete selected clip" title="Delete selected (Del)"><Trash2 size={13} /></button>
          <button
            className="timeline-playback-control"
            type="button"
            onClick={onTogglePlayback}
            disabled={!canPlayback}
            aria-label={selection?.kind === "voice"
              ? isPlaying ? "Pause voiceover track" : "Play voiceover track"
              : isPlaying ? "Pause preview" : "Play preview"}
            title={!canPlayback
              ? "Upload a video or add voiceover audio to play"
              : selection?.kind === "voice"
                ? isPlaying ? "Pause voiceover track (Space)" : "Play selected voiceover track (Space)"
                : isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
          </button>
          <span className="timeline-divider" />
          <button className="tl-tool" type="button" onClick={() => setSnapEnabled((value) => !value)} aria-pressed={snapEnabled} aria-label="Snap to clips and playhead" title="Snapping (hold Alt while dragging to bypass)"><Magnet size={13} /></button>
          <button className="tl-tool" type="button" onClick={() => changeZoom(zoom / 1.5)} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out (-)"><Minus size={12} /></button>
          <input className="tl-zoom" type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.1} value={zoom} onChange={(event) => changeZoom(Number(event.target.value))} aria-label="Timeline zoom" aria-valuetext={`${Math.round(pixelsPerSecond)} pixels per second`} title="Adjust horizontal timeline scale" />
          <span className="tl-zoom-readout" aria-hidden="true">{Math.round(pixelsPerSecond)} px/s</span>
          <button className="tl-tool" type="button" onClick={() => changeZoom(zoom * 1.5)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (+, or scroll up over the timeline)"><Plus size={12} /></button>
          <button className="tl-tool" type="button" onClick={() => setShowShortcuts((value) => !value)} aria-pressed={showShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts"><Keyboard size={13} /></button>
          {hasVideo && !isCaptureActive && (canExtractAudio || extractingAudio) && (
            <button className="timeline-tool add-clip" type="button" onClick={onExtractAudio} disabled={extractingAudio} title="Moves the clip's sound to its own track and leaves the clip silent"><AudioLines size={13} /><span>{extractingAudio ? "Extracting…" : extractLabel}</span></button>
          )}
          {audioTracks.some((track) => track.kind === "source") && (
            <>
              <button className="timeline-tool add-clip" type="button" onClick={onDownloadExtractedAudio} disabled={isCaptureActive} title="Save the extracted audio, as cut on its track"><Download size={13} /><span>Download audio</span></button>
              <button className="timeline-tool add-clip" type="button" onClick={onMergeExtractedAudio} disabled={isCaptureActive || mergingAudio} title="Put the extracted audio back into the video clip"><Combine size={13} /><span>{mergingAudio ? "Merging…" : "Merge audio"}</span></button>
            </>
          )}
          <span className="tl-add-clip">
            <button className="timeline-tool add-clip" onClick={() => setShowAddClip((value) => !value)} type="button" disabled={!hasVideo || isCaptureActive || addingClip} aria-expanded={showAddClip} title="Add another video to this project"><Film size={13} /><span>{addingClip ? "Adding…" : "Add clip"}</span></button>
            {showAddClip && (
              <span className="tl-add-clip-menu" role="group" aria-label="Where to add the clip" onKeyDown={(event) => { if (event.key === "Escape") setShowAddClip(false); }}>
                {([["At the start", 0], ["At the playhead", currentTime], ["At the end", Number.MAX_SAFE_INTEGER]] as const).map(([label, time]) => (
                  <button type="button" key={label} onClick={() => {
                    addClipTimeRef.current = time;
                    setShowAddClip(false);
                    addClipInputRef.current?.click();
                  }}>{label}</button>
                ))}
              </span>
            )}
            <input ref={addClipInputRef} className="visually-hidden" type="file" accept="video/*" multiple aria-label="Choose video clips to add" tabIndex={-1} onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) onAddVideoClips(files, addClipTimeRef.current);
            }} />
          </span>
          <button className="timeline-tool add-clip" onClick={onAddCaption} type="button" title="Add a caption at the playhead"><Plus size={14} /><span>Add caption</span></button>
          <button className={`timeline-tool transition-tool${showTransitionPicker ? " active" : ""}`} type="button" onClick={() => setShowTransitionPicker((value) => !value)} disabled={!hasVideo || transitionPairs.length === 0 || isCaptureActive} aria-expanded={showTransitionPicker} aria-label="Open transitions picker" title="Choose and drag a transition onto a cut"><Film size={13} /><span>Transitions</span></button>
        </div>
      </div>

      {showTransitionPicker && (
        <section className="transition-picker" aria-label="Video transition library">
          <header><div><strong>Transition library</strong><small>Hover to play. Drag an effect onto a cut, or click to apply it to the selected cut. For the start and end of the video, use Overlays → Intro &amp; outro.</small></div><button type="button" onClick={() => setShowTransitionPicker(false)} aria-label="Close transition picker"><X size={13} /></button></header>
          <nav aria-label="Transition categories">
            {(["All", "Cinematic", "Essential", "Directional", "Geometric", "Creative"] as const).map((category) => (
              <button type="button" key={category} className={transitionCategory === category ? "active" : ""} aria-pressed={transitionCategory === category} onClick={() => setTransitionCategory(category)}>{category}</button>
            ))}
          </nav>
          <div className="transition-picker-grid">
            {VIDEO_TRANSITIONS.filter((item) => transitionCategory === "All" || item.category === transitionCategory).map((item) => (
              <button
                type="button"
                key={item.id}
                className="transition-picker-card"
                draggable={!isCaptureActive}
                title={`${item.name}: ${item.description}`}
                onDragStart={(event) => {
                  event.dataTransfer.setData("application/x-speakytrans-transition", item.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => {
                  const join = selectedJoin ?? (transitionPairs[0] ? { fromSegmentId: transitionPairs[0].from.id, toSegmentId: transitionPairs[0].to.id } : null);
                  if (join) applyTransition(join, item.id);
                }}
              >
                <LookPreview transition={item.id} />
                <span><strong>{item.name}</strong><small>{item.description}</small></span>
              </button>
            ))}
          </div>
        </section>
      )}

      {showShortcuts && (
        <div className="tl-shortcuts" role="note">
          <span><kbd>Space</kbd> Play/pause</span>
          <span><kbd>S</kbd>/<kbd>Ctrl+B</kbd> Split</span>
          <span><kbd>Del</kbd> Delete</span>
          <span><kbd>Ctrl+Z</kbd> Undo</span>
          <span><kbd>Ctrl+Shift+Z</kbd> Redo</span>
          <span><kbd>←</kbd>/<kbd>→</kbd> Frame step (Shift = 1s)</span>
          <span><kbd>+</kbd>/<kbd>-</kbd> or wheel over timeline: Zoom</span>
          <span><kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd> Move video clip</span>
          <span><kbd>Alt</kbd> while dragging: no snap</span>
        </div>
      )}

      <div className="tl-body">
        <div className="tl-labels">
          <span className="tl-label-ruler" />
          <span className="tl-label video-lane-label">
            <Film size={12} aria-hidden="true" />
            {hasVideo && renderTrackSwitch("Video picture", !pictureOff, onPictureToggle, "picture")}
            {hasVideo && renderTrackSwitch("Video clip sound", !clipsSilent && !allClipsExtracted, onClipSoundToggle, "sound", allClipsExtracted ? "This sound is on the AUD track below" : "")}
          </span>
          {audioTracks.filter((track) => track.kind === "source").map(renderAudioLabel)}
          {transitionPairs.length > 0 && <span className="tl-label transition-lane-label">FX{renderTrackSwitch("Transitions", !hiddenTracks.transitions, () => onHiddenTrackToggle("transitions"), "picture")}</span>}
          <span className="tl-label caption-lane-label">
            CC
            {captions.length > 0 && renderTrackSwitch("Captions", !hiddenTracks.captions, () => onHiddenTrackToggle("captions"), "picture")}
            {captions.length > 0 && (
              <button className="tl-delete-captions" type="button" onClick={onDeleteAllCaptions} disabled={isCaptureActive} aria-label="Delete all captions" title={isCaptureActive ? "Stop recording to delete captions" : "Delete all captions"}><Trash2 size={12} /></button>
            )}
          </span>
          {overlays.length > 0 && <span className="tl-label overlay-lane-label">OVR{renderTrackSwitch("Overlays", !hiddenTracks.overlays, () => onHiddenTrackToggle("overlays"), "picture")}</span>}
          {voiceoverTrack && <span className="tl-label voice">VO{renderTrackSwitch("Voiceover", !voiceoverTrack.muted, onVoiceToggle, "sound")}</span>}
          {audioTracks.filter((track) => track.kind !== "source").map(renderAudioLabel)}
        </div>
        <div className="tl-scroll" ref={scrollRef} title="Scroll over the timeline to zoom; use the slider or +/− controls.">
          <div
            ref={contentRef}
            className={`tl-content${isCaptureActive ? " live" : ""}`}
            style={{ width: `${contentWidth}px` }}
            onPointerDown={handleContentPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            onDragOver={(event) => {
              if (Array.from(event.dataTransfer.types).includes("Files")) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
              }
            }}
            onDrop={(event) => {
              const files = Array.from(event.dataTransfer.files);
              if (!files.length) return;
              event.preventDefault();
              event.stopPropagation();
              onAssetDrop(files, timeFromClientX(event.clientX));
            }}
          >
            <div className="tl-ruler" aria-hidden="true">
              {rulerTicks.map((time) => (
                <span key={time} className="tl-tick" style={{ left: percent(time) }}>
                  {formatTimecode(time, rulerStep < 1 ? 1 : 0)}
                </span>
              ))}
            </div>

            <div className={`tl-lane tl-video-lane${pictureOff ? " track-off" : ""}`} role="group" aria-label="Video track">
              {isCaptureActive ? (
                durationSeconds > 0 ? (
                  // Live clip that grows while recording; it becomes an editable clip when you stop.
                  <div className="tl-clip tl-video-clip tl-recording-clip" style={{ left: 0, width: percent(durationSeconds) }} aria-label={`Recording, ${formatTimecode(durationSeconds, 1)}`}>
                    {renderFilmstrip(0, durationSeconds)}
                    <span className="tl-rec-dot" aria-hidden="true" />
                    <strong>Recording</strong>
                    <small>{formatTimecode(durationSeconds, 1)}</small>
                  </div>
                ) : (
                  <div className="tl-empty">Recording… the clip appears here in a moment.</div>
                )
              ) : hasVideo ? (
                <>
                  {cutRanges.map((range) => (
                    <div key={`cut-${range.start}`} className="tl-cut" style={{ left: percent(range.start), width: percent(range.end - range.start) }} title={`${arranged ? "Empty space" : "Cut"} ${formatTimecode(range.start)}–${formatTimecode(range.end)} · skipped when playing and exporting`}>
                      {(range.end - range.start) * pixelsPerSecond > 34 && <span>{arranged ? "Empty" : "Cut"}</span>}
                    </div>
                  ))}
                  {segments.map((segment, index) => {
                    const moving = clipMove?.id === segment.id;
                    const shownStart = moving ? clipMove.start : clipMove?.layout.find((item) => item.id === segment.id)?.start ?? segment.start;
                    return (
                    <button
                      type="button"
                      key={segment.id}
                      className={`tl-clip tl-video-clip${moving ? " moving" : clipMove ? " making-room" : ""}`}
                      aria-pressed={selection?.kind === "video" && selection.id === segment.id}
                      style={{ left: percent(shownStart), width: percent(segment.end - segment.start) }}
                      onPointerDown={(event) => {
                        if (isCaptureActive || event.button !== 0) return;
                        onSelectionChange({ kind: "video", id: segment.id });
                        const edge = edgeFromEvent(event);
                        if (edge === "move") {
                          // Clicking the body moves the playhead there; dragging it moves the clip.
                          beginDrag(event, {
                            type: "segment-move", pointerId: event.pointerId, startX: event.clientX, moved: false,
                            id: segment.id, start: segment.start, end: segment.end, clickTime: timeFromClientX(event.clientX), startScroll: scrollRef.current?.scrollLeft ?? 0,
                            bounds: [0, Number.POSITIVE_INFINITY], snaps: collectSnapPoints(`video:${segment.id}`),
                          });
                          return;
                        }
                        beginDrag(event, {
                          type: "segment", pointerId: event.pointerId, startX: event.clientX, moved: false,
                          id: segment.id, edge, start: segment.start, end: segment.end,
                          bounds: segmentBounds(segment), snaps: collectSnapPoints(`video:${segment.id}`),
                        });
                      }}
                      aria-label={`Video clip ${index + 1}, ${formatTimecode(segment.start)} to ${formatTimecode(segment.end)}. Drag to move, or drag the edges to trim.`}
                      title={`Clip ${index + 1} · ${formatTimecode(segment.start)}–${formatTimecode(segment.end)} · drag to move, drag edges to trim`}
                    >
                      <i className="tl-handle left" data-edge="start" aria-hidden="true" />
                      {renderFilmstrip(sourceStart(segment), toSourceTime(segment, segment.end))}
                      <strong>Clip {index + 1}{(clipsSilent || segment.audioDetached) && <VolumeX className="tl-silent-icon" size={10} aria-label="No sound" />}</strong>
                      <small>{(segment.end - segment.start).toFixed(1)}s{clipSpeed(segment) !== 1 && <b className="tl-speed-badge">{clipSpeed(segment)}×</b>}</small>
                      <i className="tl-handle right" data-edge="end" aria-hidden="true" />
                    </button>
                    );
                  })}
                </>
              ) : <div className="tl-empty">Import or record a video to trim and cut it.</div>}
            </div>

            {/* Extracted sound sits right under the video it came from. */}
            {audioTracks.filter((track) => track.kind === "source").map(renderAudioLane)}

            {transitionPairs.length > 0 && (
              <div className={`tl-lane tl-transition-lane${hiddenTracks.transitions ? " track-off" : ""}`} role="group" aria-label="Video transitions">
                {transitionPairs.map(({ from, to }) => {
                  const join = { fromSegmentId: from.id, toSegmentId: to.id };
                  const transition = transitions.find((item) => item.fromSegmentId === from.id && item.toSegmentId === to.id);
                  const definition = transition ? VIDEO_TRANSITIONS.find((item) => item.id === transition.type) : null;
                  const center = (from.end + to.start) / 2;
                  const width = transition && transition.type !== "hard-cut" && transition.type !== "match-cut"
                    ? Math.max(26, transition.duration * pixelsPerSecond)
                    : 26;
                  return (
                    <button
                      type="button"
                      key={`${from.id}-${to.id}`}
                      className={`tl-transition-clip${transition ? " has-transition" : " empty-transition"}${selectedJoin?.fromSegmentId === from.id && selectedJoin.toSegmentId === to.id ? " selected" : ""}`}
                      style={{ left: `calc(${percent(center)} - ${width / 2}px)`, width }}
                      aria-label={transition ? `${definition?.name ?? "Transition"} between clips, ${transition.duration.toFixed(1)} seconds` : "Drop a transition between clips"}
                      title={transition ? `${definition?.name}: ${transition.duration.toFixed(1)}s · drag the edges to change duration` : "Drop a transition here, or click to select this cut"}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedJoin(join);
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "copy";
                      }}
                      onDrop={(event) => dropTransition(event, join)}
                      onPointerDown={(event) => {
                        if (!transition || (event.target as HTMLElement).closest("[data-transition-edge]") === null) {
                          event.stopPropagation();
                          setSelectedJoin(join);
                          return;
                        }
                        const side = (event.target as HTMLElement).closest<HTMLElement>("[data-transition-edge]")?.dataset.transitionEdge;
                        if (side === "left" || side === "right") resizeTransition(event, join, transition, side);
                      }}
                      onPointerMove={moveTransitionResize}
                      onPointerUp={endTransitionResize}
                      onPointerCancel={endTransitionResize}
                      onLostPointerCapture={endTransitionResize}
                    >
                      {transition && <><i className="transition-edge left" data-transition-edge="left" aria-hidden="true" /><strong>{width > 72 ? definition?.name : ""}</strong><i className="transition-edge right" data-transition-edge="right" aria-hidden="true" /></>}
                      {!transition && <span aria-hidden="true">+</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <div className={`tl-lane tl-caption-lane${hiddenTracks.captions ? " track-off" : ""}`} role="group" aria-label={`Caption track, ${captions.length} captions`}>
              {captions.length === 0 && !interimCaption && <div className="tl-empty">Captions appear here as you speak — or press “Add caption”.</div>}
              {orderedCaptions.map((item) => (
                <button
                  className="tl-clip caption-clip"
                  key={item.id}
                  type="button"
                  aria-pressed={selection?.kind === "caption" && selection.id === item.id}
                  style={{ left: percent(item.start), width: percent(item.end - item.start) }}
                  onPointerDown={(event) => {
                    if (isCaptureActive || event.button !== 0) return;
                    onSelectionChange({ kind: "caption", id: item.id });
                    beginDrag(event, {
                      type: "caption", pointerId: event.pointerId, startX: event.clientX, moved: false,
                      id: item.id, mode: edgeFromEvent(event), start: item.start, end: item.end,
                      bounds: captionBounds(item), snaps: collectSnapPoints(`caption:${item.id}`),
                    });
                  }}
                  title={`${formatTimecode(item.start)}–${formatTimecode(item.end)} · ${item.text}`}
                  aria-label={`Caption from ${formatTimecode(item.start)} to ${formatTimecode(item.end)}: ${item.text}`}
                >
                  <i className="tl-handle left" data-edge="start" aria-hidden="true" />
                  <strong>{item.text || "Empty caption"}</strong>
                  <i className="tl-handle right" data-edge="end" aria-hidden="true" />
                </button>
              ))}
              {isCaptureActive && interimCaption && (
                <div
                  className="tl-clip caption-clip tl-live-caption"
                  style={{ left: percent(interimCaption.start), width: percent(interimCaption.end - interimCaption.start) }}
                  aria-label={`Live caption: ${interimCaption.text}`}
                  aria-live="polite"
                >
                  <strong>{interimCaption.text}</strong>
                </div>
              )}
            </div>

            {overlays.length > 0 && (
              <div className={`tl-lane tl-overlay-lane${hiddenTracks.overlays ? " track-off" : ""}`} role="group" aria-label={`Visual overlays track, ${overlays.length} items`}>
                {overlays.map((overlay) => (
                  <button
                    type="button"
                    key={overlay.id}
                    className={`tl-clip overlay-clip${selection?.kind === "overlay" && selection.id === overlay.id ? " selected" : ""}`}
                    aria-pressed={selection?.kind === "overlay" && selection.id === overlay.id}
                    style={{ left: percent(overlay.start), width: percent(overlay.end - overlay.start) }}
                    onPointerDown={(event) => {
                      if (isCaptureActive || event.button !== 0) return;
                      onSelectionChange({ kind: "overlay", id: overlay.id });
                      beginDrag(event, {
                        type: "overlay", pointerId: event.pointerId, startX: event.clientX, moved: false,
                        id: overlay.id, mode: edgeFromEvent(event), start: overlay.start, end: overlay.end,
                        bounds: [0, durationSeconds], snaps: collectSnapPoints(`overlay:${overlay.id}`),
                      });
                    }}
                    aria-label={`${overlay.kind === "image" ? "Image" : overlay.kind === "video" ? "Video" : overlay.kind === "scene" ? "Scene" : "Text"} overlay, ${formatTimecode(overlay.start)} to ${formatTimecode(overlay.end)}. Drag to move or trim.`}
                    title={`${overlay.name || overlay.text || "Overlay"} · click to edit, drag to move, drag edges to trim, Delete to remove`}
                  >
                    <i className="tl-handle left" data-edge="start" aria-hidden="true" />
                    <strong>{overlay.kind === "scene" ? `${SCENES.find((item) => item.id === overlay.scene)?.name ?? "Scene"}${overlay.text ? ` · ${overlay.text}` : ""}` : overlay.kind === "image" || overlay.kind === "video" ? overlay.name || (overlay.kind === "video" ? "Video" : "Image") : overlay.text || "Text overlay"}</strong>
                    <i className="tl-handle right" data-edge="end" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}

            {voiceoverTrack && (
              <div className={`tl-lane tl-voice-lane${voiceoverTrack.muted ? " track-off" : ""}`} role="group" aria-label="Voiceover track">
                {voiceClips.length === 0 && <div className="tl-empty">All voiceover clips were removed. Undo or record a new take.</div>}
                {voiceClips.map((clip) => (
                  <button
                    type="button"
                    key={clip.id}
                    className="tl-clip voiceover-clip"
                    aria-pressed={selection?.kind === "voice" && selection.id === clip.id}
                    style={{ left: percent(clip.start), width: percent(clip.duration) }}
                    onPointerDown={(event) => {
                      if (isCaptureActive || event.button !== 0) return;
                      onSelectionChange({ kind: "voice", id: clip.id });
                      beginDrag(event, {
                        type: "voice", pointerId: event.pointerId, startX: event.clientX, moved: false,
                        id: clip.id, mode: edgeFromEvent(event), clip,
                        bounds: voiceBounds(clip), snaps: collectSnapPoints(`voice:${clip.id}`),
                      });
                    }}
                    aria-label={`Voiceover clip at ${formatTimecode(clip.start)}, ${clip.duration.toFixed(1)} seconds. Drag to move, drag edges to trim.`}
                    title={`${voiceoverTrack.name} · ${formatTimecode(clip.start)} · ${clip.duration.toFixed(1)}s`}
                  >
                    <i className="tl-handle left" data-edge="start" aria-hidden="true" />
                    <span className="voiceover-waveform" aria-hidden="true">{Array.from({ length: 24 }, (_, index) => <i key={index} />)}</span>
                    <strong>{voiceoverTrack.name}</strong>
                    <i className="tl-handle right" data-edge="end" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}

            {audioTracks.filter((track) => track.kind !== "source").map(renderAudioLane)}

            <div
              className="playhead"
              role="slider"
              tabIndex={isCaptureActive ? -1 : 0}
              aria-label="Timeline playhead"
              aria-disabled={isCaptureActive}
              aria-valuemin={0}
              aria-valuemax={Math.round(timelineDuration * 100) / 100}
              aria-valuenow={Math.round(currentTime * 100) / 100}
              aria-valuetext={formatTimecode(currentTime)}
              style={{ left: playheadLeft }}
            />
          </div>
        </div>
      </div>

      {selectedTransition && selectedJoin && (
        <div className="transition-inspector">
          <strong>{VIDEO_TRANSITIONS.find((item) => item.id === selectedTransition.type)?.name}</strong>
          {selectedTransition.type === "j-l-cut" && (
            <label>Audio timing
              <select
                value={selectedTransition.audioMode ?? "j-cut"}
                onChange={(event) => {
                  const audioMode = event.target.value as "j-cut" | "l-cut";
                  onCheckpoint();
                  onTransitionsChange(transitions.map((item) => item.id === selectedTransition.id ? { ...item, audioMode } : item));
                }}
              >
                <option value="j-cut">J-cut · incoming audio leads</option>
                <option value="l-cut">L-cut · outgoing audio trails</option>
              </select>
            </label>
          )}
          {selectedTransition.type !== "hard-cut" && selectedTransition.type !== "match-cut" && (
            <label>Duration <span>{selectedTransition.duration.toFixed(1)}s</span>
              <input
                type="range"
                min={TRANSITION_MIN_DURATION}
                max={selectedJoinMaximum}
                step={0.05}
                value={selectedTransition.duration}
                onPointerDown={onCheckpoint}
                onKeyDown={(event) => {
                  if (event.key.startsWith("Arrow")) onCheckpoint();
                }}
                onChange={(event) => {
                  const duration = clamp(Number(event.target.value), TRANSITION_MIN_DURATION, selectedJoinMaximum);
                  onTransitionsChange(transitions.map((item) => item.id === selectedTransition.id ? { ...item, duration } : item));
                }}
              />
            </label>
          )}
          <button type="button" onClick={() => {
            onCheckpoint();
            onTransitionsChange(transitions.filter((item) => item.id !== selectedTransition.id));
            setSelectedJoin(null);
          }}>Remove</button>
        </div>
      )}

      {selectedCaption && (
        <div className="timeline-caption-editor">
          <div className="timeline-caption-editor-heading">
            <label htmlFor="timeline-caption-text">Edit caption <small>{orderedCaptions.findIndex((item) => item.id === selectedCaption.id) + 1} of {orderedCaptions.length}</small></label>
            <div>
              <button type="button" onClick={() => selectNeighbourCaption(-1)} disabled={orderedCaptions[0]?.id === selectedCaption.id} aria-label="Previous caption" title="Previous caption"><ChevronLeft size={13} /></button>
              <button type="button" onClick={() => selectNeighbourCaption(1)} disabled={orderedCaptions[orderedCaptions.length - 1]?.id === selectedCaption.id} aria-label="Next caption" title="Next caption"><ChevronRight size={13} /></button>
              <button type="button" onClick={() => onSplitCaption(selectedCaption.id, currentTime)} disabled={currentTime <= selectedCaption.start + 0.05 || currentTime >= selectedCaption.end - 0.05} aria-label="Split caption at playhead" title="Split at playhead (S)"><Scissors size={13} /></button>
              <button type="button" onClick={() => { onDeleteCaption(selectedCaption.id); onSelectionChange(null); }} aria-label="Delete selected caption" title="Delete caption (Del)"><Trash2 size={13} /></button>
              <button type="button" onClick={() => onSelectionChange(null)} aria-label="Close caption editor" title="Close (Esc)"><X size={13} /></button>
            </div>
          </div>
          <textarea
            ref={captionTextRef}
            id="timeline-caption-text"
            rows={2}
            value={selectedCaption.text}
            placeholder="Type the caption text"
            onChange={(event) => onCaptionChange(selectedCaption.id, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") event.currentTarget.blur();
            }}
          />
          <div className="timeline-time-fields">
            <TimecodeField label="Start" value={selectedCaption.start} onCommit={(start) => commitCaptionTiming(selectedCaption, start, Math.max(selectedCaption.end, start + MIN_CAPTION_DURATION))} />
            <TimecodeField label="End" value={selectedCaption.end} onCommit={(end) => commitCaptionTiming(selectedCaption, selectedCaption.start, end)} />
            <TimecodeField label="Duration" value={selectedCaption.end - selectedCaption.start} onCommit={(length) => commitCaptionTiming(selectedCaption, selectedCaption.start, selectedCaption.start + Math.max(MIN_CAPTION_DURATION, length))} />
          </div>
          <div className="timeline-quick-actions">
            <button type="button" onClick={() => moveCaptionEdgeToPlayhead(selectedCaption, "start")} disabled={Math.abs(currentTime - selectedCaption.start) < PLAYHEAD_TOLERANCE} title={Math.abs(currentTime - selectedCaption.start) < PLAYHEAD_TOLERANCE ? "The caption already starts here. Move the playhead first." : "Make this caption start at the playhead"}><ArrowLeftToLine size={12} /> Start at playhead</button>
            <button type="button" onClick={() => moveCaptionEdgeToPlayhead(selectedCaption, "end")} disabled={currentTime <= selectedCaption.start + MIN_CAPTION_DURATION || Math.abs(currentTime - selectedCaption.end) < PLAYHEAD_TOLERANCE} title={currentTime <= selectedCaption.start + MIN_CAPTION_DURATION ? "Move the playhead past the start of this caption first" : "Make this caption end at the playhead"}><ArrowRightToLine size={12} /> End at playhead</button>
            <button type="button" onClick={() => commitCaptionTiming(selectedCaption, selectedCaption.start - 0.1, selectedCaption.end - 0.1)}>−0.1s</button>
            <button type="button" onClick={() => commitCaptionTiming(selectedCaption, selectedCaption.start + 0.1, selectedCaption.end + 0.1)}>+0.1s</button>
            <button type="button" onClick={() => goToCaptionStart(selectedCaption)} title="Move the playhead to the start of this caption"><SkipBack size={11} /> Go to start</button>
          </div>
        </div>
      )}

      {selectedSegment && (
        <div className="timeline-caption-editor">
          <div className="timeline-caption-editor-heading">
            <label>Video clip {segments.findIndex((item) => item.id === selectedSegment.id) + 1} <small>{(selectedSegment.end - selectedSegment.start).toFixed(2)}s kept</small></label>
            <div>
              <button type="button" onClick={splitAtPlayhead} disabled={currentTime <= selectedSegment.start + MIN_SEGMENT_DURATION || currentTime >= selectedSegment.end - MIN_SEGMENT_DURATION} aria-label="Split video at playhead" title="Split at playhead (S)"><Scissors size={13} /></button>
              <button type="button" onClick={deleteSelection} disabled={segments.length <= 1} aria-label="Delete video clip" title={segments.length <= 1 ? "Keep at least one clip" : "Delete clip (Del)"}><Trash2 size={13} /></button>
              <button type="button" onClick={() => onSelectionChange(null)} aria-label="Close clip editor"><X size={13} /></button>
            </div>
          </div>
          <div className="timeline-time-fields">
            <TimecodeField label="In" value={selectedSegment.start} onCommit={(value) => commitSegmentEdge(selectedSegment, "start", value)} />
            <TimecodeField label="Out" value={selectedSegment.end} onCommit={(value) => commitSegmentEdge(selectedSegment, "end", value)} />
          </div>
          <div className="clip-speed" role="group" aria-label="Clip speed">
            <span><Gauge size={13} /> Clip speed</span>
            {[0.25, 0.5, 0.75, 1, 1.5, 2].map((speed) => (
              <button
                type="button"
                key={speed}
                aria-pressed={clipSpeed(selectedSegment) === speed}
                title={speed < 1 ? "Slow motion" : speed === 1 ? "Normal speed" : "Fast motion"}
                onClick={() => {
                  if (clipSpeed(selectedSegment) !== speed) onClipLayoutChange(setClipSpeed(segments, selectedSegment.id, speed));
                }}
              >{speed === 1 ? "Normal" : `${speed}×`}</button>
            ))}
            <small>{clipSpeed(selectedSegment) < 1 ? "Slow motion" : clipSpeed(selectedSegment) > 1 ? "Fast motion" : "Pick a number below 1 for slow motion"}</small>
          </div>
          <div className="timeline-quick-actions">
            <button type="button" className="clip-move" onClick={() => nudgeClip(selectedSegment, -1)} disabled={selectedSegment.start <= 0} title={selectedSegment.start <= 0 ? "This clip is already at the start" : "Move this clip left (Alt+←)"}><ArrowLeft size={12} /> Move left</button>
            <button type="button" className="clip-move" onClick={() => nudgeClip(selectedSegment, 1)} title="Move this clip right (Alt+→)">Move right <ArrowRight size={12} /></button>
            <button type="button" onClick={() => commitSegmentEdge(selectedSegment, "start", currentTime)} disabled={currentTime >= selectedSegment.end - MIN_SEGMENT_DURATION}><ArrowLeftToLine size={12} /> Trim start to playhead</button>
            <button type="button" onClick={() => commitSegmentEdge(selectedSegment, "end", currentTime)} disabled={currentTime <= selectedSegment.start + MIN_SEGMENT_DURATION}><ArrowRightToLine size={12} /> Trim end to playhead</button>
            {arranged && cutRanges.length > 0 && <button type="button" onClick={() => onClipLayoutChange(closeGaps(segments))}>Remove empty spaces</button>}
            {hasCuts && !arranged && (
              <button type="button" onClick={() => {
                onCheckpoint();
                onSegmentsChange([{ id: createId(), start: 0, end: durationSeconds }]);
                onSelectionChange(null);
              }}>Reset all cuts</button>
            )}
          </div>
          <p className="timeline-editor-hint">Drag a clip to move it, or past another clip to swap them. Split with <kbd>S</kbd> to delete a part, or to slow down just that moment. Gaps are skipped in preview and export.</p>
        </div>
      )}

      {selectedVoiceClip && voiceoverTrack && (
        <div className="timeline-caption-editor">
          <div className="timeline-caption-editor-heading">
            <label>Voiceover clip <small>{selectedVoiceClip.duration.toFixed(2)}s</small></label>
            <div>
              <button type="button" onClick={splitAtPlayhead} disabled={currentTime <= selectedVoiceClip.start + MIN_VOICE_CLIP_DURATION || currentTime >= selectedVoiceClip.start + selectedVoiceClip.duration - MIN_VOICE_CLIP_DURATION} aria-label="Split voiceover at playhead" title="Split at playhead (S)"><Scissors size={13} /></button>
              <button type="button" onClick={deleteSelection} aria-label="Delete voiceover clip" title="Delete clip (Del)"><Trash2 size={13} /></button>
              <button type="button" onClick={() => onSelectionChange(null)} aria-label="Close voiceover editor"><X size={13} /></button>
            </div>
          </div>
          <div className="timeline-time-fields">
            <TimecodeField label="Starts at" value={selectedVoiceClip.start} onCommit={(value) => commitVoiceStart(selectedVoiceClip, value)} />
            <label className="timecode-field volume-field">
              <span>Voiceover volume · {Math.round(voiceoverTrack.volume * 100)}%</span>
              <input type="range" min={0} max={1} step={0.01} value={voiceoverTrack.volume} onChange={(event) => onVoiceVolumeChange(Number(event.target.value))} aria-label="Voiceover volume" />
            </label>
          </div>
          <div className="timeline-quick-actions">
            <button type="button" onClick={() => commitVoiceStart(selectedVoiceClip, currentTime)}><ArrowLeftToLine size={12} /> Move to playhead</button>
          </div>
          <p className="timeline-editor-hint">Drag the clip to move it, drag its edges to trim. Split with <kbd>S</kbd> and delete the parts you don’t need.</p>
        </div>
      )}
    </section>
  );
}
