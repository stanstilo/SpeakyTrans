import { CanvasSink } from "mediabunny";
import { openVideo, writeVideo, type VideoWork } from "./characterVideo";
import { measureLoudness } from "./syncVoiceover";
import { pictureAt, type PicturePoint, type QuietRange } from "./pictureTiming";
import { readSpeech } from "./transcribe";

const MAX_SIDE = 3840;
const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/** Where nobody speaks in the video. Empty when there is always some sound, such as music. */
export async function findQuiet(source: Blob): Promise<QuietRange[]> {
  const rate = 16_000;
  const samples = await readSpeech(source, rate).catch((error: unknown) => {
    console.warn("The video's sound could not be read, so the mouth is matched by caption times only:", error);
    return new Float32Array();
  });
  const { levels, threshold } = measureLoudness(samples, rate);
  const quiet: QuietRange[] = [];
  let start = -1;
  for (let frame = 0; frame <= levels.length; frame += 1) {
    const silent = frame < levels.length && levels[frame] <= threshold;
    if (silent && start < 0) start = frame;
    if (!silent && start >= 0) {
      if (frame - start >= 15) quiet.push({ start: start / 100, end: frame / 100 });
      start = -1;
    }
  }
  return quiet;
}

/** Makes a copy of the video whose picture follows `points`. The sound and length stay the same. Runs on this device. */
export async function retimePicture(source: Blob, points: PicturePoint[], { signal, onProgress }: VideoWork): Promise<{ blob: Blob; duration: number }> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("This browser can't match the picture to the voice. Try the latest Chrome or Edge.");
  }
  const { input, video, audio, duration, width, height } = await openVideo(source);
  try {
    const shrink = Math.min(1, MAX_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = even(width * shrink);
    canvas.height = even(height * shrink);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("The video could not be prepared.");
    const { averagePacketRate } = await video.computePacketStats(120);
    const frameRate = Math.max(15, Math.min(60, averagePacketRate || 30));
    const total = Math.max(1, Math.round(duration * frameRate));
    let reportedAt = 0;
    const blob = await writeVideo(canvas, audio, duration, signal, async (add) => {
      let next = 0;
      let previous: { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number } | null = null;
      const draw = async (until: number, current: { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number } | null) => {
        while (next < total) {
          const time = next / frameRate;
          const { from, speed } = pictureAt(points, time);
          if (from >= until) return;
          const shown = previous ?? current;
          if (!shown) return;
          context.drawImage(shown.canvas, 0, 0);
          // Slowed down, each frame would be held visibly long. Fading into the next one keeps the movement smooth.
          if (previous && current && speed < 0.7) {
            context.globalAlpha = Math.max(0, Math.min(1, (from - previous.timestamp) / (current.timestamp - previous.timestamp)));
            context.drawImage(current.canvas, 0, 0);
            context.globalAlpha = 1;
          }
          await add(time, 1 / frameRate);
          next += 1;
          if (performance.now() - reportedAt > 400) {
            reportedAt = performance.now();
            onProgress(Math.min(99, next / total * 100));
          }
        }
      };
      for await (const frame of new CanvasSink(video, { width: canvas.width, height: canvas.height, fit: "fill", poolSize: 3 }).canvases()) {
        signal.throwIfAborted();
        await draw(frame.timestamp, frame);
        previous = frame;
      }
      await draw(Infinity, null);
    });
    return { blob, duration };
  } finally {
    input.dispose();
  }
}
