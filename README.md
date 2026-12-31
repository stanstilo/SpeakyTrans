# SpeakyTrans

## Design direction

ScreenApp's recording and transcription pages organize the journey around getting media in, processing it, then reviewing and exporting a transcript. We translated that into a single editing workspace instead of a marketing-style dashboard. Inspiration from Linear and Vercel informed a quiet dark shell, high-contrast hierarchy, restrained accent color, and compact, direct controls. Visual direction: graphite surfaces, lilac primary actions, a warm near-white canvas, generous spacing around the preview, and clear accessible focus states.



## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev`, then open the local URL Vite prints.
4. Run `npm run build` to type-check and create a production build.

Camera/microphone capture and speech recognition require a secure context (`localhost` is supported) and browser permissions. Live recognition is best supported in Chromium browsers; available locales and recognition quality vary by browser. Upload a video if camera access is unavailable.

When a browser cannot play an imported video codec, Studio creates a VP8/Opus WebM playback copy locally; the original file is unchanged and is not uploaded. The LGPL-licensed libmedia converter and only the codec modules needed are loaded on demand. Hosted deployments must serve the COOP `same-origin` and COEP `credentialless` headers for this conversion; `public/_headers` configures them for Cloudflare Pages, and Vite applies them in development and preview.

## Hosted sharing setup

Social sharing stores only an explicit copy of a recording in a private Cloudflare R2 bucket. Supabase provides account authentication and share metadata; a Cloudflare Worker authorizes uploads, serves public share media, and enforces R2 access. Anyone with the share link can watch or forward it, and the share dialog can revoke it.

1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Keep `VITE_R2_WORKER_URL` pointed at the media Pages URL (`https://speakytrans-media.pages.dev`); some networks time out on `workers.dev`.
2. Enable the Email provider in Supabase Auth and add your local and deployed app URLs (including `/auth`) to Authentication → URL Configuration. The Studio requires an authenticated account; email confirmation behavior follows the Supabase project's Auth settings. Run [`supabase/setup.sql`](./supabase/setup.sql) in the SQL editor. Existing shares are marked as Supabase-hosted and continue to work until expiry; new share records reserve R2 space transactionally.
3. Wrangler is included in the project dependencies. Log in and create the private R2 bucket:

   ```sh
   npx wrangler login
   npx wrangler r2 bucket create speakytrans-media
   ```

4. Edit `cloudflare/wrangler.toml`: set `ALLOWED_ORIGINS` to your local Vite origin and deployed app origin. Copy `cloudflare/.dev.vars.example` to `cloudflare/.dev.vars` for local development and fill in the Supabase URL, anon key, and a fresh random `R2_CLEANUP_SECRET`.
5. For deployment, set the Worker secrets (use the same Supabase values and cleanup secret):

   ```sh
   npx wrangler secret put SUPABASE_URL --config cloudflare/wrangler.toml
   npx wrangler secret put SUPABASE_ANON_KEY --config cloudflare/wrangler.toml
   npx wrangler secret put R2_CLEANUP_SECRET --config cloudflare/wrangler.toml
   npm run worker:deploy
   ```

   Deploy the media Worker to Pages with `npm run pages:deploy` and use `https://speakytrans-media.pages.dev` for public media URLs. The `workers.dev` hostname may be blocked on some networks.
6. Link the Supabase project with the Supabase CLI and configure the media Worker URL and the same R2 cleanup secret for the Edge Functions:

   ```sh
   supabase link --project-ref <project-ref>
   supabase secrets set R2_WORKER_URL=https://speakytrans-media.pages.dev R2_MEDIA_BASE_URL=https://speakytrans-media.pages.dev R2_CLEANUP_SECRET=<same-random-secret> --project-ref <project-ref>
   supabase functions deploy share
   supabase functions deploy cleanup-expired-shares
   ```

   New social share links use the public Pages preview route (`/share/<share-id>`), so WhatsApp, X, Facebook, and LinkedIn receive a stable Pages URL with preview metadata. Keep the Supabase `share` function deployed for previously generated Supabase-hosted links. The cleanup function uses the separate `SPEAKYTRANS_CLEANUP_SECRET` already described below.
