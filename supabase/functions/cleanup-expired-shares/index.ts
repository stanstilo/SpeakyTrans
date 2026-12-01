type ExpiredShare = {
  id: string;
  video_path: string;
  thumbnail_path: string;
  video_type: "video/mp4" | "video/webm";
  storage_provider: "r2" | "supabase";
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const expectedSecret = Deno.env.get("SPEAKYTRANS_CLEANUP_SECRET");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const r2WorkerUrl = Deno.env.get("R2_WORKER_URL");
  const r2CleanupSecret = Deno.env.get("R2_CLEANUP_SECRET");
  if (!expectedSecret || !serviceRoleKey || !projectUrl) {
    console.error("Expired-share cleanup is missing required server configuration.");
    return jsonResponse({ error: "Cleanup is not configured." }, 500);
  }
  if (request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
  };
  try {
    let deleted = 0;
    let remaining = false;
    for (let batch = 0; batch < 10; batch += 1) {
      const expiresBefore = new Date().toISOString();
      const expiredUrl = new URL("/rest/v1/video_shares", projectUrl);
      expiredUrl.searchParams.set("expires_at", `lt.${expiresBefore}`);
      expiredUrl.searchParams.set("select", "id,video_path,thumbnail_path,video_type,storage_provider");
      expiredUrl.searchParams.set("order", "expires_at.asc");
      expiredUrl.searchParams.set("limit", "100");

      const expiredResponse = await fetch(expiredUrl, { headers });
      if (!expiredResponse.ok) {
        console.error("Could not load expired share records:", await expiredResponse.text());
        return jsonResponse({ error: "Could not load expired shares." }, 502);
      }

      const shares = await expiredResponse.json() as ExpiredShare[];
      if (shares.length === 0) break;

      const r2Shares = shares.filter((share) => share.storage_provider === "r2");
      if (r2Shares.length > 0) {
        if (!r2WorkerUrl || !r2CleanupSecret) {
          console.error("R2 cleanup is missing its Worker URL or shared secret.");
          return jsonResponse({ error: "R2 cleanup is not configured." }, 500);
        }
        const r2Response = await fetch(new URL("/internal/delete-expired", r2WorkerUrl), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${r2CleanupSecret}`,
          },
          body: JSON.stringify({ shares: r2Shares }),
        });
        if (!r2Response.ok) {
          console.error("Could not remove expired R2 share files:", await r2Response.text());
          return jsonResponse({ error: "Could not remove expired R2 share files." }, 502);
        }
      }

      const legacyShares = shares.filter((share) => share.storage_provider === "supabase");
      if (legacyShares.length > 0) {
        const storageResponse = await fetch(
          new URL("/storage/v1/object/speakytrans-shares", projectUrl),
          {
            method: "DELETE",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify({
              prefixes: legacyShares.flatMap((share) => [share.video_path, share.thumbnail_path]),
            }),
          },
        );
        if (!storageResponse.ok) {
          console.error("Could not remove legacy Supabase share files:", await storageResponse.text());
          return jsonResponse({ error: "Could not remove legacy Supabase share files." }, 502);
        }
      }

      const deleteUrl = new URL("/rest/v1/video_shares", projectUrl);
      deleteUrl.searchParams.set("id", `in.(${shares.map((share) => share.id).join(",")})`);
      deleteUrl.searchParams.set("expires_at", `lt.${new Date().toISOString()}`);
      const metadataResponse = await fetch(deleteUrl, {
        method: "DELETE",
        headers: { ...headers, prefer: "return=minimal" },
      });
      if (!metadataResponse.ok) {
        console.error("Could not remove expired share records:", await metadataResponse.text());
        return jsonResponse({ error: "Files were removed, but expired share records could not be removed." }, 502);
      }

      deleted += shares.length;
      remaining = shares.length === 100 && batch === 9;
      if (shares.length < 100) break;
    }

    return jsonResponse({ deleted, remaining });
  } catch (error) {
    console.error("Expired-share cleanup failed:", error);
    return jsonResponse({ error: "Expired-share cleanup failed." }, 500);
  }
});
