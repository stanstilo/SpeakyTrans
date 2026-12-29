# AI media generation

## Provider routing

The authenticated Cloudflare Worker exposes `POST /api/v1/media/generations`, `GET /api/v1/media/generations/{id}`, and `GET /api/v1/media/generations/{id}/asset`. The editor checks `GET /api/v1/media/providers` to show tasks that have both a configured model and provider credentials.

The fallback order is:

1. Cloudflare (Workers AI for images, a partner model for video)
2. ElevenLabs (music and sound effects)
3. Pollinations (text to image and scene images only)
4. fal.ai
5. Replicate
6. An optional self-hosted Python inference service

Only providers configured for the requested task are called. Invalid requests are rejected before contacting a provider. A terminal generation failure advances to the next provider. Transient errors while checking a submitted job are retried by polling instead of immediately submitting duplicate work. Provider request errors are summarized for the editor; provider credentials and raw response bodies are not sent to the browser.

The Wrangler configs use Cloudflare's `@cf/black-forest-labs/flux-2-klein-4b` for text-to-image, scene images, and image editing. It honors the chosen aspect ratio and allows roughly 95 images a day within the free Workers AI allowance of 10,000 Neurons (December 2026). `flux-2-klein-9b` follows detailed prompts better but allows only about 7; to use it, change the model IDs in both Wrangler configs. Video and B-roll use a Cloudflare partner model, and music and sound effects use the existing `ELEVENLABS_API_KEY`. fal.ai and Replicate are optional fallbacks for those tasks (see below).

Jobs and inputs are private objects in the existing R2 bucket, owner-scoped by the authenticated Supabase user. Results are limited to 80 MiB and retained for up to 24 hours. The standalone Worker runs an hourly cleanup cron. Configure the Workers AI binding in Wrangler; the Pages config declares the same binding. Workers AI calls during local development use the remote service and may incur charges.

## Provider configuration

The Wrangler configs for the standalone Worker and Pages include these defaults. Keep both files in sync.

| Tasks | Primary | fal.ai fallback | Replicate fallback |
| --- | --- | --- | --- |
| Text to image, scene images | Cloudflare `@cf/black-forest-labs/flux-2-klein-4b` | `fal-ai/flux-2/klein/9b` | `black-forest-labs/flux-2-klein-9b` |
| Image editing | Cloudflare `@cf/black-forest-labs/flux-2-klein-4b` | `fal-ai/flux-2/klein/9b/edit` | `black-forest-labs/flux-2-klein-9b` |
| Text to video, B-roll | Cloudflare `pruna/p-video` | `fal-ai/bytedance/seedance/v1/pro/fast/text-to-video` | `bytedance/seedance-1-pro-fast` |
| Image to video | Cloudflare `pruna/p-video` | `fal-ai/bytedance/seedance/v1/pro/fast/image-to-video` | `bytedance/seedance-1-pro-fast` |
| Music | ElevenLabs `music_v1` | `fal-ai/stable-audio-25/text-to-audio` | `stability-ai/stable-audio-2.5` |
| Sound effects | ElevenLabs `eleven_text_to_sound_v2` | `fal-ai/elevenlabs/sound-effects/v2` | `stability-ai/stable-audio-2.5` |

- **Image editing:** uploading an image under **Text to image**, or choosing **Visual enhancement**, sends a `visual-enhancement` task to FLUX.2 klein. The editor shrinks the image to 1024 px on its longest side and keeps its shape. Cloudflare documents a 512x512 input limit, but larger inputs were accepted when tested and preserved the original better.
- **Cloudflare video:** partner models (IDs without the `@cf/` prefix) go through the `default` AI Gateway and need prepaid AI Gateway credits in the Cloudflare account. The safety filter is turned on explicitly, because the model's default is off. For cheaper, lower-quality clips, set `"draft":true` in `CLOUDFLARE_AI_MEDIA_FIELDS`.
- **ElevenLabs:** the API key must be allowed to use music and sound effects. Generations draw on the same credits as AI voices. Music is instrumental and at least 3 seconds long.
- **Pollinations:** used for text to image and scene images when Cloudflare fails, for example once its free daily allowance is spent. The default model, `black-forest-labs/flux.1-schnell`, costs 0.002 Pollen per image plus a safety-check fee, and accepts free Quest credit as well as paid credit (December 2026). Set a spending limit on the key. Pollinations caches generated files for about 30 days at unlisted links that anyone holding the link can open. Its image editing needs a public image URL, so image editing is not routed there.
- **Fallback video:** requested at 720p, and at least 2 seconds long.

