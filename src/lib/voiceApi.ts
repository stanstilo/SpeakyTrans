import { supabase } from "./supabase";

export type VoiceProviderId = "azure" | "elevenlabs";
export const MAX_CAPTION_SPEECH_SEGMENTS = 250;
export type VoicePreset = {
  id: string;
  customId?: string;
  name: string;
  provider: VoiceProviderId;
  language: string;
  gender: string;
  accent: string;
  tags: string[];
  category: "preset" | "custom";
  sampleUrl?: string;
};
export type VoiceUsage = {
  month: string;
  characterLimit: number;
  charactersUsed: number;
  estimatedCostUsd: number | null;
};
export type VoiceAssetHistory = {
  id: string;
  project_id: string | null;
  provider: string;
  voice_id: string | null;
  language: string | null;
  mime_type: string;
  character_count: number;
  created_at: string;
};
export type VoiceProviders = {
  providers: Array<{ id: VoiceProviderId; name: string; tier: string; available: boolean }>;
  separationAvailable: boolean;
};
export type CaptionSpeechSegment = { text: string; start: number; end: number };

function getVoiceApiUrl(path: string) {
  const workerUrl = import.meta.env.VITE_R2_WORKER_URL?.trim();
  if (!workerUrl) {
    throw new Error("AI voice generation is not configured. Set VITE_R2_WORKER_URL to your Cloudflare Worker URL.");
  }
  return new URL(path, `${workerUrl.replace(/\/+$/, "")}/`);
}

function messageFromResponse(rawText: string, status: number) {
  try {
    const body = JSON.parse(rawText) as { error?: unknown; detail?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
  } catch {
    // Non-JSON error bodies are surfaced as plain text below.
  }
  return rawText.trim() || `Voice API request failed (${status}).`;
}

async function readJsonResponse<T>(response: Response) {
  const rawText = await response.text();
  if (!rawText.trim()) throw new Error("The Voice API returned an empty JSON response.");
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error("The Voice API returned invalid JSON.");
  }
}

async function readAudioResponse(response: Response) {
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!contentType.startsWith("audio/")) {
    const rawText = await response.text();
    const detail = messageFromResponse(rawText, response.status);
    throw new Error(contentType
      ? `The Voice API returned ${contentType} instead of audio: ${detail}`
      : `The Voice API returned no audio content type: ${detail}`);
  }
  const audio = await response.blob();
  if (!audio.size) throw new Error("The Voice API returned an empty audio response.");
  return audio;
}

async function voiceApiRequest(path: string, init: RequestInit = {}) {
  if (!supabase) {
    throw new Error("AI voice generation requires a configured Supabase project.");
  }
  const client = supabase;
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(`Could not verify your session: ${error.message}`);
  let accessToken = data.session?.access_token ?? "";
  let refreshedSession = false;

  const refreshAccessToken = async () => {
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error) {
      throw new Error(`Your sign-in session could not be refreshed: ${refreshed.error.message}`);
    }
    const token = refreshed.data.session?.access_token;
    if (!token) throw new Error("Your sign-in session has expired. Sign in again to use AI voices.");
    refreshedSession = true;
    return token;
  };

  if (!accessToken) accessToken = await refreshAccessToken();

  const send = async (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    try {
      return await fetch(getVoiceApiUrl(path), { ...init, headers });
    } catch (error) {
      throw new Error(error instanceof Error
        ? `The Voice API could not be reached: ${error.message}`
        : "The Voice API could not be reached.");
    }
  };

  let response = await send(accessToken);
  if (response.status === 401 && !refreshedSession) {
    accessToken = await refreshAccessToken();
    response = await send(accessToken);
  }

  if (!response.ok) {
    const rawText = await response.text();
    let message = messageFromResponse(rawText, response.status);
    if (message === "A valid Supabase session is required.") {
      message = "The Voice API rejected your Supabase session. Sign in again and verify the app and Worker use the same Supabase project.";
    }
    throw new Error(message);
  }
  return response;
}

export async function fetchVoicePresets(language?: string) {
  const query = language ? `?language=${encodeURIComponent(language)}` : "";
  const response = await voiceApiRequest(`/api/v1/voice/voices${query}`);
  return await readJsonResponse<{ voices: VoicePreset[]; warnings?: string[] }>(response);
}

export async function fetchVoiceProviders() {
  const response = await voiceApiRequest("/api/v1/voice/providers");
  return await readJsonResponse<VoiceProviders>(response);
}

export async function fetchVoiceUsage() {
  const response = await voiceApiRequest("/api/v1/voice/usage");
  return await readJsonResponse<VoiceUsage>(response);
}

export async function fetchVoiceHistory() {
  const response = await voiceApiRequest("/api/v1/voice/history");
  return (await readJsonResponse<{ assets: VoiceAssetHistory[] }>(response)).assets;
}

export async function previewVoice(
  provider: VoiceProviderId,
  voiceId: string,
  language: string,
  options: { text?: string; segments?: CaptionSpeechSegment[]; pace?: number } = {},
) {
  const response = await voiceApiRequest("/api/v1/voice/sample", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider, voiceId, language, ...options }),
  });
  return await readAudioResponse(response);
}

export async function generateVoiceover(options: {
  provider: VoiceProviderId;
  voiceId: string;
  language: string;
  segments: CaptionSpeechSegment[];
  projectId?: string;
  pace: number;
}) {
  const response = await voiceApiRequest("/api/v1/voice/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(options),
  });
  return {
    audio: await readAudioResponse(response),
    assetId: response.headers.get("x-voice-asset-id"),
    provider: response.headers.get("x-voice-provider"),
  };
}

export async function cloneVoice(options: {
  name: string;
  language: string;
  file: File;
  consent: boolean;
}) {
  const body = new FormData();
  body.set("name", options.name);
  body.set("language", options.language);
  body.set("file", options.file);
  body.set("consent", String(options.consent));
  const response = await voiceApiRequest("/api/v1/voice/clones", { method: "POST", body });
  return await readJsonResponse<{ id: string; voiceId: string; name: string; requiresVerification: boolean }>(response);
}

export async function deleteCustomVoice(customId: string) {
  await voiceApiRequest(`/api/v1/voice/clones/${encodeURIComponent(customId)}`, { method: "DELETE" });
}

export async function separateAudioStem(audio: Blob, projectId?: string) {
  const body = new FormData();
  body.set("file", audio, "source-audio.webm");
  body.set("projectId", projectId ?? "");
  const response = await voiceApiRequest("/api/v1/voice/separate", { method: "POST", body });
  return await response.blob();
}

export async function downloadVoiceAsset(assetId: string) {
  const response = await voiceApiRequest(`/api/v1/voice/assets/${encodeURIComponent(assetId)}`);
  return await response.blob();
}

export async function deleteVoiceAsset(assetId: string) {
  await voiceApiRequest(`/api/v1/voice/assets/${encodeURIComponent(assetId)}`, { method: "DELETE" });
}
