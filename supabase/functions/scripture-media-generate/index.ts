import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const MEDIA_BUCKET = "churchflow-generated-media";
const MAX_PROMPT = 1200;

function safePrompt(value: unknown) {
  const prompt = String(value || "").trim();
  if (prompt.length < 8 || prompt.length > MAX_PROMPT) throw new Error("Describe the Scripture background in 8–1,200 characters.");
  if (/\b(nudity|sexual|porn|gore|graphic violence|blood|torture|weapon|suicide|self.?harm|hate symbol)\b/i.test(prompt)) {
    throw new Error("That prompt is not suitable for a ChurchFlow Scripture background. Try a peaceful, reverent scene.");
  }
  return prompt;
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
  const status = await response.json().catch(() => ({}));
  if (!response.ok || status.active !== true || status.accountId !== data.user.id) {
    throw new Error(status.error || "An active ChurchFlow Pro licence and activated device are required.");
  }
  return data.user.id;
}

async function consumeMediaQuota(admin: any, userId: string, deviceId: string, kind: "media_image" | "media_video") {
  const { data, error } = await admin.rpc("consume_pro_ai_request", {
    p_user_id: userId, p_device_id: deviceId, p_request_kind: kind,
  });
  if (error) throw new Error("ChurchFlow media-generation usage controls are not configured.");
  const result = Array.isArray(data) ? data[0] : data;
  if (result?.allowed !== true) throw new Error("This device has reached its daily Scripture media-generation limit. Try again tomorrow.");
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function saveGeneratedMedia(admin: any, userId: string, deviceId: string, bytes: Uint8Array, mime: string) {
  const extension = mime === "video/mp4" ? "mp4" : "png";
  const objectPath = userId + "/" + deviceId + "/" + crypto.randomUUID() + "." + extension;
  const { error } = await admin.storage.from(MEDIA_BUCKET).upload(objectPath, bytes, {
    contentType: mime, upsert: false, cacheControl: "3600",
  });
  if (error) throw new Error("ChurchFlow could not securely save the generated media.");
  const { data, error: signedError } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(objectPath, 3600);
  if (signedError || !data?.signedUrl) throw new Error("ChurchFlow could not prepare the generated media for download.");
  return { url: data.signedUrl, name: "ChurchFlow AI Scripture " + (extension === "mp4" ? "video" : "image"), type: extension === "mp4" ? "video" : "image" };
}

async function generateImage(prompt: string, admin: any, userId: string, deviceId: string) {
  const fullPrompt = "Create a reverent, church-appropriate Scripture presentation background. " +
    "Wide cinematic 16:9 landscape composition with clear negative space for readable Bible text, no typography, no lettering, no watermark, no logos. " +
    "Peaceful and hopeful, tasteful visual storytelling, natural light, high-quality cinematic realism. " +
    "Do not depict injury, violence, weapons, frightening imagery, or identifiable real people. Scene: " + prompt;

  const project = Deno.env.get("CHURCHFLOW_VEO_PROJECT_ID") || "";
  if (project && Deno.env.get("CHURCHFLOW_VEO_SERVICE_ACCOUNT_JSON")) {
    try {
      const token = await googleAccessToken();
      const model = Deno.env.get("CHURCHFLOW_SCRIPTURE_GEMINI_IMAGE_MODEL") || "gemini-3.1-flash-image";
      const response = await fetch("https://aiplatform.googleapis.com/v1/projects/" + project +
        "/locations/global/publishers/google/models/" + model + ":generateContent", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9", imageSize: "1K" } },
          safetySettings: [{ category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" }],
        }),
        signal: AbortSignal.timeout(55000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Vertex image HTTP " + response.status);
      const part = (data?.candidates?.[0]?.content?.parts || []).find((item: any) => item?.inlineData?.data);
      const encoded = String(part?.inlineData?.data || "");
      if (!encoded || encoded.length > 24_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Vertex returned no supported image.");
      const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      if (!bytes.length || bytes.length > 18 * 1024 * 1024) throw new Error("The generated image exceeds ChurchFlow's 18 MB limit.");
      return await saveGeneratedMedia(admin, userId, deviceId, bytes, "image/png");
    } catch {
      console.warn("ChurchFlow Scripture image provider fallback: Google Vertex unavailable");
    }
  }

  const key = Deno.env.get("CHURCHFLOW_ASSISTANTS_OPENAI_API_KEY") || "";
  if (key) {
    try {
      const response = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: Deno.env.get("CHURCHFLOW_SCRIPTURE_IMAGE_MODEL") || "gpt-image-2.6-flare",
          prompt: fullPrompt, n: 1, size: "1536x864", quality: "medium", output_format: "png",
        }),
        signal: AbortSignal.timeout(55000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("OpenAI image HTTP " + response.status);
      const encoded = String(data?.data?.[0]?.b64_json || "");
      if (!encoded || encoded.length > 24_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("OpenAI returned no supported image.");
      const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      if (!bytes.length || bytes.length > 18 * 1024 * 1024) throw new Error("The generated image exceeds ChurchFlow's 18 MB limit.");
      return await saveGeneratedMedia(admin, userId, deviceId, bytes, "image/png");
    } catch {
      console.warn("ChurchFlow Scripture image provider fallback: OpenAI unavailable");
    }
  }
  throw new Error("ChurchFlow could not generate the image. Check the approved Vertex image configuration or the OpenAI image provider's model access and usage limits.");
}

function base64Url(value: string) {
  return btoa(value).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
async function googleAccessToken() {
  const raw = Deno.env.get("CHURCHFLOW_VEO_SERVICE_ACCOUNT_JSON") || "";
  if (!raw) throw new Error("ChurchFlow video generation needs its approved Google Cloud service-account configuration.");
  let account: any;
  try { account = JSON.parse(raw); } catch { throw new Error("The ChurchFlow video-generation service account configuration is invalid."); }
  if (!account.client_email || !account.private_key || !account.token_uri) throw new Error("The ChurchFlow video-generation service account configuration is incomplete.");
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/devstorage.read_write",
    aud: account.token_uri, iat: now, exp: now + 3500,
  }));
  const unsigned = header + "." + payload;
  const pem = String(account.private_key).replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const der = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const assertion = unsigned + "." + btoa(String.fromCharCode(...signature)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const tokenResponse = await fetch(account.token_uri, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(15000),
  });
  const token = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !token.access_token) throw new Error("ChurchFlow could not authenticate with its approved video-generation service.");
  return String(token.access_token);
}

async function startVideo(prompt: string, admin: any, userId: string, deviceId: string) {
  const project = Deno.env.get("CHURCHFLOW_VEO_PROJECT_ID") || "";
  const bucket = Deno.env.get("CHURCHFLOW_VEO_OUTPUT_BUCKET") || "";
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || !/^[a-z0-9._-]{3,222}$/.test(bucket)) {
    throw new Error("ChurchFlow video generation is not fully configured. The approved Google Cloud project and output bucket are required.");
  }
  const token = await googleAccessToken();
  const jobId = crypto.randomUUID();
  const prefix = "gs://" + bucket + "/churchflow-scripture/" + userId + "/" + jobId + "/";
  const endpoint = "https://us-central1-aiplatform.googleapis.com/v1/projects/" + project +
    "/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001:predictLongRunning";
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      instances: [{ prompt: "Create a peaceful, reverent, church-appropriate 16:9 Scripture background video. " +
        "A single calm continuous camera movement, no text, no watermark, no logos, no identifiable people, no violence or frightening content. " + prompt }],
      parameters: { storageUri: prefix, sampleCount: 1, aspectRatio: "16:9", duration: 6, resolution: "720p", personGeneration: "disallow" },
    }),
    signal: AbortSignal.timeout(30000),
  });
  const operation = await response.json().catch(() => ({}));
  if (!response.ok || typeof operation.name !== "string") throw new Error("ChurchFlow video generation could not start (HTTP " + response.status + ").");
  const { error } = await admin.from("pro_scripture_media_jobs").insert({
    id: jobId, user_id: userId, device_id: deviceId, operation_name: operation.name,
    storage_bucket: bucket, storage_prefix: prefix, status: "processing",
  });
  if (error) throw new Error("ChurchFlow could not save the video-generation job.");
  return { jobId, status: "processing", message: "Video generation started. You can continue working while it renders." };
}

