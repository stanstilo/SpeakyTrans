import { supabase } from "./supabase";

export type VoiceProviderId = "azure" | "elevenlabs";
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

async function voiceApiRequest(path: string, init: RequestInit = {}) {
  if (!supabase) {
    throw new Error("AI voice generation requires a configured Supabase project.");
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Could not verify your session: ${error.message}`);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Your sign-in session has expired. Sign in again to use AI voices.");

  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${accessToken}`);
  let response: Response;
  try {
    response = await fetch(getVoiceApiUrl(path), { ...init, headers });
  } catch (error) {
    throw new Error(error instanceof Error
      ? `The Voice API could not be reached: ${error.message}`
      : "The Voice API could not be reached.");
  }
  if (!response.ok) {
    let message = `Voice API request failed (${response.status}).`;
    try {
      const body = await response.json() as { error?: string; detail?: string };
      message = body.error ?? body.detail ?? message;
    } catch {
      // Keep the HTTP status when the server does not return JSON.
    }
    throw new Error(message);
  }
  return response;
}

export async function fetchVoicePresets(language?: string) {
  const query = language ? `?language=${encodeURIComponent(language)}` : "";
  const response = await voiceApiRequest(`/api/v1/voice/voices${query}`);
  return await response.json() as { voices: VoicePreset[]; warnings?: string[] };
}

export async function fetchVoiceProviders() {
  const response = await voiceApiRequest("/api/v1/voice/providers");
  return await response.json() as VoiceProviders;
}

export async function fetchVoiceUsage() {
  const response = await voiceApiRequest("/api/v1/voice/usage");
  return await response.json() as VoiceUsage;
}

export async function fetchVoiceHistory() {
  const response = await voiceApiRequest("/api/v1/voice/history");
  return (await response.json() as { assets: VoiceAssetHistory[] }).assets;
}

export async function previewVoice(provider: VoiceProviderId, voiceId: string, language: string) {
  const response = await voiceApiRequest("/api/v1/voice/sample", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider, voiceId, language }),
  });
  return await response.blob();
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
    audio: await response.blob(),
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
  return await response.json() as { id: string; voiceId: string; name: string; requiresVerification: boolean };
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