Set model maps as Worker variables. Each map is JSON with task IDs as keys and provider model identifiers as values:

```json
{
  "text-to-image": "provider/model-for-images",
  "text-to-video": "provider/model-for-video",
  "image-to-video": "provider/model-for-image-animation",
  "music-generation": "provider/model-for-music",
  "sound-effects": "provider/model-for-sound-effects",
  "scene-generation": "provider/model-for-scene-images",
  "visual-enhancement": "provider/model-for-image-enhancement",
  "b-roll-generation": "provider/model-for-video"
}
```

To use different models, take the identifiers and schemas from the provider account. Replicate models must be official models, because predictions are created without a version. A model must accept the normalized task inputs (`prompt`, `width`, `height`, `aspect_ratio`, `duration`, and, for image-conditioned tasks, `image` or `image_url`). Provider-specific aliases can be supplied as another JSON map, for example:

```json
{
  "image-to-video": {
    "sourceImage": "image_url",
    "duration": "duration_seconds"
  }
}
```

Canonical input names are `prompt`, `width`, `height`, `aspectRatio`, `duration`, and `sourceImage`. A field can also map to an object with an optional `name`, `type: "string"` or `type: "array"` for models that expect a string or a list, and `scale`, `min`, and `max` for numbers. For example, `{"name":"music_length_ms","scale":1000,"min":3000}` sends seconds as milliseconds. A dotted name such as `image_size.width` fills a nested object. An `extra` object adds constant model parameters, such as `{"extra":{"resolution":"720p"}}`. Workers AI (`@cf/`) models receive image data as base64, and Cloudflare partner models receive a data URL in `image`; Replicate receives a data URL in `image`, or an uploaded file URL for images over 256 KiB; fal.ai receives a data URL in `image_url`. Confirm that the selected model accepts these forms.

Set a canonical field to `null` in a field map to omit it from a provider request, as the bundled image model does for aspect ratio and duration.

Configure these variables for local development in `cloudflare/.dev.vars`, and as Worker variables for deployment:

- `CLOUDFLARE_AI_MEDIA_MODELS` and optional `CLOUDFLARE_AI_MEDIA_FIELDS`
- `ELEVENLABS_MEDIA_MODELS` and optional `ELEVENLABS_MEDIA_FIELDS`
- `POLLINATIONS_MEDIA_MODELS` and optional `POLLINATIONS_MEDIA_FIELDS`
- `REPLICATE_MEDIA_MODELS` and optional `REPLICATE_MEDIA_FIELDS`
- `FAL_MEDIA_MODELS` and optional `FAL_MEDIA_FIELDS`

Set provider credentials only as server-side Worker secrets:

```sh
npx wrangler secret put POLLINATIONS_API_KEY --config cloudflare/wrangler.toml
npx wrangler secret put REPLICATE_API_TOKEN --config cloudflare/wrangler.toml
npx wrangler secret put FAL_KEY --config cloudflare/wrangler.toml

# Pages, which serves the app's configured API host
npx wrangler pages secret put POLLINATIONS_API_KEY --project-name speakytrans-media
npx wrangler pages secret put REPLICATE_API_TOKEN --project-name speakytrans-media
npx wrangler pages secret put FAL_KEY --project-name speakytrans-media
```

The Workers AI binding for Pages is declared in `cloudflare/pages/wrangler.toml`. Redeploy Pages after adding or changing a secret. Worker and model settings must be deployed to the same API host configured by `VITE_R2_WORKER_URL`.

## Self-hosted Python fallback contract

The Python fallback is an optional adapter to a separately deployed GPU inference service. It is not bundled or deployed by this repository: model weights, hardware, runtime, and licensing vary substantially between image, video, music, and sound models. Use `PYTHON_MEDIA_API_URL` for the HTTPS service root and set `PYTHON_MEDIA_API_TOKEN` as a Worker secret. The service must implement:

