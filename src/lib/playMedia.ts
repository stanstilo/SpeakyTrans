/**
 * Starts audio or video. If it is paused, or given another file, before it has properly started, the browser reports
 * the start as failed ("interrupted by a call to pause()"). That is expected, for example when a short transition ends
 * early, so it isn't treated as an error. Real failures still reject.
 */
export async function playMedia(media: HTMLMediaElement): Promise<void> {
  try {
    await media.play();
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}
