# ChurchFlow AI Scripture media generation

The Scripture Display media panel supports original image generation through Google Cloud Vertex AI Gemini 3.1 Flash Image (with the existing OpenAI GPT Image credential as fallback) and short 16:9 video generation through Google Cloud Vertex AI Veo 3.1 Fast.

## Supabase Edge Function secrets

- `CHURCHFLOW_ASSISTANTS_OPENAI_API_KEY`: existing server-only ChurchFlow assistant key; used as a GPT Image fallback if Vertex image generation is unavailable.
- `CHURCHFLOW_SCRIPTURE_GEMINI_IMAGE_MODEL`: optional Vertex image model override; defaults to `gemini-3.1-flash-image`.
- `CHURCHFLOW_VEO_SERVICE_ACCOUNT_JSON`: JSON service-account credential for a dedicated Google Cloud service account.
- `CHURCHFLOW_VEO_PROJECT_ID`: Google Cloud project ID.
- `CHURCHFLOW_VEO_OUTPUT_BUCKET`: private Google Cloud Storage bucket name for temporary Veo output.
- Optional `CHURCHFLOW_SCRIPTURE_IMAGE_MODEL`: defaults to `gpt-image-2.6-flare`.

Never put these credentials in the desktop app, website, repository, issue comments, or user prompts.

## Google Cloud configuration

An authorized project administrator must enable Vertex AI API and billing, grant the dedicated service account `roles/aiplatform.user` on the project and `roles/storage.objectAdmin` on the dedicated output bucket, and configure the three Veo secrets in the Supabase Edge Function environment. Keep the bucket private, use a dedicated service account, and limit its storage role to this bucket. The same Vertex project and service account are used for Gemini image generation. The generated-media Supabase bucket is private; ChurchFlow issues short-lived signed URLs and the desktop app copies generated media into its local managed media folder for offline playback.

The Veo endpoint is asynchronous. ChurchFlow stores each operation against the signed-in account and activated device, polls the provider operation, verifies the returned Google Storage URI is inside the expected per-job prefix, and copies the completed MP4 into private Supabase storage before returning it to the desktop app.

## Controls

- Pro entitlement and active-device validation on every request.
- Separate per-device daily limits: 8 images and 2 videos.
- Prompt length and safety screening.
- Image output limit 18 MB; video output limit 100 MB.
- Generated media remains private until the authenticated desktop client receives a one-hour signed URL.
- The desktop process accepts only Wikimedia Commons URLs or signed URLs from this project's exact Supabase origin and expected private bucket path.
- Generated media is saved locally before it is applied to the Scripture item. It is not automatically sent live.
- Existing licensed Wikimedia media search remains available.

## Operational notes

Image generation uses the existing ChurchFlow assistant OpenAI credential and may incur provider charges. Video generation uses Google Cloud Vertex AI Veo and incurs Google Cloud charges. Configure quotas/budgets and monitor spend before enabling production generation. Do not expose the Google service-account JSON or any API key to the renderer.
