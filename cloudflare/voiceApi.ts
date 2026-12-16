/// <reference types="@cloudflare/workers-types" />

type VoiceEnv = {
  MEDIA_BUCKET: R2Bucket;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  AZURE_SPEECH_KEY?: string;
  AZURE_SPEECH_REGION?: string;
  AZURE_SPEECH_ENDPOINT?: string;
  ELEVENLABS_API_KEY?: string;
  VOICE_SEPARATION_URL?: string;
  VOICE_SEPARATION_SERVICE_TOKEN?: string;
  VOICE_AZURE_COST_PER_MILLION_CHARS?: string;
  VOICE_ELEVENLABS_COST_PER_MILLION_CHARS?: string;
};

type AuthenticatedUser = { id: string; token: string };
type ProviderId = "azure" | "elevenlabs";
type VoiceEntry = {
  id: string;
  customId?: string;
  name: string;
  provider: ProviderId;
  language: string;
  gender: string;
  accent: string;
  tags: string[];
  category: "preset" | "custom";
};
type CaptionSegment = { text: string; start: number; end: number };
type GenerateRequest = {
  provider: ProviderId;
  voiceId: string;
  language: string;
  text?: string;
  segments?: CaptionSegment[];
  projectId?: string;
  pace?: number;
};

const MONTHLY_CHARACTER_LIMIT = 20_000;
const MAX_GENERATION_CHARACTERS = 5_000;
const MAX_GENERATION_SEGMENTS = 250;
const MAX_SEPARATION_BYTES = 25 * 1024 * 1024;
const PRESET_VOICES: VoiceEntry[] = [
  { id: "en-US-AriaNeural", name: "Aria", provider: "azure", language: "en-US", gender: "Female", accent: "US", tags: ["Conversational", "Energetic"], category: "preset" },
  { id: "en-US-GuyNeural", name: "Guy", provider: "azure", language: "en-US", gender: "Male", accent: "US", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "en-US-JennyNeural", name: "Jenny", provider: "azure", language: "en-US", gender: "Female", accent: "US", tags: ["Conversational", "Calm"], category: "preset" },
  { id: "en-US-DavisNeural", name: "Davis", provider: "azure", language: "en-US", gender: "Male", accent: "US", tags: ["Narrator", "Energetic"], category: "preset" },
  { id: "en-US-SaraNeural", name: "Sara", provider: "azure", language: "en-US", gender: "Female", accent: "US", tags: ["Calm", "Narrator"], category: "preset" },
  { id: "en-US-TonyNeural", name: "Tony", provider: "azure", language: "en-US", gender: "Male", accent: "US", tags: ["Conversational", "Energetic"], category: "preset" },
  { id: "en-US-NancyNeural", name: "Nancy", provider: "azure", language: "en-US", gender: "Female", accent: "US", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "en-US-JasonNeural", name: "Jason", provider: "azure", language: "en-US", gender: "Male", accent: "US", tags: ["Conversational", "Calm"], category: "preset" },
  { id: "en-US-AmberNeural", name: "Amber", provider: "azure", language: "en-US", gender: "Female", accent: "US", tags: ["Energetic", "Conversational"], category: "preset" },
  { id: "en-US-BrandonNeural", name: "Brandon", provider: "azure", language: "en-US", gender: "Male", accent: "US", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "en-GB-SoniaNeural", name: "Sonia", provider: "azure", language: "en-GB", gender: "Female", accent: "British", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "en-GB-RyanNeural", name: "Ryan", provider: "azure", language: "en-GB", gender: "Male", accent: "British", tags: ["Conversational", "Energetic"], category: "preset" },
  { id: "en-GB-LibbyNeural", name: "Libby", provider: "azure", language: "en-GB", gender: "Female", accent: "British", tags: ["Conversational", "Calm"], category: "preset" },
  { id: "en-GB-ThomasNeural", name: "Thomas", provider: "azure", language: "en-GB", gender: "Male", accent: "British", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "es-ES-ElviraNeural", name: "Elvira", provider: "azure", language: "es-ES", gender: "Female", accent: "Spanish", tags: ["Conversational", "Energetic"], category: "preset" },
  { id: "es-ES-AlvaroNeural", name: "Alvaro", provider: "azure", language: "es-ES", gender: "Male", accent: "Spanish", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "fr-FR-DeniseNeural", name: "Denise", provider: "azure", language: "fr-FR", gender: "Female", accent: "French", tags: ["Narrator", "Calm"], category: "preset" },
  { id: "fr-FR-HenriNeural", name: "Henri", provider: "azure", language: "fr-FR", gender: "Male", accent: "French", tags: ["Conversational", "Energetic"], category: "preset" },
  { id: "de-DE-KatjaNeural", name: "Katja", provider: "azure", language: "de-DE", gender: "Female", accent: "German", tags: ["Conversational", "Calm"], category: "preset" },
  { id: "de-DE-ConradNeural", name: "Conrad", provider: "azure", language: "de-DE", gender: "Male", accent: "German", tags: ["Narrator", "Energetic"], category: "preset" },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function audioBody(data: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(buffer).set(data);
  return buffer;
}

function readableDatabaseError(error: unknown) {
  const message = error instanceof Error ? error.message : "The voice database request failed.";
  try {
    const body = JSON.parse(message) as { message?: string; details?: string };
    return [body.message, body.details].filter(Boolean).join(" ") || message;
  } catch {
    return message;
  }
}

function configuredSupabaseUrl(env: VoiceEnv) {
  const url = new URL(env.SUPABASE_URL);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("Supabase must use HTTPS.");
  }
  return url;
}

