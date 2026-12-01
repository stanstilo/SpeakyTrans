import type { RecordedVideo } from "../types";
import { createVideoThumbnail } from "./videoThumbnail";
import { supabase } from "./supabase";

export type HostedVideoLink = {
  id: string;
  path: string;
  thumbnailPath: string;
  videoUrl: string;
  thumbnailUrl: string;
  url: string;
  expiresAt: string;
};

type MultipartUpload = {
  uploadId: string;
};

type UploadedPart = {
  partNumber: number;
  etag: string;
};

export const MAX_SHARE_FILE_SIZE = 250 * 1024 * 1024;
const UPLOAD_PART_SIZE = 8 * 1024 * 1024;

function getWorkerUrl(path: string) {
  const workerUrl = import.meta.env.VITE_R2_WORKER_URL?.trim();
  if (!workerUrl) {
    throw new Error("R2 sharing is not configured. Set VITE_R2_WORKER_URL to your Cloudflare Worker URL.");
  }
  return new URL(path, `${workerUrl.replace(/\/+$/, "")}/`);
}

function getVideoFormat(recording: RecordedVideo) {
  const mimeType = recording.blob.type.toLowerCase().split(";")[0];
  if (mimeType === "video/mp4") return { mimeType, extension: "mp4" };
  if (mimeType === "video/webm") return { mimeType, extension: "webm" };
  throw new Error("This recording format can’t be shared. Export it as MP4 or WebM and try again.");
}

async function getUploadSession() {
  if (!supabase) {
    throw new Error("Hosted sharing is not configured. Add the Supabase URL and anon key to your environment.");
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Could not start a secure upload: ${sessionError.message}`);
  if (sessionData.session) return sessionData.session;

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) {
    throw new Error(`Could not start a secure upload: ${error.message}. Enable anonymous sign-ins in Supabase Auth.`);
  }
  if (!data.session) throw new Error("Supabase did not create an upload session. Please try again.");
  return data.session;
}

async function workerRequest(path: string, accessToken: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${accessToken}`);
  const url = getWorkerUrl(path);
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    throw new Error(`Could not reach the media server (${url.host}). Your network may be blocking it, or the app's origin isn't allowed by the Worker.`);
  }
  if (!response.ok) {
    let message = `Media service returned ${response.status}.`;
    const text = await response.text();
    try {
      const body = JSON.parse(text) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      if (text) message = text;
    }
    throw new Error(message);
  }
  return response;
}

async function workerJson<T>(path: string, accessToken: string, init: RequestInit = {}) {
  const response = await workerRequest(path, accessToken, init);
  return await response.json() as T;
}

function uploadPartWithProgress(
  path: string,
  accessToken: string,
  part: Blob,
  onProgress: (loaded: number) => void,
): Promise<UploadedPart> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = getWorkerUrl(path);
    } catch (error) {
      reject(error);
      return;
    }

    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("authorization", `Bearer ${accessToken}`);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.timeout = 120000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    request.onerror = () => reject(new Error("The video part could not be uploaded. Check your connection and retry."));
    request.ontimeout = () => reject(new Error("Uploading this video part timed out. Please try again."));
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        let message = `Video upload failed with status ${request.status}.`;
        try {
          const body = JSON.parse(request.responseText) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          if (request.responseText) message = request.responseText;
        }
        reject(new Error(message));
        return;
      }

      try {
        resolve(JSON.parse(request.responseText) as UploadedPart);
      } catch {
        reject(new Error("The media service returned an invalid upload response."));
      }
    };
    request.send(part);
  });
}

