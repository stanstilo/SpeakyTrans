import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input,
  Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
  type InputAudioTrack,
} from "mediabunny";

const AUDIO_CHUNK_SECONDS = 20;

export type JoinedVideo = {
  blob: Blob;
  /** Where each video starts in the joined file, and how long it is. */
  parts: { start: number; duration: number }[];
};

/** Reads part of an audio track as one buffer. Doing this before resampling avoids clicks where decoded pieces meet. */
export async function readAudio(track: InputAudioTrack | null, from: number, length: number, rate: number): Promise<AudioBuffer> {
  const output = new AudioBuffer({ length: Math.max(1, Math.round(length * rate)), numberOfChannels: 2, sampleRate: rate });
  if (!track) return output;
  let joined: AudioBuffer | null = null;
  for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, from + length)) {
    joined ??= new AudioBuffer({ length: Math.max(1, Math.round(length * buffer.sampleRate)), numberOfChannels: 2, sampleRate: buffer.sampleRate });
    const position = Math.round((timestamp - from) * joined.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
      const piece = data.subarray(Math.max(0, -position), Math.max(0, joined.length - position));
      if (piece.length && position < joined.length) joined.copyToChannel(new Float32Array(piece), channel, Math.max(0, position));
    }
  }
  if (!joined) return output;
  if (joined.sampleRate === rate) return joined.length === output.length ? joined : output;
  const context = new OfflineAudioContext(2, output.length, rate);
  const source = context.createBufferSource();
  source.buffer = joined;
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}

/** Joins videos into one file on this device. The first video sets the picture size; the others are fitted inside it. */
export async function joinVideos(
  files: Blob[],
  signal: AbortSignal,
  onProgress: (percentage: number) => void,
): Promise<JoinedVideo> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("This browser can't add video clips. Try the latest Chrome or Edge.");
  }
  const inputs = files.map((file) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS }));
  let output: Output<Mp4OutputFormat, BufferTarget> | null = null;
  try {
    const sources = await Promise.all(inputs.map(async (input) => {
      const video = await input.getPrimaryVideoTrack();
      if (!video || !await video.canDecode()) throw new Error("This browser can't read one of the videos. Try an MP4 (H.264) or WebM file.");
      const audio = await input.getPrimaryAudioTrack();
      const duration = await input.computeDuration();
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("One of the videos has no playable length.");
      return { video, audio: audio && await audio.canDecode() ? audio : null, duration };
    }));
    const total = sources.reduce((sum, source) => sum + source.duration, 0);
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    const width = even(await sources[0].video.getDisplayWidth());
    const height = even(await sources[0].video.getDisplayHeight());
    const videoCodec = await getFirstEncodableVideoCodec(["avc", "vp9", "vp8"], { width, height });
    const rate = sources[0].audio && await sources[0].audio.getSampleRate() === 44100 ? 44100 : 48000;
    const audioCodec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: rate });
    if (!videoCodec || !audioCodec) throw new Error("This browser can't create the combined video.");

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("This browser can't create the combined video.");
    output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    // Frequent keyframes keep jumping between clips quick.
    const picture = new CanvasSource(canvas, { codec: videoCodec, bitrate: QUALITY_HIGH, keyFrameInterval: 1 });
    const sound = new AudioBufferSource({ codec: audioCodec, bitrate: QUALITY_HIGH });
    output.addVideoTrack(picture);
    output.addAudioTrack(sound);
    await output.start();

    const parts: JoinedVideo["parts"] = [];
    let start = 0;
    let reportedAt = 0;
    for (const source of sources) {
      const partStart = start;
      const writePicture = async () => {
        const sink = new CanvasSink(source.video, { width, height, fit: "contain", poolSize: 2 });
        let first = true;
        for await (const frame of sink.canvases()) {
          signal.throwIfAborted();
          if (frame.timestamp + frame.duration <= 0) continue;
          context.fillStyle = "#000";
          context.fillRect(0, 0, width, height);
          context.drawImage(frame.canvas, 0, 0);
          // A late first frame would leave the end of the previous clip on screen.
          const time = first ? 0 : Math.max(0, frame.timestamp);
          await picture.add(partStart + time, frame.duration, first ? { keyFrame: true } : undefined);
          first = false;
          // Reporting every frame would redraw the whole editor each time and slow the work down.
          if (performance.now() - reportedAt > 500) {
            reportedAt = performance.now();
            onProgress(Math.min(99, (partStart + time) / total * 100));
          }
        }
      };
      const writeSound = async () => {
        for (let at = 0; at < source.duration; at += AUDIO_CHUNK_SECONDS) {
          signal.throwIfAborted();
          await sound.add(await readAudio(source.audio, at, Math.min(AUDIO_CHUNK_SECONDS, source.duration - at), rate));
        }
      };
      await Promise.all([writePicture(), writeSound()]);
      parts.push({ start: partStart, duration: source.duration });
      start += source.duration;
    }
    await output.finalize();
    signal.throwIfAborted();
    const { buffer } = output.target;
    if (!buffer) throw new Error("The combined video came out empty.");
    return { blob: new Blob([buffer], { type: "video/mp4" }), parts };
  } catch (error) {
    if (output && output.state !== "finalized") await output.cancel().catch(() => undefined);
    throw error;
  } finally {
    inputs.forEach((input) => input.dispose());
  }
}
