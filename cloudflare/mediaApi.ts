/// <reference types="@cloudflare/workers-types" />
import { CHARACTER_PORTRAITS } from "./characterPortraits";

export const MEDIA_TASKS = [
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

export type MediaTask = (typeof MEDIA_TASKS)[number];
type MediaProvider = "cloudflare" | "elevenlabs" | "pollinations" | "replicate" | "fal" | "python";
type AuthenticatedUser = { id: string; token: string };
type MediaInput = {
  task: MediaTask;
  prompt: string;
  width: number;
  height: number;
  duration: number;
  aspectRatio: "16:9" | "9:16" | "1:1";
  sourceImage?: { mimeType: string; data: string };
  /** Set for "character-swap", where `sourceImage` is the character's portrait. */
  swap?: { videoKey: string; resolution: "480p" | "720p" };
};
type MediaInputField = "prompt" | "width" | "height" | "aspectRatio" | "duration" | "sourceImage";
type MediaInputTarget = {
  name?: string;
  type?: "string" | "array";
  scale?: number;
  min?: number;
  max?: number;
};
type MediaFieldMapping = {
  fields: Partial<Record<MediaInputField, MediaInputTarget | null>>;
  extra: Record<string, string | number | boolean>;
};
type MediaJob = {
  id: string;
  ownerId: string;
  task: MediaTask;
  providers: MediaProvider[];
  providerIndex: number;
  provider: MediaProvider;
  remoteId?: string;
  attempts: Array<{ provider: MediaProvider; message: string }>;
  status: "pending" | "completed" | "failed";
  assetKey?: string;
  inputKey: string;
  videoKey?: string;
  mimeType?: string;
  createdAt: number;
  updatedAt: number;
};

export type MediaEnv = {
  MEDIA_BUCKET: R2Bucket;
  AI?: { run: (model: string, input: Record<string, unknown>, options?: { gateway: { id: string } }) => Promise<unknown> };
  CLOUDFLARE_AI_MEDIA_MODELS?: string;
  CLOUDFLARE_AI_MEDIA_FIELDS?: string;
  ELEVENLABS_API_KEY?: string;
  ELEVENLABS_MEDIA_MODELS?: string;
  ELEVENLABS_MEDIA_FIELDS?: string;
  POLLINATIONS_API_KEY?: string;
  POLLINATIONS_MEDIA_MODELS?: string;
  POLLINATIONS_MEDIA_FIELDS?: string;
  REPLICATE_API_TOKEN?: string;
  REPLICATE_MEDIA_MODELS?: string;
  REPLICATE_MEDIA_FIELDS?: string;
  FAL_KEY?: string;
  FAL_MEDIA_MODELS?: string;
  FAL_MEDIA_FIELDS?: string;
  PYTHON_MEDIA_API_URL?: string;
  PYTHON_MEDIA_API_TOKEN?: string;
};

const MAX_REQUEST_BYTES = 7 * 1024 * 1024;
const MAX_SOURCE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_RESULT_BYTES = 80 * 1024 * 1024;
const MAX_SWAP_VIDEO_BYTES = 32 * 1024 * 1024;
/** One minute at the 24 frames a second the app sends. Providers bill this task for every frame. */
const MAX_SWAP_FRAMES = 60 * 24 + 24;
const MAX_REPLICATE_DATA_URL_BYTES = 256 * 1024;
const JOB_LIFETIME_MS = 24 * 60 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TASK_SET = new Set<string>(MEDIA_TASKS);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function readInputTarget(value: unknown): MediaInputTarget | null | undefined {
  const validName = (name: unknown): name is string => typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?$/.test(name);
  if (value === null) return null;
  if (validName(value)) return { name: value };
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const target: MediaInputTarget = {};
  if (validName(record.name)) target.name = record.name;
  if (record.type === "string" || record.type === "array") target.type = record.type;
  for (const key of ["scale", "min", "max"] as const) {
    const number = record[key];
    if (typeof number === "number" && Number.isFinite(number)) target[key] = number;
  }
  return target;
}

function readInputFieldMap(value: string | undefined) {
  if (!value?.trim()) return {} as Partial<Record<MediaTask, MediaFieldMapping>>;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(value) as Record<string, unknown>;
  } catch {
    throw new Error("AI media input-field settings must be valid JSON objects keyed by generation task.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI media input-field settings must be JSON objects keyed by generation task.");
  }
  const result: Partial<Record<MediaTask, MediaFieldMapping>> = {};
  const fields = new Set<string>(["prompt", "width", "height", "aspectRatio", "duration", "sourceImage"]);
  for (const [task, mapping] of Object.entries(parsed)) {
    if (!TASK_SET.has(task) || !mapping || typeof mapping !== "object" || Array.isArray(mapping)) continue;
    const parsedMapping: MediaFieldMapping = { fields: {}, extra: {} };
    for (const [field, value] of Object.entries(mapping)) {
      if (field === "extra" && value && typeof value === "object" && !Array.isArray(value)) {
        for (const [name, constant] of Object.entries(value)) {
          if (["string", "number", "boolean"].includes(typeof constant)) {
            parsedMapping.extra[name] = constant as string | number | boolean;
          }
        }
        continue;
      }
      const target = fields.has(field) ? readInputTarget(value) : undefined;
      if (target !== undefined) parsedMapping.fields[field as MediaInputField] = target;
    }
    result[task as MediaTask] = parsedMapping;
  }
  return result;
}

function pythonBaseUrl(env: MediaEnv) {
  const value = env.PYTHON_MEDIA_API_URL?.trim();
  if (!value) throw new Error("The self-hosted Python fallback is not configured.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("The self-hosted Python API URL is invalid.");
  }
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
    || url.username || url.password || url.search || url.hash
  ) {
    throw new Error("The self-hosted Python API must use HTTPS and cannot include credentials or query parameters.");
  }
  return url.toString().replace(/\/+$/, "");
}

function readModelMap(value: string | undefined) {
  if (!value?.trim()) return {} as Partial<Record<MediaTask, string>>;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(value) as Record<string, unknown>;
  } catch {
    throw new Error("AI media model settings must be valid JSON objects keyed by generation task.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI media model settings must be JSON objects keyed by generation task.");
  }
  const models: Partial<Record<MediaTask, string>> = {};
  for (const [task, model] of Object.entries(parsed)) {
    if (TASK_SET.has(task) && typeof model === "string" && model.trim()) {
      models[task as MediaTask] = model.trim();
    }
  }
  return models;
}

