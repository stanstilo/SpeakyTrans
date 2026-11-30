export async function createVideoThumbnail(videoBlob: Blob): Promise<Blob> {
  const objectUrl = URL.createObjectURL(videoBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  try {
    await new Promise<void>((resolve, reject) => {
      let timeoutId = 0;
      const finish = (error?: Error) => {
        window.clearTimeout(timeoutId);
        video.removeEventListener("loadeddata", onLoadedData);
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("error", onError);
        if (error) reject(error);
        else resolve();
      };
      const onSeeked = () => finish();
      const onError = () => finish(new Error("Could not read a video frame to create the social preview image."));
      const onLoadedData = () => {
        const seekTo = Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(1, video.duration / 2)
          : 0;
        if (seekTo === video.currentTime) {
          finish();
          return;
        }
        video.addEventListener("seeked", onSeeked, { once: true });
        video.currentTime = seekTo;
      };

      timeoutId = window.setTimeout(
        () => finish(new Error("Timed out while creating the social preview image.")),
        15000,
      );
      video.addEventListener("loadeddata", onLoadedData, { once: true });
      video.addEventListener("error", onError, { once: true });
      video.src = objectUrl;
      video.load();
    });

    if (!video.videoWidth || !video.videoHeight) {
      throw new Error("This recording has no video frame available for a social preview.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the social preview image in this browser.");

    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    context.fillStyle = "#17151c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);

    const thumbnail = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!thumbnail) throw new Error("Could not encode the social preview image.");
    return thumbnail;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