export async function uploadRecordingForSharing(
  recording: RecordedVideo,
  title: string,
  onProgress: (progress: number) => void,
): Promise<HostedVideoLink> {
  if (!supabase) {
    throw new Error("Hosted sharing is not configured. Add the Supabase URL and anon key to your environment.");
  }
  if (!crypto.randomUUID) throw new Error("Secure random IDs are unavailable in this browser. Use HTTPS and try again.");
  if (recording.blob.size > MAX_SHARE_FILE_SIZE) {
    throw new Error("Share videos must be 250 MiB or smaller. Export a smaller file and try again.");
  }

  getWorkerUrl("/");
  const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
  if (!projectUrl) throw new Error("Hosted sharing is not configured. Set VITE_SUPABASE_URL.");
  const { mimeType } = getVideoFormat(recording);
  const session = await getUploadSession();
  const shareId = crypto.randomUUID();
  const file = new File([recording.blob], `${shareId}.${mimeType === "video/mp4" ? "mp4" : "webm"}`, { type: mimeType });
  const thumbnail = await createVideoThumbnail(recording.blob);
  const shareUrl = new URL("/functions/v1/share", projectUrl);
  shareUrl.searchParams.set("id", shareId);

  let shareCreated = false;
  let reservationAttempted = false;
  let videoCompleted = false;
  let uploadId: string | null = null;
  let videoPath = "";
  let thumbnailPath = "";
  try {
    reservationAttempted = true;
    const { data: reservations, error: reservationError } = await supabase.rpc("reserve_video_share", {
      p_id: shareId,
      p_title: title,
      p_video_type: mimeType,
      p_video_size_bytes: recording.blob.size,
    });
    if (reservationError) throw new Error(`Could not reserve a public share link: ${reservationError.message}`);
    const share = reservations?.[0];
    if (!share) throw new Error("Could not reserve a public share link. Please try again.");
    shareCreated = true;
    videoPath = share.video_path;
    thumbnailPath = share.thumbnail_path;

    const upload = await workerJson<MultipartUpload>(`/api/shares/${shareId}/video/multipart`, session.access_token, {
      method: "POST",
    });
    uploadId = upload.uploadId;
    const parts: UploadedPart[] = [];

    for (let offset = 0, partNumber = 1; offset < file.size; offset += UPLOAD_PART_SIZE, partNumber += 1) {
      const part = file.slice(offset, Math.min(offset + UPLOAD_PART_SIZE, file.size));
      const uploaded = await uploadPartWithProgress(
        `/api/shares/${shareId}/video/part?uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`,
        session.access_token,
        part,
        (loaded) => onProgress(Math.round(((offset + loaded) / file.size) * 96)),
      );
      parts.push(uploaded);
      onProgress(Math.round((Math.min(offset + part.size, file.size) / file.size) * 96));
    }

    await workerJson(`/api/shares/${shareId}/video/complete?uploadId=${encodeURIComponent(uploadId)}`, session.access_token, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ parts }),
    });
    videoCompleted = true;

    await workerRequest(`/api/shares/${shareId}/thumbnail`, session.access_token, {
      method: "PUT",
      headers: { "content-type": "image/jpeg" },
      body: thumbnail,
    });
    onProgress(100);

    const workerUrl = getWorkerUrl("/");
    const videoUrl = new URL(`/media/${shareId}/video`, workerUrl).toString();
    const thumbnailUrl = new URL(`/media/${shareId}/thumbnail`, workerUrl).toString();
    return {
      id: share.id,
      path: videoPath,
      thumbnailPath,
      videoUrl,
      thumbnailUrl,
      url: shareUrl.toString(),
      expiresAt: share.expires_at,
    };
  } catch (error) {
    const cleanupErrors: string[] = [];
    const unreachable = error instanceof Error && error.message.startsWith("Could not reach the media server");
    if (unreachable) {
      // Nothing reached R2; just drop the reserved share record.
      await supabase.from("video_shares").delete().eq("id", shareId);
      throw error;
    }
    if (uploadId && !videoCompleted) {
      try {
        await workerRequest(
          `/api/shares/${shareId}/video/abort?uploadId=${encodeURIComponent(uploadId)}`,
          session.access_token,
          { method: "DELETE" },
        );
      } catch (cleanupError) {
        cleanupErrors.push(`multipart upload: ${cleanupError instanceof Error ? cleanupError.message : "could not abort"}`);
      }
    }

    if (shareCreated) {
      try {
        await workerRequest(`/api/shares/${shareId}/assets`, session.access_token, { method: "DELETE" });
        const { error: metadataError } = await supabase.from("video_shares").delete().eq("id", shareId);
        if (metadataError) cleanupErrors.push(`share record: ${metadataError.message}`);
      } catch (cleanupError) {
        cleanupErrors.push(`R2 files: ${cleanupError instanceof Error ? cleanupError.message : "could not remove"}`);
      }
    } else if (reservationAttempted) {
      const { error: reservationCleanupError } = await supabase.from("video_shares").delete().eq("id", shareId);
      if (reservationCleanupError) cleanupErrors.push(`share reservation: ${reservationCleanupError.message}`);
    }

    if (cleanupErrors.length > 0) {
      const message = error instanceof Error ? error.message : "The share link could not be created.";
      throw new Error(`${message} Cleanup did not finish (${cleanupErrors.join("; ")}); expired media is removed by scheduled cleanup.`);
    }
    throw error;
  }
}

export async function revokeHostedVideo(link: HostedVideoLink) {
  if (!supabase) throw new Error("Hosted sharing is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Could not verify your session: ${sessionError.message}`);
  if (!sessionData.session) throw new Error("Your share session has expired. Sign in again to revoke this link.");

  const response = await workerRequest(`/api/shares/${link.id}/assets`, sessionData.session.access_token, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("The hosted media could not be removed.");

  const { error: metadataError } = await supabase.from("video_shares").delete().eq("id", link.id);
  if (metadataError) throw new Error(`The media files were removed, but the public link could not be revoked: ${metadataError.message}`);
}
