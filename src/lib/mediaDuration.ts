const scans = new WeakMap<HTMLMediaElement, Promise<number>>();
/** Far past the end of any file, which makes the browser read up to the real end. */
const PAST_END = 1e7;
const MAX_INTERRUPTIONS = 10;

/** Resolves once the file is open and no length scan is moving it around, so it is safe to seek or start playing. */
export async function waitForDurationScan(media: HTMLMediaElement): Promise<void> {
  if (media.readyState < HTMLMediaElement.HAVE_METADATA && media.currentSrc && !media.error) {
    await new Promise<void>((resolve) => {
      const events = ["loadedmetadata", "error", "emptied"];
      const done = () => {
        events.forEach((name) => media.removeEventListener(name, done));
        resolve();
      };
      events.forEach((name) => media.addEventListener(name, done));
    });
  }
  await scans.get(media);
}

/**
 * MediaRecorder WebM files often report an Infinity duration until the browser scans to the end. Returns 0 if the
 * length can't be found or another file is loaded meanwhile.
 */
export async function resolveMediaDuration(media: HTMLMediaElement): Promise<number> {
  if (Number.isFinite(media.duration) && media.duration > 0) return media.duration;
  const running = scans.get(media);
  if (running) return running;
  const scan = scanDuration(media).finally(() => scans.delete(media));
  scans.set(media, scan);
  return scan;
}

function scanDuration(media: HTMLMediaElement): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    let scanTarget = 0;
    /** Where the element should be afterwards: the start, or wherever something else moved it during the scan. */
    let returnTo = 0;
    let interruptions = 0;
    const settle = (duration: number) => {
      settled = true;
      window.clearTimeout(timeout);
      media.removeEventListener("durationchange", onChange);
      media.removeEventListener("timeupdate", onChange);
      media.removeEventListener("seeking", onSeeking);
      media.removeEventListener("seeked", onChange);
      media.removeEventListener("emptied", onEmptied);
      resolve(duration);
    };
    const isAtScanTarget = () => Math.abs(media.currentTime - scanTarget) < 0.01;
    const seekPastEnd = () => {
      media.currentTime = PAST_END;
      scanTarget = media.currentTime;
    };
    const finish = (isTimeout = false) => {
      if (settled) return;
      let duration = Number.isFinite(media.duration) ? media.duration : 0;
      // Fallbacks for files that never report a duration: the seekable range, or where the seek landed.
      if (duration <= 0 && media.seekable.length > 0) {
        const end = media.seekable.end(media.seekable.length - 1);
        if (Number.isFinite(end) && end > 0 && end < 1e6) duration = end;
      }
      // After an interruption the position says where something else moved to, not where the file ends.
      if (duration <= 0 && !isTimeout && interruptions === 0 && media.currentTime > 0 && media.currentTime < 1e6) {
        duration = media.currentTime;
      }
      settle(duration);
      media.currentTime = returnTo;
    };
    const onChange = (event: Event) => {
      if (Number.isFinite(media.duration) && media.duration > 0) finish();
      else if (event.type === "seeked") {
        if (isAtScanTarget()) finish();
        // Browsers can get stuck when a jump past the end replaces another jump, so wait for that one first.
        else if (interruptions > 0 && interruptions <= MAX_INTERRUPTIONS) seekPastEnd();
        else finish();
      }
    };
    // Something else moved the video. Remember where to, and scan again once it is there.
    const onSeeking = () => {
      if (isAtScanTarget() || (Number.isFinite(media.duration) && media.duration > 0)) return;
      returnTo = media.currentTime;
      interruptions += 1;
    };
    const onEmptied = () => settle(0);
    const timeout = window.setTimeout(() => finish(true), 8000);
    media.addEventListener("durationchange", onChange);
    media.addEventListener("timeupdate", onChange);
    media.addEventListener("seeking", onSeeking);
    media.addEventListener("seeked", onChange);
    media.addEventListener("emptied", onEmptied);
    seekPastEnd();
  });
}
