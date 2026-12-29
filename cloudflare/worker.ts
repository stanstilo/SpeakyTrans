import { handleVoiceApi } from "./voiceApi";
import { cleanExpiredMediaAssets, handleMediaApi, type MediaEnv } from "./mediaApi";
import { handleEditorAgent, handleTranscriptAnalysis } from "./editorAgent";

interface Env extends MediaEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  ALLOWED_ORIGINS: string;
  R2_CLEANUP_SECRET: string;
  AZURE_SPEECH_KEY?: string;
  AZURE_SPEECH_REGION?: string;
  AZURE_SPEECH_ENDPOINT?: string;
  ELEVENLABS_API_KEY?: string;
  VOICE_SEPARATION_URL?: string;
  VOICE_SEPARATION_SERVICE_TOKEN?: string;
  VOICE_AZURE_COST_PER_MILLION_CHARS?: string;
  VOICE_ELEVENLABS_COST_PER_MILLION_CHARS?: string;
  CLOUDFLARE_AI_MEDIA_MODELS?: string;
  CLOUDFLARE_AI_MEDIA_FIELDS?: string;
  EDITOR_AGENT_MODEL?: string;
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
}

type VideoShare = {
  id: string;
  owner_id: string;
  video_path: string;
  thumbnail_path: string;
  video_type: "video/mp4" | "video/webm";
  storage_provider: "r2" | "supabase";
  video_size_bytes: number;
  expires_at: string;
};

type PublicVideoShare = {
  id: string;
  title: string;
  video_path: string;
  thumbnail_path: string;
  video_type: VideoShare["video_type"];
  storage_provider: VideoShare["storage_provider"];
  expires_at: string;
};

type SharePaths = Pick<VideoShare, "id" | "video_path" | "thumbnail_path" | "video_type">;

type CompletedPart = {
  partNumber: number;
  etag: string;
};

type ExpiredShare = {
  id: string;
  video_path: string;
  thumbnail_path: string;
  video_type: "video/mp4" | "video/webm";
  storage_provider: "r2" | "supabase";
};

type ByteRange = {
  start: number;
  length: number;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PART_SIZE = 8 * 1024 * 1024;
/** R2 multipart upload IDs are opaque and can be several hundred characters long. */
const MAX_UPLOAD_ID_LENGTH = 1024;
const MAX_THUMBNAIL_SIZE = 2 * 1024 * 1024;
const MAX_JSON_SIZE = 64 * 1024;

function parseByteRange(value: string | null, size: number): ByteRange | null | false {
  if (value === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return false;

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return false;
    const length = Math.min(suffixLength, size);
    return { start: size - length, length };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isSafeInteger(start)
    || !Number.isSafeInteger(requestedEnd)
    || start < 0
    || start >= size
    || requestedEnd < start
  ) return false;

  const end = Math.min(requestedEnd, size - 1);
  return { start, length: end - start + 1 };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function configuredBaseUrl(value: string | undefined, name: string) {
  if (!value?.trim()) throw new Error(`${name} is not configured. Set it to the full project URL, including https://.`);
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`${name} must be a valid full URL, for example https://your-project.supabase.co.`);
  }
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
    || url.username
    || url.password
    || url.search
    || url.hash
  ) {
    throw new Error(`${name} must be an https:// URL without credentials, query, or fragment.`);
  }
  return url;
}

