export type VideoTranscodePhase = "preparing" | "converting";

export type VideoTranscodeProgress = {
  phase: VideoTranscodePhase;
  percentage: number;
};

class MemoryOutputWriter {
  private buffer = new Uint8Array(0);
  private size = 0;
  private position = 0;

  write(data: Uint8Array) {
    this.writeAt(data, this.position);
    this.position += data.length;
  }

  appendBufferByPosition(data: Uint8Array, position: number) {
    this.writeAt(data, position);
  }

  seek(position: number) {
    this.position = position;
  }

  close() {}

  toBlob() {
    if (this.size === 0) throw new Error("The video converter produced an empty file.");
    return new Blob([this.buffer.subarray(0, this.size)], { type: "video/webm" });
  }

  private writeAt(data: Uint8Array, position: number) {
    const requiredSize = position + data.length;
    if (requiredSize > this.buffer.length) {
      const capacity = Math.max(requiredSize, Math.max(65536, this.buffer.length * 2));
      const expanded = new Uint8Array(capacity);
      expanded.set(this.buffer);
      this.buffer = expanded;
    }

    this.buffer.set(data, position);
    this.size = Math.max(this.size, requiredSize);
  }
}

function abortError() {
  return new DOMException("Video conversion was canceled.", "AbortError");
}

export async function transcodeToBrowserCompatibleWebm(
  file: File,
  signal: AbortSignal,
  onProgress: (progress: VideoTranscodeProgress) => void,
): Promise<Blob> {
  Object.assign(globalThis, { CHEAP_DISABLE_THREAD: true });
  const { default: AVTranscoder } = await import("@libmedia/avtranscoder");
  const transcoder = new AVTranscoder({
    wasmBaseUrl: "https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@1.4.0/dist",
    onprogress: (_taskId, percentage) => {
      onProgress({ phase: "converting", percentage: Math.max(0, Math.min(100, percentage)) });
    },
  });
  const output = new MemoryOutputWriter();
  let taskId = "";
  let destroyPromise: Promise<void> | null = null;
  const destroy = () => {
    if (!destroyPromise) destroyPromise = transcoder.destroy();
    return destroyPromise;
  };
  let rejectAborted: ((error: DOMException) => void) | null = null;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    rejectAborted = reject;
  });
  void abortPromise.catch(() => undefined);
  const onAbort = () => {
    rejectAborted?.(abortError());
  };
  const ensureActive = () => {
    if (signal.aborted) throw abortError();
  };

  signal.addEventListener("abort", onAbort, { once: true });

  try {
    ensureActive();
    onProgress({ phase: "preparing", percentage: 0 });
    await transcoder.ready();
    ensureActive();

    taskId = await transcoder.addTask({
      input: { file, enableWebCodecs: false },
      startAtZero: true,
      output: {
        file: output,
        format: "webm",
        video: { codec: "vp8", pixfmt: "yuv420p", enableWebCodecs: false },
        audio: { codec: "opus" },
      },
    });
    ensureActive();

    let removeTaskListeners = () => undefined;
    const taskCompleted = new Promise<void>((resolve, reject) => {
      const onTaskEnded = (completedTaskId: string) => {
        if (completedTaskId === taskId) {
          removeTaskListeners();
          resolve();
        }
      };
      const onTaskError = (failedTaskId: string) => {
        if (failedTaskId === taskId) {
          removeTaskListeners();
          reject(new Error("The local converter could not decode or encode this video."));
        }
      };
      const onTaskAbort = () => removeTaskListeners();
      removeTaskListeners = () => {
        transcoder.off(AVTranscoder.Events.TASK_ENDED, onTaskEnded);
        transcoder.off(AVTranscoder.Events.TASK_ERROR, onTaskError);
        signal.removeEventListener("abort", onTaskAbort);
      };
      transcoder.on(AVTranscoder.Events.TASK_ENDED, onTaskEnded);
      transcoder.on(AVTranscoder.Events.TASK_ERROR, onTaskError);
      signal.addEventListener("abort", onTaskAbort, { once: true });
    });

    ensureActive();
    onProgress({ phase: "converting", percentage: 0 });
    await Promise.race([transcoder.startTask(taskId), abortPromise]);
    await Promise.race([taskCompleted, abortPromise]);
    ensureActive();
    return output.toBlob();
  } finally {
    signal.removeEventListener("abort", onAbort);
    try {
      await destroy();
    } catch (error) {
      if (!signal.aborted) throw error;
      console.error("Could not stop the local video converter cleanly.", error);
    }
  }
}
