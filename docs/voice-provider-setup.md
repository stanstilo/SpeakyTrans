# Voice provider credentials setup

This guide explains how to obtain and configure the Azure Speech, ElevenLabs,
and Cloud Run settings used by the voiceover studio. You need the relevant
provider accounts and permissions; this project cannot create credentials on
your behalf.

## Keep credentials server-side

- For local Worker development, put values in `cloudflare/.dev.vars`. This file
  is git-ignored. Replace its placeholders with your own values.
- For deployment, configure the values as Cloudflare Worker secrets. If the
  app is deployed on Cloudflare Pages, configure the corresponding Pages
  secrets too.
- Do not put Azure, ElevenLabs, Cloud Run tokens, or the Supabase service-role
  key in `.env.local`, any `VITE_` variable, source control, or browser code.
- Do not paste credentials into chat, issues, or screenshots.

## 1. Get the Azure Speech values

1. Sign in to the [Azure portal](https://portal.azure.com/).
2. Create a Speech resource: choose **Create a resource**, search for **Speech**,
   select the Speech resource, then choose your subscription, resource group,
   resource name, and supported region/pricing tier. Create the resource.
3. Open the Speech resource and select **Keys and Endpoint**.
4. Copy one of the resource keys into `AZURE_SPEECH_KEY`.
5. Copy the resource's region/location identifier into `AZURE_SPEECH_REGION`.
   Use the short region value shown for the resource (for example `eastus`),
   not a display label with spaces.
6. Copy the Speech resource endpoint into `AZURE_SPEECH_ENDPOINT`. Use the
   HTTPS resource URL only: no username, password, query string, or fragment.
   The endpoint host must end in `.cognitiveservices.azure.com` or
   `.api.cognitive.microsoft.com`.
7. Save these values in `cloudflare/.dev.vars` for local Worker development.
   For deployed Worker/Pages environments, set them as Cloudflare secrets
   (see [Configure the values](#4-configure-the-values)).

Azure TTS uses the key and region. The endpoint is used by the optional Azure
short-audio transcription route.



## 2. Get the ElevenLabs API key

1. Sign in to [ElevenLabs](https://elevenlabs.io/).
2. Open **Settings** and go to **API Keys** (the exact menu label can change, https://elevenlabs.io/app/developers/api-keys).
3. Create an API key. If you restrict its permissions, allow the voice catalog,
   text-to-speech, and voice management operations needed by this app.
4. Copy the key directly into `ELEVENLABS_API_KEY` in
   `cloudflare/.dev.vars`, or configure it as a Cloudflare secret for the
   deployed environment.
5. Keep the key private. Do not put it in a `VITE_` variable or frontend
   `.env.local`.

See the [ElevenLabs API authentication guide](https://elevenlabs.io/docs/api-reference/authentication).

## 3. Deploy Cloud Run audio separation (optional)

`VOICE_SEPARATION_URL` and `VOICE_SEPARATION_SERVICE_TOKEN` enable replacing
speech while retaining music/system audio. The service is optional; without it,
AI voice generation still works as an overlay.

1. Install and authenticate the Google Cloud CLI, select a Google Cloud project
   with billing enabled, and choose a region.
2. Follow the project-specific deployment instructions in
   [`cloudrun/voice-separation/README.md`](../cloudrun/voice-separation/README.md).
   That guide enables the required APIs, stores a random token in Secret
   Manager, and deploys the service.
3. After deployment, copy the service URL from the Cloud Run console. Set
   `VOICE_SEPARATION_URL` to that URL with `/separate` appended, for example:
   `https://your-service-xxxxx-xx.a.run.app/separate`.
4. Set `VOICE_SEPARATION_SERVICE_TOKEN` to the exact same random token that you
   stored in Google Secret Manager for the Cloud Run service. Keep it private.
5. For local Worker development, put both values in
   `cloudflare/.dev.vars`. For deployment, configure them as Cloudflare
   Worker/Pages secrets.

The Cloud Run endpoint is publicly reachable in the current deployment
configuration, but `/separate` rejects requests without the matching bearer
token. Treat the token as a password.

## 4. Configure the values

### Local development

Edit the ignored `cloudflare/.dev.vars` file and replace the placeholders:

```dotenv
AZURE_SPEECH_KEY=your-real-azure-speech-key
AZURE_SPEECH_REGION=your-resource-region
AZURE_SPEECH_ENDPOINT=https://your-speech-resource.cognitiveservices.azure.com
ELEVENLABS_API_KEY=your-real-elevenlabs-api-key
VOICE_SEPARATION_URL=https://your-cloud-run-service-url/separate
VOICE_SEPARATION_SERVICE_TOKEN=your-random-cloud-run-token
VOICE_AZURE_COST_PER_MILLION_CHARS=
VOICE_ELEVENLABS_COST_PER_MILLION_CHARS=
```

Keep the other existing Supabase and R2 settings in that file. Restart the
local Worker after changing environment values.

### Deployed Worker

From the repository root, set each non-empty value. Wrangler prompts for the
value; paste it at the prompt:

```powershell
npx wrangler secret put AZURE_SPEECH_KEY --config cloudflare/wrangler.toml
npx wrangler secret put AZURE_SPEECH_REGION --config cloudflare/wrangler.toml
npx wrangler secret put AZURE_SPEECH_ENDPOINT --config cloudflare/wrangler.toml
npx wrangler secret put ELEVENLABS_API_KEY --config cloudflare/wrangler.toml
npx wrangler secret put VOICE_SEPARATION_URL --config cloudflare/wrangler.toml
npx wrangler secret put VOICE_SEPARATION_SERVICE_TOKEN --config cloudflare/wrangler.toml
```

If the app uses Cloudflare Pages, set the same values for that Pages project
using `npx wrangler pages secret put <NAME> --project-name speakytrans-media`.
Worker secrets and Pages secrets are configured separately.

## 5. Optional provider cost estimates

`VOICE_AZURE_COST_PER_MILLION_CHARS` and
`VOICE_ELEVENLABS_COST_PER_MILLION_CHARS` are optional numeric estimates in
USD per one million text characters. Check the current pricing for your
provider, model, subscription, and region before entering a value. Do not use
an estimate from another account or plan. Leave either value blank if you do
not have a verified rate; cost reporting will then show as unavailable.

## References

- [Azure Speech overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/overview)
- [Azure Speech pricing](https://azure.microsoft.com/pricing/details/cognitive-services/speech-services/)
- [ElevenLabs API authentication](https://elevenlabs.io/docs/api-reference/authentication)
- [Google Cloud Run: deploy from source](https://cloud.google.com/run/docs/deploying-source-code)
- [Google Cloud Secret Manager](https://cloud.google.com/secret-manager/docs/creating-and-accessing-secrets)