async function parseDatabaseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.text();
  if (!body.trim()) return undefined as T;
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error("The voice database returned invalid JSON.");
  }
}

async function parseJsonResponse<T>(response: Response, source: string): Promise<T> {
  const body = await response.text();
  if (!body.trim()) throw new Error(`${source} returned an empty response.`);
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`${source} returned invalid JSON.`);
  }
}

async function databaseRequest<T>(
  path: string,
  env: VoiceEnv,
  user: AuthenticatedUser,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("apikey", env.SUPABASE_ANON_KEY);
  headers.set("authorization", `Bearer ${user.token}`);
  const response = await fetch(new URL(path, configuredSupabaseUrl(env)), { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body.slice(0, 500) || "The voice database request failed.");
  }
  return await parseDatabaseResponse<T>(response);
}

async function databaseAdminRequest<T>(
  path: string,
  env: VoiceEnv,
  init: RequestInit = {},
): Promise<T> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("The Voice API database service role is not configured on the Worker.");
  }
  const headers = new Headers(init.headers);
  headers.set("apikey", env.SUPABASE_SERVICE_ROLE_KEY);
  headers.set("authorization", `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
  const response = await fetch(new URL(path, configuredSupabaseUrl(env)), { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body.slice(0, 500) || "The voice database request failed.");
  }
  return await parseDatabaseResponse<T>(response);
}

function escapeXml(text: string) {
  return text.replace(/[<>&'"]/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    "\"": "&quot;",
  })[character] ?? character);
}

function validLanguage(language: string) {
  return /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/.test(language);
}

function xmlRate(value: number) {
  const rate = Math.max(0.7, Math.min(1.3, value));
  return `${rate >= 1 ? "+" : ""}${Math.round((rate - 1) * 100)}%`;
}

function buildAzureSsml(request: GenerateRequest, text: string) {
  const pace = Math.max(0.7, Math.min(1.3, request.pace ?? 1));
  const parts = request.segments?.length
    ? request.segments.map((segment, index) => {
      const desiredDuration = Math.max(0.25, segment.end - segment.start);
      const estimatedDuration = Math.max(0.35, segment.text.trim().length / 14);
      const segmentRate = pace * estimatedDuration / desiredDuration;
      const spoken = `<prosody rate="${xmlRate(segmentRate)}">${escapeXml(segment.text.trim())}</prosody>`;
      const next = request.segments?.[index + 1];
      const gap = next ? Math.max(0, Math.min(2, next.start - segment.end)) : 0;
      return `${spoken}${gap > 0.05 ? `<break time="${Math.round(gap * 1000)}ms"/>` : ""}`;
    }).join("")
    : `<prosody rate="${xmlRate(pace)}">${escapeXml(text)}</prosody>`;
  return `<speak version="1.0" xml:lang="${request.language}"><voice name="${request.voiceId}">${parts}</voice></speak>`;
}

async function getElevenLabsVoices(env: VoiceEnv) {
  if (!env.ELEVENLABS_API_KEY) return [];
  const response = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", {
    headers: { "xi-api-key": env.ELEVENLABS_API_KEY },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`ElevenLabs voice catalog failed (${response.status}).`);
  const data = await parseJsonResponse<{ voices?: Array<Record<string, unknown>> }>(response, "ElevenLabs voice catalog");
  return (data.voices ?? []).filter((voice) => voice.category === "premade").map((voice) => {
    const labels = voice.labels && typeof voice.labels === "object" ? voice.labels as Record<string, string> : {};
    const gender = labels.gender ?? "Voice";
    const accent = labels.accent ?? "Multilingual";
    const useCase = labels.use_case ?? "Narration";
    return {
      id: String(voice.voice_id ?? ""),
      name: String(voice.name ?? "ElevenLabs voice"),
      provider: "elevenlabs" as const,
      language: labels.language ?? "multilingual",
      gender,
      accent,
      tags: [useCase, "Premium"],
      category: "preset" as const,
    };
  }).filter((voice) => voice.id);
}

async function listCustomVoices(env: VoiceEnv, user: AuthenticatedUser) {
  const query = new URLSearchParams({
    owner_id: `eq.${user.id}`,
    select: "id,provider_voice_id,name,language",
    order: "created_at.desc",
  });
  return await databaseRequest<Array<{ id: string; provider_voice_id: string; name: string; language: string | null }>>(
    `/rest/v1/voice_custom_voices?${query}`, env, user,
  );
}

async function resolveVoice(
  env: VoiceEnv,
  user: AuthenticatedUser,
  provider: ProviderId,
  voiceId: string,
) {
  if (provider === "azure") {
    return PRESET_VOICES.find((voice) => voice.id === voiceId) ?? null;
  }
  const custom = await listCustomVoices(env, user);
  const owned = custom.find((voice) => voice.provider_voice_id === voiceId);
  if (owned) return { id: voiceId, name: owned.name, category: "custom" as const };
  const presets = await getElevenLabsVoices(env);
  return presets.find((voice) => voice.id === voiceId) ?? null;
}

async function reserveUsage(
  env: VoiceEnv,
  user: AuthenticatedUser,
  requestId: string,
  projectId: string | undefined,
  provider: ProviderId,
  characters: number,
) {
  await databaseAdminRequest("/rest/v1/rpc/reserve_voice_generation", env, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      p_user_id: user.id,
      p_request_id: requestId,
      p_project_id: projectId ?? null,
      p_provider: provider,
      p_character_count: characters,
    }),
  });
}

async function finishUsage(
  env: VoiceEnv,
  user: AuthenticatedUser,
  requestId: string,
  success: boolean,
  cost: number | null,
) {
  await databaseAdminRequest("/rest/v1/rpc/finish_voice_generation", env, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      p_user_id: user.id,
      p_request_id: requestId,
      p_success: success,
      p_estimated_cost_usd: cost,
    }),
  });
}

async function saveAudioAsset(
  env: VoiceEnv,
  user: AuthenticatedUser,
  data: Uint8Array,
  options: {
    id: string;
    provider: "azure" | "elevenlabs" | "separation";
    voiceId?: string;
    language?: string;
    projectId?: string;
    mimeType: string;
    characterCount: number;
    textHash?: string;
  },
) {
  const extension = options.mimeType.includes("wav") ? "wav" : "mp3";
  const storagePath = `${user.id}/voice-assets/${options.id}.${extension}`;
  await env.MEDIA_BUCKET.put(storagePath, data, {
    httpMetadata: { contentType: options.mimeType, cacheControl: "private, max-age=0, no-store" },
    customMetadata: { ownerId: user.id, assetId: options.id },
  });
  try {
    await databaseRequest("/rest/v1/voice_assets", env, user, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({
        id: options.id,
        owner_id: user.id,
        project_id: options.projectId ?? null,
        storage_path: storagePath,
        provider: options.provider,
        voice_id: options.voiceId ?? null,
        language: options.language ?? null,
        mime_type: options.mimeType,
        character_count: options.characterCount,
        text_hash: options.textHash ?? null,
      }),
    });
  } catch (error) {
    await env.MEDIA_BUCKET.delete(storagePath);
    throw error;
  }
}

async function hashText(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function providerAudioResponse(response: Response, provider: string) {
  if (!response.ok) {
    const detail = (await response.text()).trim().slice(0, 300);
    throw new Error(`${provider} could not generate audio (${response.status})${detail ? `: ${detail}` : "."}`);
  }
  const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!mimeType.startsWith("audio/")) {
    const detail = (await response.text()).trim().slice(0, 300);
    throw new Error(`${provider} returned ${mimeType || "no content type"} instead of audio${detail ? `: ${detail}` : "."}`);
  }
  const data = new Uint8Array(await response.arrayBuffer());
  if (!data.byteLength) throw new Error(`${provider} returned an empty audio response.`);
  return { data, mimeType };
}

async function synthesize(
  request: GenerateRequest,
  text: string,
  env: VoiceEnv,
): Promise<{ data: Uint8Array; mimeType: string }> {
  if (request.provider === "azure") {
    if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
      throw new Error("Azure Speech is not configured. Add the Azure key and region as Worker secrets.");
    }
    const region = env.AZURE_SPEECH_REGION.toLowerCase();
    if (!/^[a-z0-9-]+$/.test(region)) throw new Error("The Azure Speech region is invalid.");
    const response = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "SpeakyTrans-Voice-API",
      },
      body: buildAzureSsml(request, text),
      signal: AbortSignal.timeout(90_000),
    });
    return await providerAudioResponse(response, "Azure Speech");
  }

  if (!env.ELEVENLABS_API_KEY) {
    throw new Error("ElevenLabs is not configured. Add ELEVENLABS_API_KEY as a Worker secret.");
  }
  const segments = request.segments ?? [];
  const estimatedSpeechDuration = segments.length
    ? segments.reduce((total, segment) => total + Math.max(0.35, segment.text.trim().length / 14), 0)
    : Math.max(0.35, text.length / 14);
  const targetSpeechDuration = segments.length
    ? segments.reduce((total, segment) => total + Math.max(0.25, segment.end - segment.start), 0)
    : estimatedSpeechDuration;
  const pace = Math.max(0.7, Math.min(
    1.2,
    (request.pace ?? 1) * estimatedSpeechDuration / targetSpeechDuration,
  ));
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(request.voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: {
      "xi-api-key": env.ELEVENLABS_API_KEY,
      "content-type": "application/json",
      accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: segments.length ? segments.map((segment) => segment.text.trim()).join("\n") : text,
      model_id: "eleven_multilingual_v2",
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.2, speed: pace, use_speaker_boost: true },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  return await providerAudioResponse(response, "ElevenLabs");
}

function requestCost(env: VoiceEnv, provider: ProviderId, characters: number) {
  const configuredRate = provider === "azure"
    ? env.VOICE_AZURE_COST_PER_MILLION_CHARS
    : env.VOICE_ELEVENLABS_COST_PER_MILLION_CHARS;
  const rate = configuredRate === undefined ? NaN : Number(configuredRate);
  return Number.isFinite(rate) && rate >= 0 ? rate * characters / 1_000_000 : null;
}

function asAudioResponse(data: Uint8Array, mimeType: string, assetId: string, provider: string, status = 201) {
  return new Response(audioBody(data), {
    status,
    headers: {
      "content-type": mimeType,
      "cache-control": "no-store",
      "x-voice-asset-id": assetId,
      "x-voice-provider": provider,
      "access-control-expose-headers": "X-Voice-Asset-Id, X-Voice-Provider",
    },
  });
}

async function findCachedAudio(
  env: VoiceEnv,
  user: AuthenticatedUser,
  provider: ProviderId,
  voiceId: string,
  language: string,
  textHash: string,
) {
  const query = new URLSearchParams({
    owner_id: `eq.${user.id}`,
    provider: `eq.${provider}`,
    voice_id: `eq.${voiceId}`,
    language: `eq.${language}`,
    text_hash: `eq.${textHash}`,
    created_at: `gte.${new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()}`,
    select: "id,storage_path,mime_type",
    order: "created_at.desc",
    limit: "1",
  });
  const assets = await databaseRequest<Array<{ id: string; storage_path: string; mime_type: string }>>(
    `/rest/v1/voice_assets?${query}`, env, user,
  );
  const asset = assets[0];
  if (!asset || !asset.storage_path.startsWith(`${user.id}/voice-assets/${asset.id}.`)) return null;
  const stored = await env.MEDIA_BUCKET.get(asset.storage_path);
  if (!stored) return null;
  return asAudioResponse(new Uint8Array(await stored.arrayBuffer()), asset.mime_type, asset.id, provider, 200);
}

async function handleGeneration(
  request: Request,
  env: VoiceEnv,
  user: AuthenticatedUser,
  sample: boolean,
) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 128 * 1024) return jsonResponse({ error: "The voice generation request is too large." }, 413);
  let input: Partial<GenerateRequest>;
  try {
    input = await request.json() as Partial<GenerateRequest>;
  } catch {
    return jsonResponse({ error: "The voice generation request must be valid JSON." }, 400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonResponse({ error: "The voice generation request is invalid." }, 400);
  }
  let body: GenerateRequest;
  if (sample) {
    body = {
      provider: input.provider as ProviderId,
      voiceId: String(input.voiceId ?? ""),
      language: String(input.language ?? "en-US"),
      text: typeof input.text === "string" ? input.text : undefined,
      segments: Array.isArray(input.segments) ? input.segments as CaptionSegment[] : undefined,
      pace: input.pace === undefined ? 1 : Number(input.pace),
    };
  } else body = input as GenerateRequest;
  if (!["azure", "elevenlabs"].includes(body.provider)
    || typeof body.voiceId !== "string"
    || !body.voiceId
    || typeof body.language !== "string"
    || !validLanguage(body.language)
    || (body.pace !== undefined && (!Number.isFinite(body.pace) || body.pace < 0.7 || body.pace > 1.3))) {
    return jsonResponse({ error: "Choose a valid provider, voice, and language." }, 400);
  }

  const voice = await resolveVoice(env, user, body.provider, body.voiceId);
  if (!voice) return jsonResponse({ error: "This voice is unavailable or does not belong to your account." }, 403);

  if (body.segments !== undefined && !Array.isArray(body.segments)) {
    return jsonResponse({ error: "Caption timing data is invalid." }, 400);
  }
  const requestedSegments = body.segments ?? [];
  const safeSegments = requestedSegments.filter((item) => item && typeof item.text === "string" && item.text.trim());
  if (safeSegments.length !== requestedSegments.length || safeSegments.length > MAX_GENERATION_SEGMENTS
    || safeSegments.some((item, index) => !Number.isFinite(item.start) || !Number.isFinite(item.end)
      || item.start < 0 || item.end <= item.start
      || (index > 0 && item.start < safeSegments[index - 1].start))) {
    return jsonResponse({ error: "Caption timing data is invalid." }, 400);
  }
  const text = sample
    ? String(body.text ?? (safeSegments.length > 0
      ? safeSegments.map((item) => item.text.trim()).join(" ")
      : "")).trim()
    : safeSegments.length > 0 ? safeSegments.map((item) => item.text.trim()).join(" ") : String(body.text ?? "").trim();
  const characters = text.length;
  if (!characters) {
    return jsonResponse({ error: sample ? "Provide text or caption segments for the voice preview." : "Add text or caption segments before generating." }, 400);
  }
  if (characters > MAX_GENERATION_CHARACTERS) {
    return jsonResponse({ error: sample ? "Keep each voice preview under 5,000 characters." : "Keep each generation under 5,000 characters." }, 400);
  }
  const cacheHash = sample ? "" : await hashText(JSON.stringify({
    ...(body.provider === "elevenlabs" ? { captionTimingVersion: 2 } : {}),
    provider: body.provider,
    voiceId: body.voiceId,
    language: body.language,
    pace: body.pace ?? 1,
    segments: safeSegments,
    text,
  }));
  if (!sample) {
    const cached = await findCachedAudio(env, user, body.provider, body.voiceId, body.language, cacheHash);
    if (cached) return cached;
  }
  const requestId = crypto.randomUUID();
  const projectId = typeof body.projectId === "string" && body.projectId.length <= 160 ? body.projectId : undefined;
  try {
    await reserveUsage(env, user, requestId, projectId, body.provider, characters);
  } catch (error) {
    const message = readableDatabaseError(error);
    const status = /limit\b.*\bhas been reached/i.test(message) ? 429
      : /service role is not configured/i.test(message) ? 503
        : 502;
    return jsonResponse({ error: message }, status);
  }
  const startedAt = Date.now();
  let stored = false;
  try {
    const result = await synthesize({ ...body, segments: safeSegments }, text, env);
    if (!result.data.byteLength) throw new Error("The speech provider returned an empty audio file.");
    const cost = requestCost(env, body.provider, characters);
    if (!sample) {
      await saveAudioAsset(env, user, result.data, {
        id: requestId,
        provider: body.provider,
        voiceId: body.voiceId,
        language: body.language,
        projectId,
        mimeType: result.mimeType,
        characterCount: characters,
        textHash: cacheHash,
      });
      stored = true;
    }
    await finishUsage(env, user, requestId, true, cost);
    console.log(JSON.stringify({
      event: "voice_generation_complete",
      requestId,
      ownerId: user.id,
      provider: body.provider,
      characters,
      durationMs: Date.now() - startedAt,
      sample,
    }));
    return sample
      ? new Response(audioBody(result.data), { headers: { "content-type": result.mimeType, "cache-control": "no-store" } })
      : asAudioResponse(result.data, result.mimeType, requestId, body.provider);
  } catch (error) {
    if (stored) {
      const extension = "mp3";
      await env.MEDIA_BUCKET.delete(`${user.id}/voice-assets/${requestId}.${extension}`);
    }
    await finishUsage(env, user, requestId, false, null);
    console.error(JSON.stringify({
      event: "voice_generation_failed",
      requestId,
      ownerId: user.id,
      provider: body.provider,
      characters,
      durationMs: Date.now() - startedAt,
    }));
    throw error;
  }
}

async function handleClone(request: Request, env: VoiceEnv, user: AuthenticatedUser) {
  if (!env.ELEVENLABS_API_KEY) {
    return jsonResponse({ error: "ElevenLabs voice cloning is not configured." }, 503);
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ error: "The Voice API database service role is not configured." }, 503);
  }
  if (Number(request.headers.get("content-length") ?? 0) > 16 * 1024 * 1024) {
    return jsonResponse({ error: "Voice reference uploads must be 15 MiB or smaller." }, 413);
  }
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim();
  const language = String(form.get("language") ?? "").trim();
  const consent = form.get("consent") === "true";
  const sample = form.get("file");
  if (!consent) return jsonResponse({ error: "Confirm you have permission to clone the speaker's voice." }, 400);
  if (!name || name.length > 80 || /[\u0000-\u001f]/.test(name)) {
    return jsonResponse({ error: "Voice names must be 1–80 characters." }, 400);
  }
  if (language && !validLanguage(language)) return jsonResponse({ error: "The language code is invalid." }, 400);
  if (!(sample instanceof File) || !sample.type.startsWith("audio/") || !sample.size || sample.size > 15 * 1024 * 1024) {
    return jsonResponse({ error: "Upload an audio sample up to 15 MiB." }, 400);
  }

  const cloneForm = new FormData();
  cloneForm.set("name", name);
  cloneForm.set("description", "User-provided voice sample. Uploaded with speaker permission.");
  cloneForm.set("files", sample, "voice-reference");
  cloneForm.set("labels", JSON.stringify({ language: language || "multilingual" }));
  const response = await fetch("https://api.elevenlabs.io/v1/voices/add", {
    method: "POST",
    headers: { "xi-api-key": env.ELEVENLABS_API_KEY },
    body: cloneForm,
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`ElevenLabs could not create the voice clone (${response.status}).`);
  const result = await parseJsonResponse<{ voice_id?: string; requires_verification?: boolean }>(response, "ElevenLabs voice cloning");
  if (!result.voice_id) throw new Error("ElevenLabs returned an invalid voice-clone response.");
  const rowId = crypto.randomUUID();
  try {
    await databaseAdminRequest("/rest/v1/voice_custom_voices", env, {
      method: "POST",
      headers: { "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({
        id: rowId,
        owner_id: user.id,
        provider: "elevenlabs",
        provider_voice_id: result.voice_id,
        name,
        language: language || null,
      }),
    });
  } catch (error) {
    await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(result.voice_id)}`, {
      method: "DELETE",
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY },
    });
    throw error;
  }
  return jsonResponse({ id: rowId, voiceId: result.voice_id, name, requiresVerification: Boolean(result.requires_verification) }, 201);
}