async function readJsonBody(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) {
    throw new Error("The generation request is too large.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error("The generation request body is missing.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new Error("The generation request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
  } catch {
    throw new Error("The generation request must be valid JSON.");
  }
}

function validateInput(body: Record<string, unknown>): MediaInput {
  if (typeof body.task !== "string" || !TASK_SET.has(body.task)) {
    throw new Error("Choose a supported AI media generation task.");
  }
  if (body.task === "character-swap") throw new Error("Character swaps need a video.");
  if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 2000) {
    throw new Error("Enter a prompt between 1 and 2,000 characters.");
  }
  const width = Number(body.width ?? 1024);
  const height = Number(body.height ?? 576);
  const duration = Number(body.duration ?? 5);
  const aspectRatio = body.aspectRatio;
  if (!Number.isInteger(width) || width < 256 || width > 1536
    || !Number.isInteger(height) || height < 256 || height > 1536) {
    throw new Error("Choose image dimensions between 256 and 1,536 pixels.");
  }
  if (!Number.isFinite(duration) || duration < 1 || duration > 10) {
    throw new Error("Choose a generation duration between 1 and 10 seconds.");
  }
  if (aspectRatio !== "16:9" && aspectRatio !== "9:16" && aspectRatio !== "1:1") {
    throw new Error("Choose a supported aspect ratio.");
  }
  const needsImage = body.task === "image-to-video" || body.task === "visual-enhancement";
  let sourceImage: MediaInput["sourceImage"];
  if (needsImage) {
    const source = body.sourceImage;
    if (!source || typeof source !== "object") throw new Error("Choose an input image for this task.");
    const candidate = source as Record<string, unknown>;
    if (typeof candidate.mimeType !== "string" || !["image/jpeg", "image/png", "image/webp"].includes(candidate.mimeType)
      || typeof candidate.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(candidate.data)) {
      throw new Error("Choose a valid JPEG, PNG, or WebP input image.");
    }
    const estimatedBytes = Math.floor(candidate.data.length * 3 / 4);
    if (estimatedBytes > MAX_SOURCE_IMAGE_BYTES) throw new Error("Input images must be 5 MiB or smaller.");
    sourceImage = { mimeType: candidate.mimeType, data: candidate.data };
  }
  return {
    task: body.task as MediaTask,
    prompt: body.prompt.trim(),
    width,
    height,
    duration,
    aspectRatio,
    sourceImage,
  };
}

function providerList(input: MediaInput, env: MediaEnv): MediaProvider[] {
  const cloudflare = readModelMap(env.CLOUDFLARE_AI_MEDIA_MODELS);
  const elevenlabs = readModelMap(env.ELEVENLABS_MEDIA_MODELS);
  const replicate = readModelMap(env.REPLICATE_MEDIA_MODELS);
  const fal = readModelMap(env.FAL_MEDIA_MODELS);
  const pollinations = readModelMap(env.POLLINATIONS_MEDIA_MODELS);
  return [
    ...(env.AI && cloudflare[input.task] ? ["cloudflare" as const] : []),
    ...(env.ELEVENLABS_API_KEY && elevenlabs[input.task] ? ["elevenlabs" as const] : []),
    // Free credit comes before the paid fallbacks.
    ...(env.POLLINATIONS_API_KEY && pollinations[input.task] ? ["pollinations" as const] : []),
    ...(env.FAL_KEY && fal[input.task] ? ["fal" as const] : []),
    ...(env.REPLICATE_API_TOKEN && replicate[input.task] ? ["replicate" as const] : []),
    ...(env.PYTHON_MEDIA_API_URL && env.PYTHON_MEDIA_API_TOKEN && input.task !== "character-swap" ? ["python" as const] : []),
  ];
}

function getProviderCapabilities(env: MediaEnv) {
  const cloudflare = readModelMap(env.CLOUDFLARE_AI_MEDIA_MODELS);
  const elevenlabs = readModelMap(env.ELEVENLABS_MEDIA_MODELS);
  const replicate = readModelMap(env.REPLICATE_MEDIA_MODELS);
  const fal = readModelMap(env.FAL_MEDIA_MODELS);
  const pollinations = readModelMap(env.POLLINATIONS_MEDIA_MODELS);
  return [
    { id: "cloudflare", name: "Cloudflare Workers AI", tasks: env.AI ? Object.keys(cloudflare) : [] },
    { id: "elevenlabs", name: "ElevenLabs", tasks: env.ELEVENLABS_API_KEY ? Object.keys(elevenlabs) : [] },
    { id: "pollinations", name: "Pollinations", tasks: env.POLLINATIONS_API_KEY ? Object.keys(pollinations) : [] },
    { id: "fal", name: "fal.ai", tasks: env.FAL_KEY ? Object.keys(fal) : [] },
    { id: "replicate", name: "Replicate", tasks: env.REPLICATE_API_TOKEN ? Object.keys(replicate) : [] },
    { id: "python", name: "Self-hosted Python", tasks: env.PYTHON_MEDIA_API_URL && env.PYTHON_MEDIA_API_TOKEN ? MEDIA_TASKS.filter((task) => task !== "character-swap") : [] },
  ];
}

function modelFor(provider: MediaProvider, task: MediaTask, env: MediaEnv) {
  if (provider === "cloudflare") return readModelMap(env.CLOUDFLARE_AI_MEDIA_MODELS)[task];
  if (provider === "elevenlabs") return readModelMap(env.ELEVENLABS_MEDIA_MODELS)[task];
  if (provider === "pollinations") return readModelMap(env.POLLINATIONS_MEDIA_MODELS)[task];
  if (provider === "replicate") return readModelMap(env.REPLICATE_MEDIA_MODELS)[task];
  if (provider === "fal") return readModelMap(env.FAL_MEDIA_MODELS)[task];
  return undefined;
}

function outputMimeType(task: MediaTask) {
  if (task === "text-to-image" || task === "scene-generation" || task === "visual-enhancement") return "image/png";
  if (task === "music-generation" || task === "sound-effects") return "audio/wav";
  return "video/mp4";
}