7. Enable the Supabase `pg_cron`, `pg_net`, and Vault extensions. Store the cleanup function URL, its secret, and the Supabase anon key in Vault, then run [`supabase/schedule-share-cleanup.sql`](./supabase/schedule-share-cleanup.sql) once:

   ```sql
   select vault.create_secret(
     'https://<project-ref>.supabase.co/functions/v1/cleanup-expired-shares',
     'speakytrans_cleanup_url'
   );
   select vault.create_secret('<cleanup-function-secret>', 'speakytrans_cleanup_secret');
   select vault.create_secret('<project-anon-key>', 'speakytrans_cleanup_anon_key');
   ```

   Generate `SPEAKYTRANS_CLEANUP_SECRET` independently from `R2_CLEANUP_SECRET` and set it with `supabase secrets set SPEAKYTRANS_CLEANUP_SECRET=<cleanup-function-secret> --project-ref <project-ref>`. The SQL schedule invokes cleanup every 15 minutes.

8. Restart Vite after configuring `.env.local`. For local Worker development, run `npm run worker:dev` in a separate terminal; Wrangler uses local R2 emulation by default.

Uploads use authenticated 8 MiB multipart chunks through the Worker, avoiding Workers' 100 MB request-body limit on the free plan. The R2 bucket remains private; the Worker streams media and supports byte-range playback for the video player and social previews. Server-side limits are 250 MiB per video and 1 GiB of active share reservations per account. Shares expire after 10 days, the share page rejects expired links immediately, and scheduled cleanup processes up to 1,000 expired shares per run every 15 minutes. Existing Supabase-hosted shares are preserved until they expire and are cleaned from their original bucket. The share dialog shows the expiry and supports earlier revocation.

## AI voiceover setup

The Studio includes a provider-neutral voice picker and voiceover generator. Azure AI Speech is the standard provider; ElevenLabs supplies premium presets and authorized instant voice cloning. Both are called only from the Cloudflare Worker. The optional Cloud Run Demucs service separates speech from mixed source audio so generated narration can replace vocals while retaining music/system audio.

Read [`docs/voice-api.md`](./docs/voice-api.md) for the architecture, API, database migration, provider secrets, and operational limits. Apply [`supabase/voice-api.sql`](./supabase/voice-api.sql), configure Worker secrets, and deploy [`cloudrun/voice-separation`](./cloudrun/voice-separation/README.md) to enable the complete workflow. Without Cloud Run configured, AI voice generation still works as an overlay, but source-mix separation is unavailable.

## AI media generation setup

The Studio's **Media → Create with AI** group supports prompt-to-image, prompt-to-video, image-to-video, music and sound-effect generation, scene images, image enhancement, and B-roll clips. Image/audio assets can be added to the current edit; generated video is previewable and downloadable for import. AI voice generation remains in the existing **AI Voice** tab.

Generation uses an authenticated Cloudflare Worker and tries configured providers in order: Workers AI (ElevenLabs for music and sound effects), Pollinations for images, fal.ai, Replicate, then an optional self-hosted Python inference API. Configure a task-to-model JSON map for each hosted provider; only tasks with both a model entry and provider credentials are attempted. Model input field aliases can be set per task when a model uses nonstandard names. Credentials belong in Worker secrets, never frontend `.env` files. The Python service is an optional adapter endpoint and must implement the contract in [`docs/ai-media-api.md`](./docs/ai-media-api.md); it is not deployed by this repository.

Set the model maps and field aliases as Worker variables and configure credentials with `wrangler secret put` (or `wrangler pages secret put` for Pages deployments). See [`docs/ai-media-api.md`](./docs/ai-media-api.md) and [`cloudflare/.dev.vars.example`](./cloudflare/.dev.vars.example). Workers AI's binding is remote during local Worker development and inference may incur provider charges. Provider billing limits should be configured before production use. Generated assets are private in R2 and expire after 24 hours; the standalone Worker removes expired files hourly.

The Studio also includes an **Effects → Color** group with correction controls, `.cube` LUTs, live scopes, and user-image background replacement, plus an **AI tools → Edit assistant** that proposes reviewed, editable project changes using Workers AI. Configure the `AI` binding and `EDITOR_AGENT_MODEL` for deployed environments. The timeline already supports editable video, captions, overlays, voiceover, music, and sound effects; AI-generated video remains a downloadable asset. Generative object removal/replacement is not included yet. Details and limits are in [`docs/ai-media-api.md`](./docs/ai-media-api.md).

The **AI tools → Insights** group analyzes the current captions or pasted transcript into key takeaways, beginner context, learning resources, and suggested next steps. It uses the same authenticated Workers AI binding as AI Edit; transcripts are limited to 30,000 characters. Resource links are site-scoped searches, not verified deep links. See [`docs/ai-media-api.md`](./docs/ai-media-api.md) for deployment and privacy details.

