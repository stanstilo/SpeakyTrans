import type { RecordedVideo, RecordedVideoEdits } from "../types";

type StoredRecording = Omit<RecordedVideo, "previewUrl" | "sourcePreviewUrl" | "edits">;
type StoredRecordingEdits = RecordedVideoEdits & { recordingId: string };
/** A picture of a recording's edited version. It can be made again, so this is only a cache. */
export type StoredEditedPreview = { recordingId: string; key: string; poster: Blob };

const DATABASE_NAME = "speakytrans-recordings";
const DATABASE_VERSION = 3;
const RECORDINGS_STORE = "recordings";
const EDITS_STORE = "recording-edits";
const PREVIEWS_STORE = "edited-previews";

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser does not support persistent video storage."));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    let settled = false;
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(RECORDINGS_STORE)) {
        request.result.createObjectStore(RECORDINGS_STORE, { keyPath: "id" });
      }
      if (!request.result.objectStoreNames.contains(EDITS_STORE)) {
        request.result.createObjectStore(EDITS_STORE, { keyPath: "recordingId" });
      }
      if (!request.result.objectStoreNames.contains(PREVIEWS_STORE)) {
        request.result.createObjectStore(PREVIEWS_STORE, { keyPath: "recordingId" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (settled) database.close();
      else {
        settled = true;
        resolve(database);
      }
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error("Could not open browser video storage."));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error("Browser video storage is blocked. Close other SpeakyTrans tabs and retry."));
    };
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser video storage transaction was aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Browser video storage transaction failed."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Browser video storage request failed."));
  });
}

function toStoredRecording(recording: RecordedVideo): StoredRecording {
  return {
    id: recording.id,
    blob: recording.blob,
    ...(recording.sourceBlob ? { sourceBlob: recording.sourceBlob } : {}),
    ...(recording.originalSource ? { originalSource: recording.originalSource } : {}),
    ...(recording.characterSwap ? { characterSwap: recording.characterSwap } : {}),
    ...(recording.voiceFit ? { voiceFit: recording.voiceFit } : {}),
    ...(recording.captions ? { captions: recording.captions } : {}),
    ...(recording.captionStyle ? { captionStyle: recording.captionStyle } : {}),
    ...(recording.videoFilter ? { videoFilter: recording.videoFilter } : {}),
    ...(recording.durationSeconds !== undefined ? { durationSeconds: recording.durationSeconds } : {}),
    ...(recording.recordingSource ? { recordingSource: recording.recordingSource } : {}),
    ...(recording.orientation ? { orientation: recording.orientation } : {}),
    createdAt: recording.createdAt,
  };
}

export function revokeRecordingUrls(recording: RecordedVideo) {
  URL.revokeObjectURL(recording.previewUrl);
  if (recording.sourcePreviewUrl) URL.revokeObjectURL(recording.sourcePreviewUrl);
}

function restoreRecording(recording: StoredRecording, edits?: RecordedVideoEdits): RecordedVideo {
  const previewUrl = URL.createObjectURL(recording.blob);
  try {
    return {
      ...recording,
      ...(edits ? { edits } : {}),
      previewUrl,
      ...(recording.sourceBlob ? { sourcePreviewUrl: URL.createObjectURL(recording.sourceBlob) } : {}),
    };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  }
}

export async function loadSavedRecordings(): Promise<RecordedVideo[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction([RECORDINGS_STORE, EDITS_STORE], "readonly");
    const completed = waitForTransaction(transaction);
    const storedRequest = requestResult(transaction.objectStore(RECORDINGS_STORE).getAll() as IDBRequest<StoredRecording[]>);
    const editsRequest = requestResult(transaction.objectStore(EDITS_STORE).getAll() as IDBRequest<StoredRecordingEdits[]>);
    const [stored, storedEdits] = await Promise.all([storedRequest, editsRequest]);
    await completed;

    const editsByRecordingId = new Map(storedEdits.map(({ recordingId, ...edits }) => [recordingId, edits]));
    const restored: RecordedVideo[] = [];
    try {
      stored
        .sort((first, second) => second.createdAt - first.createdAt)
        .forEach((recording) => restored.push(restoreRecording(recording, editsByRecordingId.get(recording.id))));
      return restored;
    } catch (error) {
      restored.forEach(revokeRecordingUrls);
      throw error;
    }
  } finally {
    database.close();
  }
}

async function write(stores: string[], change: (transaction: IDBTransaction) => void): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(stores, "readwrite");
    const completed = waitForTransaction(transaction);
    change(transaction);
    await completed;
  } finally {
    database.close();
  }
}

/** Saves the user's own work. If the browser is out of space, stored previews are given up to make room. */
async function writeWork(stores: string[], change: (transaction: IDBTransaction) => void): Promise<void> {
  try {
    await write(stores, change);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
    await write([PREVIEWS_STORE], (transaction) => transaction.objectStore(PREVIEWS_STORE).clear());
    await write(stores, change);
  }
}

export function saveRecording(recording: RecordedVideo): Promise<void> {
  return writeWork([RECORDINGS_STORE], (transaction) => {
    transaction.objectStore(RECORDINGS_STORE).put(toStoredRecording(recording));
  });
}

export function saveRecordingEdits(recordingId: string, edits: RecordedVideoEdits): Promise<void> {
  return writeWork([EDITS_STORE], (transaction) => {
    transaction.objectStore(EDITS_STORE).put({ recordingId, ...edits } satisfies StoredRecordingEdits);
  });
}

/** Stores a recording as it was first made and removes its edits, both or neither. */
export function saveRevertedRecording(recording: RecordedVideo): Promise<void> {
  return write([RECORDINGS_STORE, EDITS_STORE, PREVIEWS_STORE], (transaction) => {
    transaction.objectStore(RECORDINGS_STORE).put(toStoredRecording(recording));
    transaction.objectStore(EDITS_STORE).delete(recording.id);
    transaction.objectStore(PREVIEWS_STORE).delete(recording.id);
  });
}

export function deleteSavedRecording(recordingId: string): Promise<void> {
  return write([RECORDINGS_STORE, EDITS_STORE, PREVIEWS_STORE], (transaction) => {
    transaction.objectStore(RECORDINGS_STORE).delete(recordingId);
    transaction.objectStore(EDITS_STORE).delete(recordingId);
    transaction.objectStore(PREVIEWS_STORE).delete(recordingId);
  });
}

export async function loadEditedPreviews(): Promise<StoredEditedPreview[]> {
  const database = await openDatabase();
  try {
    return await requestResult(database.transaction(PREVIEWS_STORE, "readonly")
      .objectStore(PREVIEWS_STORE).getAll() as IDBRequest<StoredEditedPreview[]>);
  } finally {
    database.close();
  }
}

export function saveEditedPreview(preview: StoredEditedPreview): Promise<void> {
  return write([PREVIEWS_STORE], (transaction) => {
    transaction.objectStore(PREVIEWS_STORE).put(preview);
  });
}