function withCors(response: Response, request: Request, env: Env) {
  const headers = new Headers(response.headers);
  const origin = request.headers.get("origin");
  const allowedOrigins = env.ALLOWED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean);

  headers.append("vary", "Origin");
  if (origin && allowedOrigins.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, HEAD, POST, PUT, DELETE, OPTIONS");
    headers.set("access-control-allow-headers", "Authorization, Content-Type");
    headers.set("access-control-expose-headers", "Accept-Ranges, Content-Length, Content-Range, ETag");
    headers.set("access-control-max-age", "86400");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function readLimitedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`Request body exceeds the ${maxBytes}-byte limit.`);
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function readJson<T>(request: Request): Promise<T | null> {
  const bytes = await readLimitedBody(request, MAX_JSON_SIZE);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

function bearerToken(request: Request) {
  const authorization = request.headers.get("authorization");
  const match = authorization && /^Bearer ([^\s]+)$/.exec(authorization);
  return match?.[1] ?? null;
}

async function getAuthenticatedUser(request: Request, env: Env) {
  const token = bearerToken(request);
  if (!token) return null;

  const response = await fetch(new URL("/auth/v1/user", configuredBaseUrl(env.SUPABASE_URL, "SUPABASE_URL")), {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
    },
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Supabase authentication could not be verified.");

  const rawBody = await response.text();
  if (!rawBody.trim()) throw new Error("Supabase authentication returned an empty response.");
  let user: { id?: string };
  try {
    user = JSON.parse(rawBody) as { id?: string };
  } catch {
    throw new Error("Supabase authentication returned invalid JSON.");
  }
  return user.id && UUID_PATTERN.test(user.id) ? { id: user.id, token } : null;
}

function validSharePaths(share: SharePaths, ownerId?: string) {
  if (!UUID_PATTERN.test(share.id)) return false;
  const [ownerIdInPath, ...videoParts] = share.video_path.split("/");
  const [thumbnailOwnerId, ...thumbnailParts] = share.thumbnail_path.split("/");
  const extension = share.video_type === "video/mp4" ? "mp4" : "webm";

  return UUID_PATTERN.test(ownerIdInPath ?? "")
    && (!ownerId || ownerIdInPath === ownerId)
    && ownerIdInPath === thumbnailOwnerId
    && videoParts.length === 1
    && videoParts[0] === `${share.id}.${extension}`
    && thumbnailParts.length === 1
    && thumbnailParts[0] === `${share.id}.jpg`;
}

async function getOwnedShare(shareId: string, userId: string, token: string, env: Env, allowExpired = false) {
  if (!UUID_PATTERN.test(shareId)) return null;

  const url = new URL("/rest/v1/video_shares", configuredBaseUrl(env.SUPABASE_URL, "SUPABASE_URL"));
  url.searchParams.set("id", `eq.${shareId}`);
  url.searchParams.set("owner_id", `eq.${userId}`);
  url.searchParams.set(
    "select",
    "id,owner_id,video_path,thumbnail_path,video_type,storage_provider,video_size_bytes,expires_at",
  );
  const response = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) throw new Error("Could not verify the share reservation.");

  const shares = await response.json() as VideoShare[];
  const share = shares[0];
  if (
    !share
    || share.storage_provider !== "r2"
    || !validSharePaths(share, userId)
    || (!allowExpired && Date.parse(share.expires_at) <= Date.now())
  ) return null;
  return share;
}

async function getPublicShare(shareId: string, env: Env) {
  if (!UUID_PATTERN.test(shareId)) return null;

  const url = new URL("/rest/v1/public_video_shares", configuredBaseUrl(env.SUPABASE_URL, "SUPABASE_URL"));
  url.searchParams.set("id", `eq.${shareId}`);
  url.searchParams.set("select", "id,title,video_path,thumbnail_path,video_type,storage_provider,expires_at");
  const response = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
    },
  });
  if (!response.ok) throw new Error("Could not verify the public share link.");

  const shares = await response.json() as PublicVideoShare[];
  const share = shares[0];
  if (
    !share
    || share.storage_provider !== "r2"
    || Date.parse(share.expires_at) <= Date.now()
    || !validSharePaths(share)
  ) return null;
  return share;
}

