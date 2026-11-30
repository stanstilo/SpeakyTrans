import { Upload } from "tus-js-client";
import type { RecordedVideo } from "../types";
import { createVideoThumbnail } from "./videoThumbnail";
import { SHARE_BUCKET, supabase } from "./supabase";

export type HostedVideoLink = {
  id: string;
  path: string;
  thumbnailPath: string;
  videoUrl: string;
  thumbnailUrl: string;
  url: string;
  expiresAt: string;
};

export const MAX_SHARE_FILE_SIZE = 250 * 1024 * 1024;

function getStorageUploadEndpoint(projectUrl: string) {
  const url = new URL(projectUrl);
  const projectRef = /^([a-z0-9]+)\.supabase\.co$/i.exec(url.hostname)?.[1];
  const storageOrigin = projectRef
    ? `${url.protocol}//${projectRef}.storage.supabase.co`
    : url.origin;
  return `${storageOrigin}/storage/v1/upload/resumable`;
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

function uploadWithProgress(
  file: File,
  path: string,
  accessToken: string,
  projectUrl: string,
  anonKey: string,
  onProgress: (progress: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: getStorageUploadEndpoint(projectUrl),
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${accessToken}`,
      },
      metadata: {
        bucketName: SHARE_BUCKET,
        objectName: path,
        contentType: file.type,
        cacheControl: "3600",
      },
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      onProgress: (uploaded, total) => onProgress(total > 0 ? Math.round((uploaded / total) * 100) : 0),
      onError: (error) => reject(new Error(`Video upload failed: ${error.message}`)),
      onSuccess: () => resolve(),
    });

    upload.start();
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

  const { mimeType, extension } = getVideoFormat(recording);
  const session = await getUploadSession();
  const shareId = crypto.randomUUID();
  const fileName = `${shareId}.${extension}`;
  const path = `${session.user.id}/${fileName}`;
  const thumbnailPath = `${session.user.id}/${shareId}.jpg`;
  const file = new File([recording.blob], fileName, { type: mimeType });
  const thumbnail = await createVideoThumbnail(recording.blob);
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim();

  if (!anonKey || !projectUrl) {
    throw new Error("Hosted sharing is not configured. Add the Supabase URL and anon key to your environment.");
  }

  const storage = supabase.storage.from(SHARE_BUCKET);
  const shareUrl = new URL("/functions/v1/share", projectUrl);
  shareUrl.searchParams.set("id", shareId);
  let shareCreated = false;
  let reservedVideoPath = path;
  let reservedThumbnailPath = thumbnailPath;
  try {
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
    reservedVideoPath = share.video_path;
    reservedThumbnailPath = share.thumbnail_path;

    await uploadWithProgress(file, reservedVideoPath, session.access_token, projectUrl, anonKey, onProgress);

    const { error: thumbnailError } = await storage.upload(reservedThumbnailPath, thumbnail, {
      cacheControl: "3600",
      contentType: "image/jpeg",
      upsert: false,
    });
    if (thumbnailError) throw new Error(`Social preview upload failed: ${thumbnailError.message}`);

    const videoUrl = storage.getPublicUrl(reservedVideoPath).data.publicUrl;
    const thumbnailUrl = storage.getPublicUrl(reservedThumbnailPath).data.publicUrl;
    return {
      id: share.id,
      path: reservedVideoPath,
      thumbnailPath: reservedThumbnailPath,
      videoUrl,
      thumbnailUrl,
      url: shareUrl.toString(),
      expiresAt: share.expires_at,
    };
  } catch (error) {
    const { error: storageCleanupError } = await storage.remove([reservedVideoPath, reservedThumbnailPath]);
    const { error: metadataCleanupError } = shareCreated && !storageCleanupError
      ? await supabase.from("video_shares").delete().eq("id", shareId)
      : { error: null };
    if (storageCleanupError || metadataCleanupError) {
      const message = error instanceof Error ? error.message : "The share link could not be created.";
      const cleanupErrors = [
        storageCleanupError && `files: ${storageCleanupError.message}; the share reservation was retained for scheduled cleanup`,
        metadataCleanupError && `share record: ${metadataCleanupError.message}`,
      ].filter(Boolean).join("; ");
      throw new Error(`${message} Temporary share data could not be fully cleaned up (${cleanupErrors}).`);
    }
    throw error;
  }
}

export async function revokeHostedVideo(link: HostedVideoLink) {
  if (!supabase) throw new Error("Hosted sharing is not configured.");
  const { error: storageError } = await supabase.storage.from(SHARE_BUCKET).remove([link.path, link.thumbnailPath]);
  if (storageError) throw new Error(`Could not remove the shared video files: ${storageError.message}`);
  const { error: metadataError } = await supabase.from("video_shares").delete().eq("id", link.id);
  if (metadataError) throw new Error(`The video files were removed, but the public link could not be revoked: ${metadataError.message}`);
}