Cloudflare R2's free Standard allowance is 10 GB-month of storage, 1 million Class A operations, and 10 million Class B operations per month; egress is free. The allowance does not accumulate month to month, and storage or operation use above the free allowance is billable. See [R2 pricing](https://developers.cloudflare.com/r2/pricing/). React Share opens composers for Facebook, X, WhatsApp, and LinkedIn; Instagram, TikTok, and YouTube do not provide generic link composers, so the share panel provides a copy-link action instead of a native video upload.

## Routes

- `/auth` — create an account or sign in with Supabase Email authentication.
- `/studio` — record or edit a video; requires sign-in; `/` redirects here.
- `/videos` — browse recordings; `/my-videos` redirects here.
- `/export` — download recorded videos, transcripts, or subtitles.
- `/templates` — choose a template, add clips or photos and text, and open the finished, editable video in Studio. Clips are joined and the backing music is made on the device.
- `/help` and `/settings` — product guidance and local privacy/recording details.

All routes other than `/auth` require an authenticated account. The sidebar navigation updates the URL, and browser back/forward navigation works across these views. Sign out from the top bar. Authentication is managed by Supabase; recordings and edits remain in the browser's IndexedDB and are not moved to a cloud account.

## Template design research

The template gallery uses category-led discovery and editable creative starting points, informed by CapCut's template catalog and social categories, and VEED's emphasis on customizable, dynamic subtitles. Dribbble search did not return usable results, Behance was inaccessible, and Pinterest rendered as a client-side shell in the research environment. The gallery previews are original CSS artwork and caption treatments rather than copied third-party designs.



## Architecture and product choices

- React + TypeScript + Vite provide a small component-based client app with a fast local workflow.
- Camera/media capture, captions, recording, local preview speech, and exports use browser APIs. Recorded video blobs and their metadata are stored in IndexedDB so the library survives refreshes; caption corrections and timing, trims/cuts, timed text and image overlays, transitions, crop and aspect ratio, playback speed, stabilization, keyframed 3D motion, voiceover, music and sound-effect tracks, audio ducking, mix level, optional on-device GTCRN WebAssembly noise reduction, caption style, filters and layered video effects, volume, and translation settings are also saved per recording. AI voice generation is optional and sends caption/script text to the configured Cloudflare Voice API, which calls Azure AI Speech or ElevenLabs and stores generated assets in private R2. Voice clones send the reference sample to ElevenLabs only after the user confirms permission. Optional hosted sharing keeps authentication and metadata in Supabase, with share copies stored in Cloudflare R2 and served through a Cloudflare Worker.
- Before recording, choose MP4 or WebM from the formats supported by the current browser. No conversion is attempted; a browser only offers MP4 when its `MediaRecorder` can encode it.
- Recognition uses the browser's Web Speech API when available. Interrupted recognition sessions automatically restart, and unfinished interim speech is preserved when a session ends. Caption timing is best-effort because browser recognition does not provide word-level timecodes; edit the generated phrases on the timeline as needed. Caption accuracy and latency still depend on the browser's speech service and network. Caption text is kept in memory. Translation is optional: it sends finalized captions and briefly debounced interim speech text to MyMemory's public translation endpoint. When enabled, the video overlay and edited export show the selected target language rather than silently falling back to the source language; pending translations are labeled while they load. Do not enable translation for sensitive speech.
- Device speech synthesis previews a caption only. AI voiceover generation is a separate provider-backed feature; generated audio attaches to the editable timeline and is included in video export. Replacing only the original speech while preserving music requires the optional Cloud Run source-separation service.
- Exports include the original MP4/WebM recording, a rendered edited video (trim, captions, timed overlays, transitions, crop and resize, playback speed, stabilization, keyframed motion, color filters, layered effects, and a mastered mix of source audio, voiceover, music, and sound effects) in a browser-supported format, plain text transcript, and SRT captions. Camera recordings also keep a clean source copy for later edits. Each completed recording appears immediately in **My videos**, where it can be previewed, exported, or deleted independently. The video library and per-recording edit state persist across browser refreshes using IndexedDB; deleting a recording removes its local media and saved edits.
- Sharing from **My videos**, **Export**, or Studio uploads a separate copy to private Cloudflare R2, then opens React Share composers for supported services using a preview page with social metadata. The copy-link action copies the direct playable Worker video URL. Anyone with either link can view the video; revoke access from the share panel.

## Core workflows