// Cloudflare hosts "@cf/" models itself; other IDs are partner models billed through AI Gateway credits.
function isWorkersAiModel(provider: MediaProvider, task: MediaTask, env: MediaEnv) {
  return provider === "cloudflare" && !!modelFor(provider, task, env)?.startsWith("@cf/");
}

function mediaInput(input: MediaInput, provider: MediaProvider, env: MediaEnv, sourceUrl?: string) {
  const source = input.sourceImage;
  const defaults: Record<MediaInputField, string> = {
    prompt: "prompt",
    width: "width",
    height: "height",
    aspectRatio: "aspect_ratio",
    duration: "duration",
    sourceImage: provider === "fal" ? "image_url" : "image",
  };
  const canonical: Record<MediaInputField, unknown> = {
    prompt: input.prompt,
    width: input.width,
    height: input.height,
    aspectRatio: input.aspectRatio,
    duration: input.duration,
    sourceImage: source
      ? isWorkersAiModel(provider, input.task, env) ? source.data : sourceUrl ?? `data:${source.mimeType};base64,${source.data}`
      : undefined,
  };
  const fieldConfig = provider === "cloudflare" ? env.CLOUDFLARE_AI_MEDIA_FIELDS
    : provider === "elevenlabs" ? env.ELEVENLABS_MEDIA_FIELDS
    : provider === "pollinations" ? env.POLLINATIONS_MEDIA_FIELDS
    : provider === "replicate" ? env.REPLICATE_MEDIA_FIELDS
      : provider === "fal" ? env.FAL_MEDIA_FIELDS : undefined;
  const mapping = readInputFieldMap(fieldConfig)[input.task];
  const values: Record<string, unknown> = { ...mapping?.extra };
  for (const field of Object.keys(canonical) as MediaInputField[]) {
    let value = canonical[field];
    const target = mapping?.fields[field];
    if (value === undefined || target === null) continue;
    if (typeof value === "number" && target) {
      value = Math.min(target.max ?? Infinity, Math.max(target.min ?? -Infinity, value * (target.scale ?? 1)));
    }
    if (target?.type === "string") value = String(value);
    if (target?.type === "array") value = [value];
    // A dotted name such as "image_size.width" fills a nested object.
    const [name, nestedName] = (target?.name ?? defaults[field]).split(".");
    if (nestedName) values[name] = { ...(values[name] as Record<string, unknown> | undefined), [nestedName]: value };
    else values[name] = value;
  }
  return values;
}

function decodeBase64(value: string) {
  const normalized = value.replace(/^data:[^,]+,/, "");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function pickUrl(value: unknown): string | null {
  if (typeof value === "string") {
    if (/^https:\/\//i.test(value)) return value;
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = pickUrl(item);
      if (url) return url;
    }
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["url", "video_url", "audio_url", "image_url", "video", "audio", "audio_file", "images", "output", "result"]) {
      const url = pickUrl(record[key]);
      if (url) return url;
    }
  }
  return null;
}

function validOutputUrl(provider: MediaProvider, value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    // Partner models return presigned URLs on varying storage hosts, reported by the trusted AI binding.
    if (provider === "cloudflare") return host.includes(".") && !/^[\d.]+$/.test(host) && !url.username && !url.password;
    if (provider === "replicate") return host === "replicate.delivery" || host.endsWith(".replicate.delivery");
    if (provider === "fal") return host === "fal.media" || host.endsWith(".fal.media");
    return false;
  } catch {
    return false;
  }
}

async function fetchProviderOutput(provider: MediaProvider, url: string) {
  if (!validOutputUrl(provider, url)) throw new Error(`${provider} returned an untrusted asset URL.`);
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`${provider} returned a redirect for its generated asset.`);
  }
  return response;
}

function assetMimeType(response: Response, fallbackMimeType: string) {
  const declared = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (declared === "audio/mp3") return "audio/mpeg";
  if (declared === "audio/wave" || declared === "audio/vnd.wave") return "audio/wav";
  if (declared && declared !== "application/octet-stream" && declared !== "binary/octet-stream") return declared;
  // Provider CDNs sometimes serve files untyped; the file extension is then the best signal.
  const extension = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(response.url)?.[1].toLowerCase() ?? "";
  const byExtension: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm",
  };
  return byExtension[extension] ?? fallbackMimeType;
}

async function storeAsset(
  env: MediaEnv,
  userId: string,
  id: string,
  task: MediaTask,
  response: Response,
  fallbackMimeType: string,
) {
  if (!response.ok) throw new Error(`The generated asset could not be retrieved (${response.status}).`);
  if (!response.body) throw new Error("The provider did not return an asset.");
  const mimeType = assetMimeType(response, fallbackMimeType);
  const allowedTypes = task === "text-to-image" || task === "scene-generation" || task === "visual-enhancement"
      ? ["image/png", "image/jpeg", "image/webp"]
      : task === "music-generation" || task === "sound-effects"
        ? ["audio/wav", "audio/x-wav", "audio/mpeg", "audio/ogg"]
        : ["video/mp4", "video/webm"];
  if (!allowedTypes.includes(mimeType)) throw new Error("The provider returned an unsupported asset type.");
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_RESULT_BYTES) throw new Error("The generated asset exceeded the 80 MiB size limit.");
  const extension = mimeType === "image/jpeg" ? "jpg"
    : mimeType === "image/webp" ? "webp"
      : mimeType.startsWith("image/") ? "png"
        : mimeType === "audio/mpeg" ? "mp3"
          : mimeType === "audio/ogg" ? "ogg"
            : mimeType.startsWith("audio/") ? "wav"
              : mimeType === "video/webm" ? "webm" : "mp4";
  const key = `ai-media/assets/${userId}/${id}.${extension}`;
  let total = 0;
  const limitedStream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > MAX_RESULT_BYTES) {
          controller.error(new Error("The generated asset exceeded the 80 MiB size limit."));
          return;
        }
        controller.enqueue(chunk);
      },
  }));
  // R2 only accepts streams whose length is known up front. Content-Length describes the
  // compressed size when an encoding is applied, so buffer those and unsized responses.
  const knownLength = contentLength > 0 && !response.headers.get("content-encoding");
  try {
      const body = knownLength
        ? limitedStream.pipeThrough(new FixedLengthStream(contentLength))
        : await new Response(limitedStream).arrayBuffer();
      await env.MEDIA_BUCKET.put(key, body, {
        httpMetadata: { contentType: mimeType, cacheControl: "private, no-store" },
        customMetadata: { ownerId: userId, generationId: id, expiresAt: String(Date.now() + JOB_LIFETIME_MS) },
      });
  } catch (error) {
      await env.MEDIA_BUCKET.delete(key);
      throw error;
  }
  if (total === 0) {
      await env.MEDIA_BUCKET.delete(key);
      throw new Error("The provider returned an empty asset.");
  }
  return { key, mimeType };
}

