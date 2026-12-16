# Hybrid AI Voice API

## Architecture

```mermaid
flowchart TD
  UI[React editor] -->|Supabase access token| CF[Cloudflare Worker Voice API]
  CF -->|verify user| Auth[Supabase Auth]
  CF -->|owner-scoped rows and quota RPCs| DB[(Supabase Postgres)]
  CF -->|private generated audio| R2[(Existing private R2 bucket)]
  CF -->|standard neural TTS and short-audio STT| AZ[Azure AI Speech]
  CF -->|premium TTS and consented instant voice clones| EL[ElevenLabs]
  CF -->|authenticated audio-separation request| CR[Cloud Run Demucs service]
  CR -->|instrumental stem| CF
  UI -->|attach generated track and instrumental stem| EDIT[Existing local timeline/export]
```

The existing Cloudflare Worker is the authenticated gateway. It verifies the user's Supabase access token before routing provider calls, writes private audio to the already-configured R2 bucket, and records owner-scoped metadata in Supabase. Provider credentials and the Supabase service-role key are Worker secrets, never browser settings. No additional API gateway is needed.

Cloud Run is only used for Demucs source separation: a Worker is not an appropriate place for a large PyTorch model. The Cloud Run service is scale-to-zero by default and guarded by a random shared bearer secret. The Worker is the only application path to it. TTS remains with Azure/ElevenLabs, so Cloud Run does not carry normal generation load.

## Implemented v1 behavior

- The editor has a searchable/filterable voice picker with 20 Azure Neural presets and the account's available ElevenLabs preset voices.
- Samples are generated through the Voice API. Sample requests count against the same user quota as generation.
- Azure is the default selection. ElevenLabs is selectable for premium voices and custom clones. Provider errors are explicit; the API does not silently switch to a different voice.
- Generation uses the editor's caption text, or the matching translation when available. Caption start/end times are sent as segments; Azure uses per-segment prosody and short pauses, while ElevenLabs uses caption-aware line breaks and duration-adjusted pacing. Actual provider speech duration is approximate, so the existing timeline remains editable for final sync.
- A generated MP3 is stored privately in R2, registered in Supabase, returned to the editor, and attached using the existing voiceover track model. The generated track can be downloaded, played in sync, and included in edited export.
- With **Replace speech, keep background audio** enabled, the app extracts the video's mixed audio locally and sends it through the Cloudflare gateway to Cloud Run. Demucs returns the accompaniment stem; the app uses that as the original audio bed and layers the generated narration over it. If separation fails, the voice track is not attached.
- Voice cloning is available through ElevenLabs Instant Voice Cloning only. The user must confirm ownership or explicit speaker permission. Samples are forwarded to ElevenLabs for creation and are not retained in R2. User-created provider voice IDs are stored behind owner-scoped reads and server-only writes.
- Usage includes a fixed 20,000-character monthly cap and a 30-request hourly cap, enforced atomically in Postgres. Exact cost estimates are only shown when the corresponding per-million-character price is configured. Identical recent generation requests are cached per user/voice/language/pacing/timing.
- Users can view, download, and delete their stored voice assets. This v1 has no automated R2 expiry job for generated voice assets; configure a retention policy before production launch.

