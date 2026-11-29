import type { Caption, CaptionStyle, VideoFilter, VoiceoverTrack } from "../types";
import { getSupportedRecordingFormats, type VideoFormat } from "./videoFormats";

type RenderEditedVideoOptions = {
  sourceUrl: string;
  trimStart: number;
  trimEnd: number;
  captions: Caption[];
  translationEnabled: boolean;
  targetLanguage: string;
  captionStyle: CaptionStyle;
  videoFilter: VideoFilter;
  voiceover: VoiceoverTrack | null;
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

function waitForSeek(video: HTMLVideoElement, targetTime: number): Promise<void> {
  if (Math.abs(video.currentTime - targetTime) < 0.02 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      video.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener("seeked", onSeeked);
      reject(new Error("Could not seek to the selected trim point."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = targetTime;
  });
}

function waitForAudioMetadata(audio: HTMLAudioElement): Promise<void> {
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
      reject(new Error("The voiceover audio could not be opened."));
    };
    audio.addEventListener("loadedmetadata", onLoaded, { once: true });
    audio.addEventListener("error", onError, { once: true });
    audio.load();
  });
}

function applyFilter(filter: VideoFilter): string {
  if (filter === "warm") return "sepia(.18) saturate(1.12) hue-rotate(-6deg)";
  if (filter === "mono") return "grayscale(1)";
  if (filter === "cool") return "saturate(.9) hue-rotate(11deg) brightness(1.03)";
  return "none";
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
  const activeCaptions = captions.filter((item) => (
    time >= item.start
    && time <= item.end
    && (translationEnabled
      ? item.translationLanguage === targetLanguage && item.translation?.trim()
      : item.text.trim())
  ));
  if (activeCaptions.length === 0) return;
  const text = activeCaptions
    .map((item) => (translationEnabled ? item.translation : item.text)?.trim())
    .filter((line): line is string => Boolean(line))
    .join("\n");
  const fontSize = Math.round(width * 0.044);
  const maxWidth = width * 0.82;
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
  const boxY = height * 0.78 - boxHeight / 2;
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

  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("This video has no playable duration.");
  const trimStart = Math.max(0, Math.min(options.trimStart, duration));
  const trimEnd = Math.max(trimStart + 0.1, Math.min(options.trimEnd || duration, duration));
  if (trimEnd - trimStart < 0.1) throw new Error("Choose a video trim range of at least 0.1 seconds.");
  if (trimStart > 0) await waitForSeek(video, trimStart);

  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 1280;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the video rendering canvas.");
  const outputStream = canvas.captureStream(30);
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) {
    outputStream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser does not support audio mixing for edited video exports.");
  }
  const audioContext = new AudioContextConstructor();
  const audioDestination = audioContext.createMediaStreamDestination();
  const sourceAudio = audioContext.createMediaElementSource(video);
  sourceAudio.connect(audioDestination);
  let voiceAudio: HTMLAudioElement | null = null;
  let voiceGain: GainNode | null = null;

  if (voiceover) {
    voiceAudio = document.createElement("audio");
    voiceAudio.src = voiceover.previewUrl;
    voiceAudio.preload = "auto";
    await waitForAudioMetadata(voiceAudio);
    voiceAudio.currentTime = Math.max(0, trimStart - voiceover.start);
    const voiceSource = audioContext.createMediaElementSource(voiceAudio);
    voiceGain = audioContext.createGain();
    voiceGain.gain.value = trimStart >= voiceover.start ? 1 : 0;
    voiceSource.connect(voiceGain).connect(audioDestination);
  }

  audioDestination.stream.getAudioTracks().forEach((track) => outputStream.addTrack(track));
  const recorder = new MediaRecorder(outputStream, { mimeType: recordingFormat.mimeType });
  const chunks: BlobPart[] = [];
  let animationId = 0;
  let voiceStarted = trimStart >= (voiceover?.start ?? Number.POSITIVE_INFINITY);
  const cleanup = () => {
    cancelAnimationFrame(animationId);
    video.pause();
    voiceAudio?.pause();
    outputStream.getTracks().forEach((track) => track.stop());
    void audioContext.close();
    video.removeAttribute("src");
    video.load();
  };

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

    const drawFrame = () => {
      const videoTime = video.currentTime;
      context.fillStyle = "#19191c";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const drawnWidth = video.videoWidth * scale;
        const drawnHeight = video.videoHeight * scale;
        context.filter = applyFilter(videoFilter);
        context.drawImage(video, (canvas.width - drawnWidth) / 2, (canvas.height - drawnHeight) / 2, drawnWidth, drawnHeight);
        context.filter = "none";
      }
      drawCaption(context, captions, videoTime, translationEnabled, targetLanguage, captionStyle, canvas.width, canvas.height);
      if (voiceGain && voiceover) {
        const inRange = videoTime >= voiceover.start && videoTime <= voiceover.start + voiceover.duration;
        voiceGain.gain.value = inRange ? 1 : 0;
        if (inRange && !voiceStarted) {
          voiceStarted = true;
          if (voiceAudio && voiceAudio.currentTime < videoTime - voiceover.start) {
            voiceAudio.currentTime = videoTime - voiceover.start;
          }
        }
      }
      onProgress(Math.min(99, Math.max(0, ((videoTime - trimStart) / (trimEnd - trimStart)) * 100)));
      if (videoTime >= trimEnd || video.ended) {
        if (recorder.state === "recording") recorder.stop();
        return;
      }
      animationId = requestAnimationFrame(drawFrame);
    };

    void (async () => {
      try {
        await audioContext.resume();
        await video.play();
        if (voiceAudio && voiceover && trimEnd > voiceover.start) {
          if (trimStart < voiceover.start) voiceAudio.currentTime = 0;
          await voiceAudio.play();
        }
        recorder.start(250);
        animationId = requestAnimationFrame(drawFrame);
      } catch (error) {
        if (recorder.state === "recording") recorder.stop();
        else {
          cleanup();
          reject(error instanceof Error ? error : new Error("Could not play this video for rendering."));
        }
      }
    })();
  });
}
