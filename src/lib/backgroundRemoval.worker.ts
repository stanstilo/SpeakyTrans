import { pipeline, type BackgroundRemovalPipeline } from "@huggingface/transformers";

const MODEL = "Xenova/modnet";

let loading: Promise<BackgroundRemovalPipeline> | null = null;

function loadModel() {
  loading ??= pipeline("background-removal", MODEL) as Promise<BackgroundRemovalPipeline>;
  return loading.catch((error: unknown) => {
    loading = null;
    throw error;
  });
}

self.onmessage = async (event: MessageEvent<{ id: number; frame: ImageBitmap }>) => {
  const { id, frame } = event.data;
  try {
    const scale = Math.min(1, 512 / Math.max(frame.width, frame.height));
    const width = Math.max(1, Math.round(frame.width * scale));
    const height = Math.max(1, Math.round(frame.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare a frame for background removal.");
    context.drawImage(frame, 0, 0, width, height);

    const remover = await loadModel();
    const result = await remover(canvas);
    const output = Array.isArray(result) ? result[0] : result;
    if (!output || output.channels !== 4) {
      throw new Error("The background-removal model returned an unsupported mask.");
    }

    const data = new Uint8ClampedArray(output.data);
    self.postMessage({ id, data, width: output.width, height: output.height });
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : "The background-removal model could not process this frame.",
    });
  } finally {
    frame.close();
  }
};