function sniffImageMimeType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  return null;
}

async function storeInlineAsset(
  env: MediaEnv,
  userId: string,
  id: string,
  task: MediaTask,
  output: unknown,
  mimeType = outputMimeType(task),
) {
  if (output instanceof Response) {
    return await storeAsset(env, userId, id, task, output, mimeType);
  }
  if (output instanceof ReadableStream) {
    return await storeInlineAsset(env, userId, id, task, new Response(output, {
      headers: { "content-type": mimeType },
    }), mimeType);
  }
  if (output instanceof ArrayBuffer || output instanceof Uint8Array) {
    const bytes = output instanceof Uint8Array ? output : new Uint8Array(output);
    const actualMimeType = (mimeType.startsWith("image/") && sniffImageMimeType(bytes)) || mimeType;
    return await storeAsset(env, userId, id, task, new Response(bytes, { headers: { "content-type": actualMimeType } }), actualMimeType);
  }
  if (typeof output === "string") {
    const url = pickUrl(output);
    if (url) return { externalUrl: url };
  }
  if (output && typeof output === "object") {
    const record = output as Record<string, unknown>;
    const direct = record.image ?? record.audio ?? record.video ?? record.output;
    if (direct instanceof Uint8Array || direct instanceof ArrayBuffer) {
      return await storeInlineAsset(env, userId, id, task, direct, mimeType);
    }
    if (typeof direct === "string" && !/^https:\/\//i.test(direct)) {
      return await storeInlineAsset(env, userId, id, task, decodeBase64(direct), mimeType);
    }
    const url = pickUrl(output);
    if (url) return { externalUrl: url };
  }
  throw new Error("The provider returned an unrecognized result.");
}

function jobKey(userId: string, id: string) {
  return `ai-media/jobs/${userId}/${id}.json`;
}

function inputKey(userId: string, id: string) {
  return `ai-media/inputs/${userId}/${id}.json`;
}

async function saveJob(env: MediaEnv, job: MediaJob) {
  job.updatedAt = Date.now();
  await env.MEDIA_BUCKET.put(jobKey(job.ownerId, job.id), JSON.stringify(job), {
    httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
    customMetadata: { ownerId: job.ownerId, expiresAt: String(job.createdAt + JOB_LIFETIME_MS) },
  });
  if (job.status === "completed" || job.status === "failed") {
    await deleteInputs(env, job);
  }
}

async function deleteInputs(env: MediaEnv, job: MediaJob) {
  await env.MEDIA_BUCKET.delete(job.videoKey ? [job.inputKey, job.videoKey] : job.inputKey);
}

async function loadJob(env: MediaEnv, userId: string, id: string): Promise<MediaJob | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const object = await env.MEDIA_BUCKET.get(jobKey(userId, id));
  if (!object || object.customMetadata?.ownerId !== userId) return null;
  const job = JSON.parse(await object.text()) as MediaJob;
  if (job.ownerId !== userId || job.id !== id) return null;
  if (Date.now() > job.createdAt + JOB_LIFETIME_MS) {
    await env.MEDIA_BUCKET.delete(jobKey(userId, id));
    if (job.assetKey) await env.MEDIA_BUCKET.delete(job.assetKey);
    await deleteInputs(env, job);
    return null;
  }
  return job;
}

async function loadInput(env: MediaEnv, job: MediaJob): Promise<MediaInput> {
  if (!job.inputKey.startsWith(`ai-media/inputs/${job.ownerId}/`)) {
    throw new Error("The generation input is not owned by this account.");
  }
  const object = await env.MEDIA_BUCKET.get(job.inputKey);
  if (!object || object.customMetadata?.ownerId !== job.ownerId) {
    throw new Error("The generation input expired before provider failover completed.");
  }
  return JSON.parse(await object.text()) as MediaInput;
}

const CONTENT_FILTER_MESSAGE = "The content filter blocked this image or prompt. Try a different image or wording; visible brand logos can trigger it.";

// Local development shares the deployed Worker, so the page's address decides who sees provider details.
function isDevelopmentRequest(request: Request) {
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(request.headers.get("origin") ?? "").hostname);
  } catch {
    return false;
  }
}

/** Why a generation failed: every provider's reason in development, and only what users can act on in production. */
function failureMessage(job: MediaJob, showDetails: boolean) {
  if (showDetails) {
    return `AI generation failed across all configured providers: ${job.attempts.map((attempt) => `${attempt.provider}: ${attempt.message}`).join("; ")}`;
  }
  if (job.attempts.some((attempt) => attempt.message === CONTENT_FILTER_MESSAGE)) return CONTENT_FILTER_MESSAGE;
  return "AI generation is temporarily unavailable. Please try again later.";
}

function publicJob(job: MediaJob, showDetails: boolean) {
  return {
    id: job.id,
    task: job.task,
    status: job.status,
    provider: job.provider,
    attempts: showDetails ? job.attempts : [],
    resultUrl: job.status === "completed" ? `/api/v1/media/generations/${job.id}/asset` : undefined,
    error: job.status === "failed" ? failureMessage(job, showDetails) : undefined,
  };
}

async function readProviderJson(response: Response, provider: string) {
  const text = await response.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`${provider} returned invalid JSON (${response.status}).`);
  }
  if (!response.ok) throw new Error(providerError(provider, response.status, body));
  return body;
}

// Names the refusals the account owner can fix, without passing on the raw provider response.
function providerError(provider: string, status: number, body: Record<string, unknown>) {
  const detail = typeof body.detail === "string" ? body.detail : "";
  // fal.ai answers 403, not 402, when the account has no balance left.
  if (status === 402 || (status === 403 && /balance|billing/i.test(detail))) {
    return `${provider} has no credit left (${status}). Add credit in its billing settings.`;
  }
  if (status === 401 || status === 403) return `${provider} did not accept the API key or its permissions (${status}).`;
  return `${provider} rejected the request (${status}).`;
}