async function handlePublicSharePage(request: Request, env: Env, shareId: string) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const share = await getPublicShare(shareId, env);
  if (!share) return new Response("This shared video is unavailable or has expired.", { status: 404 });

  const pageUrl = escapeHtml(new URL(`/share/${share.id}`, request.url).toString());
  const videoUrl = escapeHtml(new URL(`/media/${share.id}/video`, request.url).toString());
  const thumbnailUrl = escapeHtml(new URL(`/media/${share.id}/thumbnail`, request.url).toString());
  const title = escapeHtml(share.title);
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} · SpeakyTrans</title>
    <meta name="description" content="Watch a video shared from SpeakyTrans.">
    <link rel="canonical" href="${pageUrl}">
    <meta property="og:site_name" content="SpeakyTrans">
    <meta property="og:type" content="video.other">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="Watch this video shared from SpeakyTrans.">
    <meta property="og:url" content="${pageUrl}">
    <meta property="og:image" content="${thumbnailUrl}">
    <meta property="og:image:secure_url" content="${thumbnailUrl}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:video" content="${videoUrl}">
    <meta property="og:video:secure_url" content="${videoUrl}">
    <meta property="og:video:type" content="${share.video_type}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="Watch this video shared from SpeakyTrans.">
    <meta name="twitter:image" content="${thumbnailUrl}">
    <style>
      * { box-sizing: border-box; }
      body { align-items: center; background: #17151c; color: #f7f5fa; display: flex; font: 16px system-ui, sans-serif; justify-content: center; margin: 0; min-height: 100vh; padding: 24px; }
      main { max-width: 900px; width: 100%; }
      h1 { font-size: 20px; font-weight: 650; margin: 0 0 14px; }
      video { background: #08080a; border-radius: 12px; display: block; max-height: 78vh; width: 100%; }
      p { color: #bcb7c5; font-size: 13px; margin: 12px 0 0; }
    </style>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <video controls playsinline preload="metadata" poster="${thumbnailUrl}">
        <source src="${videoUrl}" type="${share.video_type}">
        Your browser does not support embedded video.
      </video>
      <p>Shared with SpeakyTrans.</p>
    </main>
  </body>
</html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60, must-revalidate",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; media-src https:; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
    },
  });
}

