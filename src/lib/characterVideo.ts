import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output,
  QUALITY_HIGH, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type InputAudioTrack,
} from "mediabunny";
import { FaceLandmarker, ImageSegmenter, type FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { characterCutout } from "./characters";
import { LANDMARK_COUNT, buildPoses, placeCharacter, type CharacterPose, type FaceReading, type Landmarks } from "./characterMotion";
import { chooseStance, performSpeech } from "./characterPerformance";
import { readMouth } from "./lipSync";
import { CharacterRenderer, MASK_SIZE, findHeadTop } from "./characterRenderer";
import { readAudio } from "./joinVideos";

const AUDIO_CHUNK_SECONDS = 20;
/** The longest side of the finished video. The character pictures don't hold more detail than this. */
const MAX_SIDE = 1920;
const TRACKING_SIDE = 960;
const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

export type VideoWork = { signal: AbortSignal; onProgress: (percentage: number) => void };

export async function openVideo(source: Blob) {
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !await video.canDecode()) throw new Error("This browser can't read the video. Try an MP4 (H.264) or WebM file.");
    const audio = await input.getPrimaryAudioTrack();
    const width = await video.getDisplayWidth();
    const height = await video.getDisplayHeight();
    const duration = await input.computeDuration();
    return { input, video, audio: audio && await audio.canDecode() ? audio : null, width, height, duration };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

/** Writes an MP4 from drawn frames and, when given, the sound of the original video. */
export async function writeVideo(
  canvas: HTMLCanvasElement, audio: InputAudioTrack | null, duration: number, signal: AbortSignal,
  drawFrames: (add: (time: number, length: number) => Promise<void>) => Promise<void>, bitrate: number | typeof QUALITY_HIGH = QUALITY_HIGH,
) {
  const videoCodec = await getFirstEncodableVideoCodec(["avc", "vp9", "vp8"], { width: canvas.width, height: canvas.height });
  const rate = 48_000;
  const audioCodec = audio && await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: rate });
  if (!videoCodec || (audio && !audioCodec)) throw new Error("This browser can't create the finished video. Try the latest Chrome or Edge.");
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const picture = new CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 1 });
  output.addVideoTrack(picture);
  const sound = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: QUALITY_HIGH }) : null;
  if (sound) output.addAudioTrack(sound);
  try {
    await output.start();
    let first = true;
    const writeSound = async () => {
      for (let at = 0; sound && at < duration; at += AUDIO_CHUNK_SECONDS) {
        signal.throwIfAborted();
        await sound.add(await readAudio(audio, at, Math.min(AUDIO_CHUNK_SECONDS, duration - at), rate));
      }
    };
    await Promise.all([
      drawFrames(async (time, length) => {
        signal.throwIfAborted();
        await picture.add(first ? 0 : Math.max(0, time), Math.max(0.001, length), first ? { keyFrame: true } : undefined);
        first = false;
      }),
      writeSound(),
    ]);
    if (first) throw new Error("The video has no picture.");
    await output.finalize();
    signal.throwIfAborted();
    if (!output.target.buffer) throw new Error("The finished video came out empty.");
    return new Blob([output.target.buffer], { type: "video/mp4" });
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined);
    throw error;
  }
}

function readLandmarks(result: FaceLandmarkerResult, width: number, height: number): Landmarks | null {
  const face = result.faceLandmarks[0];
  if (!face) return null;
  const points = new Float32Array(LANDMARK_COUNT * 3);
  for (let index = 0; index < LANDMARK_COUNT; index += 1) {
    points[index * 3] = face[index].x * width;
    points[index * 3 + 1] = face[index].y * height;
    points[index * 3 + 2] = face[index].z * width;
  }
  return points;
}

