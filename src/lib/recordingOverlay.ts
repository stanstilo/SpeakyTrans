import type { CameraBubblePosition, CameraCorner } from "./screenCapture";

type DocumentPictureInPictureApi = {
  window: Window | null;
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
};

export type RecordingOverlayHandle = {
  setCameraStream: (stream: MediaStream | null) => void;
  setStatus: (status: "idle" | "starting" | "recording" | "paused" | "stopping") => void;
  close: () => void;
};

type RecordingOverlayOptions = {
  cameraStream: MediaStream | null;
  cameraCorner: CameraCorner;
  cameraPosition: CameraBubblePosition | null;
  onCameraPositionChange: (position: CameraBubblePosition) => void;
  onClose: () => void;
  onError: (message: string) => void;
};

function getDocumentPictureInPicture(): DocumentPictureInPictureApi | undefined {
  return (window as Window & { documentPictureInPicture?: DocumentPictureInPictureApi }).documentPictureInPicture;
}

function defaultPosition(corner: CameraCorner): CameraBubblePosition {
  return {
    x: corner.endsWith("left") ? 0 : 1,
    y: corner.startsWith("top") ? 0 : 1,
  };
}

function buildOverlay(windowRef: Window, options: RecordingOverlayOptions): RecordingOverlayHandle {
  const documentRef = windowRef.document;
  documentRef.title = "SpeakyTrans recording overlay";
  documentRef.documentElement.style.cssText = "height:100%;margin:0;overflow:hidden;width:100%;";
  documentRef.body.style.cssText = "height:100%;margin:0;overflow:hidden;width:100%;";
  documentRef.body.replaceChildren();

  const style = documentRef.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }
    body { background: #100e15; color: #fff; font: 12px Arial, sans-serif; }
    #surface { background: radial-gradient(circle at 50% 40%, #302744, #100e15 72%); height: 100%; inset: 0; overflow: hidden; position: fixed; }
    #camera { aspect-ratio: 1; background: #211d28; border: 3px solid rgba(255,255,255,.92); border-radius: 50%; box-shadow: 0 3px 14px rgba(0,0,0,.5); cursor: grab; object-fit: cover; position: absolute; touch-action: none; user-select: none; width: min(68vw, 190px); z-index: 2; }
    #camera:active { cursor: grabbing; }
    #camera[hidden] { display: none; }
    #camera-empty { align-items: center; aspect-ratio: 1; background: #211d28; border: 2px solid #51485f; border-radius: 50%; color: #c9c1d5; display: flex; font-size: 11px; justify-content: center; position: absolute; text-align: center; width: min(68vw, 190px); z-index: 1; }
    #camera-empty[hidden] { display: none; }
    #heading { color: #e9e3f2; font-size: 10px; font-weight: 700; left: 10px; position: absolute; right: 10px; text-align: center; top: 10px; }
    #hint { bottom: 42px; color: #c5bdce; font-size: 9px; left: 10px; position: absolute; right: 10px; text-align: center; }
    #badge { align-items: center; background: rgba(36,31,43,.96); border: 1px solid #62596c; border-radius: 20px; bottom: 9px; color: #e9e3f2; display: flex; font-size: 10px; font-weight: 700; gap: 7px; justify-content: center; left: 10px; min-height: 25px; padding: 4px 10px; position: absolute; right: 10px; }
    #badge-dot { background: #9c91a9; border-radius: 50%; height: 7px; width: 7px; }
    #border { border: 3px solid transparent; border-radius: 11px; inset: 0; pointer-events: none; position: fixed; transition: border-color .12s ease; z-index: 5; }
    #surface[data-status="recording"] #border { border-color: #ef4444; }
    #surface[data-status="recording"] #badge { background: rgba(91,24,31,.96); border-color: #ef4444; }
    #surface[data-status="recording"] #badge-dot { animation: pulse 1s infinite; background: #ff414b; }
    #surface[data-status="paused"] #badge { background: rgba(93,67,22,.96); border-color: #c89b42; }
    #surface[data-status="paused"] #badge-dot { background: #f0bf50; }
    @keyframes pulse { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { #surface[data-status="recording"] #badge-dot { animation: none; } }
  `;
  documentRef.head.append(style);

  const surface = documentRef.createElement("main");
  surface.id = "surface";
  surface.dataset.status = "idle";
  const heading = documentRef.createElement("div");
  heading.id = "heading";
  heading.textContent = "SpeakyTrans · Screen + camera";
  const camera = documentRef.createElement("video");
  camera.id = "camera";
  camera.autoplay = true;
  camera.muted = true;
  camera.playsInline = true;
  camera.setAttribute("aria-label", "Draggable webcam preview");
  const empty = documentRef.createElement("div");
  empty.id = "camera-empty";
  empty.textContent = "Camera is connecting…";
  const hint = documentRef.createElement("div");
  hint.id = "hint";
  hint.textContent = "Drag the camera bubble to reposition it. Popup fallback may not stay above other apps.";
  const badge = documentRef.createElement("div");
  badge.id = "badge";
  const badgeDot = documentRef.createElement("span");
  badgeDot.id = "badge-dot";
  const badgeText = documentRef.createElement("span");
  badge.append(badgeDot, badgeText);
  const border = documentRef.createElement("div");
  border.id = "border";
  surface.append(heading, camera, empty, hint, badge, border);
  documentRef.body.append(surface);

  let position = options.cameraPosition ?? defaultPosition(options.cameraCorner);
  let drag: { pointerId: number; x: number; y: number; left: number; top: number } | null = null;
  let closed = false;

  const layoutCamera = () => {
    const bounds = surface.getBoundingClientRect();
    const cameraBounds = camera.getBoundingClientRect();
    const maxLeft = Math.max(0, bounds.width - cameraBounds.width);
    const maxTop = Math.max(0, bounds.height - cameraBounds.height);
    camera.style.left = `${Math.max(0, Math.min(maxLeft, position.x * maxLeft))}px`;
    camera.style.top = `${Math.max(0, Math.min(maxTop, position.y * maxTop))}px`;
    empty.style.left = `${Math.max(0, Math.min(maxLeft, position.x * maxLeft))}px`;
    empty.style.top = `${Math.max(0, Math.min(maxTop, position.y * maxTop))}px`;
  };

  const setCameraStream = (stream: MediaStream | null) => {
    if (camera.srcObject === stream) return;
    camera.pause();
    camera.srcObject = stream;
    camera.hidden = !stream;
    empty.hidden = Boolean(stream);
    if (stream) {
      void camera.play().catch((error: unknown) => {
        options.onError(error instanceof Error
          ? `Could not display the floating camera: ${error.message}`
          : "Could not display the floating camera.");
      });
    }
    layoutCamera();
  };

  const setStatus = (status: "idle" | "starting" | "recording" | "paused" | "stopping") => {
    surface.dataset.status = status;
    badgeText.textContent = status === "recording"
      ? "RECORDING"
      : status === "paused"
        ? "PAUSED"
        : status === "starting"
          ? "STARTING"
          : status === "stopping"
            ? "SAVING"
            : "READY";
  };

  camera.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const bounds = camera.getBoundingClientRect();
    const surfaceBounds = surface.getBoundingClientRect();
    event.preventDefault();
    camera.setPointerCapture(event.pointerId);
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: bounds.left - surfaceBounds.left,
      top: bounds.top - surfaceBounds.top,
    };
  });
  camera.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const bounds = surface.getBoundingClientRect();
    const cameraBounds = camera.getBoundingClientRect();
    const maxLeft = Math.max(0, bounds.width - cameraBounds.width);
    const maxTop = Math.max(0, bounds.height - cameraBounds.height);
    const left = Math.max(0, Math.min(maxLeft, drag.left + event.clientX - drag.x));
    const top = Math.max(0, Math.min(maxTop, drag.top + event.clientY - drag.y));
    position = { x: maxLeft ? left / maxLeft : 0, y: maxTop ? top / maxTop : 0 };
    layoutCamera();
    options.onCameraPositionChange(position);
  });
  const stopDrag = (event: PointerEvent) => {
    if (drag?.pointerId === event.pointerId) drag = null;
  };
  camera.addEventListener("pointerup", stopDrag);
  camera.addEventListener("pointercancel", stopDrag);
  camera.addEventListener("lostpointercapture", stopDrag);
  windowRef.addEventListener("resize", layoutCamera);
  windowRef.addEventListener("pagehide", () => {
    if (closed) return;
    closed = true;
    options.onClose();
  }, { once: true });

  layoutCamera();
  setCameraStream(options.cameraStream);

  return {
    setCameraStream,
    setStatus,
    close: () => {
      if (closed) return;
      closed = true;
      camera.pause();
      camera.srcObject = null;
      windowRef.removeEventListener("resize", layoutCamera);
      if (!windowRef.closed) windowRef.close();
      options.onClose();
    },
  };
}

export async function openRecordingOverlay(options: RecordingOverlayOptions): Promise<RecordingOverlayHandle> {
  const pictureInPicture = getDocumentPictureInPicture();
  if (pictureInPicture) {
    try {
      const pictureWindow = pictureInPicture.window ?? await pictureInPicture.requestWindow({ width: 260, height: 310 });
      return buildOverlay(pictureWindow, options);
    } catch (error) {
      const fallbackWindow = window.open("", "speakytrans-recording-overlay", "popup=yes,width=260,height=310,resizable=yes");
      if (fallbackWindow) return buildOverlay(fallbackWindow, options);
      throw new Error(error instanceof Error
        ? `Could not open the always-on-top camera overlay: ${error.message}`
        : "Could not open the always-on-top camera overlay. Allow pop-up windows and try again.");
    }
  }

  const fallbackWindow = window.open("", "speakytrans-recording-overlay", "popup=yes,width=260,height=310,resizable=yes");
  if (!fallbackWindow) {
    throw new Error("This browser does not support Document Picture-in-Picture and blocked the floating overlay window. Allow pop-ups and open the overlay again.");
  }
  return buildOverlay(fallbackWindow, options);
}
