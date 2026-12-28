export async function extractAudioFromVideo(sourceUrl: string): Promise<Blob> {
  if (!("AudioContext" in window)) {
    throw new Error("This browser does not support audio extraction.");
  }
  if (!("MediaRecorder" in window)) {
    throw new Error("This browser does not support recording extracted audio.");
  }

  const mimeType = ["audio/webm;codecs=opus", "audio/mp4"]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    throw new Error("This browser does not support a compatible audio format.");
  }

  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = false;
  video.volume = 1;
  video.preload = "auto";
  video.playsInline = true;

  const audioContext = new AudioContext();
  const destination = audioContext.createMediaStreamDestination();
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  const source = audioContext.createMediaElementSource(video);
  source.connect(destination);
  source.connect(analyser);
  analyser.connect(silentGain).connect(audioContext.destination);

  const recorder = new MediaRecorder(destination.stream, { mimeType });
  const chunks: BlobPart[] = [];

  try {
    video.src = sourceUrl;
    video.load();

    const extractedAudio = new Promise<Blob>((resolve, reject) => {
      let settled = false;
      let hasAudibleSignal = false;
      let timeoutId = 0;
      let meterId = 0;
      const samples = new Float32Array(analyser.fftSize);

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        window.clearInterval(meterId);
        video.removeEventListener("loadedmetadata", onMetadata);
        video.removeEventListener("ended", onEnded);
        video.removeEventListener("error", onVideoError);
        recorder.removeEventListener("dataavailable", onData);
        recorder.removeEventListener("stop", onStop);
        recorder.removeEventListener("error", onRecorderError);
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
        if (!hasAudibleSignal) {
          reject(new Error("No audible audio was found in this video."));
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        if (!blob.size) {
          reject(new Error("The browser produced an empty audio track."));
          return;
        }
        resolve(blob);
      };

      const onMetadata = () => {
        if (video.duration === 0) {
          fail(new Error("This video has no playable duration."));
          return;
        }
        if (Number.isFinite(video.duration) && video.duration > 0) {
          window.clearTimeout(timeoutId);
          timeoutId = window.setTimeout(
            () => fail(new Error("Audio extraction timed out before the video finished playing.")),
            Math.max(30_000, video.duration * 2_000 + 20_000),
          );
        }
      };

      const onEnded = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };

      const onVideoError = () => {
        fail(new Error("Could not read the recorded video for audio extraction."));
      };

      const onRecorderError = () => {
        fail(new Error("The browser could not record the extracted audio."));
      };

      video.addEventListener("loadedmetadata", onMetadata);
      video.addEventListener("ended", onEnded, { once: true });
      video.addEventListener("error", onVideoError, { once: true });
      recorder.addEventListener("dataavailable", onData);
      recorder.addEventListener("stop", onStop, { once: true });
      recorder.addEventListener("error", onRecorderError, { once: true });
      timeoutId = window.setTimeout(
        () => fail(new Error("Timed out while opening the video for audio extraction.")),
        60 * 60 * 1_000,
      );

      try {
        const resumePromise = audioContext.resume();
        recorder.start(250);
        const playbackPromise = video.play();

        meterId = window.setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
          if (rms > 0.00001) hasAudibleSignal = true;
        }, 100);

        void resumePromise.catch((error: unknown) => {
          fail(error instanceof Error ? error : new Error("Could not start audio processing."));
        });
        void playbackPromise.catch((error: unknown) => {
          fail(error instanceof Error ? error : new Error("Could not play the video for audio extraction."));
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Could not start audio extraction."));
      }
    });

    return await extractedAudio;
  } catch (error) {
    if (error instanceof Error && error.name === "NotAllowedError") {
      throw new Error("The browser blocked video playback. Click Extract video audio or Transcribe video and try again.");
    }
    throw error;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    destination.stream.getTracks().forEach((track) => track.stop());
    await audioContext.close();
  }
}