async function checkVideo(jobId: string, admin: any, userId: string, deviceId: string) {
  if (!/^[a-f0-9-]{36}$/i.test(jobId)) throw new Error("Invalid Scripture video job.");
  const { data: job, error } = await admin.from("pro_scripture_media_jobs").select("*")
    .eq("id", jobId).eq("user_id", userId).eq("device_id", deviceId).maybeSingle();
  if (error || !job) throw new Error("This Scripture video job was not found for the signed-in device.");
  if (job.status === "completed" && job.object_path) {
    const { data } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(job.object_path, 3600);
    if (!data?.signedUrl) throw new Error("The generated video is no longer available. Generate it again.");
    return { status: "completed", media: { url: data.signedUrl, name: "ChurchFlow AI Scripture video", type: "video" } };
  }
  if (job.status === "failed") throw new Error("The video provider could not complete this generation. Please try again.");
  const token = await googleAccessToken();
  const endpoint = "https://us-central1-aiplatform.googleapis.com/v1/projects/" + Deno.env.get("CHURCHFLOW_VEO_PROJECT_ID") +
    "/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001:fetchPredictOperation";
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ operationName: job.operation_name }), signal: AbortSignal.timeout(20000),
  });
  const operation = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("ChurchFlow could not check video-generation progress.");
  if (operation.done !== true) return { status: "processing", message: "Your Scripture video is still rendering. Check again shortly." };
  const gcsUri = String(operation.response?.videos?.[0]?.gcsUri || "");
  const expectedPrefix = String(job.storage_prefix || "");
  if (!gcsUri.startsWith(expectedPrefix) || !gcsUri.endsWith(".mp4")) {
    await admin.from("pro_scripture_media_jobs").update({ status: "failed" }).eq("id", jobId);
    throw new Error("The video provider returned an unexpected output location.");
  }
  const objectName = gcsUri.slice(("gs://" + job.storage_bucket + "/").length);
  const downloadUrl = "https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(job.storage_bucket) +
    "/o/" + encodeURIComponent(objectName) + "?alt=media";
  const download = await fetch(downloadUrl, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(45000) });
  if (!download.ok) throw new Error("ChurchFlow could not retrieve the completed video.");
  const declaredSize = Number(download.headers.get("content-length") || 0);
  if (declaredSize > 100 * 1024 * 1024) throw new Error("The generated video exceeds the 100 MB limit.");
  const bytes = new Uint8Array(await download.arrayBuffer());
  if (!bytes.length || bytes.length > 100 * 1024 * 1024) throw new Error("The generated video is empty or exceeds the 100 MB limit.");
  const objectPath = userId + "/" + deviceId + "/" + jobId + ".mp4";
  const { error: uploadError } = await admin.storage.from(MEDIA_BUCKET).upload(objectPath, bytes, {
    contentType: "video/mp4", upsert: false, cacheControl: "3600",
  });
  if (uploadError) throw new Error("ChurchFlow could not securely save the completed video.");
  await admin.from("pro_scripture_media_jobs").update({ status: "completed", object_path: objectPath, completed_at: new Date().toISOString() }).eq("id", jobId);
  // Remove the temporary Vertex output after the private Supabase copy is safely stored.
  const temporaryObjectDeleteUrl = "https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(job.storage_bucket) +
    "/o/" + encodeURIComponent(objectName);
  await fetch(temporaryObjectDeleteUrl, { method: "DELETE", headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(12000) }).catch(() => undefined);
  const { data: signed } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(objectPath, 3600);
  if (!signed?.signedUrl) throw new Error("ChurchFlow could not prepare the generated video for download.");
  return { status: "completed", media: { url: signed.signedUrl, name: "ChurchFlow AI Scripture video", type: "video" } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const deviceId = String(body.deviceId || "");
    if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);
    const userId = await verifyProDevice(req, deviceId);
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const projectUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !projectUrl) return reply({ error: "ChurchFlow media-generation controls are not configured." }, 503);
    const admin = createClient(projectUrl, serviceKey, { auth: { persistSession: false } });
    const action = String(body.action || "");
    if (action === "image") {
      await consumeMediaQuota(admin, userId, deviceId, "media_image");
      return reply({ status: "completed", media: await generateImage(safePrompt(body.prompt), admin, userId, deviceId) });
    }
    if (action === "video-start") {
      await consumeMediaQuota(admin, userId, deviceId, "media_video");
      return reply(await startVideo(safePrompt(body.prompt), admin, userId, deviceId), 202);
    }
    if (action === "video-status") {
      return reply(await checkVideo(String(body.jobId || ""), admin, userId, deviceId));
    }
    return reply({ error: "Choose image or video generation." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ChurchFlow media generation failed.";
    return reply({ error: message.slice(0, 300) }, /sign in|licence|activated device/i.test(message) ? 403 : 400);
  }
});
