import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const siteOrigin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = {
  "Access-Control-Allow-Origin": siteOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store, max-age=0" },
});
const IMAGE_MODEL = "gemini-nano-banana-3";
const VIDEO_MODEL = "gemini-omni-1.2-flash";
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const BUCKET = "churchflow-scripture-media";
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !key) throw new Error("ChurchFlow media storage is not configured.");
  return createClient(url, key, { auth: { persistSession: false } });
}
async function verifyProDevice(req: Request, deviceId: string) {
  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!authorization || !url || !anon) throw new Error("Sign in to your ChurchFlow account first.");
  const auth = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data, error } = await auth.auth.getUser();
  if (error || !data?.user?.id) throw new Error("Your ChurchFlow sign-in session could not be verified.");
  const response = await fetch(url.replace(/\/$/, "") + "/functions/v1/validate-device", {
    method: "POST", headers: { apikey: anon, Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId }), signal: AbortSignal.timeout(15000),
  });
  const validation = await response.json().catch(() => ({}));
  if (!response.ok || validation.active !== true || validation.accountId !== data.user.id) {
    throw new Error(validation.error || "An active ChurchFlow Pro licence and activated device are required.");
  }
  return data.user.id;
}
function safePrompt(value: unknown) {
  const prompt = String(value || "").trim();
  if (prompt.length < 8 || prompt.length > 700) throw new Error("Describe the Scripture background in 8–700 characters.");
  if (/\b(nudity|nude|sexual|erotic|porn|gore|graphic violence|bloodbath|self[- ]?harm|suicide|weapon|gun|drug|cocaine|meth)\b/i.test(prompt)) {
    throw new Error("That prompt is not suitable for the Scripture background studio. Describe a peaceful, church-appropriate visual instead.");
  }
  return "Create a reverent, church-appropriate 16:9 visual background for a Bible Scripture presentation. " +
    "No words, letters, captions, logos, watermarks added by the prompt, graphic content, or prominent identifiable faces. " +
    "Keep the central and lower-middle areas visually calm and uncluttered so white Scripture text remains readable. " +
    "Use cinematic but natural lighting, tasteful colour, high visual quality, and a composition suitable for projection. " +
    "Visual direction: " + prompt;
}
function apiKey() {
  const key = Deno.env.get("CHURCHFLOW_ASSISTANTS_GEMINI_API_KEY") || "";
  if (!key) throw new Error("ChurchFlow's managed Gemini media provider is not configured yet.");
  return key;
}
async function providerRequest(path: string, init: RequestInit) {
  const response = await fetch(API_ROOT + path, { ...init, signal: AbortSignal.timeout(120000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(payload?.error?.message || payload?.message || "The media provider request failed.");
    const safe = /quota|billing|credit|payment|resource exhausted/i.test(message) ? "The media provider is temporarily at its usage limit."
      : /safety|blocked|prohibited/i.test(message) ? "The provider safety system did not allow this visual request."
        : "The media provider could not complete this request (HTTP " + response.status + ").";
    throw new Error(safe);
  }
  return payload;
}
function outputContent(interaction: Record<string, any>, kind: "image" | "video") {
  const direct = interaction[kind === "image" ? "output_image" : "output_video"];
  if (typeof direct?.data === "string") return direct;
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const parts = Array.isArray(steps[i]?.content) ? steps[i].content : [];
    const found = parts.find((part: Record<string, any>) => part?.type === kind && typeof part.data === "string");
    if (found) return found;
  }
  return null;
}
async function storeMedia(admin: ReturnType<typeof adminClient>, userId: string, deviceId: string, jobId: string, kind: "image" | "video", encoded: string) {
  const maxBytes = kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (!encoded || encoded.length > Math.ceil(maxBytes * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("The generated media exceeded ChurchFlow's size limit.");
  }
  const binary = atob(encoded);
  if (binary.length < 100 || binary.length > maxBytes) throw new Error("The generated media was empty or exceeded ChurchFlow's size limit.");
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const extension = kind === "image" ? "png" : "mp4";
  const mime = kind === "image" ? "image/png" : "video/mp4";
  const path = userId + "/" + deviceId + "/" + jobId + "." + extension;
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false, cacheControl: "3600" });
  if (error) throw new Error("ChurchFlow could not save the generated background. Please try again.");
  const { data, error: signedError } = await admin.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (signedError || !data?.signedUrl) throw new Error("ChurchFlow could not prepare the generated background for download.");
  return { url: data.signedUrl, path, mime, size: bytes.length };
}
async function updateJob(admin: ReturnType<typeof adminClient>, id: string, patch: Record<string, unknown>) {
  const { error } = await admin.from("scripture_media_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error("ChurchFlow could not update the media generation job.");
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return reply({ error: "Invalid Scripture media request." }, 400);
    const deviceId = String(body.deviceId || "");
    if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);
    const userId = await verifyProDevice(req, deviceId);
    const admin = adminClient();
    const action = String(body.action || "");
    const key = apiKey();

    if (action === "generate-image" || action === "start-video") {
      const kind = action === "generate-image" ? "image" : "video";
      const prompt = safePrompt(body.prompt);
      const { data: quota, error: quotaError } = await admin.rpc("consume_scripture_media_request", {
        p_user_id: userId, p_device_id: deviceId, p_media_kind: kind,
      });
      if (quotaError) {
        console.error("Scripture media quota check failed:", quotaError.message);
        return reply({ error: "ChurchFlow media generation is temporarily unavailable." }, 503);
      }
      const quotaResult = Array.isArray(quota) ? quota[0] : quota;
      if (quotaResult?.allowed !== true || !quotaResult?.job_id) {
        return reply({ error: quotaResult?.reason === "video_in_progress"
          ? "A Scripture video is already being generated on this device. Wait for it to finish before starting another."
          : "This device has reached its daily Scripture media generation limit. Try again tomorrow." }, 429);
      }
      const jobId = String(quotaResult.job_id);
      try {
        if (kind === "image") {
          const interaction = await providerRequest("/interactions", {
            method: "POST",
            headers: { "x-goog-api-key": key, "Api-Revision": "2026-05-20", "Content-Type": "application/json" },
            body: JSON.stringify({
              model: IMAGE_MODEL,
              input: [{ type: "text", text: prompt }],
              response_format: { type: "image", mime_type: "image/png", aspect_ratio: "16:9", image_size: "2K" },
            }),
          });
          const output = outputContent(interaction, "image");
          if (!output?.data) throw new Error("The image provider returned no image data.");
          const stored = await storeMedia(admin, userId, deviceId, jobId, "image", output.data);
          await updateJob(admin, jobId, { status: "completed", storage_path: stored.path });
          return reply({ status: "completed", jobId, media: { url: stored.url, type: "image", name: "ChurchFlow AI Scripture background", license: "AI-generated · SynthID", attribution: "Generated by ChurchFlow AI using Google Gemini", sourcePage: "ChurchFlow AI Scripture Studio" }, remaining: quotaResult.remaining });
        }
        const interaction = await providerRequest("/interactions", {
          method: "POST",
          headers: { "x-goog-api-key": key, "Api-Revision": "2026-05-20", "Content-Type": "application/json" },
          body: JSON.stringify({
            model: VIDEO_MODEL, background: true, store: true, input: prompt,
            response_format: { type: "video", aspect_ratio: "16:9", resolution: "720p", duration: "8s" },
          }),
        });
        const interactionId = String(interaction.id || "");
        if (!interactionId) throw new Error("The video provider did not return a generation job identifier.");
        await updateJob(admin, jobId, { status: "processing", provider_interaction_id: interactionId });
        return reply({ status: "processing", jobId, remaining: quotaResult.remaining });
      } catch (error) {
        await updateJob(admin, jobId, { status: "failed", failure_code: "provider_or_storage_error" }).catch(() => {});
        throw error;
      }
    }

    if (action === "check-video") {
      const jobId = String(body.jobId || "");
      if (!/^[a-f0-9-]{36}$/i.test(jobId)) return reply({ error: "Invalid Scripture video job." }, 400);
      const { data: job, error } = await admin.from("scripture_media_jobs")
        .select("id,user_id,device_id,media_kind,status,provider_interaction_id,storage_path")
        .eq("id", jobId).eq("user_id", userId).eq("device_id", deviceId).maybeSingle();
      if (error || !job || job.media_kind !== "video") return reply({ error: "This Scripture video job was not found for this account and device." }, 404);
      if (job.status === "completed" && job.storage_path) {
        const { data } = await admin.storage.from(BUCKET).createSignedUrl(job.storage_path, 3600);
        if (!data?.signedUrl) return reply({ error: "The generated video is no longer available. Generate it again." }, 410);
        return reply({ status: "completed", jobId, media: { url: data.signedUrl, type: "video", name: "ChurchFlow AI Scripture motion background", license: "AI-generated · SynthID", attribution: "Generated by ChurchFlow AI using Google Gemini", sourcePage: "ChurchFlow AI Scripture Studio" } });
      }
      if (job.status === "failed" || !job.provider_interaction_id) return reply({ status: "failed", error: "The video could not be generated. Please try again with a simpler prompt." }, 200);
      const interaction = await providerRequest("/interactions/" + encodeURIComponent(job.provider_interaction_id), {
        method: "GET", headers: { "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
      });
      const providerStatus = String(interaction.status || "");
      if (providerStatus !== "completed") {
        if (["failed", "cancelled", "expired"].includes(providerStatus)) {
          await updateJob(admin, jobId, { status: "failed", failure_code: "provider_generation_failed" });
          return reply({ status: "failed", error: "The video provider could not complete this generation. Try a simpler prompt." });
        }
        return reply({ status: "processing" });
      }
      const output = outputContent(interaction, "video");
      if (!output?.data) {
        await updateJob(admin, jobId, { status: "failed", failure_code: "provider_output_missing" });
        return reply({ status: "failed", error: "The video provider completed without returning a video file." });
      }
      const stored = await storeMedia(admin, userId, deviceId, jobId, "video", output.data);
      await updateJob(admin, jobId, { status: "completed", storage_path: stored.path });
      return reply({ status: "completed", jobId, media: { url: stored.url, type: "video", name: "ChurchFlow AI Scripture motion background", license: "AI-generated · SynthID", attribution: "Generated by ChurchFlow AI using Google Gemini", sourcePage: "ChurchFlow AI Scripture Studio" } });
    }
    return reply({ error: "Unsupported Scripture media action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scripture media generation failed.";
    return reply({ error: message.slice(0, 240) }, /sign in|session|active ChurchFlow|activated device/i.test(message) ? 403 : 400);
  }
});
