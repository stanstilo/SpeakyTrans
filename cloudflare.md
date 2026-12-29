## configure cloudflare storage
Log into cloudflarre: https://dash.cloudflare.com 

Create R2 object storage
1. Prepare Supabase details
In your Supabase project dashboard:

Enable Anonymous sign-ins under Authentication → Providers.
Run supabase/setup.sql in the SQL Editor.
Find your project URL and anon/publishable key under Project Settings → API. You’ll enter these into the Worker in a later step.

2. Sign in to Cloudflare and create the bucket
Open a terminal in the project folder and run:
npx wrangler login --device
npx wrangler r2 bucket create speakytrans-media

The browser will ask you to authorize Wrangler. The bucket name must match the one configured in cloudflare/wrangler.toml.

3. Set allowed app origins
Edit cloudflare/wrangler.toml. Update ALLOWED_ORIGINS with your local development URL and your deployed app’s origin. For example:
ALLOWED_ORIGINS = "http://localhost:5173,https://your-real-app-domain.com"

4. Generate a cleanup secret
Generate a unique, random secret (at least 32 random bytes) using a password manager. Save it somewhere secure: you’ll need the same value when configuring Supabase’s cleanup function. Don’t put it in frontend code or share it publicly.

5. Deploy the Worker
     

The `workers.dev` endpoint may time out on some networks. Deploy the same Worker to Pages instead:

```sh
npm run pages:deploy
```

Use the Pages URL for shared media links:

https://speakytrans-media.pages.dev

6. Add the Worker secrets
Run each command. Wrangler prompts you to enter the value; provide the matching Supabase URL, anon/publishable key, or generated cleanup secret:
npx wrangler secret put SUPABASE_URL --config cloudflare/wrangler.toml
npx wrangler secret put SUPABASE_ANON_KEY --config cloudflare/wrangler.toml
npx wrangler secret put R2_CLEANUP_SECRET --config cloudflare/wrangler.toml

then deploy again so the Worker is running with the updated configuration:
npm run worker:deploy


7. Connect the app to the Worker
In .env.local, set VITE_R2_WORKER_URL to the Pages URL:
VITE_R2_WORKER_URL=https://speakytrans-media.pages.dev


Keep the Supabase URL and key in that file too. Restart Vite after changing it.

Important: The Worker secrets are separate from .env.local. Never use a VITE_ variable for a secret. The R2 cleanup secret also needs to be configured for Supabase’s cleanup Edge Function; the remaining deployment steps are in the README.

For local Worker development, copy cloudflare/.dev.vars.example to cloudflare/.dev.vars and fill it with local values. Don’t commit that file or share its secrets.

8. npm install --save-dev supabase
npx supabase --version
npx supabase login  || npx supabase login --token "PASTE_YOUR_ACCESS_TOKEN_HERE"
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set R2_WORKER_URL=https://speakytrans-media.pages.dev R2_MEDIA_BASE_URL=https://speakytrans-media.pages.dev R2_CLEANUP_SECRET=YOUR_R2_CLEANUP_SECRET --project-ref YOUR_PROJECT_REF
npx supabase secrets set SPEAKYTRANS_CLEANUP_SECRET=PASTE_NEW_SECRET_HERE --project-ref luxavyjqxakrsusqaacp
npx supabase functions deploy share
npx supabase functions deploy cleanup-expired-shares


9. Enable the database extensions
In the Supabase Dashboard, open Database → Extensions and enable pg_cron, pg_net, and Vault.

  
In SQL Editor, run the three vault.create_secret statements shown in the README. Replace:

The project ref in the function URL with luxavyjqxakrsusqaacp.
<cleanup-function-secret> with the same new SPEAKYTRANS_CLEANUP_SECRET you set in step 1.
<project-anon-key> with the project’s anon/publishable key from Project Settings → API—not the service-role key.

 ```sql
    select vault.create_secret(
  'https://<your supabae project ref>.supabase.co/functions/v1/cleanup-expired-shares',
  'speakytrans_cleanup_url');
  select vault.create_secret('YOUR_SPEAKYTRANS_CLEANUP_SECRET_VALUE', 'speakytrans_cleanup_secret');
  select vault.create_secret('YOUR_SUPABASE_ANON_PUBLIC_KEY', 'speakytrans_cleanup_anon_key');
   ```
10. Store the cleanup function URL, its secret, and the Supabase anon key in Vault, then run [`supabase/schedule-share-cleanup.sql`](./supabase/schedule-share-cleanup.sql) once:

11. Restart Vite after configuring `.env.local`. For local Worker development, run `npm run worker:dev` in a separate terminal; Wrangler uses local R2 emulation by default.



npx wrangler pages project create speakytrans-media --production-branch main
npx wrangler pages secret put SUPABASE_URL --project-name speakytrans-media
npx wrangler pages secret put SUPABASE_ANON_KEY --project-name speakytrans-media
npm run pages:deploy



npx supabase secrets set R2_MEDIA_BASE_URL=https://speakytrans-media.pages.dev
npx supabase functions deploy share


N/B live preview url - speakytrans-media.pages.dev

## AI voice API

The Voice API uses the same Worker and private R2 bucket. Apply [`supabase/voice-api.sql`](./supabase/voice-api.sql), configure the Azure/ElevenLabs and Supabase service-role secrets listed in [`docs/voice-api.md`](./docs/voice-api.md), then deploy the Worker and Pages Worker. Never add provider credentials to `.env.local` or a `VITE_` variable.

Background-mix preservation additionally requires the Cloud Run Demucs service in [`cloudrun/voice-separation/README.md`](./cloudrun/voice-separation/README.md); the Cloudflare Worker forwards only authenticated, size-limited requests to that service.

## After getting the credentials update on page
npx wrangler pages secret put AZURE_SPEECH_KEY --project-name speakytrans-media
npx wrangler pages secret put AZURE_SPEECH_REGION --project-name speakytrans-media
npx wrangler pages secret put AZURE_SPEECH_ENDPOINT --project-name speakytrans-media
npx wrangler pages secret put ELEVENLABS_API_KEY --project-name speakytrans-media
npx wrangler pages secret put SUPABASE_SERVICE_ROLE_KEY --project-name speakytrans-media
npx wrangler pages secret put POLLINATIONS_API_KEY --project-name speakytrans-media
npx wrangler pages secret put FAL_KEY --project-name speakytrans-media
npx wrangler pages secret put REPLICATE_API_TOKEN --project-name speakytrans-media
npx wrangler pages secret put GEMINI_API_KEY --project-name speakytrans-media
npx wrangler pages secret put POLLINATIONS_API_KEY --project-name speakytrans-media


## to check all secrets
npx wrangler pages secret list --project-name speakytrans-media