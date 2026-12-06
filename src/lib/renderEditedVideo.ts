import type { Caption, CaptionCustomization, CaptionStyle, VideoEffectId, VideoFilter, VideoSegment, VideoTransition, VoiceoverTrack } from "../types";
import { outputSize } from "./screenCapture";
import { findCaptionAt, findVoiceClipAt, outputDuration } from "./timeline";
import { getSupportedRecordingFormats, type VideoFormat } from "./videoFormats";
import { drawStyledCaption, getCaptionWordTiming } from "./captionText";
import { createBackgroundMaskCanvas, drawBackgroundRemovedFrame, segmentVideoFrame } from "./backgroundRemoval";
import { createVideoEffectPatterns, drawVideoEffectOverlays, getCombinedVideoFilter, hasVideoEffect } from "./videoEffects";
import { drawVideoTransition, getTransitionDurationForJoin } from "./videoTransitions";

type RenderEditedVideoOptions = {
  sourceUrl: string;
  /** Kept ranges of the source video, in order. Everything outside them is cut. */
  segments: VideoSegment[];
  transitions?: VideoTransition[];
  originalVolume: number;
  videoDisabled?: boolean;
  /** Keep the source's own shape (screen recordings) instead of cropping to 9:16. */
  keepSourceShape?: boolean;
  captions: Caption[];
  translationEnabled: boolean;
  targetLanguage: string;
  captionStyle: CaptionStyle;
  captionCustomization: CaptionCustomization;
  videoFilter: VideoFilter;
  videoEffects?: VideoEffectId[];
  voiceover: VoiceoverTrack | null;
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

/** MediaRecorder WebM files often report an Infinity duration until the browser scans to the end. */
export async function resolveMediaDuration(media: HTMLMediaElement): Promise<number> {
  if (Number.isFinite(media.duration) && media.duration > 0) return media.duration;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      media.removeEventListener("durationchange", onChange);
      media.removeEventListener("timeupdate", onChange);
      media.removeEventListener("seeked", onChange);
      let duration = Number.isFinite(media.duration) ? media.duration : 0;
      // Fallbacks for files that never report a duration: the seekable range, or where the seek landed.
      if (duration <= 0 && media.seekable.length > 0) {
        const end = media.seekable.end(media.seekable.length - 1);
        if (Number.isFinite(end) && end > 0 && end < 1e6) duration = end;
      }
      if (duration <= 0 && Number.isFinite(media.currentTime) && media.currentTime > 0 && media.currentTime < 1e6) {
        duration = media.currentTime;
      }
      media.currentTime = 0;
      resolve(duration);
    };
    const onChange = (event?: Event) => {
      if ((Number.isFinite(media.duration) && media.duration > 0) || event?.type === "seeked") finish();
    };
    const timeout = window.setTimeout(finish, 8000);
    media.addEventListener("durationchange", onChange);
    media.addEventListener("timeupdate", onChange);
    media.addEventListener("seeked", onChange);
    media.currentTime = 1e7;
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

function drawCaption(
  context: CanvasRenderingContext2D,
  captions: Caption[],
  time: number,
  translationEnabled: boolean,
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
  const text = (translationEnabled
    ? active.translationLanguage === targetLanguage ? active.translation : ""
    : active.text)?.trim();
  if (!text) return;
  context.save();
  context.globalAlpha *= alpha;
  const landscape = width > height;
  const fontSize = Math.round(Math.min(width, height) * 0.044 * customization.fontSize / 100);
  const timing = getCaptionWordTiming(text, time, active.start, active.end);
  drawStyledCaption(
    context,
    text,
    width / 2,
    height * (landscape ? 0.85 : 0.78),
    width * (landscape ? 0.7 : 0.82),
    fontSize,
    customization,
    {
      captionId: active.id,
      activeWordIndex: timing.index,
      activeWordProgress: timing.progress,
      captionStyle: style,
    },
  );
  context.restore();
}

export async function renderEditedVideo(options: RenderEditedVideoOptions): Promise<Blob> {
  const { sourceUrl, captions, translationEnabled, targetLanguage, captionStyle, captionCustomization, videoFilter, voiceover, format, onProgress } = options;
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
  const segments = options.segments
    .map((segment) => ({ ...segment, start: Math.max(0, segment.start), end: Math.min(duration, segment.end) }))
    .filter((segment) => segment.end - segment.start >= 0.05)
    .sort((first, second) => first.start - second.start);
  if (segments.length === 0) throw new Error("Keep at least one part of the video before exporting.");
  const transitions = options.transitions ?? [];
  const joinDurations = segments.slice(0, -1).map((segment, index) =>
    getTransitionDurationForJoin(transitions, segment, segments[index + 1]));
  const totalDuration = Math.max(0.05, outputDuration(segments) - joinDurations.reduce((total, item) => total + item, 0));

  const incomingVideo = document.createElement("video");
  incomingVideo.crossOrigin = "anonymous";
  incomingVideo.preload = "auto";
  incomingVideo.playsInline = true;
  incomingVideo.src = sourceUrl;
  await waitForVideoMetadata(incomingVideo);

  const outgoingTailVideo = document.createElement("video");
  outgoingTailVideo.crossOrigin = "anonymous";
  outgoingTailVideo.preload = "auto";
  outgoingTailVideo.playsInline = true;
  outgoingTailVideo.src = sourceUrl;
  await waitForVideoMetadata(outgoingTailVideo);

  const canvas = document.createElement("canvas");
  const keepSourceShape = Boolean(options.keepSourceShape);
  const size = outputSize(video.videoWidth, video.videoHeight, keepSourceShape);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the video rendering canvas.");
  const videoEffects = options.videoEffects ?? [];
  const backgroundRemovalEnabled = hasVideoEffect(videoEffects, "remove-background");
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
  const sourceAudio = audioContext.createMediaElementSource(video);
  const sourceGain = audioContext.createGain();
  sourceGain.gain.value = options.cleanedAudioBlob ? 0 : Math.max(0, Math.min(1, options.originalVolume));
  sourceAudio.connect(sourceGain).connect(audioDestination);
  const incomingAudio = audioContext.createMediaElementSource(incomingVideo);
  const incomingGain = audioContext.createGain();
  incomingGain.gain.value = 0;
  incomingAudio.connect(incomingGain).connect(audioDestination);
  incomingVideo.muted = false;
  const outgoingTailAudio = audioContext.createMediaElementSource(outgoingTailVideo);
  const outgoingTailGain = audioContext.createGain();
  outgoingTailGain.gain.value = 0;
  outgoingTailAudio.connect(outgoingTailGain).connect(audioDestination);
  outgoingTailVideo.muted = false;
  const originalSourceVolume = sourceGain.gain.value;

  let cleanedAudio: HTMLAudioElement | null = null;
  let cleanedAudioGain: GainNode | null = null;
  let cleanedIncomingAudio: HTMLAudioElement | null = null;
  let cleanedIncomingGain: GainNode | null = null;
  let cleanedTailAudio: HTMLAudioElement | null = null;
  let cleanedTailGain: GainNode | null = null;
  let cleanedAudioUrl: string | null = null;
  const cleanupAudioSetup = async () => {
    video.pause();
    incomingVideo.pause();
    outgoingTailVideo.pause();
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
      const cleanedAudioSource = audioContext.createMediaElementSource(cleanedAudio);
      cleanedAudioGain = audioContext.createGain();
      cleanedAudioGain.gain.value = 0;
      cleanedAudioSource.connect(cleanedAudioGain).connect(audioDestination);
      cleanedIncomingAudio = document.createElement("audio");
      cleanedIncomingAudio.src = cleanedAudioUrl;
      cleanedIncomingAudio.preload = "auto";
      await waitForAudioMetadata(cleanedIncomingAudio, "cleaned transition");
      const incomingSource = audioContext.createMediaElementSource(cleanedIncomingAudio);
      cleanedIncomingGain = audioContext.createGain();
      cleanedIncomingGain.gain.value = 0;
      incomingSource.connect(cleanedIncomingGain).connect(audioDestination);
      cleanedTailAudio = document.createElement("audio");
      cleanedTailAudio.src = cleanedAudioUrl;
      cleanedTailAudio.preload = "auto";
      await waitForAudioMetadata(cleanedTailAudio, "cleaned transition tail");
      const tailSource = audioContext.createMediaElementSource(cleanedTailAudio);
      cleanedTailGain = audioContext.createGain();
      cleanedTailGain.gain.value = 0;
      tailSource.connect(cleanedTailGain).connect(audioDestination);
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
      const voiceSource = audioContext.createMediaElementSource(voiceAudio);
      voiceGain = audioContext.createGain();
      voiceGain.gain.value = 0;
      voiceSource.connect(voiceGain).connect(audioDestination);
    } catch (error) {
      voiceAudio.pause();
      voiceAudio.removeAttribute("src");
      voiceAudio.load();
      await cleanupAudioSetup();
      throw error;
    }
  }

  audioDestination.stream.getAudioTracks().forEach((track) => outputStream.addTrack(track));
  const recorder = new MediaRecorder(outputStream, { mimeType: recordingFormat.mimeType });
  const chunks: BlobPart[] = [];
  let animationId = 0;
  let cancelled = false;
  let segmentationError: Error | null = null;
  const backgroundMasks = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();
  const foregroundCanvases = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();
  const maskRequestTimes = new WeakMap<HTMLVideoElement, number>();
  const maskRequests = new WeakSet<HTMLVideoElement>();
  const requestBackgroundMask = (source: HTMLVideoElement, time: number) => {
    if (!backgroundRemovalEnabled || maskRequests.has(source)) return;
    const previousRequestTime = maskRequestTimes.get(source);
    if (previousRequestTime !== undefined && Math.abs(time - previousRequestTime) < 0.12) return;
    maskRequests.add(source);
    maskRequestTimes.set(source, time);
    void segmentVideoFrame(source).then((mask) => {
      if (!cancelled) backgroundMasks.set(source, createBackgroundMaskCanvas(mask));
    }).catch((error: unknown) => {
      segmentationError = error instanceof Error ? error : new Error("Could not remove the video background.");
    }).finally(() => {
      maskRequests.delete(source);
    });
  };
  const getForegroundCanvas = (source: HTMLVideoElement, time: number, offsetX = 0, offsetY = 0) => {
    requestBackgroundMask(source, time);
    let foreground = foregroundCanvases.get(source);
    if (!foreground) {
      foreground = document.createElement("canvas");
      foregroundCanvases.set(source, foreground);
    }
    drawBackgroundRemovedFrame(foreground, source, backgroundMasks.get(source) ?? null, {
      width: canvas.width,
      height: canvas.height,
      contain: keepSourceShape,
      filter: getCombinedVideoFilter(videoFilter, videoEffects),
      zoom: hasVideoEffect(videoEffects, "zoom") ? 1.14 : 1,
      flipX: hasVideoEffect(videoEffects, "mirror"),
      flipY: hasVideoEffect(videoEffects, "flip-vertical"),
      offsetX,
      offsetY,
    });
    return foreground;
  };
  const cleanup = () => {
    cancelled = true;
    cancelAnimationFrame(animationId);
    video.pause();
    incomingVideo.pause();
    outgoingTailVideo.pause();
    cleanedAudio?.pause();
    cleanedIncomingAudio?.pause();
    cleanedTailAudio?.pause();
    voiceAudio?.pause();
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
  };

  const drawFrame = (videoTime: number, transition?: { type: VideoTransition["type"]; progress: number }) => {
    context.fillStyle = "#19191c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!options.videoDisabled && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
      if (transition) {
        context.save();
        if (backgroundRemovalEnabled) {
          const shakeX = hasVideoEffect(videoEffects, "camera-shake") ? Math.sin(videoTime * 34) * canvas.width * 0.006 : 0;
          const shakeY = hasVideoEffect(videoEffects, "camera-shake") ? Math.cos(videoTime * 29) * canvas.height * 0.004 : 0;
          drawVideoTransition(
            context,
            getForegroundCanvas(video, videoTime, shakeX, shakeY),
            getForegroundCanvas(incomingVideo, incomingVideo.currentTime),
            transition.type,
            transition.progress,
            canvas.width,
            canvas.height,
          );
        } else {
          context.filter = getCombinedVideoFilter(videoFilter, videoEffects);
          drawVideoTransition(context, video, incomingVideo, transition.type, transition.progress, canvas.width, canvas.height);
        }
        context.restore();
      } else {
        const scale = keepSourceShape
          ? Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight)
          : Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const drawnWidth = video.videoWidth * scale;
        const drawnHeight = video.videoHeight * scale;
        const zoom = hasVideoEffect(videoEffects, "zoom") ? 1.14 : 1;
        const shakeX = hasVideoEffect(videoEffects, "camera-shake") ? Math.sin(videoTime * 34) * canvas.width * 0.006 : 0;
        const shakeY = hasVideoEffect(videoEffects, "camera-shake") ? Math.cos(videoTime * 29) * canvas.height * 0.004 : 0;
        if (backgroundRemovalEnabled) {
          context.drawImage(getForegroundCanvas(video, videoTime, shakeX, shakeY), 0, 0, canvas.width, canvas.height);
        } else {
          context.save();
          context.translate(canvas.width / 2 + shakeX, canvas.height / 2 + shakeY);
          context.scale(
            zoom * (hasVideoEffect(videoEffects, "mirror") ? -1 : 1),
            zoom * (hasVideoEffect(videoEffects, "flip-vertical") ? -1 : 1),
          );
          context.filter = getCombinedVideoFilter(videoFilter, videoEffects);
          context.drawImage(video, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);
          context.restore();
        }
      }
      drawVideoEffectOverlays(context, videoEffects, canvas.width, canvas.height, videoTime, effectPatterns);
    }
    if (transition) {
      drawCaption(context, captions, videoTime, translationEnabled, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height, 1 - transition.progress);
      drawCaption(context, captions, incomingVideo.currentTime, translationEnabled, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height, transition.progress);
    } else {
      drawCaption(context, captions, videoTime, translationEnabled, targetLanguage, captionStyle, captionCustomization, canvas.width, canvas.height);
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
    if (playing && voiceAudio.paused) void voiceAudio.play().catch(() => undefined);
  };

  let playbackError: Error | null = null;
  let cleanedAudioPlayStarting = false;
  const syncCleanedAudio = (videoTime: number, playing: boolean, mix = 1) => {
    if (!cleanedAudio || !cleanedAudioGain) return;
    if (Math.abs(cleanedAudio.currentTime - videoTime) > 0.2) cleanedAudio.currentTime = videoTime;
    cleanedAudioGain.gain.value = playing ? Math.max(0, Math.min(1, options.originalVolume * mix)) : 0;
    if (playing && cleanedAudio.paused && !cleanedAudioPlayStarting && !playbackError) {
      cleanedAudioPlayStarting = true;
      void cleanedAudio.play().then(() => {
        cleanedAudioPlayStarting = false;
      }, (error: unknown) => {
        cleanedAudioPlayStarting = false;
        playbackError = error instanceof Error ? error : new Error("Could not play the cleaned audio during export.");
      });
    }
  };

  const playSegment = (
    segment: VideoSegment,
    sourceStart: number,
    completedBefore: number,
    nextSegment?: VideoSegment,
    transition?: VideoTransition,
    transitionDuration = 0,
    audioTail?: { from: number; duration: number; at: number },
  ) => new Promise<void>((resolve, reject) => {
    let incomingStarted = false;
    const tick = () => {
      if (cancelled) {
        resolve();
        return;
      }
      const videoTime = video.currentTime;
      const inTransition = Boolean(nextSegment && transition && transitionDuration > 0
        && videoTime >= segment.end - transitionDuration);
      const progress = inTransition
        ? Math.max(0, Math.min(1, (videoTime - (segment.end - transitionDuration)) / transitionDuration))
        : 0;
      let cleanedAudioMix = 1;
      if (inTransition && nextSegment && transition) {
        if (!incomingStarted) {
          incomingStarted = true;
          incomingVideo.currentTime = nextSegment.start;
          void incomingVideo.play().catch((error: unknown) => {
            playbackError = error instanceof Error ? error : new Error("Could not play the incoming transition clip.");
          });
        }
        const desiredIncomingTime = nextSegment.start + progress * transitionDuration;
        if (Math.abs(incomingVideo.currentTime - desiredIncomingTime) > 0.15) incomingVideo.currentTime = desiredIncomingTime;
        const incomingMix = transition.audioMode === "l-cut" ? 0 : progress;
        const outgoingMix = transition.audioMode === "l-cut" ? 1 : 1 - progress;
        if (!options.cleanedAudioBlob) {
          incomingGain.gain.value = originalSourceVolume * incomingMix;
          sourceGain.gain.value = originalSourceVolume * outgoingMix;
        } else {
          cleanedAudioMix = transition.audioMode === "l-cut" ? 1 : 1 - progress;
          if (cleanedIncomingAudio && cleanedIncomingGain) {
            const desiredCleanTime = nextSegment.start + progress * transitionDuration;
            if (Math.abs(cleanedIncomingAudio.currentTime - desiredCleanTime) > 0.15) cleanedIncomingAudio.currentTime = desiredCleanTime;
            cleanedIncomingGain.gain.value = options.originalVolume * incomingMix;
            if (transition.audioMode !== "l-cut" && cleanedIncomingAudio.paused) {
              void cleanedIncomingAudio.play().catch((error: unknown) => {
                playbackError = error instanceof Error ? error : new Error("Could not play cleaned transition audio.");
              });
            }
          }
        }
        drawFrame(videoTime, { type: transition.type, progress });
      } else {
        if (incomingStarted) {
          incomingVideo.pause();
          incomingStarted = false;
        }
        incomingGain.gain.value = 0;
        sourceGain.gain.value = originalSourceVolume;
        cleanedIncomingGain && (cleanedIncomingGain.gain.value = 0);
        if (cleanedIncomingAudio && !cleanedIncomingAudio.paused) cleanedIncomingAudio.pause();
        drawFrame(videoTime);
      }
      if (audioTail && videoTime >= audioTail.at && videoTime < audioTail.at + audioTail.duration) {
        const tailProgress = Math.max(0, Math.min(1, (videoTime - audioTail.at) / audioTail.duration));
        const desiredTailTime = audioTail.from + (videoTime - audioTail.at);
        if (options.cleanedAudioBlob) cleanedAudioMix = tailProgress;
        else sourceGain.gain.value = originalSourceVolume * tailProgress;
        if (options.cleanedAudioBlob && cleanedTailAudio && cleanedTailGain) {
          if (Math.abs(cleanedTailAudio.currentTime - desiredTailTime) > 0.15) cleanedTailAudio.currentTime = desiredTailTime;
          cleanedTailGain.gain.value = options.originalVolume * (1 - tailProgress);
          if (cleanedTailAudio.paused) {
            void cleanedTailAudio.play().catch((error: unknown) => {
              playbackError = error instanceof Error ? error : new Error("Could not play the cleaned transition tail.");
            });
          }
        } else {
          if (Math.abs(outgoingTailVideo.currentTime - desiredTailTime) > 0.15) outgoingTailVideo.currentTime = desiredTailTime;
          outgoingTailGain.gain.value = originalSourceVolume * (1 - tailProgress);
          if (outgoingTailVideo.paused) {
            void outgoingTailVideo.play().catch((error: unknown) => {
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
      syncCleanedAudio(videoTime, true, cleanedAudioMix);
      if (segmentationError) {
        reject(segmentationError);
        return;
      }
      if (playbackError) {
        reject(playbackError);
        return;
      }
      const done = Math.max(0, Math.min(segment.end, videoTime) - sourceStart);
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
        sourceGain.gain.value = originalSourceVolume;
        cleanedAudio?.pause();
        voiceAudio?.pause();
        resolve();
        return;
      }
      animationId = requestAnimationFrame(tick);
    };
    video.play().then(() => {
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
        let pendingAudioTail: { from: number; duration: number; at: number } | undefined;
        for (const [index, segment] of segments.entries()) {
          const previousOverlap = index > 0 ? joinDurations[index - 1] : 0;
          const sourceStart = Math.min(segment.end, segment.start + previousOverlap);
          const nextSegment = segments[index + 1];
          const transition = nextSegment
            ? transitions.find((item) => item.fromSegmentId === segment.id && item.toSegmentId === nextSegment.id)
            : undefined;
          const transitionDuration = nextSegment
            ? getTransitionDurationForJoin(transitions, segment, nextSegment)
            : 0;
          const audioTail = pendingAudioTail;
          pendingAudioTail = undefined;
          await waitForSeek(video, sourceStart);
          if (nextSegment && transitionDuration > 0) await waitForSeek(incomingVideo, nextSegment.start);
          if (backgroundRemovalEnabled && index === 0) {
            const firstMask = await segmentVideoFrame(video);
            backgroundMasks.set(video, createBackgroundMaskCanvas(firstMask));
            maskRequestTimes.set(video, video.currentTime);
          }
          drawFrame(sourceStart);
          syncVoice(sourceStart, false);
          syncCleanedAudio(sourceStart, false);
          // Record only while a kept segment plays; pausing across cuts joins the segments seamlessly.
          if (index === 0) recorder.start(250);
          else if (recorder.state === "paused") recorder.resume();
          await playSegment(segment, sourceStart, completed, nextSegment, transition, transitionDuration, audioTail);
          if (cancelled) return;
          if (recorder.state === "recording" && index < segments.length - 1) recorder.pause();
          completed += segment.end - sourceStart;
          if (transition?.audioMode === "l-cut" && nextSegment && transitionDuration > 0) {
            pendingAudioTail = {
              from: segment.end,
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
