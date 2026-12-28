import { getSupportedRecordingFormats } from "./videoFormats";
import { resolveMediaDuration } from "./renderEditedVideo";

export async function mergeVideos(files: File[]): Promise<Blob> {
  if (files.length < 2) throw new Error("Choose at least two video clips to merge.");
  if (typeof MediaRecorder === "undefined") throw new Error("Video merging is not supported in this browser.");
  const format = getSupportedRecordingFormats().find((item) => item.id === "webm");
  if (!format) throw new Error("This browser cannot create a video file for merging.");

  const videos = files.map(() => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    return video;
  });
  const urls = files.map((file) => URL.createObjectURL(file));
  const cleanup = () => {
    videos.forEach((video) => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    });
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
  try {
    await Promise.all(videos.map(async (video, index) => {
      video.src = urls[index];
      await new Promise<void>((resolve, reject) => {
        video.addEventListener("loadedmetadata", () => resolve(), { once: true });
        video.addEventListener("error", () => reject(new Error(`Could not open "${files[index].name}" for merging.`)), { once: true });
      });
    }));

    const first = videos[0];
    if (!first.videoWidth || !first.videoHeight) throw new Error("The selected clips do not contain playable video.");
    const scale = Math.min(1, 1280 / Math.max(first.videoWidth, first.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(first.videoWidth * scale / 2) * 2);
    canvas.height = Math.max(2, Math.round(first.videoHeight * scale / 2) * 2);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not create the video merging canvas.");
    const stream = canvas.captureStream(30);
    const audioContext = typeof window.AudioContext === "function" ? new window.AudioContext() : null;
    const audioDestination = audioContext?.createMediaStreamDestination();
    if (audioContext && audioDestination) {
      videos.forEach((video) => {
        audioContext.createMediaElementSource(video).connect(audioDestination);
      });
      audioDestination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    }

    const recorder = new MediaRecorder(stream, { mimeType: format.mimeType });
    const chunks: BlobPart[] = [];
    const recording = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error("The browser could not encode the merged video."));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || format.mimeType }));
    });
    await audioContext?.resume();
    recorder.start(250);

    try {
      for (const video of videos) {
        const duration = await resolveMediaDuration(video);
        if (!Number.isFinite(duration) || duration <= 0) throw new Error("A selected clip has no playable duration.");
        video.currentTime = 0;
        if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
          await new Promise<void>((resolve, reject) => {
            video.addEventListener("seeked", () => resolve(), { once: true });
            video.addEventListener("error", () => reject(new Error("Could not seek to the beginning of a selected clip.")), { once: true });
          });
        }
        await video.play();
        await new Promise<void>((resolve, reject) => {
          let frame = 0;
          const draw = () => {
            if (video.ended || video.paused) {
              cancelAnimationFrame(frame);
              resolve();
              return;
            }
            if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
              context.fillStyle = "#000";
              context.fillRect(0, 0, canvas.width, canvas.height);
              const fit = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
              const width = video.videoWidth * fit;
              const height = video.videoHeight * fit;
              context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
            }
            frame = requestAnimationFrame(draw);
          };
          video.addEventListener("error", () => reject(new Error("A selected clip stopped playing during the merge.")), { once: true });
          video.addEventListener("ended", () => resolve(), { once: true });
          frame = requestAnimationFrame(draw);
        });
      }
      recorder.stop();
    } catch (error) {
      if (recorder.state !== "inactive") recorder.stop();
      await recording.catch(() => undefined);
      throw error;
    } finally {
      stream.getTracks().forEach((track) => track.stop());
      await audioContext?.close();
    }
    const blob = await recording;
    if (!blob.size) throw new Error("The browser produced an empty merged video.");
    return blob;
  } finally {
    cleanup();
  }
}
