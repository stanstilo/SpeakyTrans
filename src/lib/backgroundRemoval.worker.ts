import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import { measureRoomShift, MOTION_SIZE, prepareMotionFrame, type MotionFrame } from "./cameraMotion";

/** Person segmentation built for close-up webcam and selfie video. Input and mask are both SIZE × SIZE. */
const MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
const SIZE = 256;

/** The last frame of each video being tracked, for steadying its outline and measuring camera movement. */
const previousFrames = new Map<number, { motion: MotionFrame; confidence: Float32Array }>();
const motionCanvas = new OffscreenCanvas(MOTION_SIZE, MOTION_SIZE);

/** Returns how likely each pixel is to be the person, from 0 to 1. The caller may change the result. */
type Segmenter = (frame: ImageBitmap) => Float32Array | Promise<Float32Array>;

let loading: Promise<Segmenter> | null = null;

async function createGpuSegmenter(): Promise<Segmenter> {
  const model = await ImageSegmenter.createFromOptions({ wasmLoaderPath, wasmBinaryPath } as Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, {
    baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
    canvas: new OffscreenCanvas(SIZE, SIZE),
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  let lastTimestamp = 0;
  return (frame) => {
    let confidence: Float32Array | null = null;
    lastTimestamp = Math.max(lastTimestamp + 1, performance.now()); // The model requires increasing times.
    model.segmentForVideo(frame, lastTimestamp, (result) => {
      const mask = result.confidenceMasks?.[0];
      if (mask?.width === SIZE && mask.height === SIZE) confidence = mask.getAsFloat32Array().slice();
    });
    if (!confidence) throw new Error("The background-removal model returned an unsupported mask.");
    return confidence;
  };
}

/** Runs the same model on the processor, for browsers without graphics acceleration. Slower. */
async function createCpuSegmenter(): Promise<Segmenter> {
  const { AutoModel, Tensor } = await import("@huggingface/transformers");
  const model = await AutoModel.from_pretrained("onnx-community/mediapipe_selfie_segmentation", { dtype: "fp32" });
  const context = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not prepare a frame for background removal.");
  return async (frame) => {
    context.drawImage(frame, 0, 0, SIZE, SIZE);
    const pixels = context.getImageData(0, 0, SIZE, SIZE).data;
    const count = SIZE * SIZE;
    const input = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      input[index] = pixels[index * 4] / 255;
      input[index + count] = pixels[index * 4 + 1] / 255;
      input[index + count * 2] = pixels[index * 4 + 2] / 255;
    }
    const output = await model({ pixel_values: new Tensor("float32", input, [1, 3, SIZE, SIZE]) }) as Record<string, { data: ArrayLike<number> }>;
    const mask = Object.values(output)[0]?.data;
    if (mask?.length !== count) throw new Error("The background-removal model returned an unsupported mask.");
    return Float32Array.from(mask);
  };
}

function loadModel() {
  loading ??= new OffscreenCanvas(1, 1).getContext("webgl2")
    ? createGpuSegmenter().catch(createCpuSegmenter)
    : createCpuSegmenter();
  return loading.catch((error: unknown) => {
    loading = null;
    throw error;
  });
}

self.onmessage = async (event: MessageEvent<{ id: number; frame: ImageBitmap; stream: number; continuous: boolean } | { endStream: number }>) => {
  if ("endStream" in event.data) {
    previousFrames.delete(event.data.endStream);
    return;
  }
  const { id, frame, stream, continuous } = event.data;
  try {
    const segment = await loadModel();
    const confidence = await segment(frame);
    const context = motionCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not prepare a frame for background removal.");
    context.drawImage(frame, 0, 0, MOTION_SIZE, MOTION_SIZE);
    const pixels = context.getImageData(0, 0, MOTION_SIZE, MOTION_SIZE).data;
    const previous = continuous ? previousFrames.get(stream) : undefined;
    if (previous) {
      // Average out small changes, which are flicker along the outline. Large ones are real movement.
      for (let index = 0; index < confidence.length; index += 1) {
        const change = previous.confidence[index] - confidence[index];
        confidence[index] += change * 0.5 * Math.max(0, 1 - Math.abs(change) / 0.3);
      }
    }
    const step = SIZE / MOTION_SIZE;
    const motionConfidence = new Float32Array(MOTION_SIZE * MOTION_SIZE);
    for (let index = 0; index < motionConfidence.length; index += 1) {
      motionConfidence[index] = confidence[(Math.floor(index / MOTION_SIZE) * SIZE + index % MOTION_SIZE) * step];
    }
    const motion = prepareMotionFrame(pixels, motionConfidence, MOTION_SIZE);
    const shift = previous ? measureRoomShift(previous.motion, motion) : null;
    previousFrames.set(stream, { motion, confidence });
    const roomShift = shift ? { x: shift.x / MOTION_SIZE, y: shift.y / MOTION_SIZE } : null;
    self.postMessage({ id, confidence, size: SIZE, roomShift });
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : "The background-removal model could not process this frame.",
    });
  } finally {
    frame.close();
  }
};