function readFace(result: FaceLandmarkerResult, time: number, width: number, height: number): FaceReading | null {
  const points = readLandmarks(result, width, height);
  if (!points) return null;
  const scores = new Map(result.faceBlendshapes[0]?.categories.map((item) => [item.categoryName, item.score]));
  const score = (name: string) => scores.get(name) ?? 0;
  return {
    time, points,
    blink: [score("eyeBlinkRight"), score("eyeBlinkLeft")],
    // "Right" is the speaker's own right, which is the left side of the picture.
    gaze: [
      (score("eyeLookInRight") + score("eyeLookOutLeft") - score("eyeLookOutRight") - score("eyeLookInLeft")) / 2,
      (score("eyeLookDownRight") + score("eyeLookDownLeft") - score("eyeLookUpRight") - score("eyeLookUpLeft")) / 2,
    ],
  };
}

async function loadPicture(id: string) {
  const response = await fetch(characterCutout(id));
  if (!response.ok) throw new Error("The character's picture could not be loaded. Check your connection and try again.");
  const image = await createImageBitmap(await response.blob());
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d", { willReadFrequently: true })?.drawImage(image, 0, 0);
  image.close();
  return canvas;
}

const wasm = { wasmLoaderPath, wasmBinaryPath };
const model = (file: string) => ({ modelAssetPath: `${import.meta.env.BASE_URL}models/${file}`, delegate: "GPU" as const });

/** The pose at `time`, or the nearest one when the face was out of sight. */
function poseFinder(poses: CharacterPose[]) {
  let index = 0;
  return (time: number) => {
    while (index + 1 < poses.length && Math.abs(poses[index + 1].time - time) <= Math.abs(poses[index].time - time)) index += 1;
    return poses[index];
  };
}

/**
 * Replaces the person in a video with a character that copies their head, eyes and lips, keeping the original sound.
 * Everything runs on this device.
 */
export async function createAnimatedCharacterVideo(source: Blob, characterId: string, { signal, onProgress }: VideoWork): Promise<{ blob: Blob; duration: number }> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("This browser can't create character videos. Try the latest Chrome or Edge.");
  }
  const opened = await openVideo(source);
  let landmarker: FaceLandmarker | null = null;
  let segmenter: ImageSegmenter | null = null;
  let renderer: CharacterRenderer | null = null;
  let reportedAt = 0;
  const report = (value: number) => {
    // Reporting every frame would redraw the whole editor each time and slow the work down.
    if (performance.now() - reportedAt < 400) return;
    reportedAt = performance.now();
    onProgress(Math.min(99, value));
  };
  try {
    const { video, audio, duration } = opened;
    const shrink = Math.min(1, MAX_SIDE / Math.max(opened.width, opened.height));
    const width = even(opened.width * shrink);
    const height = even(opened.height * shrink);
    const [picture, faceModel] = await Promise.all([
      loadPicture(characterId),
      FaceLandmarker.createFromOptions(wasm, { baseOptions: model("face_landmarker.task"), runningMode: "IMAGE", numFaces: 1, outputFaceBlendshapes: true }),
    ]);
    landmarker = faceModel;
    signal.throwIfAborted();
    const portrait = readPortrait(landmarker, picture);
    await landmarker.setOptions({ runningMode: "VIDEO" });

    // First pass: follow the face. Knowing the whole movement first lets it be smoothed without lagging behind.
    const trackScale = Math.min(1, TRACKING_SIDE / Math.max(width, height));
    const readings: FaceReading[] = [];
    let frames = 0;
    let clock = 0;
    for await (const frame of new CanvasSink(video, { width: even(width * trackScale), height: even(height * trackScale), fit: "fill", poolSize: 2 }).canvases()) {
      signal.throwIfAborted();
      frames += 1;
      clock = Math.max(clock + 1, Math.round(frame.timestamp * 1000));
      const reading = readFace(landmarker.detectForVideo(frame.canvas, clock), frame.timestamp, width, height);
      if (reading) readings.push(reading);
      report(frame.timestamp / duration * 35);
    }
    if (readings.length < Math.max(1, frames * 0.4)) {
      throw new Error("No clear face was found in enough of the video. Use a video where one person faces the camera, or choose “Follows the voice”.");
    }
    landmarker.close();
    landmarker = null;

    const poses = buildPoses(portrait, readings);
    const placement = placeCharacter(poses, portrait, picture.height, findHeadTop(picture), height);
    segmenter = await ImageSegmenter.createFromOptions(wasm, {
      baseOptions: model("selfie_segmenter.tflite"), runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false,
    });
    const activeSegmenter = segmenter;
    const activeRenderer = renderer = new CharacterRenderer(width, height, picture, portrait);
    const findPose = poseFinder(poses);
    const blob = await writeVideo(renderer.canvas, audio, duration, signal, async (add) => {
      let body: { x: number; y: number } | null = null;
      let lastTime = 0;
      let segmentClock = 0;
      const mask = new Float32Array(MASK_SIZE * MASK_SIZE);
      // The mask comes back at the size of the picture it was given.
      const small = document.createElement("canvas");
      small.width = MASK_SIZE;
      small.height = MASK_SIZE;
      const smallContext = small.getContext("2d", { alpha: false });
      if (!smallContext) throw new Error("The person in the video could not be cut out.");
      for await (const frame of new CanvasSink(video, { width, height, fit: "fill", poolSize: 2 }).canvases()) {
        signal.throwIfAborted();
        if (frame.timestamp + frame.duration <= 0) continue;
        const pose = findPose(frame.timestamp);
        segmentClock = Math.max(segmentClock + 1, Math.round(frame.timestamp * 1000));
        smallContext.drawImage(frame.canvas, 0, 0, MASK_SIZE, MASK_SIZE);
        activeSegmenter.segmentForVideo(small, segmentClock, (result) => {
          const found = result.confidenceMasks?.[0];
          if (found?.width !== MASK_SIZE || found.height !== MASK_SIZE) throw new Error("The person in the video could not be cut out.");
          mask.set(found.getAsFloat32Array());
        });
        // The body follows the head slowly, so small nods move the neck and not the shoulders.
        const follow: number = body ? 1 - Math.exp(-Math.max(0, frame.timestamp - lastTime) / 0.45) : 1;
        body = body ? { x: body.x + (pose.x - body.x) * follow, y: body.y + (pose.y - body.y) * follow } : { x: pose.x, y: pose.y };
        lastTime = frame.timestamp;
        activeRenderer.draw(frame.canvas, mask, pose, placement, body);
        await add(frame.timestamp, Math.min(frame.duration || 1 / 30, Math.max(0.001, duration - frame.timestamp)));
        report(35 + frame.timestamp / duration * 65);
      }
    });
    return { blob, duration };
  } finally {
    landmarker?.close();
    segmenter?.close();
    renderer?.dispose();
    opened.input.dispose();
  }
}