- `POST /v1/generations` with a JSON body containing `task`, `prompt`, `width`, `height`, `duration`, `aspectRatio`, and optional `sourceImage: { mimeType, data }` (base64). Return a JSON object with a unique string `id` and `status`.
- `GET /v1/generations/{id}` returning JSON with `status` set to `queued`, `running`, `completed`, or `failed`.
- `GET /v1/generations/{id}/result` returning the generated media bytes and an `image/*`, `video/*`, or `audio/*` content type matching the task.

All routes must require `Authorization: Bearer <PYTHON_MEDIA_API_TOKEN>`, enforce input and output limits, and retain job state long enough for the editor to poll. Use a self-hosted Python stack such as Diffusers/Transformers on GPU hardware; do not load these models into the Cloudflare Worker or a CPU-only web process.

## Editor behavior and limitations

Media → Create with AI supports text-to-image, text-to-video, image-to-video, music, sound effects, scene images, image enhancement, and B-roll generation. Image and audio results can be added to the current project; generated video can be previewed and downloaded for import. Video is not silently merged into the active edit because that editor currently treats its main source as a single video asset.

Prompts and selected input images are sent to configured providers when generation starts. Provider usage is billed according to the configured accounts. Set provider-side spend limits and retention policies before enabling generation for users. AI voice generation is separate and continues to use the existing Azure AI Speech/ElevenLabs Voice API.

## Text models

AI Edit and AI Insights try these in order, moving on if one fails or returns an unusable answer:

1. Google Gemini with `GEMINI_TEXT_MODEL` (default `gemini-3.5-flash-lite`), when the `GEMINI_API_KEY` secret is set.
2. Cloudflare Workers AI with `EDITOR_AGENT_MODEL` (default `@cf/mistralai/mistral-small-3.1-24b-instruct`).

```sh
npx wrangler pages secret put GEMINI_API_KEY --project-name speakytrans-media
```

Google's [terms](https://ai.google.dev/gemini-api/terms) restrict the free Gemini tier: it cannot serve users in the European Economic Area, Switzerland, or the United Kingdom; Google may use the content to improve its products, with human review; personal or confidential information must not be submitted; and the app must not be directed at under-18s. Enable billing on the Google project, or leave `GEMINI_API_KEY` unset, where these do not fit.

## AI edit assistant

**AI tools → Edit assistant** sends the instruction and a limited project summary (duration, playhead, up to 40 captions, and current effects) to the authenticated `POST /api/v1/editor/agent` route. The route uses the text models described in **Text models** below. The assistant returns a bounded plan; the user reviews and explicitly applies it.

Plans currently support primary color changes, toggling existing effects, and adding timed titles or captions. Applied titles, captions, effects, and color adjustments remain editable in Studio and can be undone. The agent does not search stock libraries, remove arbitrary objects, or make unrestricted timeline changes. Instructions and the compact project summary are sent to Google Gemini or Cloudflare Workers AI; captions may contain user-provided text.

## AI transcript insights

**AI tools → Insights** sends the current captions or pasted transcript to the authenticated `POST /api/v1/editor/transcript-analysis` route. The endpoint uses the text models described in **Text models** below to return key points, learning resources, beginner context, and suggested next steps. Requests are limited to 30,000 transcript characters.

Transcript text is sent to Cloudflare for analysis. Learning resources use site-scoped Google searches limited to an allowlist of educational websites; they are generated searches, not verified direct URLs. The feature does not fetch or validate linked pages.

## Color and visual effects

Studio's **Effects → Color** group includes brightness, exposure, contrast, saturation, temperature, tint, shadow/midtone/highlight channel controls, per-channel RGB curve adjustments, hue/saturation adjustments, a hue qualifier, `.cube` 3D LUT import, and live waveform, RGB parade, histogram, and vectorscope views. LUT imports support 3D tables with `LUT_3D_SIZE` from 2 through 33 and are limited to 2 MiB. Color changes are persisted with the project and rendered on export.

The Effects gallery includes on-device background removal and local sharpen, motion-blur, chromatic-aberration, fisheye, ripple, wave-distortion, and stop-motion effects alongside the existing presets. A user-provided still image can replace the background after foreground segmentation. Generative object removal/replacement is not implemented; that requires an inpainting model and a tracked object mask.

The editor already provides an editable multi-track timeline for video sections, captions, overlays, voiceover, music, and sound effects. AI-generated still images and audio can be attached to the project; generated video remains a downloadable asset to import.
