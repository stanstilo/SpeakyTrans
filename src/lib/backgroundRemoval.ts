export type BackgroundMask = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

const replacementLayers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

type WorkerReply = {
  id: number;
  data?: Uint8ClampedArray;
  width?: number;
  height?: number;
  error?: string;
};

type PendingRequest = {
  resolve: (mask: BackgroundMask) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, PendingRequest>();

function failWorker(message: string) {
  pending.forEach((request) => request.reject(new Error(message)));
  pending.clear();
  worker?.terminate();
  worker = null;
}

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./backgroundRemoval.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const { id, data, width, height, error } = event.data;
      const request = pending.get(id);
      pending.delete(id);
      if (!request) return;
      if (error) request.reject(new Error(error));
      else if (!data || !width || !height) request.reject(new Error("The background-removal model returned an empty mask."));
      else request.resolve({ data, width, height });
    };
    worker.onerror = () => failWorker("The background-removal worker could not run.");
  }
  return worker;
}

export async function segmentVideoFrame(video: HTMLVideoElement): Promise<BackgroundMask> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser does not support the image processing required for background removal.");
  }
  const frame = await createImageBitmap(video);
  const id = ++nextId;
  try {
    return await new Promise<BackgroundMask>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        getWorker().postMessage({ id, frame }, [frame]);
      } catch (error) {
        pending.delete(id);
        frame.close();
        reject(error instanceof Error ? error : new Error("Could not send this video frame for background removal."));
      }
    });
  } catch (error) {
    if (pending.has(id)) pending.delete(id);
    throw error;
  }
}

export function createBackgroundMaskCanvas(mask: BackgroundMask): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = mask.width;
  canvas.height = mask.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create the background-removal mask.");
  context.putImageData(new ImageData(mask.data, mask.width, mask.height), 0, 0);
  return canvas;
}

export function drawBackgroundRemovedFrame(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  mask: HTMLCanvasElement | null,
  options: {
    width: number;
    height: number;
    contain?: boolean;
    filter?: string;
    zoom?: number;
    flipX?: boolean;
    flipY?: boolean;
    offsetX?: number;
    offsetY?: number;
    background?: HTMLImageElement | null;
  },
) {
  if (canvas.width !== options.width) canvas.width = options.width;
  if (canvas.height !== options.height) canvas.height = options.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create the background-removal preview.");
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return;

  const scale = (options.contain
    ? Math.min(options.width / video.videoWidth, options.height / video.videoHeight)
    : Math.max(options.width / video.videoWidth, options.height / video.videoHeight)) * (options.zoom ?? 1);
  const drawnWidth = video.videoWidth * scale;
  const drawnHeight = video.videoHeight * scale;
  const background = mask && options.background?.complete && options.background.naturalWidth
    ? options.background
    : null;
  let foregroundCanvas = canvas;
  let foregroundContext = context;
  if (background) {
    foregroundCanvas = replacementLayers.get(canvas) ?? document.createElement("canvas");
    if (foregroundCanvas.width !== options.width) foregroundCanvas.width = options.width;
    if (foregroundCanvas.height !== options.height) foregroundCanvas.height = options.height;
    replacementLayers.set(canvas, foregroundCanvas);
    const preparedContext = foregroundCanvas.getContext("2d");
    if (!preparedContext) throw new Error("Could not prepare the background replacement layer.");
    foregroundContext = preparedContext;
    foregroundContext.clearRect(0, 0, options.width, options.height);
  }
  const drawLayer = (target: CanvasRenderingContext2D, source: HTMLVideoElement | HTMLCanvasElement) => {
    target.drawImage(source, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);
  };

  foregroundContext.save();
  foregroundContext.translate(options.width / 2 + (options.offsetX ?? 0), options.height / 2 + (options.offsetY ?? 0));
  foregroundContext.scale((options.flipX ? -1 : 1), (options.flipY ? -1 : 1));
  foregroundContext.filter = options.filter ?? "none";
  drawLayer(foregroundContext, video);
  foregroundContext.filter = "none";
  if (mask) {
    foregroundContext.globalCompositeOperation = "destination-in";
    drawLayer(foregroundContext, mask);
  }
  foregroundContext.restore();
  if (background) {
    const backgroundScale = Math.max(options.width / background.naturalWidth, options.height / background.naturalHeight);
    const backgroundWidth = background.naturalWidth * backgroundScale;
    const backgroundHeight = background.naturalHeight * backgroundScale;
    context.drawImage(background, (options.width - backgroundWidth) / 2, (options.height - backgroundHeight) / 2, backgroundWidth, backgroundHeight);
    context.drawImage(foregroundCanvas, 0, 0, options.width, options.height);
  }
}
