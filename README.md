# SpeakyTrans

## Design direction

ScreenApp's recording and transcription pages organize the journey around getting media in, processing it, then reviewing and exporting a transcript. We translated that into a single editing workspace instead of a marketing-style dashboard. Inspiration from Linear and Vercel informed a quiet dark shell, high-contrast hierarchy, restrained accent color, and compact, direct controls. Visual direction: graphite surfaces, lilac primary actions, a warm near-white canvas, generous spacing around the preview, and clear accessible focus states.



## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev`, then open the local URL Vite prints.
4. Run `npm run build` to type-check and create a production build.

Camera/microphone capture and speech recognition require a secure context (`localhost` is supported) and browser permissions. Live recognition is best supported in Chromium browsers; available locales and recognition quality vary by browser. Upload a video if camera access is unavailable.

## Hosted sharing setup

Social sharing uploads an explicit copy of a recording to public Supabase Storage. Anyone with the resulting link can view or forward it; the share dialog can revoke the link. Configure a Supabase project before using this feature:

1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the Supabase project settings.
2. Enable anonymous sign-ins in Supabase Auth settings.
3. Run [`supabase/setup.sql`](./supabase/setup.sql) in the Supabase SQL editor. It creates the public video bucket, share metadata, and user-scoped upload/delete policies. Server-side limits are 250 MiB per object and 1 GiB of active shared files per anonymous user; an atomic database reservation enforces the quota and Storage RLS checks the stored object size against that reservation.
4. Install the Supabase CLI, link the project with `supabase link --project-ref <project-ref>`, then deploy both Edge Functions: `supabase functions deploy share` and `supabase functions deploy cleanup-expired-shares`. The share page does not require visitor login so social crawlers can read preview tags. The cleanup function verifies its own secret instead of a user JWT.
5. Generate a 32-byte random secret (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and set it for the cleanup function with `supabase secrets set SPEAKYTRANS_CLEANUP_SECRET=<random-secret> --project-ref <project-ref>`. Do not put this secret in `.env.local` or frontend code.
6. Enable the Supabase `pg_cron`, `pg_net`, and Vault extensions. In the SQL editor, create Vault secrets for the function URL and the same cleanup secret:

   ```sql
   select vault.create_secret(
     'https://<project-ref>.supabase.co/functions/v1/cleanup-expired-shares',
     'speakytrans_cleanup_url'
   );
   select vault.create_secret('<same-random-secret>', 'speakytrans_cleanup_secret');
   select vault.create_secret('<project-anon-key>', 'speakytrans_cleanup_anon_key');
   ```

   Then run [`supabase/schedule-share-cleanup.sql`](./supabase/schedule-share-cleanup.sql) once. It schedules cleanup every 15 minutes; expired files are removed before their metadata records.
7. Restart Vite after setting environment values.

The upload uses resumable TUS chunks and creates a 1200×630 preview image. Every share expires 10 days after creation; the public share page rejects it immediately at expiry, and server-side cleanup removes its public video and thumbnail within 15 minutes before deleting the metadata. The share dialog shows the exact expiry and allows earlier revocation. Original recordings remain in local IndexedDB; only a separate copy is uploaded for sharing. React Share opens composers for Facebook, X, WhatsApp, and LinkedIn; Instagram, TikTok, and YouTube don’t expose compatible generic link composers, so the share panel provides a copy-link action for those services. This shares a playable video URL, not a native video upload to each social network.

## Routes

- `/studio` — record or edit a video; `/` redirects here.
- `/videos` — browse recordings; `/my-videos` redirects here.
- `/export` — download recorded videos, transcripts, or subtitles.
- `/templates` — apply a caption style and filter, then continue in Studio.
- `/help` and `/settings` — product guidance and local privacy/recording details.

The sidebar navigation updates the URL, and browser back/forward navigation works across these views.

## Template design research

The template gallery uses category-led discovery and editable creative starting points, informed by CapCut's template catalog and social categories, and VEED's emphasis on customizable, dynamic subtitles. Dribbble search did not return usable results, Behance was inaccessible, and Pinterest rendered as a client-side shell in the research environment. The gallery previews are original CSS artwork and caption treatments rather than copied third-party designs.



## Architecture and product choices

- React + TypeScript + Vite provide a small component-based client app with a fast local workflow.
- Camera/media capture, recording, speech synthesis, captions, and exports use browser APIs. Recorded video blobs and their metadata are stored in IndexedDB so the library survives refreshes; they remain on this device unless shared. Optional hosted social sharing uses Supabase Auth and Storage; there is no custom API server.
- Before recording, choose MP4 or WebM from the formats supported by the current browser. No conversion is attempted; a browser only offers MP4 when its `MediaRecorder` can encode it.
- Recognition uses the browser's Web Speech API when available. Interrupted recognition sessions automatically restart, and unfinished interim speech is preserved when a session ends. Caption timing is best-effort because browser recognition does not provide word-level timecodes; edit the generated phrases on the timeline as needed. Caption accuracy and latency still depend on the browser's speech service and network. Caption text is kept in memory. Translation is optional: it sends finalized captions and briefly debounced interim speech text to MyMemory's public translation endpoint. When enabled, the video overlay and edited export show the selected target language rather than silently falling back to the source language; pending translations are labeled while they load. Do not enable translation for sensitive speech.
- Speech synthesis can preview source or translated captions using a device voice; this is not AI voice cloning or a separately mixed dubbed-video track. Video export composites visible captions into a browser-supported recording format locally.
- Exports include the original MP4/WebM recording, a rendered edited video (trim, captions, filter, and voiceover) in a browser-supported format, plain text transcript, and SRT captions. Camera recordings also keep a clean source copy for later edits. Each completed recording appears immediately in **My videos**, where it can be previewed, exported, or deleted independently. The video library persists across browser refreshes using IndexedDB; deleting a recording removes its local stored copy.
- Sharing from **My videos**, **Export**, or Studio uploads the recording to a public Supabase bucket, then opens React Share composers for supported services. Other services get a copy-link action. Anyone with the URL can view the video; revoke it from the share panel.

## Core workflows

- Start a camera/microphone recording and see recognized words as captions, or import an existing video.
- Use the **Live captions** switch in the Studio sidebar to enable or pause speech recognition. Interim speech appears in the preview and CC timeline while recognition is in progress; finalized captions remain editable. Turning captions off stops new recognition without removing existing caption edits.
- Choose a spoken/source language separately from the target caption language. Turn on **Translate captions** to display translated overlays; turn it off to return to the original spoken captions.
- Scrub the timeline to seek and play/pause the preview, select a caption clip to correct its text or timing, and add manual captions at the playhead.
- Drag caption clips to reposition them, trim their ends with the clip handles, split captions at the playhead, and edit text and precise start/end times.
- Set a non-destructive video in/out range. Record a voiceover at the playhead or upload an audio track, then drag that track to sync it.
- Export the original source or render an edited MP4/WebM with the selected trim, corrected caption text/timing, color filter, and voiceover mixed into the video.
- Browse all completed recordings in **My videos** and choose when to preview, export, or delete each one.
- Upload camera or screen recordings to public storage and share the playable link through supported social composers.
- Choose from 50 speech locales and 42 translation languages, caption appearance, and video filters. Translation targets automatically exclude the selected speech language.
- Search and filter original caption presets by creator, podcast, education, travel, business, lifestyle, gaming, and product use cases.
- Play back a voiceover using an available device voice.
- Download an in-browser video recording, transcript, or subtitle file.

### Privacy and limits

Camera/microphone access requires explicit browser permission. Speech recognition may be handled by the browser vendor's recognition service, depending on browser implementation. Translation sends recognized text to the third-party MyMemory service only after translation is enabled. Recordings are stored in this browser's IndexedDB and may be removed if the user clears browser data or the browser evicts site storage. Media remains local unless the user explicitly shares a recording; sharing uploads a public copy to Supabase Storage. Shared links can be forwarded and remain accessible until revoked.
