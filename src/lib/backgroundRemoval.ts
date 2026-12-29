import { CameraSteadier, STEADY_ZOOM, type MotionShift } from "./cameraMotion";

type BackgroundMask = {
  /** How likely each pixel is to be the person, from 0 to 1, in a `size` × `size` grid. */
  confidence: Float32Array;
  size: number;
  /** How far the room moved since the previous frame, as a fraction of the frame, or null if unknown. */
  roomShift: MotionShift | null;
};

type WorkerReply = {
  id: number;
  confidence?: Float32Array;
  size?: number;
  roomShift?: MotionShift | null;
  error?: string;
};

type PendingRequest = {
  resolve: (mask: BackgroundMask) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextId = 0;
let nextStream = 0;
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
      const { id, confidence, size, roomShift, error } = event.data;
      const request = pending.get(id);
      pending.delete(id);
      if (!request) return;
      if (error) request.reject(new Error(error));
      else if (!confidence || !size) request.reject(new Error("The background-removal model returned an empty mask."));
      else request.resolve({ confidence, size, roomShift: roomShift ?? null });
    };
    worker.onerror = () => failWorker("The background-removal worker could not run.");
  }
  return worker;
}

async function segmentFrame(source: HTMLCanvasElement, stream: number, continuous: boolean): Promise<BackgroundMask> {
  const frame = await createImageBitmap(source);
  const id = ++nextId;
  return new Promise<BackgroundMask>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      getWorker().postMessage({ id, frame, stream, continuous }, [frame]);
    } catch (error) {
      pending.delete(id);
      frame.close();
      reject(error instanceof Error ? error : new Error("Could not send this video frame for background removal."));
    }
  });
}

const MODEL_INPUT_SIZE = 256;
/** A longer gap between frames means a seek or a cut, so camera movement cannot be compared across it. */
const MAX_MOTION_GAP_SECONDS = 0.35;

function resizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

/** Frames closer together than this are skipped, so 60 fps video does not double the work. */
const MIN_FRAME_GAP_MS = 25;
const MAX_QUEUED_FRAMES = 40;
/** Masks between these are blended, so more cutouts would only take graphics power away from the video. */
const MIN_CUTOUT_GAP_MS = 60;

const MIN_DELAY_SECONDS = 0.1;
const MAX_DELAY_SECONDS = 0.6;
let recentWaits: number[] = [];
let playbackDelay = 0.16;

/** The delay that nearly every recent frame would have needed to have its mask ready in time. */
function getNeededDelay(waits: number[], margin: number) {
  const sorted = [...waits].sort((first, second) => first - second);
  const wait = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  return Math.min(MAX_DELAY_SECONDS, Math.max(MIN_DELAY_SECONDS, wait / 1000 + margin));
}

function recordWait(milliseconds: number) {
  recentWaits.push(milliseconds);
  if (recentWaits.length > 40) recentWaits.shift();
  if (recentWaits.length < 10) return;
  const needed = getNeededDelay(recentWaits, 0.03);
  // Every change is briefly audible, so ignore small ones and only shorten the delay between plays.
  if (needed > playbackDelay + 0.02) playbackDelay = needed;
}

/**
 * How far cutout previews run behind the video, in seconds. Showing every frame this much later leaves time
 * to cut it out, so playback stays smooth. The sound must be held back by the same amount.
 */
export function getPlaybackDelay() {
  return playbackDelay;
}

/** Call when playback starts: shortens the delay if this device turned out to be faster than expected. */
export function settlePlaybackDelay() {
  if (recentWaits.length < 10) return;
  const needed = getNeededDelay(recentWaits, 0.03);
  if (needed < playbackDelay - 0.03) playbackDelay = needed;
}

type QueuedFrame = { canvas: HTMLCanvasElement; at: number; time: number; scene: number };
type FrameMask = { at: number; time: number; scene: number; confidence: Float32Array; size: number; correction: MotionShift };

/**
 * Cuts the person out of a video.
 *
 * Cutouts take longer than a video frame lasts, so while the video plays every frame is queued and only some
 * are sent to the model. `present` shows the queue slightly late, giving each frame a mask blended from the
 * cutouts before and after it. A frame is never shown without a later mask: an outdated one would let the
 * original background show around anyone who moves.
 */
