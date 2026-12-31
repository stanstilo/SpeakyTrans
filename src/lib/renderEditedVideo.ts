import { playMedia } from "./playMedia";
import { resolveMediaDuration } from "./mediaDuration";
import { byStart, clipSpeed, clipVolume, fitToFile, fromSourceTime, layoutDuration, sourceStart, toSourceTime } from "./clipLayout";
import { DEFAULT_VIDEO_COLOR_GRADE, type AudioTimelineTrack, type Caption, type CaptionCustomization, type CaptionStyle, type VideoColorGrade, type VideoEffectId, type VideoFilter, type VideoSegment, type VideoTransform, type VideoTransition, type VisualOverlay, type VoiceoverTrack } from "../types";
import { AUDIO_TRACK_NAMES, findCaptionAt, findVoiceClipAt, outputDuration } from "./timeline";
import { getSupportedRecordingFormats, type VideoFormat } from "./videoFormats";
import { drawStyledCaption, drawStyledCaptionStack, getCaptionFont, getCaptionWordTiming } from "./captionText";
import { drawForegroundFrame, ForegroundTracker } from "./backgroundRemoval";
import { applyVideoColorGrade, getColorGradeFilter, hasAdvancedColorGrade } from "./colorGrading";
import { applyVideoPixelEffects, createVideoEffectPatterns, drawVideoEffectOverlays, getCombinedVideoFilter, hasCanvasVideoEffects, hasVideoEffect } from "./videoEffects";
import { drawScene } from "./cinematicLooks";
import { loadFonts } from "./fonts";
import { getMediaBox, getOverlaySourceTime, getSceneOptions, syncOverlayVideo } from "./visualOverlays";
import { drawVideoTransition, getTransitionDurationForJoin } from "./videoTransitions";
import { getVideoMotionAtTime, getVideoOutputSize, normalizeVideoTransform } from "./videoTransform";

type RenderEditedVideoOptions = {
  sourceUrl: string;
  /** Kept ranges of the source video, in order. Everything outside them is cut. */
  segments: VideoSegment[];
  transitions?: VideoTransition[];
  overlays?: VisualOverlay[];
  originalVolume: number;
  videoDisabled?: boolean;
  /** Keep the source's own shape (screen recordings) instead of cropping to 9:16. */
  keepSourceShape?: boolean;
  captions: Caption[];
  translationEnabled: boolean;
  /** With translation on, burns in the spoken text above the translation. */
  bilingualCaptions?: boolean;
  targetLanguage: string;
  captionStyle: CaptionStyle;
  captionCustomization: CaptionCustomization;
  videoFilter: VideoFilter;
  videoEffects?: VideoEffectId[];
  videoTransform?: VideoTransform;
  colorGrade?: VideoColorGrade;
  voiceover: VoiceoverTrack | null;
  audioTracks?: AudioTimelineTrack[];
  audioDucking?: boolean;
  masterVolume?: number;
  cleanedAudioBlob?: Blob | null;
  format: VideoFormat;
  onProgress: (progress: number) => void;
};

function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("This video could not be opened for rendering."));
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

function waitForSeek(video: HTMLMediaElement, targetTime: number): Promise<void> {
  if (Math.abs(video.currentTime - targetTime) < 0.02 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      video.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener("seeked", onSeeked);
      reject(new Error("Could not seek to the selected part of the video."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = targetTime;
  });
}

function waitForAudioMetadata(audio: HTMLAudioElement, description = "voiceover"): Promise<void> {
  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(`The ${description} audio could not be opened.`));
    };
    audio.addEventListener("loadedmetadata", onLoaded, { once: true });
    audio.addEventListener("error", onError, { once: true });
    audio.load();
  });
}

export function drawCaption(
  context: CanvasRenderingContext2D,
  captions: Caption[],
  time: number,
  translationEnabled: boolean,
  bilingualCaptions: boolean,
  targetLanguage: string,
  style: CaptionStyle,
  customization: CaptionCustomization,
  width: number,
  height: number,
  alpha = 1,
) {
  if (alpha <= 0) return;
  const active = findCaptionAt(captions, time);
  if (!active) return;
  const translation = active.translationLanguage === targetLanguage ? active.translation?.trim() ?? "" : "";
  const spoken = active.text.trim();
  const texts = (translationEnabled
    ? bilingualCaptions ? [spoken, translation] : [translation]
    : [spoken]).filter(Boolean);
  if (!texts.length) return;
  context.save();
  context.globalAlpha *= alpha;
  const landscape = width > height;
  const fontSize = Math.round(Math.min(width, height) * 0.044 * customization.fontSize / 100);
  const x = width / 2;
  const y = height * (landscape ? 0.85 : 0.78);
  const maxWidth = width * (landscape ? 0.7 : 0.82);
  const blocks = texts.map((text) => {
    const timing = getCaptionWordTiming(text, time, active.start, active.end);
    return {
      text,
      options: {
        captionId: active.id,
        activeWordIndex: timing.index,
        activeWordProgress: timing.progress,
        captionStyle: style,
      },
    };
  });
  if (blocks.length === 1) drawStyledCaption(context, blocks[0].text, x, y, maxWidth, fontSize, customization, blocks[0].options);
  else drawStyledCaptionStack(context, blocks, x, y, maxWidth, fontSize, customization);
  context.restore();
}

type LoadedImageOverlay = { overlay: VisualOverlay; image: HTMLImageElement; url: string };
/** `frame` keeps the last picture, so nothing flickers while the video jumps. */
type LoadedVideoOverlay = { overlay: VisualOverlay; element: HTMLVideoElement; gain: GainNode; frame: HTMLCanvasElement; url: string };