// Surface only the machine-readable reason, such as missing_permissions, never the raw provider response.
async function elevenLabsError(response: Response) {
  let reason = "";
  try {
    const { detail } = await response.json() as { detail?: { status?: unknown; code?: unknown } };
    const code = detail?.status ?? detail?.code;
    if (typeof code === "string" && /^[a-z_]+$/i.test(code)) reason = `: ${code}`;
  } catch {
    // The status code alone is still useful.
  }
  return `ElevenLabs rejected the request (${response.status})${reason}.`;
}

function pollinationsError(status: number) {
  if (status === 401 || status === 403) return `Pollinations did not accept the API key or model (${status}).`;
  if (status === 402) return "Pollinations credit is used up or restricted (402).";
  if (status === 429) return "Pollinations is receiving too many requests (429).";
  return `Pollinations rejected the request (${status}).`;
}

// Replicate only accepts data URLs for small files, so larger images go through its file API.
async function replicateSourceUrl(token: string, source: MediaInput["sourceImage"]) {
  if (!source) return undefined;
  const bytes = decodeBase64(source.data);
  if (bytes.byteLength <= MAX_REPLICATE_DATA_URL_BYTES) return undefined;
  return uploadToReplicate(token, bytes, source.mimeType);
}

async function uploadToReplicate(token: string, bytes: BufferSource, mimeType: string) {
  const form = new FormData();
  form.append("content", new Blob([bytes], { type: mimeType }), `source.${mimeType.split("/")[1]}`);
  const response = await fetch("https://api.replicate.com/v1/files", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await readProviderJson(response, "Replicate");
  const url = (body.urls as Record<string, unknown> | undefined)?.get;
  if (typeof url !== "string") throw new Error("Replicate did not accept the input file.");
  return url;
}

const FAL_EXPIRY = JSON.stringify({ expiration_duration_seconds: 24 * 60 * 60 });

/** fal.ai reads videos from a link, so the clip goes to its own storage and is deleted from there after a day. */
async function uploadToFal(key: string, bytes: BufferSource, mimeType: string) {
  const response = await fetch("https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3", {
    method: "POST",
    headers: { authorization: `Key ${key}`, "content-type": "application/json", "x-fal-object-lifecycle": FAL_EXPIRY },
    body: JSON.stringify({ content_type: mimeType, file_name: "source.mp4" }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await readProviderJson(response, "fal.ai");
  if (typeof body.upload_url !== "string" || typeof body.file_url !== "string") throw new Error("fal.ai did not accept the video.");
  const upload = await fetch(body.upload_url, {
    method: "PUT",
    headers: { "content-type": mimeType },
    body: bytes,
    signal: AbortSignal.timeout(60_000),
  });
  if (!upload.ok) throw new Error(`fal.ai did not accept the video (${upload.status}).`);
  return body.file_url;
}

/** Uploads the clip to the provider and describes the swap in the provider's own field names. */
async function characterSwapInput(env: MediaEnv, input: MediaInput, provider: "fal" | "replicate", key: string) {
  if (!input.swap || !input.sourceImage) throw new Error("The character swap is missing its video or character.");
  const object = await env.MEDIA_BUCKET.get(input.swap.videoKey);
  if (!object) throw new Error("The video for this swap has expired.");
  const video = await object.arrayBuffer();
  if (provider === "fal") {
    return {
      video_url: await uploadToFal(key, video, "video/mp4"),
      image_url: `data:${input.sourceImage.mimeType};base64,${input.sourceImage.data}`,
      resolution: input.swap.resolution,
      enable_safety_checker: true,
    };
  }
  return {
    video: await uploadToReplicate(key, video, "video/mp4"),
    character_image: await uploadToReplicate(key, decodeBase64(input.sourceImage.data), input.sourceImage.mimeType),
    resolution: input.swap.resolution === "720p" ? "720" : "480",
    merge_audio: false,
  };
}

// fal.ai serves queue status and results under the owner and app only; the full model path returns 405.
function falRequestUrl(model: string, requestId: string) {
  return `https://queue.fal.run/${model.split("/").slice(0, 2).join("/")}/requests/${encodeURIComponent(requestId)}`;
}

// Turns the Workers AI errors that users can act on into plain wording.
export function describeAiError(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;
  if (/\b4006\b|daily free allocation/i.test(error.message)) {
    return "Cloudflare's free daily AI allowance is used up. It resets at 00:00 UTC.";
  }
  if (/\b2021\b|insufficient unified billing credits/i.test(error.message)) {
    return "Cloudflare AI Gateway has no credit left. Add credit in the AI Gateway dashboard.";
  }
  if (/\b3030\b.*flagged/i.test(error.message)) {
    return CONTENT_FILTER_MESSAGE;
  }
  return error.message.slice(0, 180);
}

// FLUX.2 models take multipart form data, with source images as binary parts.
function workersAiInput(model: string, input: MediaInput, env: MediaEnv): Record<string, unknown> {
  const values = mediaInput(input, "cloudflare", env);
  if (!model.startsWith("@cf/black-forest-labs/flux-2-")) return values;
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    if (name.startsWith("input_image_") && input.sourceImage) {
      form.append(name, new Blob([decodeBase64(input.sourceImage.data)], { type: input.sourceImage.mimeType }), "source");
    } else {
      form.append(name, String(value));
    }
  }
  const encoded = new Response(form);
  return { multipart: { body: encoded.body, contentType: encoded.headers.get("content-type") } };
}

async function submitProvider(env: MediaEnv, job: MediaJob, input: MediaInput, provider: MediaProvider) {
  const model = modelFor(provider, input.task, env);
  if (provider === "cloudflare") {
    if (!env.AI || !model) throw new Error("Workers AI is not configured for this task.");
    const result = isWorkersAiModel(provider, input.task, env)
      ? await env.AI.run(model, workersAiInput(model, input, env))
      : await env.AI.run(model, mediaInput(input, provider, env), { gateway: { id: "default" } });
    const state = result && typeof result === "object" ? (result as Record<string, unknown>).state : undefined;
    if (typeof state === "string" && state !== "Completed") throw new Error("The Cloudflare partner model did not complete the generation.");
    const mimeType = model === "@cf/black-forest-labs/flux-1-schnell" ? "image/jpeg" : outputMimeType(job.task);
    const stored = await storeInlineAsset(env, job.ownerId, job.id, job.task, result, mimeType);
    if ("externalUrl" in stored) {
      const asset = await storeAsset(env, job.ownerId, job.id, job.task, await fetchProviderOutput(provider, stored.externalUrl), outputMimeType(job.task));
      job.assetKey = asset.key;
      job.mimeType = asset.mimeType;
    } else {
      job.assetKey = stored.key;
      job.mimeType = stored.mimeType;
    }
    job.status = "completed";
    return;
  }

  if (provider === "elevenlabs") {
    if (!env.ELEVENLABS_API_KEY || !model) throw new Error("ElevenLabs is not configured for this task.");
    const endpoint = input.task === "music-generation" ? "music" : "sound-generation";
    const response = await fetch(`https://api.elevenlabs.io/v1/${endpoint}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ ...mediaInput(input, provider, env), model_id: model }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) throw new Error(await elevenLabsError(response));
    const asset = await storeAsset(env, job.ownerId, job.id, job.task, new Response(response.body, {
      headers: { "content-type": "audio/mpeg" },
    }), "audio/mpeg");
    job.assetKey = asset.key;
    job.mimeType = asset.mimeType;
    job.status = "completed";
    return;
  }

  if (provider === "pollinations") {
    if (!env.POLLINATIONS_API_KEY || !model) throw new Error("Pollinations is not configured for this task.");
    const { width, height, ...values } = mediaInput(input, provider, env);
    const response = await fetch("https://gen.pollinations.ai/v1/images/generations", {
      method: "POST",
      headers: { authorization: `Bearer ${env.POLLINATIONS_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        ...values,
        model,
        size: `${width}x${height}`,
        response_format: "b64_json",
        // Identical requests return a shared cached image, so each generation needs its own seed.
        seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 1,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(pollinationsError(response.status));
    const body = await readProviderJson(response, "Pollinations");
    const image = Array.isArray(body.data) ? (body.data[0] as { b64_json?: unknown } | undefined)?.b64_json : undefined;
    if (typeof image !== "string" || !image) throw new Error("Pollinations did not return an image.");
    const asset = await storeInlineAsset(env, job.ownerId, job.id, job.task, decodeBase64(image));
    if ("externalUrl" in asset) throw new Error("Pollinations did not return an image.");
    job.assetKey = asset.key;
    job.mimeType = asset.mimeType;
    job.status = "completed";
    return;
  }

  if (provider === "replicate") {
    if (!env.REPLICATE_API_TOKEN || !model) throw new Error("Replicate is not configured for this task.");
    if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i.test(model)) throw new Error("Replicate model configuration is invalid.");
    const values = input.swap
      ? await characterSwapInput(env, input, "replicate", env.REPLICATE_API_TOKEN)
      : mediaInput(input, provider, env, await replicateSourceUrl(env.REPLICATE_API_TOKEN, input.sourceImage));
    const response = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.REPLICATE_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ input: values }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await readProviderJson(response, "Replicate");
    if (typeof body.id !== "string") throw new Error("Replicate did not create a generation job.");
    job.remoteId = body.id;
    job.status = "pending";
    return;
  }

  if (provider === "fal") {
    if (!env.FAL_KEY || !model) throw new Error("fal.ai is not configured for this task.");
    if (!/^[a-z0-9][a-z0-9/._-]*$/i.test(model) || model.includes("..")) throw new Error("fal.ai model configuration is invalid.");
    const values = input.swap ? await characterSwapInput(env, input, "fal", env.FAL_KEY) : mediaInput(input, provider, env);
    const response = await fetch(`https://queue.fal.run/${model}`, {
      method: "POST",
      headers: {
        authorization: `Key ${env.FAL_KEY}`,
        "content-type": "application/json",
        ...(input.swap ? { "x-fal-object-lifecycle-preference": FAL_EXPIRY } : {}),
      },
      body: JSON.stringify(values),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await readProviderJson(response, "fal.ai");
    if (typeof body.request_id !== "string") throw new Error("fal.ai did not create a generation job.");
    job.remoteId = body.request_id;
    job.status = "pending";
    return;
  }

  if (!env.PYTHON_MEDIA_API_TOKEN) throw new Error("The self-hosted Python fallback is not configured.");
  const baseUrl = pythonBaseUrl(env);
  const endpoint = new URL("/v1/generations", baseUrl);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { authorization: `Bearer ${env.PYTHON_MEDIA_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ ...input, sourceImage: input.sourceImage }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await readProviderJson(response, "Self-hosted Python");
  if (typeof body.id !== "string") throw new Error("The self-hosted Python service did not create a generation job.");
  job.remoteId = body.id;
  job.status = "pending";
}

async function startNextProvider(env: MediaEnv, job: MediaJob, input: MediaInput, startIndex: number) {
  for (let index = startIndex; index < job.providers.length; index += 1) {
    const provider = job.providers[index];
    job.providerIndex = index;
    job.provider = provider;
    job.remoteId = undefined;
    job.status = "pending";
    try {
      await submitProvider(env, job, input, provider);
      await saveJob(env, job);
      return;
    } catch (error) {
      job.attempts.push({
        provider,
        message: describeAiError(error, "provider request failed"),
      });
    }
  }
  job.status = "failed";
  console.error("AI media generation failed", job.task, JSON.stringify(job.attempts));
  await saveJob(env, job);
}

/** Counts the video frames in an MP4 by reading its index, or returns null if it isn't a plain MP4 with one. */
export function countMp4Frames(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nested = new Set(["moov", "trak", "mdia", "minf", "stbl"]);
  let samples: number | null = null;
  const walk = (from: number, to: number): boolean => {
    for (let at = from; at < to;) {
      if (to - at < 8) return false;
      let size = view.getUint32(at);
      let header = 8;
      if (size === 1) {
        if (to - at < 16) return false;
        size = Number(view.getBigUint64(at + 8));
        header = 16;
      } else if (size === 0) size = to - at;
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      // Fragmented files keep their frames outside the index, so they can't be counted here.
      if (size < header || at + size > to || type === "moof" || type === "mvex") return false;
      if (type === "stsz" || type === "stz2") {
        if (size < header + 12) return false;
        samples = (samples ?? 0) + view.getUint32(at + header + 8);
      }
      if (nested.has(type) && !walk(at + header, at + size)) return false;
      at += size;
    }
    return true;
  };
  return walk(0, bytes.byteLength) ? samples : null;
}

function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 32_768) binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  return btoa(binary);
}

async function createCharacterSwap(request: Request, env: MediaEnv, user: AuthenticatedUser) {
  const refuse = (error: string, status = 400) => jsonResponse({ error }, status);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (!length) return refuse("The size of the video is missing.", 411);
  if (length > MAX_SWAP_VIDEO_BYTES + 1024 * 1024) return refuse("The video is too large for a realistic swap. Use a shorter one.", 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return refuse("The character swap request could not be read.");
  }
  const video = form.get("video") as unknown;
  const portrait = form.get("portrait") as unknown;
  const character = String(form.get("character") ?? "");
  const resolution = form.get("resolution");
  if (!(video instanceof Blob) || !(portrait instanceof Blob)) return refuse("Choose a video and a character.");
  if (resolution !== "480p" && resolution !== "720p") return refuse("Choose a supported quality.");
  if (!video.size || video.size > MAX_SWAP_VIDEO_BYTES) return refuse("The video is too large for a realistic swap. Use a shorter one.", 413);
  if (portrait.size > MAX_SOURCE_IMAGE_BYTES || !Object.hasOwn(CHARACTER_PORTRAITS, character)) return refuse("Choose a character from the gallery.");
  const portraitBytes = new Uint8Array(await portrait.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", portraitBytes));
  const hash = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (hash !== CHARACTER_PORTRAITS[character]) return refuse("Choose a character from the gallery.");
  const videoBytes = new Uint8Array(await video.arrayBuffer());
  const frames = countMp4Frames(videoBytes);
  if (!frames) return refuse("The video must be an MP4 file.");
  if (frames > MAX_SWAP_FRAMES) return refuse("The realistic swap works on videos up to 60 seconds.");

  const videoKey = `ai-media/inputs/${user.id}/${crypto.randomUUID()}.mp4`;
  const input: MediaInput = {
    task: "character-swap", prompt: "", width: 0, height: 0, duration: 0, aspectRatio: "16:9",
    sourceImage: { mimeType: "image/jpeg", data: encodeBase64(portraitBytes) },
    swap: { videoKey, resolution },
  };
  if (!providerList(input, env).length) return refuse("The realistic swap is not configured.", 503);
  await env.MEDIA_BUCKET.put(videoKey, videoBytes, {
    httpMetadata: { contentType: "video/mp4", cacheControl: "private, no-store" },
    customMetadata: { ownerId: user.id, expiresAt: String(Date.now() + JOB_LIFETIME_MS) },
  });
  return startGeneration(request, env, user, input);
}

async function createGeneration(request: Request, env: MediaEnv, user: AuthenticatedUser) {
  return startGeneration(request, env, user, validateInput(await readJsonBody(request)));
}

async function startGeneration(request: Request, env: MediaEnv, user: AuthenticatedUser, input: MediaInput) {
  const providers = providerList(input, env);
  if (!providers.length) {
    return jsonResponse({
      error: "AI media generation is not configured. Configure Workers AI models, Pollinations, Replicate or fal.ai credentials and models, or the self-hosted Python fallback.",
    }, 503);
  }
  const now = Date.now();
  const job: MediaJob = {
    id: crypto.randomUUID(),
    ownerId: user.id,
    task: input.task,
    providers,
    providerIndex: 0,
    provider: providers[0],
    attempts: [],
    status: "pending",
    inputKey: inputKey(user.id, crypto.randomUUID()),
    videoKey: input.swap?.videoKey,
    createdAt: now,
    updatedAt: now,
  };
  await env.MEDIA_BUCKET.put(job.inputKey, JSON.stringify(input), {
    httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
    customMetadata: { ownerId: user.id, expiresAt: String(now + JOB_LIFETIME_MS) },
  });
  await startNextProvider(env, job, input, 0);
  if (job.status === "failed") {
    return jsonResponse({ error: failureMessage(job, isDevelopmentRequest(request)) }, 502);
  }
  return jsonResponse(publicJob(job, isDevelopmentRequest(request)), 202);
}

async function pollProvider(env: MediaEnv, job: MediaJob) {
  if (!job.remoteId) throw new Error("The provider job identifier is missing.");
  if (job.provider === "replicate") {
    if (!env.REPLICATE_API_TOKEN) throw new Error("Replicate credentials are no longer configured.");
    const response = await fetch(`https://api.replicate.com/v1/predictions/${encodeURIComponent(job.remoteId)}`, {
      headers: { authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await readProviderJson(response, "Replicate");
    if (body.status === "succeeded") return { state: "completed" as const, output: body.output };
    if (body.status === "failed" || body.status === "canceled") throw new Error(`Replicate generation ${body.status}.`);
    return { state: "pending" as const };
  }
  if (job.provider === "fal") {
    if (!env.FAL_KEY) throw new Error("fal.ai credentials are no longer configured.");
    const model = modelFor("fal", job.task, env);
    if (!model) throw new Error("fal.ai model configuration is no longer available.");
    const root = falRequestUrl(model, job.remoteId);
    const statusResponse = await fetch(`${root}/status`, {
      headers: { authorization: `Key ${env.FAL_KEY}` },
      signal: AbortSignal.timeout(15_000),
    });
    const status = await readProviderJson(statusResponse, "fal.ai");
    if (status.status === "COMPLETED") {
      // fal.ai also reports failed requests as COMPLETED, with the error fields set.
      if (status.error || status.error_type) {
        const type = typeof status.error_type === "string" && /^[a-z_]+$/i.test(status.error_type) ? `: ${status.error_type}` : "";
        throw new Error(`fal.ai generation failed${type}.`);
      }
      const resultResponse = await fetch(root, {
        headers: { authorization: `Key ${env.FAL_KEY}` },
        signal: AbortSignal.timeout(15_000),
      });
      return { state: "completed" as const, output: await readProviderJson(resultResponse, "fal.ai") };
    }
    if (status.status === "FAILED") throw new Error("fal.ai generation failed.");
    return { state: "pending" as const };
  }
  if (job.provider === "python") {
    if (!env.PYTHON_MEDIA_API_TOKEN) throw new Error("The self-hosted Python fallback is no longer configured.");
    const baseUrl = pythonBaseUrl(env);
    const endpoint = new URL(`/v1/generations/${encodeURIComponent(job.remoteId)}`, baseUrl);
    const statusResponse = await fetch(endpoint, {
      headers: { authorization: `Bearer ${env.PYTHON_MEDIA_API_TOKEN}` },
      signal: AbortSignal.timeout(15_000),
    });
    const status = await readProviderJson(statusResponse, "Self-hosted Python");
    if (["completed", "succeeded", "done"].includes(String(status.status).toLowerCase())) {
      const resultResponse = await fetch(new URL(`${endpoint.pathname}/result`, baseUrl), {
        headers: { authorization: `Bearer ${env.PYTHON_MEDIA_API_TOKEN}` },
        signal: AbortSignal.timeout(20_000),
      });
      const asset = await storeAsset(env, job.ownerId, job.id, job.task, resultResponse, outputMimeType(job.task));
      return { state: "asset-stored" as const, asset };
    }
    if (["failed", "error", "cancelled", "canceled"].includes(String(status.status).toLowerCase())) {
      throw new Error("The self-hosted Python generation failed.");
    }
    return { state: "pending" as const };
  }
  throw new Error("The provider returned an unexpected pending job.");
}

async function completeProviderOutput(env: MediaEnv, job: MediaJob, output: unknown) {
  const stored = await storeInlineAsset(env, job.ownerId, job.id, job.task, output);
  if ("externalUrl" in stored) {
    const asset = await storeAsset(env, job.ownerId, job.id, job.task, await fetchProviderOutput(job.provider, stored.externalUrl), outputMimeType(job.task));
    job.assetKey = asset.key;
    job.mimeType = asset.mimeType;
  } else {
    job.assetKey = stored.key;
    job.mimeType = stored.mimeType;
  }
  job.status = "completed";
}

async function getGeneration(env: MediaEnv, user: AuthenticatedUser, id: string, showDetails: boolean) {
  const job = await loadJob(env, user.id, id);
  if (!job) return jsonResponse({ error: "Generation job was not found or has expired." }, 404);
  if (job.status !== "pending" || job.provider === "cloudflare" || job.provider === "elevenlabs" || job.provider === "pollinations") return jsonResponse(publicJob(job, showDetails));
  try {
    const result = await pollProvider(env, job);
    if (result.state === "pending") return jsonResponse(publicJob(job, showDetails), 202);
    if (result.state === "asset-stored") {
      job.assetKey = result.asset.key;
      job.mimeType = result.asset.mimeType;
      job.status = "completed";
      await saveJob(env, job);
      return jsonResponse(publicJob(job, showDetails));
    }
    await completeProviderOutput(env, job, result.output);
    await saveJob(env, job);
  } catch (error) {
    if (error instanceof TypeError
      || (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError" || /\((?:429|5\d\d)\)/.test(error.message)))) {
      return jsonResponse({ ...publicJob(job, showDetails), retryAfterSeconds: 5 }, 202);
    }
    job.attempts.push({
      provider: job.provider,
      message: error instanceof Error ? error.message.slice(0, 180) : "provider generation failed",
    });
    try {
      await startNextProvider(env, job, await loadInput(env, job), job.providerIndex + 1);
    } catch (inputError) {
      job.attempts.push({
        provider: "python",
        message: inputError instanceof Error ? inputError.message.slice(0, 180) : "saved generation input could not be loaded",
      });
      job.status = "failed";
      await saveJob(env, job);
    }
  }
  return jsonResponse(publicJob(job, showDetails), job.status === "pending" ? 202 : 200);
}

async function getGenerationAsset(env: MediaEnv, user: AuthenticatedUser, id: string) {
  const job = await loadJob(env, user.id, id);
  if (!job || job.status !== "completed" || !job.assetKey) {
    return jsonResponse({ error: "The generated asset was not found or has expired." }, 404);
  }
  if (!job.assetKey.startsWith(`ai-media/assets/${user.id}/`)) {
    return jsonResponse({ error: "The generated asset is not owned by this account." }, 403);
  }
  const object = await env.MEDIA_BUCKET.get(job.assetKey);
  if (!object || object.customMetadata?.ownerId !== user.id) {
    return jsonResponse({ error: "The generated asset was not found or has expired." }, 404);
  }
  return new Response(object.body, {
    headers: {
      "content-type": job.mimeType ?? outputMimeType(job.task),
      "content-length": String(object.size),
      "cache-control": "private, no-store",
      "content-disposition": "attachment",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function cleanExpiredMediaAssets(env: MediaEnv) {
  let cursor: string | undefined;
  const now = Date.now();
  do {
    const page = await env.MEDIA_BUCKET.list({ prefix: "ai-media/", limit: 1000, cursor });
    const expiredKeys = page.objects
      .filter((object) => Number(object.customMetadata?.expiresAt ?? Number.POSITIVE_INFINITY) <= now)
      .map((object) => object.key);
    if (expiredKeys.length) await env.MEDIA_BUCKET.delete(expiredKeys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

export async function handleMediaApi(request: Request, env: MediaEnv, user: AuthenticatedUser) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (request.method === "GET" && path === "/api/v1/media/providers") {
    return jsonResponse({ providers: getProviderCapabilities(env), tasks: MEDIA_TASKS });
  }
  if (request.method === "POST" && path === "/api/v1/media/generations") {
    return await createGeneration(request, env, user);
  }
  if (request.method === "POST" && path === "/api/v1/media/character-swaps") {
    return await createCharacterSwap(request, env, user);
  }
  const assetMatch = /^\/api\/v1\/media\/generations\/([0-9a-f-]{36})\/asset$/i.exec(path);
  if (request.method === "GET" && assetMatch) return await getGenerationAsset(env, user, assetMatch[1]);
  const jobMatch = /^\/api\/v1\/media\/generations\/([0-9a-f-]{36})$/i.exec(path);
  if (request.method === "GET" && jobMatch) return await getGeneration(env, user, jobMatch[1], isDevelopmentRequest(request));
  return jsonResponse({ error: "AI media route was not found." }, 404);
}