export class ForegroundTracker {
  /** The cutout chosen by the last `present`, or null until the first one is ready. */
  cutout: HTMLCanvasElement | null = null;
  /** Where to move `cutout`, as a fraction of the frame, to cancel camera shake in that same frame. */
  correction: MotionShift = { x: 0, y: 0 };
  /** How long the last cutout took, in milliseconds. */
  lastDuration = 0;
  private readonly steadier = new CameraSteadier();
  private readonly stream = ++nextStream;
  private frames: QueuedFrame[] = [];
  private masks: FrameMask[] = [];
  private readonly pool: HTMLCanvasElement[] = [];
  private readonly maskCanvas = document.createElement("canvas");
  private maskPixels: ImageData | null = null;
  private readonly modelInput = document.createElement("canvas");
  private readonly probe = document.createElement("canvas");
  private current: Promise<boolean> | null = null;
  private requestedTime = -1;
  private generation = 0;
  /** Increases with every seek, because masks cannot be blended across a jump. */
  private scene = 0;
  private shown: QueuedFrame | null = null;
  private watching = false;
  private failed = false;
  private readonly listeners = new Set<(error: Error | null) => void>();

  constructor(private readonly video: HTMLVideoElement, private readonly maxSide = 1920) {}

  /** Whether at least one cutout is finished. */
  get ready() {
    return this.masks.length > 0 || this.cutout !== null;
  }

