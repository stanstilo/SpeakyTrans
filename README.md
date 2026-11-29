# SpeakyTrans Studio

## Design direction

ScreenApp's recording and transcription pages organize the journey around getting media in, processing it, then reviewing and exporting a transcript. We translated that into a single editing workspace instead of a marketing-style dashboard. Inspiration from Linear and Vercel informed a quiet dark shell, high-contrast hierarchy, restrained accent color, and compact, direct controls. Visual direction: graphite surfaces, lilac primary actions, a warm near-white canvas, generous spacing around the preview, and clear accessible focus states.



## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev`, then open the local URL Vite prints.
4. Run `npm run build` to type-check and create a production build.

Camera/microphone capture and speech recognition require a secure context (`localhost` is supported) and browser permissions. Live recognition is best supported in Chromium browsers; available locales and recognition quality vary by browser. Upload a video if camera access is unavailable.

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
- This MVP is frontend-only. It does not persist videos, require accounts, or need a server: camera/media capture, recording, speech synthesis, and file exports use browser APIs.
- Before recording, choose MP4 or WebM from the formats supported by the current browser. No conversion is attempted; a browser only offers MP4 when its `MediaRecorder` can encode it.
- Recognition uses the browser's Web Speech API when available. Interrupted recognition sessions automatically restart, and unfinished interim speech is preserved when a session ends. Caption timing is best-effort because browser recognition does not provide word-level timecodes; edit the generated phrases on the timeline as needed. Caption accuracy and latency still depend on the browser's speech service and network. Caption text is kept in memory. Translation is optional: it sends finalized captions and briefly debounced interim speech text to MyMemory's public translation endpoint. When enabled, the video overlay and edited export show the selected target language rather than silently falling back to the source language; pending translations are labeled while they load. Do not enable translation for sensitive speech.
- Speech synthesis can preview source or translated captions using a device voice; this is not AI voice cloning or a separately mixed dubbed-video track. Video export composites visible captions into a browser-supported recording format locally.
- Exports include the original MP4/WebM recording, a rendered edited video (trim, captions, filter, and voiceover) in a browser-supported format, plain text transcript, and SRT captions. Camera recordings also keep a clean source copy in memory for later edits. Each completed recording appears immediately in **My videos**, where it can be previewed, exported, or deleted independently. Recordings remain in memory for the current tab session and do not need to be exported before returning to Studio.

## Core workflows

- Start a camera/microphone recording and see recognized words as captions, or import an existing video.
- Choose a spoken/source language separately from the target caption language. Turn on **Translate captions** to display translated overlays; turn it off to return to the original spoken captions.
- Scrub the timeline to seek and play/pause the preview, select a caption clip to correct its text or timing, and add manual captions at the playhead.
- Drag caption clips to reposition them, trim their ends with the clip handles, split captions at the playhead, and edit text and precise start/end times.
- Set a non-destructive video in/out range. Record a voiceover at the playhead or upload an audio track, then drag that track to sync it.
- Export the original source or render an edited MP4/WebM with the selected trim, corrected caption text/timing, color filter, and voiceover mixed into the video.
- Browse all completed recordings in **My videos** and choose when to preview, export, or delete each one.
- Choose from 50 speech locales and 42 translation languages, caption appearance, and video filters. Translation targets automatically exclude the selected speech language.
- Search and filter original caption presets by creator, podcast, education, travel, business, lifestyle, gaming, and product use cases.
- Play back a voiceover using an available device voice.
- Download an in-browser video recording, transcript, or subtitle file.

### Privacy and limits

Camera/microphone access requires explicit browser permission. Speech recognition may be handled by the browser vendor's recognition service, depending on browser implementation. Translation sends recognized text to the third-party MyMemory service only after translation is enabled. No media or transcript is uploaded to a SpeakyTrans backend or saved after reload.