The generation request is bounded to 5,000 characters and at most 250 caption segments so synthesized speech can follow transcript timing more closely. Azure transcription is available for short, 16 kHz mono PCM WAV or OGG Opus audio (Azure's REST short-audio service is limited to 60 seconds). The existing browser transcription workflow is unchanged.

## Voice API

All routes below are served from the configured `VITE_R2_WORKER_URL`, require `Authorization: Bearer <Supabase access token>`, and are under `/api/v1/voice`.

| Method and route | Purpose |
|---|---|
| `GET /providers` | Configured provider and source-separation availability |
| `GET /voices?language=en-US` | Azure presets, ElevenLabs presets, and the caller's custom voices |
| `POST /sample` | Generate metered selected-voice preview audio from required caption-timed `segments` or `text` and optional `pace`; does not save an asset |
| `POST /generate` | Generate caption/script audio; returns audio bytes with `X-Voice-Asset-Id` |
| `POST /clones` | Create an authorized ElevenLabs instant clone from multipart audio |
| `DELETE /clones/{id}` | Delete the caller's custom voice from ElevenLabs and its owner record |
| `POST /separate` | Send multipart source audio through the Worker to Cloud Run; returns stored accompaniment WAV |
| `POST /transcribe` | Azure short-audio transcription for supported WAV/OGG formats |
| `GET /usage` | Monthly characters, provider breakdown, and configured estimate |
| `GET /history` | Latest 50 generated/separated audio assets |
| `GET /assets/{id}` | Stream a private R2 asset after owner verification |
| `DELETE /assets/{id}` | Delete an owned asset from metadata and R2 |

Generation and separation use bounded synchronous HTTP requests in this release. There is no durable job queue, provider audio streaming endpoint, or automatic fallback yet. Those need an explicit queue/runtime and retry/idempotency policy; the UI reports errors instead of claiming work succeeded. Azure STT is exposed for short supported samples; current live captions continue to use browser speech recognition.

The AI Voice **Play voiceover** action previews the selected provider voice from the editor's active caption script, using the matching translated captions when translation is enabled and caption timings where available. If no provider voice or narration text is selected, it falls back to playing the active video's original audio. The generic sample phrase is sent explicitly only by the small voice-selector sample buttons; the API does not substitute it when preview text is missing. During synthesized playback, the original video audio is muted. Voice previews count toward the same usage limits as other samples, but are not attached to the timeline or stored as assets.

## Database and storage

Run [`../supabase/voice-api.sql`](../supabase/voice-api.sql) in the Supabase SQL Editor after `setup.sql`. It creates:

- `voice_assets`: owner-scoped metadata for private R2 audio, project association, provider/voice, timing metadata and a text hash (not the transcript).
- `voice_custom_voices`: ElevenLabs provider IDs; authenticated clients may read only their own rows. Inserts/deletes are done by the Worker with its server-only service role key.
- `voice_usage`: metered requests and nullable estimated costs.
- `reserve_voice_generation` and `finish_voice_generation`: authenticated atomic quota reservation and completion/failure tracking.

Generated audio uses keys of the form `<user-id>/voice-assets/<asset-id>.mp3|wav`. The bucket stays private; retrieval always passes through the Worker and checks both Supabase ownership and the R2 key prefix. Deleting a history item deletes its database row and R2 object.

## Configuration and deployment

For step-by-step instructions to obtain provider credentials and configure local or deployed secrets, see [Voice provider credentials setup](./voice-provider-setup.md).

1. Run the SQL migration above.
2. Set Worker secrets. Use `wrangler secret put` (never `VITE_` variables) for each non-empty secret:

   ```sh
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config cloudflare/wrangler.toml
   npx wrangler secret put AZURE_SPEECH_KEY --config cloudflare/wrangler.toml
   npx wrangler secret put AZURE_SPEECH_REGION --config cloudflare/wrangler.toml
   npx wrangler secret put AZURE_SPEECH_ENDPOINT --config cloudflare/wrangler.toml
   npx wrangler secret put ELEVENLABS_API_KEY --config cloudflare/wrangler.toml
   npx wrangler secret put VOICE_AZURE_COST_PER_MILLION_CHARS --config cloudflare/wrangler.toml
   npx wrangler secret put VOICE_ELEVENLABS_COST_PER_MILLION_CHARS --config cloudflare/wrangler.toml
   ```

   Set corresponding secrets for the Pages deployment too with `npx wrangler pages secret put <NAME> --project-name speakytrans-media`. Leave cost values unset until verified against the actual provider plan; cost reporting will then be marked unavailable.

3. Configure `VITE_R2_WORKER_URL` in the frontend as it is for existing media sharing. No speech-provider key belongs in `.env.local`.
4. To enable background-audio preservation, deploy `cloudrun/voice-separation` as documented in its [README](../cloudrun/voice-separation/README.md), then set `VOICE_SEPARATION_URL` and `VOICE_SEPARATION_SERVICE_TOKEN` as Worker/Pages secrets. The token must exactly match the Cloud Run Secret Manager value. If this is not configured, generation remains available but the preserve-background toggle is disabled.
5. Deploy the Worker/Pages Worker after secrets are set. No source code automatically deploys the Cloud Run service or modifies project infrastructure.

## Operational limits and next decisions

- Current usage limits are product defaults, not subscription tiers. Add billing/plan tables before introducing paid quotas or customer-facing cost commitments.
- Provider cost rates are operator-supplied estimates; verify and update them when provider pricing changes.
- There are no provider retries or fallback by design. Retrying TTS without an idempotency strategy could duplicate billed requests.
- The source-separation endpoint accepts at most 25 MiB of extracted audio and runs CPU Demucs with one concurrent request per instance. Measure latency and cost with representative media before raising these limits or enabling GPU instances.
- Azure STT accepts short audio only. Existing long-form transcription remains browser-based until a durable batch-transcription job workflow is selected.
- Generated assets are private, but reference samples are sent to ElevenLabs for cloning. Only upload samples with the speaker's permission and follow the provider's retention terms.
- Database migration, provider secrets, and Cloud Run deployment require the operator's Supabase, Azure, ElevenLabs, and Google Cloud access. These integrations cannot be live-tested until those credentials and projects are configured.