  /** Calls `listener` after every request, with the error if it failed. Returns an unsubscribe function. */
  subscribe(listener: (error: Error | null) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Call after a seek: it can change the frame without changing the time, and starts a new scene. */
  invalidate() {
    this.requestedTime = -1;
    this.scene += 1;
  }

  /** Forgets everything, for example because the video element loaded another file. */
  reset() {
    this.generation += 1;
    this.scene += 1;
    this.cutout = null;
    this.shown = null;
    this.frames = [];
    this.masks = [];
    this.pool.length = 0;
    this.requestedTime = -1;
    this.failed = false;
    worker?.postMessage({ endStream: this.stream });
  }

  /** Starts a cutout of the current frame unless one is running or the video moved less than `minInterval` seconds. */
  request(minInterval: number): Promise<boolean> | null {
    const { video } = this;
    if (this.current || video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return null;
    if (this.requestedTime >= 0 && Math.abs(video.currentTime - this.requestedTime) < minInterval) return null;
    this.requestedTime = video.currentTime;
    this.failed = false;
    return this.start(this.processCurrentFrame());
  }

  /** Waits for a cutout of the frame the video is showing now. */
  async capture() {
    while (this.current) await this.current.catch(() => undefined);
    this.invalidate();
    await this.request(0);
  }

  /**
   * Updates `cutout` and `correction` to the frame the video showed `delay` seconds ago.
   * With no delay, uses the newest frame that has its own mask. Call on every animation frame while playing.
   */
  present(delay: number) {
    if (!this.video.paused) this.watch();
    else if (delay > 0) this.processNewestFrame(); // The last frames still need a mask after them.
    const target = delay > 0 ? performance.now() - delay * 1000 : Number.POSITIVE_INFINITY;
    let chosen: QueuedFrame | null = null;
    let next: FrameMask | undefined;
    for (let index = this.frames.length - 1; index >= 0 && !chosen; index -= 1) {
      const frame = this.frames[index];
      if (frame.at > target && this.cutout) continue;
      next = this.masks.find((mask) => mask.scene === frame.scene && mask.at >= frame.at);
      if (next) chosen = frame;
    }
    if (!chosen || !next || chosen === this.shown) return;
    let previous = next;
    for (const mask of this.masks) if (mask.scene === chosen.scene && mask.at <= chosen.at) previous = mask;

    const span = next.at - previous.at;
    const mix = span > 0 ? (chosen.at - previous.at) / span : 1;
    this.compose(chosen.canvas, previous, next, mix);
    this.correction = {
      x: previous.correction.x + (next.correction.x - previous.correction.x) * mix,
      y: previous.correction.y + (next.correction.y - previous.correction.y) * mix,
    };
    this.shown = chosen;
    const { at } = chosen;
    while (this.frames.length && this.frames[0].at < at) this.release(this.frames.shift()!);
    this.masks = this.masks.filter((mask) => mask.at >= previous.at);
  }

  private compose(frame: HTMLCanvasElement, previous: FrameMask, next: FrameMask, mix: number) {
    const { maskCanvas } = this;
    const { size } = next;
    resizeCanvas(maskCanvas, size, size);
    const maskContext = maskCanvas.getContext("2d");
    this.cutout ??= document.createElement("canvas");
    resizeCanvas(this.cutout, frame.width, frame.height);
    const context = this.cutout.getContext("2d");
    if (!context || !maskContext) throw new Error("Could not create the background-removal mask.");
    if (this.maskPixels?.width !== size) this.maskPixels = new ImageData(size, size);
    const { data } = this.maskPixels;
    const first = previous.confidence;
    const second = next.confidence;
    for (let index = 0; index < second.length; index += 1) {
      const confidence = first[index] + (second[index] - first[index]) * mix;
      // Drop faint background guesses and firm up the person, keeping a soft edge between them.
      const t = Math.min(1, Math.max(0, (confidence - 0.35) / 0.45));
      data[index * 4 + 3] = t * t * (3 - 2 * t) * 255;
    }
    maskContext.putImageData(this.maskPixels, 0, 0);
    context.globalCompositeOperation = "copy";
    context.drawImage(frame, 0, 0);
    context.globalCompositeOperation = "destination-in";
    context.imageSmoothingQuality = "high";
    context.drawImage(maskCanvas, 0, 0, frame.width, frame.height);
  }

  /** Queues the next frame the playing video shows. */
  private watch() {
    const { video } = this;
    if (this.watching || this.failed) return;
    if (typeof video.requestVideoFrameCallback !== "function") {
      this.queuePlayingFrame();
      return;
    }
    this.watching = true;
    video.requestVideoFrameCallback(() => {
      this.watching = false;
      if (video.paused || this.failed) return;
      this.queuePlayingFrame();
      this.watch();
    });
  }

  private queuePlayingFrame() {
    const { video } = this;
    if (video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
    const last = this.frames[this.frames.length - 1];
    if (last && (performance.now() - last.at < MIN_FRAME_GAP_MS || (last.scene === this.scene && last.time === video.currentTime))) return;
    const frame = this.grab();
    if (!this.ready && !this.hasPicture(frame)) {
      this.frames.pop();
      return;
    }
    this.processNewestFrame();
  }

  /** Keeps the model busy with the newest frame that has no mask yet. */
  private processNewestFrame() {
    const frame = this.frames[this.frames.length - 1];
    if (this.current || this.failed || !frame) return;
    const last = this.masks[this.masks.length - 1];
    if (last && last.at >= frame.at) return;
    if (last && last.scene === frame.scene && frame.at - last.at < MIN_CUTOUT_GAP_MS && !this.video.paused) return;
    this.requestedTime = frame.time;
    void this.start(this.process(frame)).catch(() => undefined); // Reported to the listeners.
  }

  private start(work: Promise<boolean>) {
    const run = work.finally(() => { this.current = null; });
    this.current = run;
    const notify = (error: Error | null) => [...this.listeners].forEach((listener) => listener(error));
    run.then(() => {
      if (!this.video.paused || this.frames.length > 1) this.processNewestFrame();
      notify(null);
    }, (error: unknown) => {
      this.requestedTime = -1; // Let the same frame be tried again.
      this.failed = true;
      notify(error instanceof Error ? error : new Error("Could not separate the person from the background."));
    });
    return run;
  }

  /** Copies the frame the video is showing into the queue. */
  private grab(): QueuedFrame {
    const { video } = this;
    const canvas = this.pool.pop() ?? document.createElement("canvas");
    const scale = Math.min(1, this.maxSide / Math.max(video.videoWidth, video.videoHeight));
    resizeCanvas(canvas, Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare a frame for background removal.");
    context.globalCompositeOperation = "copy";
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = { canvas, at: performance.now(), time: video.currentTime, scene: this.scene };
    this.frames.push(frame);
    if (this.frames.length > MAX_QUEUED_FRAMES) this.release(this.frames.shift()!);
    return frame;
  }

  private release(frame: QueuedFrame) {
    if (this.pool.length < 4) this.pool.push(frame.canvas);
  }

  /** Whether the centre of a frame has any content. */
  private hasPicture({ canvas }: QueuedFrame) {
    resizeCanvas(this.probe, 1, 1);
    const context = this.probe.getContext("2d", { willReadFrequently: true });
    if (!context) return true;
    context.globalCompositeOperation = "copy";
    context.drawImage(canvas, canvas.width / 2, canvas.height / 2, 1, 1, 0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3] > 0;
  }

  private async processCurrentFrame() {
    const { generation } = this;
    let frame = this.grab();
    // Just after loading, a video can report that it is ready while still drawing as fully transparent.
    for (let attempt = 0; attempt < 40 && !this.ready && !this.hasPicture(frame); attempt += 1) {
      this.frames = this.frames.filter((item) => item !== frame);
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      if (generation !== this.generation) return false;
      frame = this.grab();
    }
    return this.process(frame);
  }

  /** Resolves to false when the result was discarded by `reset`. */
  private async process(frame: QueuedFrame): Promise<boolean> {
    if (typeof createImageBitmap !== "function") {
      throw new Error("This browser does not support the image processing required for background removal.");
    }
    const { generation, modelInput } = this;
    resizeCanvas(modelInput, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
    const inputContext = modelInput.getContext("2d");
    if (!inputContext) throw new Error("Could not prepare a frame for background removal.");
    inputContext.globalCompositeOperation = "copy";
    inputContext.drawImage(frame.canvas, 0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);

    const last = this.masks[this.masks.length - 1];
    const elapsed = last && last.scene === frame.scene ? frame.time - last.time : -1;
    const continuous = elapsed >= 0 && elapsed <= MAX_MOTION_GAP_SECONDS;
    const startedAt = performance.now();
    const { confidence, size, roomShift } = await segmentFrame(modelInput, this.stream, continuous);
    if (generation !== this.generation) return false;
    const now = performance.now();
    this.lastDuration = now - startedAt;
    if (continuous) {
      this.steadier.update(roomShift ?? { x: 0, y: 0 }, elapsed);
      if (now - last.at < 2000) recordWait(now - last.at);
    } else this.steadier.reset();
    this.masks.push({ at: frame.at, time: frame.time, scene: frame.scene, confidence, size, correction: this.steadier.correction });
    if (this.masks.length > MAX_QUEUED_FRAMES) this.masks.shift();
    return true;
  }
}

/** Draws a video or cutout over an optional replacement background. A null source draws the background alone. */
export function drawForegroundFrame(
  canvas: HTMLCanvasElement,
  source: HTMLVideoElement | HTMLCanvasElement | null,
  options: {
    width: number;
    height: number;
    contain?: boolean;
    filter?: string;
    /** Set for cutouts: the tracker's correction that keeps the person steady when the camera shakes. */
    correction?: MotionShift | null;
    background?: HTMLImageElement | null;
  },
) {
  const { width, height, background } = options;
  resizeCanvas(canvas, width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create the background-removal preview.");
  context.clearRect(0, 0, width, height);
  // Effects and colour changes apply to the whole picture, so the person and the new background match.
  context.filter = options.filter ?? "none";
  if (background?.complete && background.naturalWidth) {
    const scale = Math.max(width / background.naturalWidth, height / background.naturalHeight);
    const drawnWidth = background.naturalWidth * scale;
    const drawnHeight = background.naturalHeight * scale;
    context.drawImage(background, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
  }
  context.filter = "none";
  if (!source) return;
  const isVideo = source instanceof HTMLVideoElement;
  if (isVideo && source.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const sourceWidth = isVideo ? source.videoWidth : source.width;
  const sourceHeight = isVideo ? source.videoHeight : source.height;
  if (!sourceWidth || !sourceHeight) return;

  const scale = options.contain
    ? Math.min(width / sourceWidth, height / sourceHeight)
    : Math.max(width / sourceWidth, height / sourceHeight);
  const zoom = options.correction ? STEADY_ZOOM : 1;
  const drawnWidth = sourceWidth * scale * zoom;
  const drawnHeight = sourceHeight * scale * zoom;
  context.save();
  context.filter = options.filter ?? "none";
  context.drawImage(
    source,
    (width - drawnWidth) / 2 + (options.correction?.x ?? 0) * drawnWidth,
    (height - drawnHeight) / 2 + (options.correction?.y ?? 0) * drawnHeight,
    drawnWidth,
    drawnHeight,
  );
  context.restore();
}
