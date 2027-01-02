import { supabase } from "./supabase";

export const AI_MEDIA_TASKS = [
  "text-to-image",
  "text-to-video",
  "image-to-video",
  "music-generation",
  "sound-effects",
  "scene-generation",
  "visual-enhancement",
  "b-roll-generation",
  "character-swap",
] as const;

export type AiMediaTask = (typeof AI_MEDIA_TASKS)[number];
export type AiMediaProvider = {
  id: "cloudflare" | "elevenlabs" | "pollinations" | "replicate" | "fal" | "python";
  name: string;
  tasks: string[];
};
export type AiMediaJob = {
  id: string;
  task: AiMediaTask;
  status: "pending" | "completed" | "failed";
  provider: AiMediaProvider["id"];
  attempts: Array<{ provider: AiMediaProvider["id"]; message: string }>;
  resultUrl?: string;
  error?: string;
};
export type AiMediaProviders = { providers: AiMediaProvider[]; tasks: AiMediaTask[] };

function mediaApiUrl(path: string) {
  const workerUrl = import.meta.env.VITE_R2_WORKER_URL?.trim();
  if (!workerUrl) throw new Error("The Cloudflare Worker API is not configured. Set VITE_R2_WORKER_URL to its URL.");
  return new URL(path, `${workerUrl.replace(/\/+$/, "")}/`);
}

async function errorMessage(response: Response) {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Keep a useful plain-text provider or gateway error below.
  }
  return text.trim() || `Worker API request failed (${response.status}).`;
}

export async function mediaApiRequest(path: string, init: RequestInit = {}) {
  if (!supabase) throw new Error("AI media generation requires a configured Supabase project.");
  const client = supabase;
  const sessionResult = await client.auth.getSession();
  if (sessionResult.error) throw new Error(`Could not verify your session: ${sessionResult.error.message}`);
  let token = sessionResult.data.session?.access_token ?? "";
  if (!token) {
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error) throw new Error(`Your sign-in session could not be refreshed: ${refreshed.error.message}`);
    token = refreshed.data.session?.access_token ?? "";
    if (!token) throw new Error("Your sign-in session has expired. Sign in again to generate media.");
  }

  const send = (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${accessToken}`);
    return fetch(mediaApiUrl(path), { ...init, headers });
  };
  let response: Response;
  try {
    response = await send(token);
  } catch (error) {
    throw new Error(error instanceof Error ? `The Cloudflare Worker API could not be reached: ${error.message}` : "The Cloudflare Worker API could not be reached.");
  }
  if (response.status === 401) {
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error) throw new Error(`Your sign-in session could not be refreshed: ${refreshed.error.message}`);
    const nextToken = refreshed.data.session?.access_token;
    if (!nextToken) throw new Error("Your sign-in session has expired. Sign in again to generate media.");
    response = await send(nextToken);
  }
  if (!response.ok) throw new Error(await errorMessage(response));
  return response;
}

export async function fetchAiMediaProviders() {
  const response = await mediaApiRequest("/api/v1/media/providers");
  return await response.json() as AiMediaProviders;
}

export async function startAiMediaGeneration(input: {
  task: AiMediaTask;
  prompt: string;
  width: number;
  height: number;
  duration: number;
  aspectRatio: "16:9" | "9:16" | "1:1";
  sourceImage?: { mimeType: string; data: string };
}) {
  const response = await mediaApiRequest("/api/v1/media/generations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  return await response.json() as AiMediaJob;
}

export async function pollAiMediaGeneration(id: string) {
  const response = await mediaApiRequest(`/api/v1/media/generations/${encodeURIComponent(id)}`);
  return await response.json() as AiMediaJob;
}

export async function fetchAiMediaAsset(job: AiMediaJob) {
  if (!job.resultUrl) throw new Error("The generated asset is not ready to download.");
  const response = await mediaApiRequest(job.resultUrl);
  const asset = await response.blob();
  if (!asset.size) throw new Error("The AI media service returned an empty asset.");
  return new File([asset], `speakytrans-${job.task}-${job.id}.${extensionFor(asset.type, job.task)}`, {
    type: asset.type || expectedMimeType(job.task),
  });
}

export function expectedMimeType(task: AiMediaTask) {
  if (task === "text-to-image" || task === "scene-generation" || task === "visual-enhancement") return "image/png";
  if (task === "music-generation" || task === "sound-effects") return "audio/wav";
  return "video/mp4";
}

function extensionFor(mimeType: string, task: AiMediaTask) {
  if (mimeType.includes("jpeg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("mpeg")) return "mp3";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("webm")) return "webm";
  return expectedMimeType(task).split("/")[1];
}