- Start a camera/microphone recording and see recognized words as captions, or import an existing video.
- For an imported video, open **Captions → Transcribe video** to extract its audio and generate editable, time-aligned captions locally with Whisper. If captions already exist, confirm before replacing them; export the result as TXT or SRT.
- Open **AI Insights** to analyze the current captions or paste transcript text. It returns key points, beginner context, site-scoped learning searches, and practical next steps; analysis requires the configured Cloudflare Workers AI service.
- Use the **Live captions** switch in the Studio sidebar to enable or pause speech recognition. Interim speech appears in the preview and CC timeline while recognition is in progress; finalized captions remain editable. Turning captions off stops new recognition without removing existing caption edits.
- Choose a spoken/source language separately from the target caption language. Turn on **Translate captions** to display translated overlays; turn it off to return to the original spoken captions.
- Scrub the timeline to seek and play/pause the preview, select a caption clip to correct its text or timing, and add manual captions at the playhead.
- Drag caption clips to reposition them, trim their ends with the clip handles, split captions at the playhead, and edit text and precise start/end times.
- Drag video, image, and audio files onto the timeline to add them at the playhead; dropping multiple videos combines them locally. Trim and split video clips, arrange voiceover clips and image/text overlays, and add transitions between video sections.
- Open **Motion & crop** to set output aspect ratio, crop and resize framing, playback speed, stabilization, and start/end 3D motion keyframes. These settings are saved per recording and applied to edited exports.
- Open **Overlays** to select spoken words from a transcript line, create standard text, title, or lower-third overlays, or add an image. Choose a font, alignment, color, size, and entrance animation; select an overlay on the timeline to drag it in the preview or adjust its position with the horizontal/vertical controls. Set each overlay's in/out timing; overlays are saved with the recording and included in preview and edited export. Word timing is estimated from the caption range because browser speech recognition does not provide word-level timecodes.
- Set a non-destructive video in/out range. Record a voiceover at the playhead or upload an audio track, then drag that track to sync it.
- Extract source audio, add and arrange a separate background-music track, upload sound effects, or generate a short synthesized effect locally. Trim and split audio clips on their timeline lanes, set per-track and master levels, and optionally duck music under captioned dialogue or voiceover. Export mixes use a dynamics compressor for peak control.
- Search 20 Azure Neural presets and available ElevenLabs voices, sample voices, generate narration from caption/translated text, adjust speaking pace, and attach/download the generated voiceover. With Cloud Run configured, replace speech while keeping the accompaniment stem.
- Upload or record a voice reference for an ElevenLabs instant clone only when you own the voice or have explicit permission.
- Use **Clean audio** to reduce background noise in the existing video audio on this device. The original audio stays available and any separate voiceover is preserved. Cleaned audio is saved with recorded videos; for imported videos it remains available for the current project session.
- Audio cleanup uses the on-device GTCRN model. Sound effects are synthesized locally from built-in presets; no AI sound-design model or provider is configured.
- Open **Browse effects gallery** in Studio to layer color, retro, blur, and simple motion effects. They update the preview and edited export; AI/AR effects, object tracking, and speed ramps are not included yet.
- Keep straight cuts by default, or use the timeline's **Transitions** picker for restrained cross-dissolves and fades. Transition durations are adjustable; use no more than two transition styles in one video.
- Export the original source or render an edited MP4/WebM with the selected trim, corrected caption text/timing, text and image overlays, transitions, color filter, and voiceover mixed into the video.
- Browse all completed recordings in **My videos** and choose when to preview, export, or delete each one.
- Upload camera or screen recordings to R2 and share the playable link through supported social composers.
- Choose from 50 speech locales and 42 translation languages, caption appearance, and video filters. Translation targets automatically exclude the selected speech language.
- Search and filter original caption presets by creator, podcast, education, travel, business, lifestyle, gaming, and product use cases.
- Preview a caption with an available device voice or generate a provider-backed AI voiceover.
- Download an in-browser video recording, transcript, or subtitle file.

### Privacy and limits

Camera/microphone access requires explicit browser permission. Speech recognition may be handled by the browser vendor's recognition service, depending on browser implementation. Translation sends recognized text to the third-party MyMemory service only after translation is enabled. GTCRN audio cleanup uses a locally loaded WebAssembly model and does not send audio to a server. AI voice generation sends text to the selected provider through the authenticated Worker; custom reference audio is sent to ElevenLabs, and source audio is sent to the configured Cloud Run separator only when preservation of background music is selected. AI Insights sends transcript text (up to 30,000 characters) to Cloudflare Workers AI; generated learning links are searches on an allowlisted set of educational sites, not verified direct resources. Provider usage is metered with the configured character limits. Recordings and their edit state are stored in this browser's IndexedDB and may be removed if the user clears browser data or the browser evicts site storage. Generated voice assets are stored in private R2 and can be deleted from voice history. Media remains local unless the user explicitly shares a recording; sharing uploads a copy to a private R2 bucket served through a public Worker route. Shared links can be forwarded and remain available until revoked or expired; third-party social platforms may cache previews.
