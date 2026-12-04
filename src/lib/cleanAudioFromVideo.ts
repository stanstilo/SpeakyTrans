import {
  GtcrnWorkletNode,
  loadGtcrn,
} from "@sapphi-red/web-noise-suppressor";
import gtcrnWasmUrl from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";
import gtcrnWorkletUrl from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";

function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timed out while opening the video for audio cleanup."));
    }, 30_000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Could not read the video for audio cleanup."));
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

function seekToStart(video: HTMLVideoElement): Promise<void> {
  if (video.currentTime === 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Could not seek to the beginning of the video for audio cleanup."));
    }, 10_000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Could not seek to the beginning of the video for audio cleanup."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = 0;
  });
}

function waitForPlayback(video: HTMLVideoElement, targetTime: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Video playback stalled while preparing audio cleanup."));
    }, 5_000);
    const interval = window.setInterval(() => {
      if (video.currentTime >= targetTime || video.ended || video.paused) {
        cleanup();
        resolve();
      }
    }, 50);
    const cleanup = () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  });
}

export async function cleanAudioFromVideo(
  sourceUrl: string,
  durationHint: number,
  onProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") {
    throw new Error("On-device audio cleanup requires AudioWorklet support in this browser.");
  }
  if (typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot save the cleaned audio track.");
  }

  const mimeType = ["audio/webm;codecs=opus", "audio/mp4"]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    throw new Error("This browser does not support a compatible cleaned-audio format.");
  }

  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.playsInline = true;
  video.src = sourceUrl;

  let audioContext: AudioContext | null = null;
  let processor: GtcrnWorkletNode | null = null;
  let destination: MediaStreamAudioDestinationNode | null = null;
  const throwIfAborted = () => {
    if (!signal?.aborted) return;
    const error = new Error("Audio cleanup was cancelled because the selected video changed.");
    error.name = "AbortError";
    throw error;
  };

  try {
    throwIfAborted();
    audioContext = new AudioContext({ sampleRate: 48_000 });
    if (audioContext.sampleRate !== 48_000) {
      throw new Error("This browser cannot run the on-device cleanup model at its required sample rate.");
    }

    const source = audioContext.createMediaElementSource(video);
    destination = audioContext.createMediaStreamDestination();

    // Start playback in the initiating user gesture so mobile browsers allow processing.
    const initialPlayback = video.play();
    let playbackError: unknown;
    void initialPlayback.catch((error: unknown) => {
      playbackError = error;
    });

    const [wasmBinary] = await Promise.all([
      loadGtcrn({ url: gtcrnWasmUrl }),
      waitForVideoMetadata(video),
    ]);
    throwIfAborted();
    if (playbackError) throw playbackError;
    if (!("audioWorklet" in audioContext)) {
      throw new Error("On-device audio cleanup requires AudioWorklet support in this browser.");
    }

    await audioContext.audioWorklet.addModule(gtcrnWorkletUrl);
    throwIfAborted();
    processor = new GtcrnWorkletNode(audioContext, { wasmBinary, maxChannels: 2 });
    source.connect(processor).connect(destination);
    await audioContext.resume();

    const duration = Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : durationHint;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("This video has no playable duration.");
    }

    if (video.ended || video.currentTime >= duration) await seekToStart(video);
    if (video.paused) await video.play();
    await waitForPlayback(video, Math.min(duration, video.currentTime + 0.4));
    throwIfAborted();
    video.pause();
    await seekToStart(video);

    const recorder = new MediaRecorder(destination.stream, { mimeType });
    const chunks: BlobPart[] = [];

    return await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      let timeoutId = 0;
      let progressId = 0;

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        window.clearInterval(progressId);
        video.removeEventListener("ended", onEnded);
        video.removeEventListener("error", onVideoError);
        recorder.removeEventListener("dataavailable", onData);
        recorder.removeEventListener("stop", onStop);
        recorder.removeEventListener("error", onRecorderError);
        processor?.removeEventListener("processorerror", onProcessorError);
        signal?.removeEventListener("abort", onAbort);
      };

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (recorder.state !== "inactive") recorder.stop();
        reject(error);
      };

      const onData = (event: BlobEvent) => {
        if (event.data.size) chunks.push(event.data);
      };

      const onStop = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        if (blob.size === 0) reject(new Error("The browser produced an empty cleaned-audio track."));
        else {
          onProgress(100);
          resolve(blob);
        }
      };

      const onEnded = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };

      const onVideoError = () => fail(new Error("The video could not be read while cleaning its audio."));
      const onRecorderError = () => fail(new Error("The browser could not save the cleaned audio."));
      const onProcessorError = () => fail(new Error("The on-device audio cleanup model stopped unexpectedly."));
      const onAbort = () => {
        const error = new Error("Audio cleanup was cancelled because the selected video changed.");
        error.name = "AbortError";
        fail(error);
      };

      video.addEventListener("ended", onEnded, { once: true });
      video.addEventListener("error", onVideoError, { once: true });
      recorder.addEventListener("dataavailable", onData);
      recorder.addEventListener("stop", onStop, { once: true });
      recorder.addEventListener("error", onRecorderError, { once: true });
      processor?.addEventListener("processorerror", onProcessorError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });

      timeoutId = window.setTimeout(
        () => fail(new Error("Audio cleanup timed out before the video finished playing.")),
        Math.max(30_000, duration * 2_000 + 20_000),
      );
      progressId = window.setInterval(() => {
        onProgress(Math.min(99, Math.max(0, (video.currentTime / duration) * 100)));
      }, 200);

      try {
        if (signal?.aborted) {
          onAbort();
          return;
        }
        recorder.start(250);
        void video.play().catch((error: unknown) => {
          fail(error instanceof Error ? error : new Error("Could not play the video for audio cleanup."));
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Could not start audio cleanup."));
      }
    });
  } catch (error) {
    if (error instanceof Error && error.name === "NotAllowedError") {
      throw new Error("The browser blocked video playback. Click Clean audio and try again.");
    }
    throw error;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    destination?.stream.getTracks().forEach((track) => track.stop());
    processor?.disconnect();
    processor?.destroy();
    if (audioContext && audioContext.state !== "closed") await audioContext.close();
  }
}
