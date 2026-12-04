import type { Caption, CaptionStyle, VideoEffectId, VideoFilter, VideoSegment, VoiceoverTrack } from "../types";
import { outputSize } from "./screenCapture";
import { findCaptionAt, findVoiceClipAt, outputDuration } from "./timeline";
import { getSupportedRecordingFormats, type VideoFormat } from "./videoFormats";
import { createVideoEffectPatterns, drawVideoEffectOverlays, getCombinedVideoFilter, hasVideoEffect } from "./videoEffects";

type RenderEditedVideoOptions = {
  sourceUrl: string;
  /** Kept ranges of the source video, in order. Everything outside them is cut. */
  segments: VideoSegment[];
  originalVolume: number;
  videoDisabled?: boolean;
  /** Keep the source's own shape (screen recordings) instead of cropping to 9:16. */
  keepSourceShape?: boolean;
  captions: Caption[];
  translationEnabled: boolean;
  targetLanguage: string;
  captionStyle: CaptionStyle;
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
  width: number,
  height: number,
) {
  const active = findCaptionAt(captions, time);
  const text = (translationEnabled
    ? active?.translationLanguage === targetLanguage ? active.translation : ""
    : active?.text)?.trim();
  if (!text) return;
  const landscape = width > height;
  const fontSize = Math.round(Math.min(width, height) * 0.044);
  const maxWidth = width * (landscape ? 0.7 : 0.82);
  context.font = `700 ${fontSize}px Arial, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  const lines: string[] = [];
  text.split(/\s+/).forEach((word) => {
    const current = lines[lines.length - 1];
    const next = current ? `${current} ${word}` : word;
    if (context.measureText(next).width > maxWidth && current) lines.push(word);
    else if (current) lines[lines.length - 1] = next;
    else lines.push(next);
  });
  const lineHeight = fontSize * 1.24;
  const boxHeight = lines.length * lineHeight + 24;
  const boxWidth = Math.min(maxWidth + 26, width - 32);
  const boxX = (width - boxWidth) / 2;
  const boxY = height * (landscape ? 0.85 : 0.78) - boxHeight / 2;
  if (style !== "minimal") {
    context.fillStyle = style === "highlight" ? "#b8a4ff" : "rgba(12, 12, 14, .78)";
    context.beginPath();
    context.roundRect(boxX, boxY, boxWidth, boxHeight, 14);
    context.fill();
  }
  context.fillStyle = style === "highlight" ? "#1c1830" : "#ffffff";
  lines.forEach((line, index) => {
    context.fillText(line, width / 2, boxY + 12 + lineHeight * (index + 0.5), maxWidth);
  });
}

export async function renderEditedVideo(options: RenderEditedVideoOptions): Promise<Blob> {
  const { sourceUrl, captions, translationEnabled, targetLanguage, captionStyle, videoFilter, voiceover, format, onProgress } = options;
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
  const totalDuration = outputDuration(segments);

  const canvas = document.createElement("canvas");
  const keepSourceShape = Boolean(options.keepSourceShape);
  const size = outputSize(video.videoWidth, video.videoHeight, keepSourceShape);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the video rendering canvas.");
  const videoEffects = options.videoEffects ?? [];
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

  let cleanedAudio: HTMLAudioElement | null = null;
  let cleanedAudioGain: GainNode | null = null;
  let cleanedAudioUrl: string | null = null;
  const cleanupAudioSetup = async () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    cleanedAudio?.pause();
    cleanedAudio?.removeAttribute("src");
    cleanedAudio?.load();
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
  const cleanup = () => {
    cancelled = true;
    cancelAnimationFrame(animationId);
    video.pause();
    cleanedAudio?.pause();
    voiceAudio?.pause();
    outputStream.getTracks().forEach((track) => track.stop());
    void audioContext.close();
    video.removeAttribute("src");
    video.load();
    cleanedAudio?.removeAttribute("src");
    cleanedAudio?.load();
    if (cleanedAudioUrl) URL.revokeObjectURL(cleanedAudioUrl);
  };

  const drawFrame = (videoTime: number) => {
    context.fillStyle = "#19191c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!options.videoDisabled && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
      const scale = keepSourceShape
        ? Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight)
        : Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const drawnWidth = video.videoWidth * scale;
      const drawnHeight = video.videoHeight * scale;
      const zoom = hasVideoEffect(videoEffects, "zoom") ? 1.14 : 1;
      const shakeX = hasVideoEffect(videoEffects, "camera-shake") ? Math.sin(videoTime * 34) * canvas.width * 0.006 : 0;
      const shakeY = hasVideoEffect(videoEffects, "camera-shake") ? Math.cos(videoTime * 29) * canvas.height * 0.004 : 0;
      context.save();
      context.translate(canvas.width / 2 + shakeX, canvas.height / 2 + shakeY);
      context.scale(
        zoom * (hasVideoEffect(videoEffects, "mirror") ? -1 : 1),
        zoom * (hasVideoEffect(videoEffects, "flip-vertical") ? -1 : 1),
      );
      context.filter = getCombinedVideoFilter(videoFilter, videoEffects);
      context.drawImage(video, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);
      context.restore();
      drawVideoEffectOverlays(context, videoEffects, canvas.width, canvas.height, videoTime, effectPatterns);
    }
    drawCaption(context, captions, videoTime, translationEnabled, targetLanguage, captionStyle, canvas.width, canvas.height);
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

  let cleanedAudioPlaybackError: Error | null = null;
  let cleanedAudioPlayStarting = false;
  const syncCleanedAudio = (videoTime: number, playing: boolean) => {
    if (!cleanedAudio || !cleanedAudioGain) return;
    if (Math.abs(cleanedAudio.currentTime - videoTime) > 0.2) cleanedAudio.currentTime = videoTime;
    cleanedAudioGain.gain.value = playing ? Math.max(0, Math.min(1, options.originalVolume)) : 0;
    if (playing && cleanedAudio.paused && !cleanedAudioPlayStarting && !cleanedAudioPlaybackError) {
      cleanedAudioPlayStarting = true;
      void cleanedAudio.play().then(() => {
        cleanedAudioPlayStarting = false;
      }, (error: unknown) => {
        cleanedAudioPlayStarting = false;
        cleanedAudioPlaybackError = error instanceof Error ? error : new Error("Could not play the cleaned audio during export.");
      });
    }
  };

  const playSegment = (segment: VideoSegment, completedBefore: number) => new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (cancelled) {
        resolve();
        return;
      }
      const videoTime = video.currentTime;
      drawFrame(videoTime);
      syncVoice(videoTime, true);
      syncCleanedAudio(videoTime, true);
      if (cleanedAudioPlaybackError) {
        reject(cleanedAudioPlaybackError);
        return;
      }
      const done = Math.max(0, Math.min(segment.end, videoTime) - segment.start);
      onProgress(Math.min(99, Math.max(0, ((completedBefore + done) / totalDuration) * 100)));
      if (videoTime >= segment.end - 0.01 || video.ended) {
        video.pause();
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
        for (const [index, segment] of segments.entries()) {
          await waitForSeek(video, segment.start);
          drawFrame(segment.start);
          syncVoice(segment.start, false);
          syncCleanedAudio(segment.start, false);
          // Record only while a kept segment plays; pausing across cuts joins the segments seamlessly.
          if (index === 0) recorder.start(250);
          else if (recorder.state === "paused") recorder.resume();
          await playSegment(segment, completed);
          if (cancelled) return;
          if (recorder.state === "recording" && index < segments.length - 1) recorder.pause();
          completed += segment.end - segment.start;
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