async function handleSeparate(request: Request, env: VoiceEnv, user: AuthenticatedUser) {
  if (!env.VOICE_SEPARATION_URL || !env.VOICE_SEPARATION_SERVICE_TOKEN) {
    return jsonResponse({ error: "The Cloud Run vocal-separation service is not configured." }, 503);
  }
  const form = await request.formData();
  const file = form.get("file");
  const projectId = String(form.get("projectId") ?? "");
  if (!(file instanceof File) || !file.type.startsWith("audio/") || !file.size || file.size > MAX_SEPARATION_BYTES) {
    return jsonResponse({ error: "Upload an audio file up to 25 MiB for vocal separation." }, 400);
  }
  const separationForm = new FormData();
  separationForm.set("file", file, "source-audio");
  const response = await fetch(env.VOICE_SEPARATION_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${env.VOICE_SEPARATION_SERVICE_TOKEN}` },
    body: separationForm,
    signal: AbortSignal.timeout(900_000),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body.slice(0, 300) || `Cloud Run audio separation failed (${response.status}).`);
  }
  const data = new Uint8Array(await response.arrayBuffer());
  if (!data.byteLength || data.byteLength > 100 * 1024 * 1024) {
    return jsonResponse({ error: "Audio separation returned an invalid accompaniment file." }, 502);
  }
  const id = crypto.randomUUID();
  await saveAudioAsset(env, user, data, {
    id,
    provider: "separation",
    projectId: projectId.length <= 160 ? projectId : undefined,
    mimeType: "audio/wav",
    characterCount: 0,
  });
  return asAudioResponse(data, "audio/wav", id, "separation");
}

async function handleTranscribe(request: Request, env: VoiceEnv, user: AuthenticatedUser) {
  if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_ENDPOINT) {
    return jsonResponse({ error: "Azure Speech transcription is not configured." }, 503);
  }
  const form = await request.formData();
  const file = form.get("file");
  const language = String(form.get("language") ?? "en-US");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_SEPARATION_BYTES) {
    return jsonResponse({ error: "Upload an audio sample up to 25 MiB." }, 400);
  }
  const contentType = file.type.split(";", 1)[0].toLowerCase();
  const azureContentType = contentType === "audio/wav" || contentType === "audio/x-wav"
    ? "audio/wav; codecs=audio/pcm; samplerate=16000"
    : contentType === "audio/ogg" ? "audio/ogg; codecs=opus; samplerate=16000" : "";
  if (!azureContentType) {
    return jsonResponse({ error: "Azure short-audio transcription accepts 16 kHz mono PCM WAV or OGG Opus audio." }, 415);
  }
  if (!validLanguage(language)) return jsonResponse({ error: "The transcription language is invalid." }, 400);

  let endpoint: URL;
  try {
    endpoint = new URL(env.AZURE_SPEECH_ENDPOINT);
  } catch {
    return jsonResponse({ error: "AZURE_SPEECH_ENDPOINT must be a full HTTPS URL." }, 503);
  }
  const validAzureHost = endpoint.hostname.endsWith(".cognitiveservices.azure.com")
    || endpoint.hostname.endsWith(".api.cognitive.microsoft.com");
  if (!validAzureHost || endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    return jsonResponse({ error: "AZURE_SPEECH_ENDPOINT must be an HTTPS resource URL without credentials or query values." }, 503);
  }
  endpoint.pathname = "/stt/speech/recognition/conversation/cognitiveservices/v1";
  endpoint.searchParams.set("language", language);
  endpoint.searchParams.set("format", "detailed");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY,
      "Content-Type": azureContentType,
      Accept: "application/json",
    },
    body: await file.arrayBuffer(),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`Azure Speech transcription failed (${response.status}).`);
  const result = await parseJsonResponse<{ DisplayText?: string; RecognitionStatus?: string }>(response, "Azure Speech transcription");
  console.log(JSON.stringify({ event: "voice_transcription_complete", ownerId: user.id, language, status: result.RecognitionStatus ?? "unknown" }));
  return jsonResponse({ text: result.DisplayText ?? "", language, provider: "azure" });
}

async function listVoices(request: Request, env: VoiceEnv, user: AuthenticatedUser) {
  const url = new URL(request.url);
  const language = url.searchParams.get("language");
  const customRows = await listCustomVoices(env, user);
  const custom: VoiceEntry[] = customRows.map((voice) => ({
    id: voice.provider_voice_id,
    customId: voice.id,
    name: voice.name,
    provider: "elevenlabs",
    language: voice.language ?? "multilingual",
    gender: "Custom",
    accent: "Custom",
    tags: ["Custom", "Cloned"],
    category: "custom",
  }));
  let voices = [...PRESET_VOICES];
  const warnings: string[] = [];
  if (env.ELEVENLABS_API_KEY) {
    try {
      voices = [...voices, ...await getElevenLabsVoices(env) as VoiceEntry[]];
    } catch (error) {
      console.error(JSON.stringify({ event: "voice_catalog_failed", provider: "elevenlabs" }));
      warnings.push(error instanceof Error ? error.message : "ElevenLabs voices are temporarily unavailable.");
    }
  }
  voices = [...voices.filter((voice) => voice.language === "multilingual" || !language || voice.language.toLowerCase().startsWith(language.toLowerCase())), ...custom];
  return jsonResponse({ voices, warnings });
}

async function getAsset(env: VoiceEnv, user: AuthenticatedUser, assetId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) return jsonResponse({ error: "Voice asset was not found." }, 404);
  const query = new URLSearchParams({
    id: `eq.${assetId}`,
    owner_id: `eq.${user.id}`,
    select: "id,storage_path,mime_type",
    limit: "1",
  });
  const rows = await databaseRequest<Array<{ id: string; storage_path: string; mime_type: string }>>(
    `/rest/v1/voice_assets?${query}`, env, user,
  );
  const asset = rows[0];
  if (!asset || !asset.storage_path.startsWith(`${user.id}/voice-assets/${assetId}.`)) {
    return jsonResponse({ error: "Voice asset was not found." }, 404);
  }
  const object = await env.MEDIA_BUCKET.get(asset.storage_path);
  if (!object) return jsonResponse({ error: "Stored voice audio was not found." }, 404);
  return new Response(object.body, {
    headers: {
      "content-type": asset.mime_type,
      "cache-control": "private, no-store",
      "content-length": String(object.size),
    },
  });
}

async function deleteAsset(env: VoiceEnv, user: AuthenticatedUser, assetId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) return jsonResponse({ error: "Voice asset was not found." }, 404);
  const query = new URLSearchParams({
    id: `eq.${assetId}`,
    owner_id: `eq.${user.id}`,
    select: "storage_path",
    limit: "1",
  });
  const rows = await databaseRequest<Array<{ storage_path: string }>>(`/rest/v1/voice_assets?${query}`, env, user);
  const asset = rows[0];
  if (!asset || !asset.storage_path.startsWith(`${user.id}/voice-assets/${assetId}.`)) {
    return jsonResponse({ error: "Voice asset was not found." }, 404);
  }
  await databaseRequest(`/rest/v1/voice_assets?id=eq.${assetId}&owner_id=eq.${user.id}`, env, user, { method: "DELETE" });
  await env.MEDIA_BUCKET.delete(asset.storage_path);
  return new Response(null, { status: 204 });
}

async function getHistory(env: VoiceEnv, user: AuthenticatedUser) {
  const query = new URLSearchParams({
    owner_id: `eq.${user.id}`,
    select: "id,project_id,provider,voice_id,language,mime_type,character_count,created_at",
    order: "created_at.desc",
    limit: "50",
  });
  const rows = await databaseRequest<unknown[]>(`/rest/v1/voice_assets?${query}`, env, user);
  return jsonResponse({ assets: rows });
}

async function getUsage(env: VoiceEnv, user: AuthenticatedUser) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const query = new URLSearchParams({
    owner_id: `eq.${user.id}`,
    created_at: `gte.${start.toISOString()}`,
    status: "in.(reserved,completed)",
    select: "provider,character_count,estimated_cost_usd,status,created_at",
  });
  const rows = await databaseRequest<Array<{ provider: ProviderId; character_count: number; estimated_cost_usd: number | null; status: string; created_at: string }>>(
    `/rest/v1/voice_usage?${query}`, env, user,
  );
  const currentRows = rows.filter((item) => item.status === "completed"
    || Date.parse(item.created_at) >= Date.now() - 15 * 60 * 1000);
  return jsonResponse({
    month: start.toISOString().slice(0, 7),
    characterLimit: MONTHLY_CHARACTER_LIMIT,
    charactersUsed: currentRows.reduce((total, item) => total + item.character_count, 0),
    estimatedCostUsd: currentRows.every((item) => item.estimated_cost_usd !== null)
      ? currentRows.reduce((total, item) => total + Number(item.estimated_cost_usd), 0)
      : null,
    providers: currentRows.reduce<Record<string, number>>((summary, item) => {
      summary[item.provider] = (summary[item.provider] ?? 0) + item.character_count;
      return summary;
    }, {}),
  });
}

export async function handleVoiceApi(
  request: Request,
  env: VoiceEnv,
  user: AuthenticatedUser,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (request.method === "GET" && path === "/api/v1/voice/providers") {
    return jsonResponse({
      providers: [
        { id: "azure", name: "Azure AI Speech", tier: "standard", available: Boolean(env.SUPABASE_SERVICE_ROLE_KEY && env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) },
        { id: "elevenlabs", name: "ElevenLabs", tier: "premium", available: Boolean(env.SUPABASE_SERVICE_ROLE_KEY && env.ELEVENLABS_API_KEY) },
      ],
      separationAvailable: Boolean(env.SUPABASE_SERVICE_ROLE_KEY && env.VOICE_SEPARATION_URL && env.VOICE_SEPARATION_SERVICE_TOKEN),
    });
  }
  if (request.method === "GET" && path === "/api/v1/voice/voices") return listVoices(request, env, user);
  if (request.method === "GET" && path === "/api/v1/voice/usage") return getUsage(env, user);
  if (request.method === "GET" && path === "/api/v1/voice/history") return getHistory(env, user);
  if (request.method === "POST" && path === "/api/v1/voice/generate") return handleGeneration(request, env, user, false);
  if (request.method === "POST" && path === "/api/v1/voice/sample") return handleGeneration(request, env, user, true);
  if (request.method === "POST" && path === "/api/v1/voice/clones") return handleClone(request, env, user);
  if (request.method === "POST" && path === "/api/v1/voice/separate") return handleSeparate(request, env, user);
  if (request.method === "POST" && path === "/api/v1/voice/transcribe") return handleTranscribe(request, env, user);

  const assetMatch = /^\/api\/v1\/voice\/assets\/([0-9a-f-]{36})$/i.exec(path);
  if (request.method === "GET" && assetMatch) return getAsset(env, user, assetMatch[1]);
  if (request.method === "DELETE" && assetMatch) return deleteAsset(env, user, assetMatch[1]);

  const cloneMatch = /^\/api\/v1\/voice\/clones\/([0-9a-f-]{36})$/i.exec(path);
  if (request.method === "DELETE" && cloneMatch) {
    const rows = await databaseRequest<Array<{ provider_voice_id: string }>>(
      `/rest/v1/voice_custom_voices?id=eq.${cloneMatch[1]}&select=provider_voice_id&limit=1`, env, user,
    );
    const clone = rows[0];
    if (!clone) return jsonResponse({ error: "Custom voice was not found." }, 404);
    if (!env.ELEVENLABS_API_KEY) return jsonResponse({ error: "ElevenLabs is not configured." }, 503);
    const providerResponse = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(clone.provider_voice_id)}`, {
      method: "DELETE",
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY },
    });
    if (!providerResponse.ok && providerResponse.status !== 404) {
      throw new Error(`ElevenLabs could not delete this custom voice (${providerResponse.status}).`);
    }
    await databaseAdminRequest(`/rest/v1/voice_custom_voices?id=eq.${cloneMatch[1]}&owner_id=eq.${user.id}`, env, { method: "DELETE" });
    return new Response(null, { status: 204 });
  }

  return jsonResponse({ error: "Voice API route was not found." }, 404);
}