/** Finds the character's face in its own picture. */
function readPortrait(landmarker: FaceLandmarker, picture: HTMLCanvasElement) {
  const flat = document.createElement("canvas");
  flat.width = picture.width;
  flat.height = picture.height;
  const context = flat.getContext("2d");
  if (!context) throw new Error("The character's picture could not be read.");
  context.fillStyle = "#c8c8cb";
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(picture, 0, 0);
  const portrait = readLandmarks(landmarker.detect(flat), flat.width, flat.height);
  if (!portrait) throw new Error("The character's picture could not be prepared.");
  return portrait;
}

/** Cuts people out of frames. The returned mask is reused, so copy it to keep it. */
async function createCutter() {
  const segmenter = await ImageSegmenter.createFromOptions(wasm, {
    baseOptions: model("selfie_segmenter.tflite"), runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false,
  });
  const mask = new Float32Array(MASK_SIZE * MASK_SIZE);
  // The mask comes back at the size of the picture it was given.
  const small = document.createElement("canvas");
  small.width = MASK_SIZE;
  small.height = MASK_SIZE;
  const context = small.getContext("2d", { alpha: false });
  if (!context) throw new Error("The person in the video could not be cut out.");
  return {
    cut: (frame: CanvasImageSource) => {
      context.drawImage(frame, 0, 0, MASK_SIZE, MASK_SIZE);
      segmenter.segment(small, (result) => {
        const found = result.confidenceMasks?.[0];
        if (found?.width !== MASK_SIZE || found.height !== MASK_SIZE) throw new Error("The person in the video could not be cut out.");
        mask.set(found.getAsFloat32Array());
      });
      return mask;
    },
    close: () => segmenter.close(),
  };
}

