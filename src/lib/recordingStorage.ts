import type { RecordedVideo } from "../types";

type StoredRecording = Omit<RecordedVideo, "previewUrl" | "sourcePreviewUrl">;

const DATABASE_NAME = "speakytrans-recordings";
const DATABASE_VERSION = 1;
const RECORDINGS_STORE = "recordings";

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

function restoreRecording(recording: StoredRecording): RecordedVideo {
  const previewUrl = URL.createObjectURL(recording.blob);
  try {
    return {
      ...recording,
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
    const transaction = database.transaction(RECORDINGS_STORE, "readonly");
    const completed = waitForTransaction(transaction);
    const stored = await requestResult(transaction.objectStore(RECORDINGS_STORE).getAll() as IDBRequest<StoredRecording[]>);
    await completed;

    const restored: RecordedVideo[] = [];
    try {
      stored
        .sort((first, second) => second.createdAt - first.createdAt)
        .forEach((recording) => restored.push(restoreRecording(recording)));
      return restored;
    } catch (error) {
      restored.forEach(revokeRecordingUrls);
      throw error;
    }
  } finally {
    database.close();
  }
}

export async function saveRecording(recording: RecordedVideo): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(RECORDINGS_STORE, "readwrite");
    const completed = waitForTransaction(transaction);
    transaction.objectStore(RECORDINGS_STORE).put(toStoredRecording(recording));
    await completed;
  } finally {
    database.close();
  }
}

export async function deleteSavedRecording(recordingId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(RECORDINGS_STORE, "readwrite");
    const completed = waitForTransaction(transaction);
    transaction.objectStore(RECORDINGS_STORE).delete(recordingId);
    await completed;
  } finally {
    database.close();
  }
}
