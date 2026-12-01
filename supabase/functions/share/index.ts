type ShareMetadata = {
  id: string;
  title: string;
  video_path: string;
  thumbnail_path: string;
  video_type: "video/mp4" | "video/webm";
  storage_provider: "r2" | "supabase";
  expires_at: string;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function storageObjectUrl(projectUrl: string, path: string) {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return new URL(`/storage/v1/object/public/speakytrans-shares/${encodedPath}`, projectUrl).toString();
}

function r2MediaUrl(workerUrl: string, shareId: string, asset: "video" | "thumbnail") {
  return new URL(`/media/${shareId}/${asset}`, workerUrl).toString();
}

function validSharePaths(share: ShareMetadata) {
  const [videoOwner, videoName, ...videoRemainder] = share.video_path.split("/");
  const [thumbnailOwner, thumbnailName, ...thumbnailRemainder] = share.thumbnail_path.split("/");
  const extension = share.video_type === "video/mp4" ? "mp4" : "webm";
  const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

  if (!videoOwner || !videoName || !thumbnailOwner || !thumbnailName) return false;
  return isUuid(videoOwner)
    && videoOwner === thumbnailOwner
    && videoName === `${share.id}.${extension}`
    && thumbnailName === `${share.id}.jpg`
    && videoRemainder.length === 0
    && thumbnailRemainder.length === 0;
}

function notFound() {
  return new Response("This shared video is unavailable or has been revoked.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

Deno.serve(async (request) => {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return notFound();
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!projectUrl || !anonKey) {
    console.error("Share page is missing Supabase project configuration.");
    return new Response("Shared video is temporarily unavailable.", { status: 500 });
  }

  const queryUrl = new URL("/rest/v1/public_video_shares", projectUrl);
  queryUrl.searchParams.set("id", `eq.${id}`);
  queryUrl.searchParams.set("select", "id,title,video_path,thumbnail_path,video_type,storage_provider,expires_at");

  try {
    const metadataResponse = await fetch(queryUrl, {
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` },
    });
    if (!metadataResponse.ok) {
      console.error("Could not read shared video metadata:", await metadataResponse.text());
      return new Response("Shared video is temporarily unavailable.", { status: 502 });
    }

    const shares = await metadataResponse.json() as ShareMetadata[];
    const share = shares[0];
    if (
      !share
      || Date.parse(share.expires_at) <= Date.now()
      || !["video/mp4", "video/webm"].includes(share.video_type)
      || !["r2", "supabase"].includes(share.storage_provider)
      || !validSharePaths(share)
    ) return notFound();

    let videoUrl: string;
    let thumbnailUrl: string;
    if (share.storage_provider === "r2") {
      const workerUrl = Deno.env.get("R2_MEDIA_BASE_URL");
      if (!workerUrl) {
        console.error("R2 share page is missing its media Worker URL.");
        return new Response("Shared video is temporarily unavailable.", { status: 500 });
      }
      videoUrl = r2MediaUrl(workerUrl, share.id, "video");
      thumbnailUrl = r2MediaUrl(workerUrl, share.id, "thumbnail");
    } else {
      videoUrl = storageObjectUrl(projectUrl, share.video_path);
      thumbnailUrl = storageObjectUrl(projectUrl, share.thumbnail_path);
    }
    const sharePageUrl = new URL("/functions/v1/share", projectUrl);
    sharePageUrl.searchParams.set("id", share.id);
    const pageUrl = sharePageUrl.toString();
    const title = escapeHtml(share.title);
    const safeVideoUrl = escapeHtml(videoUrl);
    const safeThumbnailUrl = escapeHtml(thumbnailUrl);
    const safePageUrl = escapeHtml(pageUrl);
    const videoType = share.video_type;
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} · SpeakyTrans</title>
    <meta name="description" content="Watch a video shared from SpeakyTrans.">
    <link rel="canonical" href="${safePageUrl}">
    <meta property="og:site_name" content="SpeakyTrans">
    <meta property="og:type" content="video.other">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="Watch this video shared from SpeakyTrans.">
    <meta property="og:url" content="${safePageUrl}">
    <meta property="og:image" content="${safeThumbnailUrl}">
    <meta property="og:image:secure_url" content="${safeThumbnailUrl}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:video" content="${safeVideoUrl}">
    <meta property="og:video:secure_url" content="${safeVideoUrl}">
    <meta property="og:video:type" content="${videoType}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="Watch this video shared from SpeakyTrans.">
    <meta name="twitter:image" content="${safeThumbnailUrl}">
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
      <video controls playsinline preload="metadata" poster="${safeThumbnailUrl}">
        <source src="${safeVideoUrl}" type="${videoType}">
        Your browser does not support embedded video.
      </video>
      <p>Shared with SpeakyTrans.</p>
    </main>
  </body>
</html>`;

    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; media-src https:; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Could not render shared video page:", error);
    return new Response("Shared video is temporarily unavailable.", { status: 500 });
  }
});