async function handlePublicMedia(request: Request, env: Env, shareId: string, asset: string) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const share = await getPublicShare(shareId, env);
  if (!share) return new Response("This shared video is unavailable or has expired.", { status: 404 });

  const key = asset === "video" ? share.video_path : asset === "thumbnail" ? share.thumbnail_path : null;
  if (!key) return new Response("Not found.", { status: 404 });

  const object = request.method === "HEAD"
    ? await env.MEDIA_BUCKET.head(key)
    : await env.MEDIA_BUCKET.get(key, { range: request.headers });
  if (!object) return new Response("Not found.", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-type", asset === "video" ? share.video_type : "image/jpeg");
  headers.set("accept-ranges", "bytes");
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=60, must-revalidate");

  if (request.method === "HEAD") {
    headers.set("content-length", String(object.size));
    return new Response(null, { headers });
  }

  if (!("body" in object) || !(object.body instanceof ReadableStream)) {
    return new Response(null, { status: 412, headers });
  }

  const range = parseByteRange(request.headers.get("range"), object.size);
  if (range === false) {
    headers.set("content-range", `bytes */${object.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (!range) {
    headers.set("content-length", String(object.size));
    return new Response(object.body, { headers });
  }

  const end = range.start + range.length - 1;
  headers.set("content-range", `bytes ${range.start}-${end}/${object.size}`);
  headers.set("content-length", String(range.length));
  return new Response(object.body, { status: 206, headers });
}

async function handleCreateMultipart(env: Env, shareId: string, userId: string, token: string) {
  const share = await getOwnedShare(shareId, userId, token, env);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);

  const upload = await env.MEDIA_BUCKET.createMultipartUpload(share.video_path, {
    httpMetadata: {
      contentType: share.video_type,
      cacheControl: "public, max-age=60",
    },
    customMetadata: { shareId: share.id, ownerId: userId },
  });
  return jsonResponse({ uploadId: upload.uploadId });
}

async function handleUploadPart(
  request: Request,
  env: Env,
  shareId: string,
  userId: string,
  token: string,
  url: URL,
) {
  const share = await getOwnedShare(shareId, userId, token, env);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);

  const uploadId = url.searchParams.get("uploadId");
  const partNumber = Number(url.searchParams.get("partNumber"));
  const totalParts = Math.ceil(share.video_size_bytes / PART_SIZE);
  if (
    !uploadId
    || uploadId.length > MAX_UPLOAD_ID_LENGTH
    || !Number.isInteger(partNumber)
    || partNumber < 1
    || partNumber > totalParts
  ) return jsonResponse({ error: "Invalid multipart upload details." }, 400);

  const expectedSize = Math.min(PART_SIZE, share.video_size_bytes - (partNumber - 1) * PART_SIZE);
  const body = await readLimitedBody(request, PART_SIZE);
  if (body.byteLength !== expectedSize) {
    return jsonResponse({ error: "Uploaded part size does not match the reserved video size." }, 400);
  }

  const upload = env.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId);
  const part = await upload.uploadPart(partNumber, body);
  return jsonResponse({ partNumber: part.partNumber, etag: part.etag });
}

async function handleCompleteMultipart(
  request: Request,
  env: Env,
  shareId: string,
  userId: string,
  token: string,
  url: URL,
) {
  const share = await getOwnedShare(shareId, userId, token, env);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);

  const uploadId = url.searchParams.get("uploadId");
  if (!uploadId || uploadId.length > MAX_UPLOAD_ID_LENGTH) return jsonResponse({ error: "Invalid multipart upload ID." }, 400);
  const body = await readJson<{ parts?: CompletedPart[] }>(request);
  const expectedParts = Math.ceil(share.video_size_bytes / PART_SIZE);
  if (
    !body
    || !Array.isArray(body.parts)
    || body.parts.length !== expectedParts
    || body.parts.some((part, index) =>
      part.partNumber !== index + 1 || typeof part.etag !== "string" || part.etag.length > 256
    )
  ) return jsonResponse({ error: "The uploaded parts are incomplete or invalid." }, 400);

  const upload = env.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId);
  const object = await upload.complete(body.parts);
  if (object.size !== share.video_size_bytes) {
    await env.MEDIA_BUCKET.delete(share.video_path);
    return jsonResponse({ error: "The uploaded video size did not match its reservation." }, 400);
  }
  return jsonResponse({ size: object.size });
}

async function handleUploadThumbnail(request: Request, env: Env, shareId: string, userId: string, token: string) {
  const share = await getOwnedShare(shareId, userId, token, env);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);
  if (request.headers.get("content-type")?.split(";")[0] !== "image/jpeg") {
    return jsonResponse({ error: "Thumbnails must be JPEG images." }, 415);
  }

  const body = await readLimitedBody(request, MAX_THUMBNAIL_SIZE);
  if (body.byteLength === 0) return jsonResponse({ error: "The thumbnail is empty." }, 400);

  await env.MEDIA_BUCKET.put(share.thumbnail_path, body, {
    httpMetadata: {
      contentType: "image/jpeg",
      cacheControl: "public, max-age=60",
    },
    customMetadata: { shareId: share.id, ownerId: userId },
  });
  return jsonResponse({ uploaded: true });
}

async function handleAbortMultipart(
  env: Env,
  share: VideoShare,
  url: URL,
) {
  const uploadId = url.searchParams.get("uploadId");
  if (!uploadId || uploadId.length > MAX_UPLOAD_ID_LENGTH) return jsonResponse({ error: "Invalid multipart upload ID." }, 400);
  await env.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId).abort();
  return new Response(null, { status: 204 });
}

async function handleDeleteAssets(share: VideoShare, env: Env) {
  await env.MEDIA_BUCKET.delete([share.video_path, share.thumbnail_path]);
  return new Response(null, { status: 204 });
}

async function handleExpiredDelete(request: Request, env: Env) {
  if (!env.R2_CLEANUP_SECRET) {
    console.error("R2 cleanup is missing its shared secret.");
    return jsonResponse({ error: "R2 cleanup is not configured." }, 500);
  }
  if (request.headers.get("authorization") !== `Bearer ${env.R2_CLEANUP_SECRET}`) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }
  const body = await readJson<{ shares?: ExpiredShare[] }>(request);
  if (!body || !Array.isArray(body.shares) || body.shares.length > 500) {
    return jsonResponse({ error: "Invalid expired-share cleanup request." }, 400);
  }

  const keys: string[] = [];
  for (const share of body.shares) {
    if (share.storage_provider !== "r2" || !validSharePaths(share)) {
      return jsonResponse({ error: "Cleanup request contains an invalid R2 share." }, 400);
    }
    keys.push(share.video_path, share.thumbnail_path);
  }
  if (keys.length > 0) await env.MEDIA_BUCKET.delete(keys);
  return jsonResponse({ deleted: body.shares.length });
}

async function routeRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    const origin = request.headers.get("origin");
    if (!origin || !env.ALLOWED_ORIGINS.split(",").map((value) => value.trim()).includes(origin)) {
      return jsonResponse({ error: "Origin is not allowed." }, 403);
    }
    return new Response(null, { status: 204 });
  }

  if (url.pathname === "/internal/delete-expired" && request.method === "POST") {
    return handleExpiredDelete(request, env);
  }

  const sharePageMatch = /^\/share\/([0-9a-f-]{36})\/?$/.exec(url.pathname);
  if (sharePageMatch) return handlePublicSharePage(request, env, sharePageMatch[1]);

  const mediaMatch = /^\/media\/([0-9a-f-]{36})\/(video|thumbnail)$/.exec(url.pathname);
  if (mediaMatch) return handlePublicMedia(request, env, mediaMatch[1], mediaMatch[2]);

  if (url.pathname.startsWith("/api/v1/voice/")) {
    const user = await getAuthenticatedUser(request, env);
    if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);
    return handleVoiceApi(request, env, user);
  }

  if (url.pathname.startsWith("/api/v1/media/")) {
    const user = await getAuthenticatedUser(request, env);
    if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);
    return handleMediaApi(request, env, user);
  }

  if (url.pathname === "/api/v1/editor/agent") {
    const user = await getAuthenticatedUser(request, env);
    if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);
    return handleEditorAgent(request, env);
  }

  if (url.pathname === "/api/v1/editor/transcript-analysis") {
    const user = await getAuthenticatedUser(request, env);
    if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);
    return handleTranscriptAnalysis(request, env);
  }

  const shareMatch = /^\/api\/shares\/([0-9a-f-]{36})(?:\/(video\/multipart|video\/part|video\/complete|video\/abort|thumbnail|assets))?$/.exec(url.pathname);
  if (!shareMatch) return jsonResponse({ error: "Not found." }, 404);

  const user = await getAuthenticatedUser(request, env);
  if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);

  const [, shareId, action] = shareMatch;
  if (request.method === "POST" && action === "video/multipart") {
    return handleCreateMultipart(env, shareId, user.id, user.token);
  }
  if (request.method === "PUT" && action === "video/part") {
    return handleUploadPart(request, env, shareId, user.id, user.token, url);
  }
  if (request.method === "POST" && action === "video/complete") {
    return handleCompleteMultipart(request, env, shareId, user.id, user.token, url);
  }
  if (request.method === "DELETE" && action === "video/abort") {
    const share = await getOwnedShare(shareId, user.id, user.token, env, true);
    if (!share) return jsonResponse({ error: "Share reservation was not found." }, 404);
    return handleAbortMultipart(env, share, url);
  }
  if (request.method === "PUT" && action === "thumbnail") {
    return handleUploadThumbnail(request, env, shareId, user.id, user.token);
  }
  if (request.method === "DELETE" && action === "assets") {
    const share = await getOwnedShare(shareId, user.id, user.token, env, true);
    if (!share) return jsonResponse({ error: "Share reservation was not found." }, 404);
    return handleDeleteAssets(share, env);
  }
  return jsonResponse({ error: "Method not allowed." }, 405);
}

export default {
  async fetch(request: Request, env: Env) {
    try {
      return withCors(await routeRequest(request, env), request, env);
    } catch (error) {
      console.error("R2 media request failed:", error);
      return withCors(
        jsonResponse({ error: error instanceof Error ? error.message : "R2 media request failed." }, 500),
        request,
        env,
      );
    }
  },
  async scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext) {
    context.waitUntil(cleanExpiredMediaAssets(env).catch((error: unknown) => {
      console.error("AI media cleanup failed:", error);
    }));
  },
} satisfies ExportedHandler<Env>;