export function drawVisualOverlays(
  context: CanvasRenderingContext2D,
  overlays: VisualOverlay[],
  images: LoadedImageOverlay[],
  videos: LoadedVideoOverlay[],
  time: number,
  width: number,
  height: number,
  alpha = 1,
  /** During a transition, the time in the next clip. Videos showing in both clips are then left to the second pass. */
  nextTime?: number,
  previousTime?: number,
) {
  if (alpha <= 0) return;
  const scene = overlays.filter((item) => item.kind === "scene" && time >= item.start && time < item.end).pop();
  if (scene) {
    // The scene redraws the picture beneath it in tinted pieces, so work from a copy.
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    frame.getContext("2d")?.drawImage(context.canvas, 0, 0);
    const layer = document.createElement("canvas");
    layer.width = width;
    layer.height = height;
    const layerContext = layer.getContext("2d");
    if (!layerContext) throw new Error("Could not draw the intro or outro scene.");
    drawScene(layerContext, (target) => target.drawImage(frame, 0, 0), getSceneOptions(scene, time, width, height));
    context.save();
    context.globalAlpha *= alpha;
    context.drawImage(layer, 0, 0);
    context.restore();
  }
  for (const overlay of overlays) {
    if (overlay.kind === "scene" || time < overlay.start || time >= overlay.end) continue;
    context.save();
    context.globalAlpha *= alpha;
    const style = overlay.style ?? "standard";
    const positionX = overlay.positionX ?? (overlay.kind === "text" ? style === "lower-third" ? 22 : 50 : 50);
    const positionY = overlay.positionY ?? (overlay.kind === "text" ? style === "lower-third" ? 78 : style === "title" ? 32 : 20 : 50);
    const centerX = width * positionX / 100;
    const centerY = height * positionY / 100;
    if (overlay.kind === "image") {
      const loaded = images.find((item) => item.overlay.id === overlay.id);
      if (loaded?.image.naturalWidth && loaded.image.naturalHeight) {
        const box = getMediaBox(overlay, loaded.image.naturalWidth / loaded.image.naturalHeight, width, height);
        context.drawImage(loaded.image, centerX - box.width / 2, centerY - box.height / 2, box.width, box.height);
      }
    } else if (overlay.kind === "video") {
      const loaded = videos.find((item) => item.overlay.id === overlay.id);
      const isShownAt = (moment?: number) => moment !== undefined && moment >= overlay.start && moment < overlay.end;
      if (loaded?.element.videoWidth && !isShownAt(nextTime)) {
        const { element, frame } = loaded;
        const box = getMediaBox(overlay, element.videoWidth / element.videoHeight, width, height);
        if (element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !element.seeking) {
          const frameWidth = Math.max(1, Math.round(box.width));
          const frameHeight = Math.max(1, Math.round(box.height));
          if (frame.width !== frameWidth) frame.width = frameWidth;
          if (frame.height !== frameHeight) frame.height = frameHeight;
          frame.getContext("2d")?.drawImage(element, 0, 0, frameWidth, frameHeight);
        }
        if (isShownAt(previousTime)) context.globalAlpha /= alpha;
        if (box.radius) {
          context.beginPath();
          context.roundRect(centerX - box.width / 2, centerY - box.height / 2, box.width, box.height, box.radius);
          context.clip();
        }
        context.drawImage(frame, centerX - box.width / 2, centerY - box.height / 2, box.width, box.height);
      }
    } else if (overlay.text?.trim()) {
      const progress = Math.max(0, Math.min(1, (time - overlay.start) / Math.max(0.01, overlay.end - overlay.start)));
      const animation = overlay.animation ?? "none";
      if (animation === "fade") context.globalAlpha *= Math.min(1, progress / 0.25);
      if (animation === "slide-up") context.translate(0, (1 - Math.min(1, progress / 0.3)) * height * 0.035);
      if (animation === "pop") {
        const scale = 0.78 + 0.22 * Math.min(1, progress / 0.25);
        context.translate(centerX, centerY);
        context.scale(scale, scale);
        context.translate(-centerX, -centerY);
      }
      const fullText = overlay.text.trim();
      const text = animation === "typewriter"
        ? Array.from(fullText).slice(0, Math.ceil(Array.from(fullText).length * progress)).join("")
        : fullText;
      if (!text) {
        context.restore();
        continue;
      }
      const font = getCaptionFont(overlay.font ?? "manrope");
      const fontSize = height * (overlay.fontSize ?? 7) / 100 * (style === "title" ? 1.35 : 1);
      context.font = `${style === "title" ? font.titleWeight ?? font.weight : font.weight} ${fontSize}px ${font.family}`;
      const alignment = overlay.alignment ?? (style === "lower-third" ? "left" : "center");
      context.textAlign = alignment;
      context.textBaseline = "middle";
      const maxWidth = width * 0.84;
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (line && context.measureText(next).width > maxWidth) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      if (line) lines.push(line);
      const lineHeight = fontSize * 1.16;
      const paddingX = fontSize * 0.38;
      const paddingY = fontSize * 0.24;
      const textWidth = Math.min(maxWidth, Math.max(...lines.map((item) => context.measureText(item).width)));
      const boxWidth = textWidth + paddingX * 2;
      const boxHeight = lines.length * lineHeight + paddingY * 2;
      let boxLeft = centerX - boxWidth / 2;
      if (alignment === "left") boxLeft = centerX - paddingX;
      if (alignment === "right") boxLeft = centerX - boxWidth + paddingX;
      const boxTop = centerY - boxHeight / 2;
      if (style === "standard") {
        context.fillStyle = "rgba(12, 11, 16, .76)";
        context.fillRect(boxLeft, boxTop, boxWidth, boxHeight);
      } else if (style === "lower-third") {
        context.fillStyle = "rgba(12, 11, 16, .82)";
        context.fillRect(boxLeft, boxTop, Math.max(boxWidth, width * 0.3), boxHeight);
        context.fillStyle = overlay.color ?? "#ffffff";
        context.fillRect(boxLeft, boxTop, Math.max(3, fontSize * 0.14), boxHeight);
      }
      context.fillStyle = overlay.color ?? "#ffffff";
      context.shadowColor = "rgba(0,0,0,.7)";
      context.shadowBlur = fontSize * 0.12;
      const textX = alignment === "left" ? centerX : alignment === "right" ? centerX : centerX;
      lines.forEach((item, index) => {
        context.fillText(item, textX, centerY - (lines.length - 1) * lineHeight / 2 + index * lineHeight, maxWidth);
      });
    }
    context.restore();
  }
}

