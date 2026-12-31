import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output,
  QUALITY_HIGH, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
} from "mediabunny";
import { readAudio, type JoinedVideo } from "./joinVideos";

export type TemplateClip = {
  file: Blob;
  kind: "video" | "photo";
  /** Where in the video to begin. */
  start: number;
};

const RATE = 48_000;
const PHOTO_FPS = 30;
/** Extra footage kept after each spot, so clips can still be made longer in Studio. */
const SPARE_SECONDS = 3;

/** Builds one video from clips and photos, each filling the frame for its spot. Runs on this device. */
export async function composeClips(
  clips: (TemplateClip & { seconds: number })[],
  size: { width: number; height: number },
  signal: AbortSignal,
  onProgress: (percentage: number) => void,
): Promise<JoinedVideo> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("This browser can't build templates. Try the latest Chrome or Edge.");
  }
  const { width, height } = size;
  const videoCodec = await getFirstEncodableVideoCodec(["avc", "vp9", "vp8"], { width, height });
  const audioCodec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: RATE });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!videoCodec || !audioCodec || !context) throw new Error("This browser can't create the template video.");

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const picture = new CanvasSource(canvas, { codec: videoCodec, bitrate: QUALITY_HIGH, keyFrameInterval: 1 });
  const sound = new AudioBufferSource({ codec: audioCodec, bitrate: QUALITY_HIGH });
  output.addVideoTrack(picture);
  output.addAudioTrack(sound);
  const total = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  const parts: JoinedVideo["parts"] = [];
  let start = 0;
  let finished = 0;
  let reportedAt = 0;
  const report = (seconds: number) => {
    if (performance.now() - reportedAt < 200) return;
    reportedAt = performance.now();
    onProgress(Math.min(99, (finished + seconds) / total * 100));
  };

  try {
    await output.start();
    for (const clip of clips) {
      signal.throwIfAborted();
      let duration = clip.seconds;
      if (clip.kind === "photo") {
        const image = await createImageBitmap(clip.file);
        const cover = Math.max(width / image.width, height / image.height);
        const frames = Math.ceil(duration * PHOTO_FPS);
        for (let frame = 0; frame < frames; frame += 1) {
          signal.throwIfAborted();
          // A slow zoom keeps photos from looking frozen.
          const scale = cover * (1 + 0.08 * frame / frames);
          context.drawImage(image, (width - image.width * scale) / 2, (height - image.height * scale) / 2, image.width * scale, image.height * scale);
          await picture.add(start + frame / PHOTO_FPS, 1 / PHOTO_FPS, frame === 0 ? { keyFrame: true } : undefined);
          report(frame / PHOTO_FPS);
        }
        duration = frames / PHOTO_FPS;
        image.close();
        await sound.add(await readAudio(null, 0, duration, RATE));
      } else {
        const input = new Input({ source: new BlobSource(clip.file), formats: ALL_FORMATS });
        try {
          const video = await input.getPrimaryVideoTrack();
          if (!video || !await video.canDecode()) throw new Error("This browser can't read one of the videos. Try an MP4 (H.264) or WebM file.");
          const audio = await input.getPrimaryAudioTrack();
          const available = Math.max(0.1, await input.computeDuration() - clip.start);
          duration = Math.max(clip.seconds, Math.min(available, clip.seconds + SPARE_SECONDS));
          const footage = Math.min(available, duration);
          let shown = 0;
          let first = true;
          for await (const frame of new CanvasSink(video, { width, height, fit: "cover", poolSize: 2 }).canvases(clip.start, clip.start + footage)) {
            signal.throwIfAborted();
            const time = first ? 0 : Math.max(shown, frame.timestamp - clip.start);
            context.drawImage(frame.canvas, 0, 0);
            const length = Math.max(0.001, Math.min(frame.duration || 1 / PHOTO_FPS, duration - time));
            await picture.add(start + time, length, first ? { keyFrame: true } : undefined);
            shown = time + length;
            first = false;
            report(Math.min(clip.seconds, time));
          }
          if (first) throw new Error("One of the videos has no picture at the chosen start.");
          // Footage that is too short holds its last frame until the spot ends.
          for (; duration - shown > 0.02; shown += 1 / PHOTO_FPS) {
            signal.throwIfAborted();
            await picture.add(start + shown, Math.min(1 / PHOTO_FPS, duration - shown));
          }
          await sound.add(await readAudio(audio && await audio.canDecode() ? audio : null, clip.start, duration, RATE));
        } finally {
          input.dispose();
        }
      }
      parts.push({ start, duration });
      start += duration;
      finished += clip.seconds;
    }
    await output.finalize();
    signal.throwIfAborted();
    const { buffer } = output.target;
    if (!buffer) throw new Error("The template video came out empty.");
    return { blob: new Blob([buffer], { type: "video/mp4" }), parts };
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined);
    throw error;
  }
}
