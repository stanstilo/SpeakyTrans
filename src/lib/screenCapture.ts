export type RecordingSource = "camera" | "screen" | "screen-camera";
export type CameraCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type CameraBubblePosition = { x: number; y: number };
export const CAMERA_ZOOM_LEVELS = [1, 1.5, 2, 2.5] as const;
export type CameraZoom = (typeof CAMERA_ZOOM_LEVELS)[number];
export type VideoOrientation = "portrait" | "landscape";

export const RECORDING_SOURCES: { id: RecordingSource; label: string; description: string }[] = [
  { id: "camera", label: "Camera", description: "Camera and microphone" },
  { id: "screen", label: "Screen", description: "Screen, window, or tab with your microphone" },
  { id: "screen-camera", label: "Screen + camera", description: "Screen with your camera in a corner bubble" },
];

/** A capture error whose message is already written for the user. */
export class CaptureError extends Error {}

export function isScreenCaptureSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
}

/**
 * Calls `onTick` about `fps` times per second. Uses a worker timer because requestAnimationFrame and
 * window timers are paused or heavily throttled while the tab is in the background — which is exactly
 * when people screen-record another window.
 */
export function createFrameTicker(fps: number, onTick: () => void): () => void {
  const interval = Math.round(1000 / fps);
  try {
    const source = `let id = null;
      onmessage = (event) => {
        if (event.data === "stop") { clearInterval(id); close(); return; }
        id = setInterval(() => postMessage(0), ${interval});
      };`;
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = () => onTick();
    worker.postMessage("start");
    return () => {
      worker.postMessage("stop");
      worker.terminate();
    };
  } catch {
    const id = window.setInterval(onTick, interval);
    return () => window.clearInterval(id);
  }
}

async function playHidden(stream: MediaStream): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
  if (!video.videoWidth) {
    await new Promise<void>((resolve) => {
      video.addEventListener("resize", () => resolve(), { once: true });
      window.setTimeout(resolve, 1500);
    });
  }
  return video;
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

export type CaptureSession = {
  /** Clean video (no captions) plus mixed audio, including the camera bubble when selected. */
  stream: MediaStream;
  /** The live screen/camera stream shown in the editor preview. */
  previewStream: MediaStream;
  /** Webcam video used by the live, draggable preview bubble. */
  cameraStream: MediaStream | null;
  orientation: VideoOrientation;
  /** Fires when the user ends screen sharing from the browser's own "Stop sharing" control. */
  screenTrack: MediaStreamTrack | null;
  /** A non-fatal notice, e.g. recording without a microphone. */
  warning: string;
  stop: () => void;
};

function describeError(error: unknown, what: "screen" | "camera" | "microphone"): Error {
  if (error instanceof CaptureError) return error;
  const name = error instanceof Error ? error.name : "";
  if (what === "screen") {
    if (name === "NotAllowedError" || name === "AbortError") return new CaptureError("Screen sharing was cancelled. Choose a screen, window, or tab to record.");
    return new CaptureError(`Could not start screen capture${error instanceof Error ? `: ${error.message}` : "."}`);
  }
  if (name === "NotAllowedError") {
    return new CaptureError(what === "camera"
      ? "Camera or microphone permission was denied. Allow access in your browser and try again."
      : "Microphone permission was denied. Allow access in your browser and try again.");
  }
  if (name === "NotFoundError") return new CaptureError(what === "camera" ? "No camera was found. Connect a camera or choose Screen only." : "No microphone was found.");
  return new CaptureError(`Could not start the ${what}${error instanceof Error ? `: ${error.message}` : "."}`);
}

/**
 * Opens the camera, the screen, or the screen with a camera bubble. Bubble placement is read on each
 * frame so it can be repositioned while recording.
 */