async function loadBackgroundImage(file: File): Promise<{ image: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The background-replacement image could not be opened."));
      image.src = url;
    });
    return { image, url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function renderEditedVideo(options: RenderEditedVideoOptions): Promise<Blob> {
  const { sourceUrl, captions, translationEnabled, bilingualCaptions = false, targetLanguage, captionStyle, captionCustomization, videoFilter, voiceover, format, onProgress } = options;
  const formats = getSupportedRecordingFormats();
  const recordingFormat = formats.find((item) => item.id === format);
  if (!recordingFormat) throw new Error(`This browser cannot export ${format.toUpperCase()} video.`);
  if (typeof MediaRecorder === "undefined") throw new Error("Video rendering is not supported in this browser.");

  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.playsInline = true;
  video.src = sourceUrl;
  await waitForVideoMetadata(video);

  const duration = await resolveMediaDuration(video);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("This video has no playable duration.");
  const segments = byStart(fitToFile(options.segments, duration));
  const timelineDuration = layoutDuration(segments, duration);
  if (segments.length === 0) throw new Error("Keep at least one part of the video before exporting.");
  const transitions = options.transitions ?? [];
  const joinDurations = segments.slice(0, -1).map((segment, index) =>
    getTransitionDurationForJoin(transitions, segment, segments[index + 1]));
  const videoTransform = normalizeVideoTransform(options.videoTransform);
  const colorGrade = { ...DEFAULT_VIDEO_COLOR_GRADE, ...options.colorGrade };
  let loadedBackground: { image: HTMLImageElement; url: string } | null = null;
  const speed = Math.max(0.25, Math.min(2, videoTransform.speed));
  const totalDuration = Math.max(0.05, (outputDuration(segments) - joinDurations.reduce((total, item) => total + item, 0)) / speed);

  const incomingVideo = document.createElement("video");
  incomingVideo.crossOrigin = "anonymous";
  incomingVideo.preload = "auto";
  incomingVideo.playsInline = true;
  incomingVideo.src = sourceUrl;
  await waitForVideoMetadata(incomingVideo);
  video.playbackRate = speed;
  incomingVideo.playbackRate = speed;

  const outgoingTailVideo = document.createElement("video");
  outgoingTailVideo.crossOrigin = "anonymous";
  outgoingTailVideo.preload = "auto";
  outgoingTailVideo.playsInline = true;
  outgoingTailVideo.src = sourceUrl;
  await waitForVideoMetadata(outgoingTailVideo);
  outgoingTailVideo.playbackRate = speed;

  const canvas = document.createElement("canvas");
  const keepSourceShape = Boolean(options.keepSourceShape);
  const size = getVideoOutputSize(videoTransform?.aspectRatio ?? "auto", video.videoWidth, video.videoHeight, keepSourceShape);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the video rendering canvas.");
  const readsPixels = hasAdvancedColorGrade(colorGrade) || hasCanvasVideoEffects(options.videoEffects ?? []);
  const incomingFrame = document.createElement("canvas");
  incomingFrame.width = canvas.width;
  incomingFrame.height = canvas.height;
  const outgoingFrame = document.createElement("canvas");
  outgoingFrame.width = canvas.width;
  outgoingFrame.height = canvas.height;
  const stabilizationStates = new WeakMap<HTMLVideoElement | HTMLCanvasElement, {
    thumbnail: HTMLCanvasElement;
    previous: Uint8ClampedArray | null;
    motionX: number;
    motionY: number;
    smoothX: number;
    smoothY: number;
    lastTime: number;
  }>();
  const videoEffects = options.videoEffects ?? [];
  const backgroundRemovalEnabled = hasVideoEffect(videoEffects, "remove-background") || Boolean(colorGrade.backgroundImage);
  const effectPatterns = videoEffects.includes("film-grain") || videoEffects.includes("halftone")
    ? createVideoEffectPatterns(context)
    : { grain: null, halftone: null };
  const outputStream = canvas.captureStream(30);
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) {
    outputStream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser does not support audio mixing for edited video exports.");
  }
  const audioContext = new AudioContextConstructor();
  const audioDestination = audioContext.createMediaStreamDestination();
  const masterGain = audioContext.createGain();
  masterGain.gain.value = Math.max(0, Math.min(1, options.masterVolume ?? 1));
  const masterCompressor = audioContext.createDynamicsCompressor();
  masterCompressor.threshold.value = -3;
  masterCompressor.knee.value = 8;
  masterCompressor.ratio.value = 3;
  masterCompressor.attack.value = 0.003;
  masterCompressor.release.value = 0.25;
  // Holds the sound back while cutouts are made, so it matches the picture. Set before the first segment plays.
  const pictureDelayNode = audioContext.createDelay(1);
  pictureDelayNode.delayTime.value = 0;
  masterGain.connect(masterCompressor).connect(pictureDelayNode).connect(audioDestination);
  const sourceAudio = audioContext.createMediaElementSource(video);
  const sourceGain = audioContext.createGain();
  sourceGain.gain.value = options.cleanedAudioBlob ? 0 : Math.max(0, Math.min(1, options.originalVolume));
  sourceAudio.connect(sourceGain).connect(masterGain);
  const incomingAudio = audioContext.createMediaElementSource(incomingVideo);
  const incomingGain = audioContext.createGain();
  incomingGain.gain.value = 0;
  incomingAudio.connect(incomingGain).connect(masterGain);
  incomingVideo.muted = false;
  const outgoingTailAudio = audioContext.createMediaElementSource(outgoingTailVideo);
  const outgoingTailGain = audioContext.createGain();
  outgoingTailGain.gain.value = 0;
  outgoingTailAudio.connect(outgoingTailGain).connect(masterGain);
  outgoingTailVideo.muted = false;
  const originalSourceVolume = sourceGain.gain.value;
  const drawTransformedSource = (
    source: HTMLVideoElement | HTMLCanvasElement,
    sourceTime: number,
    target: HTMLCanvasElement,
    offsetX = 0,
    offsetY = 0,
  ) => {
    const targetContext = target.getContext("2d", { willReadFrequently: readsPixels });
    if (!targetContext) throw new Error("This browser could not create a video transform canvas.");
    targetContext.clearRect(0, 0, target.width, target.height);
    // Handheld Shake moves the whole picture, so enlarge it slightly to keep its edges out of view.
    const shakeZoom = hasVideoEffect(videoEffects, "camera-shake") ? 1.015 : 1;
    if (loadedBackground && backgroundRemovalEnabled && source instanceof HTMLCanvasElement) {
      const cover = Math.max(target.width / loadedBackground.image.naturalWidth, target.height / loadedBackground.image.naturalHeight) * shakeZoom;
      const backgroundWidth = loadedBackground.image.naturalWidth * cover;
      const backgroundHeight = loadedBackground.image.naturalHeight * cover;
      const backgroundFilter = getCombinedVideoFilter(videoFilter, videoEffects);
      targetContext.filter = [
        backgroundFilter === "none" ? "" : backgroundFilter,
        getColorGradeFilter(colorGrade),
      ].filter(Boolean).join(" ") || "none";
      targetContext.drawImage(loadedBackground.image, (target.width - backgroundWidth) / 2 + offsetX, (target.height - backgroundHeight) / 2 + offsetY, backgroundWidth, backgroundHeight);
      targetContext.filter = "none";
    }
    const sourceWidth = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const sourceHeight = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!sourceWidth || !sourceHeight) return target;
    const scale = source instanceof HTMLCanvasElement
      ? 1
      : keepSourceShape
        ? Math.min(target.width / sourceWidth, target.height / sourceHeight)
        : Math.max(target.width / sourceWidth, target.height / sourceHeight);
    const motion = getVideoMotionAtTime(videoTransform, sourceTime, timelineDuration);
    const zoom = videoTransform.cropZoom * motion.zoom * shakeZoom
      * (videoTransform.stabilization ? 1.08 : 1)
      * (hasVideoEffect(videoEffects, "zoom") ? 1.14 : 1);
    const drawWidth = sourceWidth * scale * zoom;
    const drawHeight = sourceHeight * scale * zoom;
    let stabilizeX = 0;
    let stabilizeY = 0;
    // Cutouts are already steadied by their tracker, which can still see the room.
    if (videoTransform.stabilization && source instanceof HTMLVideoElement) {
      let state = stabilizationStates.get(source);
      if (!state) {
        const thumbnail = document.createElement("canvas");
        thumbnail.width = 48;
        thumbnail.height = 48;
        state = { thumbnail, previous: null, motionX: 0, motionY: 0, smoothX: 0, smoothY: 0, lastTime: -1 };
        stabilizationStates.set(source, state);
      }
      const sample = state.thumbnail.getContext("2d", { willReadFrequently: true });
      if (sample) {
        sample.drawImage(source, 0, 0, state.thumbnail.width, state.thumbnail.height);
        const pixels = sample.getImageData(0, 0, state.thumbnail.width, state.thumbnail.height).data;
        const reset = state.lastTime < 0 || sourceTime < state.lastTime || sourceTime - state.lastTime > 0.35;
        if (state.previous && !reset) {
          let bestX = 0;
          let bestY = 0;
          let bestError = Number.POSITIVE_INFINITY;
          for (let shiftY = -3; shiftY <= 3; shiftY += 1) {
            for (let shiftX = -3; shiftX <= 3; shiftX += 1) {
              let error = 0;
              let samples = 0;
              for (let y = 5; y < 43; y += 3) {
                const previousY = y + shiftY;
                if (previousY < 2 || previousY >= 46) continue;
                for (let x = 5; x < 43; x += 3) {
                  const previousX = x + shiftX;
                  if (previousX < 2 || previousX >= 46) continue;
                  const currentIndex = (y * 48 + x) * 4;
                  const previousIndex = (previousY * 48 + previousX) * 4;
                  const currentLuma = pixels[currentIndex] * 0.299 + pixels[currentIndex + 1] * 0.587 + pixels[currentIndex + 2] * 0.114;
                  const previousLuma = state.previous[previousIndex] * 0.299 + state.previous[previousIndex + 1] * 0.587 + state.previous[previousIndex + 2] * 0.114;
                  error += Math.abs(currentLuma - previousLuma);
                  samples += 1;
                }
              }
              const averageError = samples ? error / samples : Number.POSITIVE_INFINITY;
              if (averageError < bestError) {
                bestError = averageError;
                bestX = shiftX;
                bestY = shiftY;
              }
            }
          }
          state.motionX += bestX * target.width / 48;
          state.motionY += bestY * target.height / 48;
          state.smoothX += (state.motionX - state.smoothX) * 0.08;
          state.smoothY += (state.motionY - state.smoothY) * 0.08;
          stabilizeX = Math.max(-target.width * 0.06, Math.min(target.width * 0.06, state.smoothX - state.motionX));
          stabilizeY = Math.max(-target.height * 0.06, Math.min(target.height * 0.06, state.smoothY - state.motionY));
        } else if (reset) {
          state.motionX = 0;
          state.motionY = 0;
          state.smoothX = 0;
          state.smoothY = 0;
        }
        state.previous = new Uint8ClampedArray(pixels);
        state.lastTime = sourceTime;
      }
    }
    const panX = (videoTransform.cropX * -0.12 + motion.panX / 100) * target.width + offsetX + stabilizeX;
    const panY = (videoTransform.cropY * -0.12 + motion.panY / 100) * target.height + offsetY + stabilizeY;
    const radiansX = motion.rotateX * Math.PI / 180;
    const radiansY = motion.rotateY * Math.PI / 180;
    targetContext.save();
    targetContext.translate(target.width / 2 + panX, target.height / 2 + panY);
    targetContext.rotate(motion.rotateZ * Math.PI / 180);
    targetContext.transform(
      Math.cos(radiansY) * (hasVideoEffect(videoEffects, "mirror") ? -1 : 1),
      Math.sin(radiansX) * 0.25,
      -Math.sin(radiansY) * 0.25,
      Math.cos(radiansX) * (hasVideoEffect(videoEffects, "flip-vertical") ? -1 : 1),
      0,
      0,
    );
    const effectFilter = source instanceof HTMLVideoElement ? getCombinedVideoFilter(videoFilter, videoEffects) : "";
    targetContext.filter = [
      effectFilter === "none" ? "" : effectFilter,
      getColorGradeFilter(colorGrade),
    ].filter(Boolean).join(" ") || "none";
    targetContext.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    targetContext.restore();
    applyVideoColorGrade(targetContext, target, colorGrade);
    applyVideoPixelEffects(targetContext, target, videoEffects, sourceTime);
    return target;
  };

  let cleanedAudio: HTMLAudioElement | null = null;
  let cleanedAudioGain: GainNode | null = null;
  let cleanedIncomingAudio: HTMLAudioElement | null = null;
  let cleanedIncomingGain: GainNode | null = null;
  let cleanedTailAudio: HTMLAudioElement | null = null;
  let cleanedTailGain: GainNode | null = null;
  let cleanedAudioUrl: string | null = null;
  const additionalAudio: { track: AudioTimelineTrack; element: HTMLAudioElement; gain: GainNode }[] = [];
  const cleanupAudioSetup = async () => {
    video.pause();
    incomingVideo.pause();
    outgoingTailVideo.pause();
    additionalAudio.forEach(({ element }) => {
      element.pause();
      element.removeAttribute("src");
      element.load();
    });
    video.removeAttribute("src");
    video.load();
    incomingVideo.removeAttribute("src");
    incomingVideo.load();
    outgoingTailVideo.removeAttribute("src");
    outgoingTailVideo.load();
    cleanedAudio?.pause();
    cleanedAudio?.removeAttribute("src");
    cleanedAudio?.load();
    cleanedIncomingAudio?.pause();
    cleanedIncomingAudio?.removeAttribute("src");
    cleanedIncomingAudio?.load();
    cleanedTailAudio?.pause();
    cleanedTailAudio?.removeAttribute("src");
    cleanedTailAudio?.load();
    if (cleanedAudioUrl) URL.revokeObjectURL(cleanedAudioUrl);
    outputStream.getTracks().forEach((track) => track.stop());
    await audioContext.close();
  };
  if (options.cleanedAudioBlob) {
    cleanedAudio = document.createElement("audio");
    cleanedAudioUrl = URL.createObjectURL(options.cleanedAudioBlob);
    cleanedAudio.src = cleanedAudioUrl;
    cleanedAudio.preload = "auto";
    try {
      await waitForAudioMetadata(cleanedAudio, "cleaned");
      cleanedAudio.playbackRate = speed;
      const cleanedAudioSource = audioContext.createMediaElementSource(cleanedAudio);
      cleanedAudioGain = audioContext.createGain();
      cleanedAudioGain.gain.value = 0;
      cleanedAudioSource.connect(cleanedAudioGain).connect(masterGain);
      cleanedIncomingAudio = document.createElement("audio");
      cleanedIncomingAudio.src = cleanedAudioUrl;
      cleanedIncomingAudio.preload = "auto";
      await waitForAudioMetadata(cleanedIncomingAudio, "cleaned transition");
      cleanedIncomingAudio.playbackRate = speed;
      const incomingSource = audioContext.createMediaElementSource(cleanedIncomingAudio);
      cleanedIncomingGain = audioContext.createGain();
      cleanedIncomingGain.gain.value = 0;
      incomingSource.connect(cleanedIncomingGain).connect(masterGain);
      cleanedTailAudio = document.createElement("audio");
      cleanedTailAudio.src = cleanedAudioUrl;
      cleanedTailAudio.preload = "auto";
      await waitForAudioMetadata(cleanedTailAudio, "cleaned transition tail");
      cleanedTailAudio.playbackRate = speed;
      const tailSource = audioContext.createMediaElementSource(cleanedTailAudio);
      cleanedTailGain = audioContext.createGain();
      cleanedTailGain.gain.value = 0;
      tailSource.connect(cleanedTailGain).connect(masterGain);
    } catch (error) {
      await cleanupAudioSetup();
      throw error;
    }
  }

  let voiceAudio: HTMLAudioElement | null = null;
  let voiceGain: GainNode | null = null;
  const voiceClips = voiceover?.clips ?? [];
  if (voiceover && voiceClips.length > 0) {
    voiceAudio = document.createElement("audio");
    voiceAudio.src = voiceover.previewUrl;
    voiceAudio.preload = "auto";
    try {
      await waitForAudioMetadata(voiceAudio);
      voiceAudio.playbackRate = speed;
      const voiceSource = audioContext.createMediaElementSource(voiceAudio);
      voiceGain = audioContext.createGain();
      voiceGain.gain.value = 0;
      voiceSource.connect(voiceGain).connect(masterGain);
    } catch (error) {
      voiceAudio.pause();
      voiceAudio.removeAttribute("src");
      voiceAudio.load();
      await cleanupAudioSetup();
      throw error;
    }
  }

  try {
    for (const track of options.audioTracks ?? []) {
      if (!track.clips.length) continue;
      const element = document.createElement("audio");
      element.src = track.previewUrl;
      element.preload = "auto";
      element.playbackRate = speed;
      await waitForAudioMetadata(element, AUDIO_TRACK_NAMES[track.kind].track.toLowerCase());
      const source = audioContext.createMediaElementSource(element);
      const gain = audioContext.createGain();
      gain.gain.value = track.muted ? 0 : track.volume;
      source.connect(gain).connect(masterGain);
      additionalAudio.push({ track, element, gain });
    }
  } catch (error) {
    await cleanupAudioSetup();
    throw error;
  }

  // Overlay videos follow the finished picture, so their sound skips the delay that cutouts need.
  const overlayVideoGain = audioContext.createGain();
  overlayVideoGain.gain.value = masterGain.gain.value;
  overlayVideoGain.connect(audioDestination);
  const overlayVideos: LoadedVideoOverlay[] = [];
  const releaseOverlayVideos = () => overlayVideos.splice(0).forEach(({ element, url }) => {
    element.pause();
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
  });
  try {
    for (const overlay of options.overlays ?? []) {
      if (overlay.kind !== "video" || !overlay.asset) continue;
      const element = document.createElement("video");
      const url = URL.createObjectURL(overlay.asset);
      const gain = audioContext.createGain();
      overlayVideos.push({ overlay, element, gain, url, frame: document.createElement("canvas") });
      element.playsInline = true;
      element.preload = "auto";
      await new Promise<void>((resolve, reject) => {
        element.onloadeddata = () => resolve();
        element.onerror = () => reject(new Error(`Could not load overlay video "${overlay.name ?? "video"}".`));
        element.src = url;
      });
      await waitForSeek(element, getOverlaySourceTime(overlay, overlay.start));
      gain.gain.value = overlay.muted ? 0 : Math.max(0, Math.min(1, overlay.volume ?? 1));
      audioContext.createMediaElementSource(element).connect(gain).connect(overlayVideoGain);
    }
  } catch (error) {
    releaseOverlayVideos();
    await cleanupAudioSetup();
    throw error;
  }
  let overlayVideosPlaying = false;
  /** Lines the overlay videos up before a clip starts recording. */
  const prepareOverlayVideos = async (time: number) => {
    overlayVideosPlaying = false;
    for (const { overlay, element } of overlayVideos) {
      element.pause();
      const wanted = getOverlaySourceTime(overlay, time < overlay.end ? time : overlay.start);
      if (Math.abs(element.currentTime - wanted) > 0.005 || element.seeking) await waitForSeek(element, wanted);
    }
  };

  await loadFonts([
    ...(options.overlays ?? []).filter((item) => item.text?.trim())
      .map((item) => ({ font: item.font ?? (item.kind === "scene" ? "impact" as const : "manrope" as const), text: item.text })),
    { font: captionCustomization.font, text: captions.map((item) => `${item.text} ${item.translation ?? ""}`).join(" ").slice(0, 4000) },
  ]);

  const overlayImages: LoadedImageOverlay[] = [];
  try {
    for (const overlay of options.overlays ?? []) {
      if (overlay.kind !== "image" || !overlay.asset) continue;
      const url = URL.createObjectURL(overlay.asset);
      const image = new Image();
      try {
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error(`Could not load overlay image "${overlay.name ?? "image"}".`));
          image.src = url;
        });
      } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
      }
      overlayImages.push({ overlay, image, url });
    }
  } catch (error) {
    overlayImages.forEach((item) => URL.revokeObjectURL(item.url));
    releaseOverlayVideos();
    await cleanupAudioSetup();
    throw error;
  }

  audioDestination.stream.getAudioTracks().forEach((track) => outputStream.addTrack(track));
  const recorder = new MediaRecorder(outputStream, { mimeType: recordingFormat.mimeType });
  const chunks: BlobPart[] = [];
  let animationId = 0;
  let cancelled = false;
  let segmentationError: Error | null = null;
  /** How many seconds the exported picture and sound run behind the source videos, to leave time for cutouts. */
  let pictureDelay = 0;
  const foregroundCanvases = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();
  const foregroundTrackers = new Map<HTMLVideoElement, ForegroundTracker>();
  const getForegroundTracker = (source: HTMLVideoElement) => {
    let tracker = foregroundTrackers.get(source);
    if (!tracker) {
      tracker = new ForegroundTracker(source);
      tracker.subscribe((error) => { if (error && !cancelled) segmentationError = error; });
      foregroundTrackers.set(source, tracker);
    }
    return tracker;
  };
  const getForegroundCanvas = (source: HTMLVideoElement) => {
    const tracker = getForegroundTracker(source);
    tracker.present(pictureDelay);
    let foreground = foregroundCanvases.get(source);
    if (!foreground) {
      foreground = document.createElement("canvas");
      foregroundCanvases.set(source, foreground);
    }
    drawForegroundFrame(foreground, tracker.cutout, {
      width: canvas.width,
      height: canvas.height,
      contain: keepSourceShape,
      filter: getCombinedVideoFilter(videoFilter, videoEffects),
      correction: tracker.correction,
    });
    return foreground;
  };
  const cleanup = () => {
    cancelled = true;
    foregroundTrackers.forEach((tracker) => tracker.reset());
    cancelAnimationFrame(animationId);
    video.pause();
    incomingVideo.pause();
    outgoingTailVideo.pause();
    cleanedAudio?.pause();
    cleanedIncomingAudio?.pause();
    cleanedTailAudio?.pause();
    voiceAudio?.pause();
    additionalAudio.forEach(({ element }) => {
      element.pause();
      element.removeAttribute("src");
      element.load();
    });
    outputStream.getTracks().forEach((track) => track.stop());
    void audioContext.close();
    video.removeAttribute("src");
    video.load();
    incomingVideo.removeAttribute("src");
    incomingVideo.load();
    outgoingTailVideo.removeAttribute("src");
    outgoingTailVideo.load();
    cleanedAudio?.removeAttribute("src");
    cleanedAudio?.load();
    cleanedIncomingAudio?.removeAttribute("src");
    cleanedIncomingAudio?.load();
    cleanedTailAudio?.removeAttribute("src");
    cleanedTailAudio?.load();
    if (cleanedAudioUrl) URL.revokeObjectURL(cleanedAudioUrl);
    if (loadedBackground) URL.revokeObjectURL(loadedBackground.url);
    overlayImages.forEach((item) => URL.revokeObjectURL(item.url));
    releaseOverlayVideos();
  };

  if (colorGrade.backgroundImage) {
    try {
      loadedBackground = await loadBackgroundImage(colorGrade.backgroundImage);
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  let lastStopMotionTime = -1;
  const drawFrame = (
    videoTime: number,
    transition?: { type: VideoTransition["type"]; progress: number },
    /** The timeline time in the next clip during a transition. */
    nextTime = incomingVideo.currentTime,
  ) => {
    overlayVideos.forEach(({ overlay, element }) => {
      // An overlay that only starts with the next clip follows that clip's time.
      const useNext = transition && !(videoTime >= overlay.start && videoTime < overlay.end);
      syncOverlayVideo(element, overlay, useNext ? nextTime : videoTime, overlayVideosPlaying, speed);
    });
    if (hasVideoEffect(videoEffects, "stop-motion") && videoTime >= lastStopMotionTime
      && videoTime - lastStopMotionTime < 0.125) return;
    lastStopMotionTime = videoTime;
    context.fillStyle = "#19191c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!options.videoDisabled && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
      if (transition) {
        context.save();
        const shakeX = hasVideoEffect(videoEffects, "camera-shake") ? Math.sin(videoTime * 34) * canvas.width * 0.006 : 0;
        const shakeY = hasVideoEffect(videoEffects, "camera-shake") ? Math.cos(videoTime * 29) * canvas.height * 0.004 : 0;
        const outgoingSource = backgroundRemovalEnabled ? getForegroundCanvas(video) : video;
        const incomingSource = backgroundRemovalEnabled ? getForegroundCanvas(incomingVideo) : incomingVideo;
        drawVideoTransition(
          context,
          drawTransformedSource(outgoingSource, videoTime, outgoingFrame, shakeX, shakeY),
          drawTransformedSource(incomingSource, nextTime, incomingFrame, shakeX, shakeY),
          transition.type,
          transition.progress,
          canvas.width,
          canvas.height,
        );
        context.restore();
      } else {
        const shakeX = hasVideoEffect(videoEffects, "camera-shake") ? Math.sin(videoTime * 34) * canvas.width * 0.006 : 0;
        const shakeY = hasVideoEffect(videoEffects, "camera-shake") ? Math.cos(videoTime * 29) * canvas.height * 0.004 : 0;
        const source = backgroundRemovalEnabled
          ? getForegroundCanvas(video)
          : video;
        context.drawImage(drawTransformedSource(source, videoTime, outgoingFrame, shakeX, shakeY), 0, 0, canvas.width, canvas.height);
      }
      drawVideoEffectOverlays(context, videoEffects, canvas.width, canvas.height, videoTime, effectPatterns);
    }
    if (transition) {
      drawVisualOverlays(context, options.overlays ?? [], overlayImages, overlayVideos, videoTime, canvas.width, canvas.height, 1 - transition.progress, nextTime);
      drawVisualOverlays(context, options.overlays ?? [], overlayImages, overlayVideos, nextTime, canvas.width, canvas.height, transition.progress, undefined, videoTime);
      drawCaption(context, captions, videoTime, translationEnabled, bilingualCaptions, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height, 1 - transition.progress);
      drawCaption(context, captions, nextTime, translationEnabled, bilingualCaptions, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height, transition.progress);
    } else {
      drawVisualOverlays(context, options.overlays ?? [], overlayImages, overlayVideos, videoTime, canvas.width, canvas.height);
      drawCaption(context, captions, videoTime, translationEnabled, bilingualCaptions, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height);
    }
  };

  /** Keeps the voiceover element playing whichever clip sits under `videoTime`, and silent elsewhere. */
  const syncVoice = (videoTime: number, playing: boolean) => {
    if (!voiceAudio || !voiceGain || !voiceover) return;
    const clip = findVoiceClipAt(voiceClips, videoTime);
    if (!clip) {
      voiceGain.gain.value = 0;
      if (!voiceAudio.paused) voiceAudio.pause();
      return;
    }
    const desired = clip.offset + (videoTime - clip.start);
    if (Math.abs(voiceAudio.currentTime - desired) > 0.2) voiceAudio.currentTime = desired;
    voiceGain.gain.value = voiceover.muted ? 0 : voiceover.volume;
    if (playing && voiceAudio.paused) void playMedia(voiceAudio).catch(() => undefined);
  };

  const syncAdditionalAudio = (videoTime: number, playing: boolean) => {
    const dialogueActive = Boolean(
      (voiceover?.clips ?? []).some((clip) => videoTime >= clip.start && videoTime < clip.start + clip.duration)
      || findCaptionAt(captions, videoTime),
    );
    additionalAudio.forEach(({ track, element, gain }) => {
      const clip = findVoiceClipAt(track.clips, videoTime);
      if (!clip) {
        gain.gain.setTargetAtTime(0, audioContext.currentTime, 0.025);
        if (!element.paused) element.pause();
        return;
      }
      const desired = clip.offset + (videoTime - clip.start);
      if (Math.abs(element.currentTime - desired) > 0.2) element.currentTime = desired;
      const duck = options.audioDucking && track.kind === "music" && dialogueActive ? 0.25 : 1;
      gain.gain.setTargetAtTime(track.muted ? 0 : track.volume * duck, audioContext.currentTime, 0.035);
      if (playing && element.paused) {
        void playMedia(element).catch((error: unknown) => {
          playbackError = error instanceof Error ? error : new Error(`Could not play ${AUDIO_TRACK_NAMES[track.kind].track.toLowerCase()} during export.`);
        });
      } else if (!playing && !element.paused) element.pause();
    });
  };

  let playbackError: Error | null = null;
  let cleanedAudioPlayStarting = false;
  const syncCleanedAudio = (videoTime: number, playing: boolean, mix = 1) => {
    if (!cleanedAudio || !cleanedAudioGain) return;
    if (Math.abs(cleanedAudio.currentTime - videoTime) > 0.2) cleanedAudio.currentTime = videoTime;
    cleanedAudioGain.gain.value = playing ? Math.max(0, Math.min(1, options.originalVolume * mix)) : 0;
    if (playing && cleanedAudio.paused && !cleanedAudioPlayStarting && !playbackError) {
      cleanedAudioPlayStarting = true;
      void playMedia(cleanedAudio).then(() => {
        cleanedAudioPlayStarting = false;
      }, (error: unknown) => {
        cleanedAudioPlayStarting = false;
        playbackError = error instanceof Error ? error : new Error("Could not play the cleaned audio during export.");
      });
    }
  };

  const playSegment = (
    segment: VideoSegment,
    firstTime: number,
    completedBefore: number,
    nextSegment?: VideoSegment,
    transition?: VideoTransition,
    transitionDuration = 0,
    audioTail?: { from: number; duration: number; at: number; speed: number; volume: number },
    startRecording?: () => void,
  ) => new Promise<void>((resolve, reject) => {
    let incomingStarted = false;
    let playbackStartedAt = 0;
    // Clips whose sound was moved to its own track play silently.
    const ownVolume = clipVolume(segment);
    const nextVolume = clipVolume(nextSegment);
    const timeline: Array<{ at: number; draw: () => void }> = [];
    /** The timeline time in the next clip; its file time can differ once clips were moved. */
    const getNextTime = () => (nextSegment
      ? fromSourceTime(nextSegment, incomingVideo.currentTime)
      : incomingVideo.currentTime);
    /** Draws now, or once the cutouts for this moment are due. */
    const show = (videoTime: number, shown?: { type: VideoTransition["type"]; progress: number }) => {
      if (!pictureDelay) {
        drawFrame(videoTime, shown, getNextTime());
        return;
      }
      if (shown) getForegroundTracker(incomingVideo).present(pictureDelay);
      const nextTime = getNextTime();
      timeline.push({ at: performance.now(), draw: () => drawFrame(videoTime, shown, nextTime) });
      drawDue();
    };
    const drawDue = () => {
      const dueAt = performance.now() - pictureDelay * 1000;
      let due: (() => void) | null = null;
      while (timeline.length && timeline[0].at <= dueAt) due = timeline.shift()!.draw;
      if (due) due();
      else getForegroundTracker(video).present(pictureDelay); // Keeps queueing frames until the first is due.
      if (playbackStartedAt <= dueAt) {
        startRecording?.();
        startRecording = undefined;
      }
    };
    /** Records the picture and sound that are still held back when the segment ends. */
    const finishDelayed = (endedAt: number) => {
      if (cancelled) resolve();
      else if (segmentationError) reject(segmentationError);
      else {
        drawDue();
        if (performance.now() - endedAt >= pictureDelay * 1000) resolve();
        else animationId = requestAnimationFrame(() => finishDelayed(endedAt));
      }
    };
    const tick = () => {
      if (cancelled) {
        resolve();
        return;
      }
      const videoTime = fromSourceTime(segment, video.currentTime);
      const inTransition = Boolean(nextSegment && transition && transitionDuration > 0
        && videoTime >= segment.end - transitionDuration);
      const progress = inTransition
        ? Math.max(0, Math.min(1, (videoTime - (segment.end - transitionDuration)) / transitionDuration))
        : 0;
      let cleanedAudioMix = 1;
      if (inTransition && nextSegment && transition) {
        if (!incomingStarted) {
          incomingStarted = true;
          incomingVideo.currentTime = sourceStart(nextSegment);
          void playMedia(incomingVideo).catch((error: unknown) => {
            playbackError = error instanceof Error ? error : new Error("Could not play the incoming transition clip.");
          });
        }
        const desiredIncomingTime = toSourceTime(nextSegment, nextSegment.start + progress * transitionDuration);
        if (Math.abs(incomingVideo.currentTime - desiredIncomingTime) > 0.15) incomingVideo.currentTime = desiredIncomingTime;
        const incomingMix = transition.audioMode === "l-cut" ? 0 : progress;
        const outgoingMix = transition.audioMode === "l-cut" ? 1 : 1 - progress;
        if (!options.cleanedAudioBlob) {
          incomingGain.gain.value = originalSourceVolume * incomingMix * nextVolume;
          sourceGain.gain.value = originalSourceVolume * outgoingMix * ownVolume;
        } else {
          cleanedAudioMix = transition.audioMode === "l-cut" ? 1 : 1 - progress;
          if (cleanedIncomingAudio && cleanedIncomingGain) {
            const desiredCleanTime = toSourceTime(nextSegment, nextSegment.start + progress * transitionDuration);
            if (Math.abs(cleanedIncomingAudio.currentTime - desiredCleanTime) > 0.15) cleanedIncomingAudio.currentTime = desiredCleanTime;
            cleanedIncomingGain.gain.value = options.originalVolume * incomingMix * nextVolume;
            if (transition.audioMode !== "l-cut" && cleanedIncomingAudio.paused) {
              void playMedia(cleanedIncomingAudio).catch((error: unknown) => {
                playbackError = error instanceof Error ? error : new Error("Could not play cleaned transition audio.");
              });
            }
          }
        }
        show(videoTime, { type: transition.type, progress });
      } else {
        if (incomingStarted) {
          incomingVideo.pause();
          incomingStarted = false;
        }
        incomingGain.gain.value = 0;
        sourceGain.gain.value = originalSourceVolume * ownVolume;
        cleanedIncomingGain && (cleanedIncomingGain.gain.value = 0);
        if (cleanedIncomingAudio && !cleanedIncomingAudio.paused) cleanedIncomingAudio.pause();
        show(videoTime);
      }
      if (audioTail && videoTime >= audioTail.at && videoTime < audioTail.at + audioTail.duration) {
        const tailProgress = Math.max(0, Math.min(1, (videoTime - audioTail.at) / audioTail.duration));
        const desiredTailTime = audioTail.from + (videoTime - audioTail.at) * audioTail.speed;
        if (options.cleanedAudioBlob) cleanedAudioMix = tailProgress;
        else sourceGain.gain.value = originalSourceVolume * tailProgress * ownVolume;
        if (options.cleanedAudioBlob && cleanedTailAudio && cleanedTailGain) {
          if (Math.abs(cleanedTailAudio.currentTime - desiredTailTime) > 0.15) cleanedTailAudio.currentTime = desiredTailTime;
          cleanedTailGain.gain.value = options.originalVolume * (1 - tailProgress) * audioTail.volume;
          if (cleanedTailAudio.paused) {
            void playMedia(cleanedTailAudio).catch((error: unknown) => {
              playbackError = error instanceof Error ? error : new Error("Could not play the cleaned transition tail.");
            });
          }
        } else {
          if (Math.abs(outgoingTailVideo.currentTime - desiredTailTime) > 0.15) outgoingTailVideo.currentTime = desiredTailTime;
          outgoingTailGain.gain.value = originalSourceVolume * (1 - tailProgress) * audioTail.volume;
          if (outgoingTailVideo.paused) {
            void playMedia(outgoingTailVideo).catch((error: unknown) => {
              playbackError = error instanceof Error ? error : new Error("Could not play the outgoing transition audio.");
            });
          }
        }
      } else {
        outgoingTailGain.gain.value = 0;
        if (!outgoingTailVideo.paused) outgoingTailVideo.pause();
        if (cleanedTailGain) cleanedTailGain.gain.value = 0;
        if (cleanedTailAudio && !cleanedTailAudio.paused) cleanedTailAudio.pause();
      }
      syncVoice(videoTime, true);
      syncAdditionalAudio(videoTime, true);
      syncCleanedAudio(video.currentTime, true, cleanedAudioMix * ownVolume);
      if (segmentationError) {
        reject(segmentationError);
        return;
      }
      if (playbackError) {
        reject(playbackError);
        return;
      }
      const done = Math.max(0, Math.min(segment.end, videoTime) - firstTime);
      onProgress(Math.min(99, Math.max(0, ((completedBefore + done) / totalDuration) * 100)));
      if (videoTime >= segment.end - 0.01 || video.ended) {
        video.pause();
        incomingVideo.pause();
        outgoingTailVideo.pause();
        outgoingTailGain.gain.value = 0;
        cleanedIncomingAudio?.pause();
        cleanedIncomingGain && (cleanedIncomingGain.gain.value = 0);
        cleanedTailAudio?.pause();
        cleanedTailGain && (cleanedTailGain.gain.value = 0);
        incomingGain.gain.value = 0;
        sourceGain.gain.value = originalSourceVolume * ownVolume;
        cleanedAudio?.pause();
        voiceAudio?.pause();
        if (pictureDelay) {
          additionalAudio.forEach(({ element }) => element.pause());
          finishDelayed(performance.now());
        } else resolve();
        return;
      }
      animationId = requestAnimationFrame(tick);
    };
    video.play().then(() => {
      overlayVideosPlaying = true;
      playbackStartedAt = performance.now();
      animationId = requestAnimationFrame(tick);
    }, (error: unknown) => reject(error instanceof Error ? error : new Error("Could not play this video for rendering.")));
  });

  return new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => {
      cleanup();
      reject(new Error("The browser could not encode the edited video."));
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || recordingFormat.mimeType });
      cleanup();
      if (blob.size === 0) reject(new Error("The browser produced an empty edited video."));
      else {
        onProgress(100);
        resolve(blob);
      }
    };

    void (async () => {
      try {
        await audioContext.resume();
        let completed = 0;
        let pendingAudioTail: { from: number; duration: number; at: number; speed: number; volume: number } | undefined;
        for (const [index, segment] of segments.entries()) {
          const previousOverlap = index > 0 ? joinDurations[index - 1] : 0;
          const firstTime = Math.min(segment.end, segment.start + previousOverlap);
          const nextSegment = segments[index + 1];
          const transition = nextSegment
            ? transitions.find((item) => item.fromSegmentId === segment.id && item.toSegmentId === nextSegment.id)
            : undefined;
          const transitionDuration = nextSegment
            ? getTransitionDurationForJoin(transitions, segment, nextSegment)
            : 0;
          const audioTail = pendingAudioTail;
          pendingAudioTail = undefined;
          const setRate = (rate: number, ...elements: Array<HTMLMediaElement | null>) => elements.forEach((element) => {
            if (element) element.playbackRate = speed * rate;
          });
          setRate(clipSpeed(segment), video, cleanedAudio);
          if (nextSegment) setRate(clipSpeed(nextSegment), incomingVideo, cleanedIncomingAudio);
          if (audioTail) setRate(audioTail.speed, outgoingTailVideo, cleanedTailAudio);
          await waitForSeek(video, toSourceTime(segment, firstTime));
          if (nextSegment && transitionDuration > 0) await waitForSeek(incomingVideo, sourceStart(nextSegment));
          if (backgroundRemovalEnabled) {
            // The recorder is idle here, so each segment can start on a cutout of its own first frame.
            const tracker = getForegroundTracker(video);
            await tracker.capture();
            if (index === 0) {
              // The first cutout includes loading the model, so time a few more before choosing the delay.
              let slowest = 0;
              for (let sample = 0; sample < 3; sample += 1) {
                await tracker.capture();
                slowest = Math.max(slowest, tracker.lastDuration);
              }
              // A frame can wait for two cutouts, and transitions cut out two videos at once.
              const cutoutsToWaitFor = transitions.length ? 5 : 3;
              pictureDelay = Math.min(0.7, Math.max(0.2, slowest * cutoutsToWaitFor / 1000 + 0.08));
              pictureDelayNode.delayTime.value = pictureDelay;
            }
            if (nextSegment && transitionDuration > 0) await getForegroundTracker(incomingVideo).capture();
          }
          await prepareOverlayVideos(firstTime);
          drawFrame(firstTime);
          syncVoice(firstTime, false);
          syncCleanedAudio(toSourceTime(segment, firstTime), false);
          // Record only while a kept segment plays; pausing across cuts joins the segments seamlessly.
          const startRecording = () => {
            if (index === 0) recorder.start(250);
            else if (recorder.state === "paused") recorder.resume();
          };
          if (!pictureDelay) startRecording();
          await playSegment(
            segment, firstTime, completed, nextSegment, transition, transitionDuration, audioTail,
            pictureDelay ? startRecording : undefined,
          );
          if (cancelled) return;
          overlayVideosPlaying = false;
          overlayVideos.forEach(({ element }) => element.pause());
          if (recorder.state === "recording" && index < segments.length - 1) recorder.pause();
          completed += segment.end - firstTime;
          if (transition?.audioMode === "l-cut" && nextSegment && transitionDuration > 0) {
            pendingAudioTail = {
              from: toSourceTime(segment, segment.end),
              speed: clipSpeed(segment), volume: clipVolume(segment),
              duration: transitionDuration,
              at: nextSegment.start + transitionDuration,
            };
          }
        }
        if (recorder.state !== "inactive") recorder.stop();
      } catch (error) {
        if (recorder.state !== "inactive") {
          recorder.onstop = null;
          recorder.stop();
        }
        cleanup();
        reject(error instanceof Error ? error : new Error("Could not play this video for rendering."));
      }
    })();
  });
}
