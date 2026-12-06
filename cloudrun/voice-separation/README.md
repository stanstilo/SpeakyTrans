# Cloud Run source separation

This service runs Demucs (`htdemucs`) to split speech from mixed audio and returns `no_vocals.wav`. The app uses that as the original audio bed and layers the generated AI narration on top. It is not called for standard TTS requests.

## Local checks

```sh
python -m pip install -r requirements.txt
python -m unittest test_main.py
```

Set `VOICE_SEPARATION_SERVICE_TOKEN` before running the service locally. The `/health` endpoint is public; `/separate` requires `Authorization: Bearer <token>`. Uploads are limited to 25 MiB. Temporary source and model-output files are deleted after the response is sent.

## Deploy

1. Select the GCP project and region that meet your data-residency requirements:

   ```sh
   gcloud config set project <GCP_PROJECT_ID>
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com
   ```

2. Generate a random secret (at least 32 bytes) with a password manager and store it in Secret Manager. Do not put it in source control or the frontend:

   ```sh
   gcloud secrets create voice-separation-token
   gcloud secrets versions add voice-separation-token --data-file=<PATH_TO_SECRET_FILE>
   ```

3. Deploy from this directory. The instance configuration scales to zero, serializes requests, and caps the initial service fleet:

   ```sh
   gcloud run deploy speakytrans-audio-separation `
     --source . `
     --region <GCP_REGION> `
     --allow-unauthenticated `
     --cpu 4 `
     --memory 8Gi `
     --concurrency 1 `
     --max 3 `
     --min 0 `
     --timeout 900 `
     --set-secrets VOICE_SEPARATION_SERVICE_TOKEN=voice-separation-token:latest
   ```

   In PowerShell, keep the command on one line or use PowerShell backticks as shown. The endpoint is publicly reachable at the Cloud Run URL, but requests to `/separate` require the shared secret. Keep this secret only in Google Secret Manager and Cloudflare Worker/Pages secrets.

4. Configure the Cloudflare Worker secrets:

   ```sh
   npx wrangler secret put VOICE_SEPARATION_URL --config cloudflare/wrangler.toml
   npx wrangler secret put VOICE_SEPARATION_SERVICE_TOKEN --config cloudflare/wrangler.toml
   ```

   Enter the Cloud Run URL with `/separate` appended, and the exact secret stored in Secret Manager. Repeat with `wrangler pages secret put` for the Pages deployment, then deploy the Worker.

## Cost and production notes

Demucs and PyTorch make the container large and CPU-intensive. With `min=0`, there is no warm-instance charge, but first requests may wait for a cold start and model download. Test representative clips and monitor Cloud Run CPU/memory, request latency, and errors before increasing concurrency or enabling GPU. The current service handles a bounded synchronous request; long-duration or batch workflows need a durable job queue before increasing the timeout/size. Restrict IAM/network ingress further if the Cloudflare-to-Cloud-Run path is moved to service identity authentication.
