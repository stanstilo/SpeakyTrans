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