/** Where the largest person stands in a mask, as shares of the frame, or null when it shows nobody. */
export function findPerson(mask: Float32Array): { x: number; top: number } | null {
  const rows = new Float32Array(MASK_SIZE);
  const columns = new Float32Array(MASK_SIZE);
  let area = 0;
  mask.forEach((value, index) => {
    if (value < 0.5) return;
    area += 1;
    rows[Math.floor(index / MASK_SIZE)] += 1;
    columns[index % MASK_SIZE] += 1;
  });
  if (area < mask.length * 0.03) return null;
  let best = { from: 0, to: 0, sum: 0 };
  for (let from = 0; from < MASK_SIZE; from += 1) {
    if (columns[from] < 3) continue;
    let sum = 0;
    let to = from;
    for (; to < MASK_SIZE && columns[to] >= 3; to += 1) sum += columns[to];
    if (sum > best.sum) best = { from, to, sum };
    from = to;
  }
  let weighted = 0;
  for (let column = best.from; column < best.to; column += 1) weighted += (column + 0.5) * columns[column];
  return { x: weighted / best.sum / MASK_SIZE, top: Math.max(0, rows.findIndex((count) => count >= 4)) / MASK_SIZE };
}

/**
 * Puts a character in the video that speaks from `speech` alone (one channel at 16 kHz, as long as the video).
 * The person in the video doesn't have to face the camera, or be there at all. Everything runs on this device.
 */
export async function createSpeakingCharacterVideo(
  source: Blob, characterId: string, speech: Float32Array, { signal, onProgress, allowSilence = false, shape }: VideoWork & { allowSilence?: boolean; shape?: number },
): Promise<{ blob: Blob; duration: number }> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("This browser can't create character videos. Try the latest Chrome or Edge.");
  }
  const mouth = readMouth(speech);
  if (!allowSilence && !mouth.open.some((value) => value > 0.1)) {
    throw new Error("No speech was found for the character to say. Add an AI voice, or use a video with someone speaking.");
  }
  const opened = await openVideo(source);
  let landmarker: FaceLandmarker | null = null;
  let cutter: Awaited<ReturnType<typeof createCutter>> | null = null;
  let renderer: CharacterRenderer | null = null;
  try {
    const { video, audio, duration } = opened;
    const shrink = Math.min(1, MAX_SIDE / Math.max(opened.width, opened.height));
    const width = even(opened.width * shrink);
    const height = even(opened.height * shrink);
    const [picture, faceModel, personCutter] = await Promise.all([
      loadPicture(characterId),
      FaceLandmarker.createFromOptions(wasm, { baseOptions: model("face_landmarker.task"), runningMode: "IMAGE", numFaces: 1 }),
      createCutter(),
    ]);
    landmarker = faceModel;
    const activeCutter = cutter = personCutter;
    signal.throwIfAborted();
    const portrait = readPortrait(landmarker, picture);

    // A few moments from the whole video show whether someone is in it, and where they usually are.
    const moments = Array.from({ length: 9 }, (_, index) => duration * (index + 0.5) / 9);
    const people: { x: number; top: number }[] = [];
    for await (const frame of new CanvasSink(video, { width: MASK_SIZE, height: MASK_SIZE, fit: "fill", poolSize: 1 }).canvasesAtTimestamps(moments)) {
      signal.throwIfAborted();
      const person = frame && findPerson(activeCutter.cut(frame.canvas));
      if (person) people.push(person);
    }
    const middle = (values: number[]) => [...values].sort((first, second) => first - second)[Math.floor(values.length / 2)];
    const person = people.length >= 3 ? { x: middle(people.map((item) => item.x)), top: middle(people.map((item) => item.top)) } : null;
    const stance = chooseStance(portrait, { width: picture.width, height: picture.height, headTop: findHeadTop(picture) }, { width, height }, person, shape);
    const perform = performSpeech(portrait, mouth, duration, stance, characterId);

    const activeRenderer = renderer = new CharacterRenderer(width, height, picture, portrait);
    const nobody = new Float32Array(MASK_SIZE * MASK_SIZE);
    let reportedAt = 0;
    const blob = await writeVideo(renderer.canvas, audio, duration, signal, async (add) => {
      for await (const frame of new CanvasSink(video, { width, height, fit: "fill", poolSize: 2 }).canvases()) {
        signal.throwIfAborted();
        if (frame.timestamp + frame.duration <= 0) continue;
        const { pose, body } = perform(Math.max(0, frame.timestamp));
        activeRenderer.draw(frame.canvas, person ? activeCutter.cut(frame.canvas) : nobody, pose, { size: 1, offsetY: 0 }, body);
        await add(frame.timestamp, Math.min(frame.duration || 1 / 30, Math.max(0.001, duration - frame.timestamp)));
        if (performance.now() - reportedAt > 400) {
          reportedAt = performance.now();
          onProgress(Math.min(99, frame.timestamp / duration * 100));
        }
      }
    });
    return { blob, duration };
  } finally {
    landmarker?.close();
    cutter?.close();
    renderer?.dispose();
    opened.input.dispose();
  }
}