export async function openCaptureSession(
  source: RecordingSource,
  getCameraCorner: () => CameraCorner,
  getCameraPosition: () => CameraBubblePosition | null,
  cameraZoom: CameraZoom = 1,
): Promise<CaptureSession> {
  const cleanups: (() => void)[] = [];
  const stop = () => {
    cleanups.splice(0).reverse().forEach((cleanup) => {
      try {
        cleanup();
      } catch {
        // Cleanup is best-effort.
      }
    });
  };
  const stopTracks = (stream: MediaStream) => () => stream.getTracks().forEach((track) => track.stop());

  try {
    if (source === "camera") {
      const camera = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }).catch((error: unknown) => {
        throw describeError(error, "camera");
      });
      cleanups.push(stopTracks(camera));
      if (cameraZoom === 1) {
        return { stream: camera, previewStream: camera, cameraStream: null, orientation: "portrait", screenTrack: null, warning: "", stop };
      }

      const cameraVideo = await playHidden(camera);
      cleanups.push(() => {
        cameraVideo.pause();
        cameraVideo.srcObject = null;
      });
      if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
        throw new CaptureError("The camera did not provide live video frames for zoom. Check camera permissions and try again.");
      }
      const scale = Math.min(1, 1920 / Math.max(cameraVideo.videoWidth, cameraVideo.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = even(cameraVideo.videoWidth * scale);
      canvas.height = even(cameraVideo.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new CaptureError("This browser could not apply the selected camera zoom.");

      const draw = () => {
        if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) return;
        const cropWidth = cameraVideo.videoWidth / cameraZoom;
        const cropHeight = cameraVideo.videoHeight / cameraZoom;
        const cropX = (cameraVideo.videoWidth - cropWidth) / 2;
        const cropY = (cameraVideo.videoHeight - cropHeight) / 2;
        context.drawImage(
          cameraVideo,
          cropX,
          cropY,
          cropWidth,
          cropHeight,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      };
      draw();
      cleanups.push(createFrameTicker(30, draw));
      const zoomedVideo = canvas.captureStream(30);
      cleanups.push(stopTracks(zoomedVideo));
      const stream = new MediaStream([...zoomedVideo.getVideoTracks(), ...camera.getAudioTracks()]);
      return { stream, previewStream: stream, cameraStream: null, orientation: "portrait", screenTrack: null, warning: "", stop };
    }

    if (!isScreenCaptureSupported()) throw new CaptureError("Screen recording isn't supported in this browser. Try a recent desktop Chrome, Edge, or Firefox.");
    const displayOptions: DisplayMediaStreamOptions & {
      monitorTypeSurfaces?: "include";
      surfaceSwitching?: "include";
    } = {
      video: { frameRate: { ideal: 30 } },
      audio: true,
      monitorTypeSurfaces: "include",
      surfaceSwitching: "include",
    };
    const display = await navigator.mediaDevices.getDisplayMedia(displayOptions).catch((error: unknown) => {
      throw describeError(error, "screen");
    });
    cleanups.push(stopTracks(display));
    const screenTrack = display.getVideoTracks()[0];
    if (!screenTrack) throw new CaptureError("The shared screen has no video.");

    let warning = "";
    let camera: MediaStream | null = null;
    if (source === "screen-camera") {
      camera = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: "user" },
        audio: true,
      }).catch((error: unknown) => {
        throw describeError(error, "camera");
      });
      cleanups.push(stopTracks(camera));
    } else {
      try {
        camera = await navigator.mediaDevices.getUserMedia({ audio: true });
        cleanups.push(stopTracks(camera));
      } catch {
        warning = "Your microphone isn't available, so only the shared screen's audio (if any) will be recorded.";
      }
    }

    // Mix the microphone with any tab/system audio the user chose to share.
    const micTracks = camera?.getAudioTracks() ?? [];
    const displayAudio = display.getAudioTracks();
    let audioTracks: MediaStreamTrack[] = [...micTracks, ...displayAudio];
    if (micTracks.length > 0 && displayAudio.length > 0 && typeof AudioContext !== "undefined") {
      const audioContext = new AudioContext();
      cleanups.push(() => void audioContext.close());
      const destination = audioContext.createMediaStreamDestination();
      audioContext.createMediaStreamSource(new MediaStream(micTracks)).connect(destination);
      audioContext.createMediaStreamSource(new MediaStream(displayAudio)).connect(destination);
      void audioContext.resume();
      audioTracks = destination.stream.getAudioTracks();
    }

    const screenVideo = await playHidden(new MediaStream([screenTrack]));
    cleanups.push(() => {
      screenVideo.pause();
      screenVideo.srcObject = null;
    });
    const settings = screenTrack.getSettings();
    const sourceWidth = screenVideo.videoWidth || settings.width || 1280;
    const sourceHeight = screenVideo.videoHeight || settings.height || 720;
    const orientation: VideoOrientation = sourceWidth >= sourceHeight ? "landscape" : "portrait";

    let videoTrack = screenTrack;
    const cameraTracks = camera?.getVideoTracks() ?? [];
    if (source === "screen-camera" && cameraTracks.length === 0) {
      throw new CaptureError("The camera did not provide a live video track. Check camera permissions and try again.");
    }
    if (source === "screen-camera" && cameraTracks.length > 0) {
      const cameraVideo = await playHidden(new MediaStream(cameraTracks));
      cleanups.push(() => {
        cameraVideo.pause();
        cameraVideo.srcObject = null;
      });
      if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
        throw new CaptureError("The camera did not provide live video frames. Check camera permissions and try again.");
      }
      const scale = Math.min(1, 1920 / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement("canvas");
      canvas.width = even(sourceWidth * scale);
      canvas.height = even(sourceHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new CaptureError("This browser could not combine the screen and camera.");

      const draw = () => {
        const { width, height } = canvas;
        context.fillStyle = "#111";
        context.fillRect(0, 0, width, height);
        if (screenVideo.videoWidth) {
          // Contain the screen (its size can change when a shared window is resized).
          const fit = Math.min(width / screenVideo.videoWidth, height / screenVideo.videoHeight);
          const drawnWidth = screenVideo.videoWidth * fit;
          const drawnHeight = screenVideo.videoHeight * fit;
          context.drawImage(screenVideo, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
        }
        if (!cameraVideo.videoWidth) return;
        const shortSide = Math.min(width, height);
        const diameter = Math.round(shortSide * 0.26);
        const margin = Math.round(shortSide * 0.035);
        const corner = getCameraCorner();
        const position = getCameraPosition();
        const maxX = width - diameter;
        const maxY = height - diameter;
        const x = position
          ? Math.round(Math.min(1, Math.max(0, position.x)) * maxX)
          : corner.endsWith("left") ? margin : maxX - margin;
        const y = position
          ? Math.round(Math.min(1, Math.max(0, position.y)) * maxY)
          : corner.startsWith("top") ? margin : maxY - margin;
        const radius = diameter / 2;
        context.save();
        context.beginPath();
        context.arc(x + radius, y + radius, radius, 0, Math.PI * 2);
        context.closePath();
        context.clip();
        const cover = Math.max(diameter / cameraVideo.videoWidth, diameter / cameraVideo.videoHeight);
        const camWidth = cameraVideo.videoWidth * cover;
        const camHeight = cameraVideo.videoHeight * cover;
        // Mirror the camera like a selfie view.
        context.translate(x + radius, y + radius);
        context.scale(-1, 1);
        context.drawImage(cameraVideo, -camWidth / 2, -camHeight / 2, camWidth, camHeight);
        context.restore();
        context.beginPath();
        context.arc(x + radius, y + radius, radius, 0, Math.PI * 2);
        context.lineWidth = Math.max(3, Math.round(shortSide * 0.006));
        context.strokeStyle = "rgba(255,255,255,.92)";
        context.stroke();
      };
      draw();
      cleanups.push(createFrameTicker(30, draw));
      const composed = canvas.captureStream(30);
      cleanups.push(stopTracks(composed));
      videoTrack = composed.getVideoTracks()[0];
    }

    const stream = new MediaStream([videoTrack, ...audioTracks]);
    const previewStream = source === "screen-camera"
      ? new MediaStream([screenTrack, ...audioTracks])
      : stream;
    const cameraStream = source === "screen-camera" && cameraTracks.length > 0
      ? new MediaStream(cameraTracks)
      : null;
    return { stream, previewStream, cameraStream, orientation, screenTrack, warning, stop };
  } catch (error) {
    stop();
    throw error instanceof CaptureError ? error : describeError(error, source === "camera" ? "camera" : "screen");
  }
}

/** Output canvas size for a recording: vertical 720×1280 for camera, otherwise the source shape (long side ≤ 1280). */
export function outputSize(sourceWidth: number, sourceHeight: number, keepSourceShape: boolean): { width: number; height: number } {
  if (!keepSourceShape || !sourceWidth || !sourceHeight) return { width: 720, height: 1280 };
  const scale = Math.min(1, 1280 / Math.max(sourceWidth, sourceHeight));
  return { width: even(sourceWidth * scale), height: even(sourceHeight * scale) };
}