/** The realistic swap is billed for every frame, so clips are sent at the rate the AI model works best with. */
export const REALISTIC_FRAME_RATE = 24;
export const REALISTIC_MAX_SECONDS = 60;

/** Makes a small, silent copy of the video to send to the realistic swap. The sound never leaves this device. */
export async function prepareRealisticClip(source: Blob, shortSide: 480 | 720, { signal, onProgress }: VideoWork): Promise<{ blob: Blob; duration: number }> {
  const opened = await openVideo(source);
  try {
    const { video, duration } = opened;
    if (duration > REALISTIC_MAX_SECONDS + 0.5) throw new Error(`The realistic swap works on videos up to ${REALISTIC_MAX_SECONDS} seconds. Use a shorter video or the animated character.`);
    const scale = Math.min(1, shortSide / Math.min(opened.width, opened.height));
    const canvas = document.createElement("canvas");
    canvas.width = even(opened.width * scale);
    canvas.height = even(opened.height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("The video could not be prepared.");
    const total = Math.max(1, Math.floor(duration * REALISTIC_FRAME_RATE));
    const times = Array.from({ length: total }, (_, index) => index / REALISTIC_FRAME_RATE);
    const blob = await writeVideo(canvas, null, duration, signal, async (add) => {
      let index = 0;
      for await (const frame of new CanvasSink(video, { width: canvas.width, height: canvas.height, fit: "fill", poolSize: 2 }).canvasesAtTimestamps(times)) {
        if (frame) context.drawImage(frame.canvas, 0, 0);
        await add(index / REALISTIC_FRAME_RATE, 1 / REALISTIC_FRAME_RATE);
        index += 1;
        onProgress(index / total * 100);
      }
    }, shortSide === 480 ? 2_000_000 : 3_000_000);
    return { blob, duration };
  } finally {
    opened.input.dispose();
  }
}

/** Puts the original sound back on a finished realistic swap, at the size and length of the original video. */
export async function restoreOriginalSound(swapped: Blob, original: Blob, { signal, onProgress }: VideoWork): Promise<{ blob: Blob; duration: number }> {
  const before = await openVideo(original);
  try {
    const after = await openVideo(swapped);
    try {
      const shrink = Math.min(1, MAX_SIDE / Math.max(before.width, before.height));
      const canvas = document.createElement("canvas");
      canvas.width = even(before.width * shrink);
      canvas.height = even(before.height * shrink);
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("The finished video could not be read.");
      // The swap can come back with a different frame rate; stretching it keeps the lips on the sound.
      const stretch = before.duration / after.duration;
      const blob = await writeVideo(canvas, before.audio, before.duration, signal, async (add) => {
        for await (const frame of new CanvasSink(after.video, { width: canvas.width, height: canvas.height, fit: "cover", poolSize: 2 }).canvases()) {
          context.drawImage(frame.canvas, 0, 0);
          await add(frame.timestamp * stretch, frame.duration * stretch);
          onProgress(frame.timestamp / after.duration * 100);
        }
      });
      return { blob, duration: before.duration };
    } finally {
      after.input.dispose();
    }
  } finally {
    before.input.dispose();
  }
}
