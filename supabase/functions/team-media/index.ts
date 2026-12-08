import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const BUCKET = "churchflow-team-media";
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const TEAM_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;
const allowed = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm",
]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in to ChurchFlow Pro." }, 401);

  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return reply({ error: "Your account session could not be verified." }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const action = String(body.action || "");
  const deviceId = String(body.deviceId || "");
  if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: activation, error: activationError } = await admin.from("pro_device_activations")
    .select("status,team_id").eq("user_id", user.id).eq("device_id", deviceId).maybeSingle();
  if (activationError) return reply({ error: "Could not verify this computer's activation." }, 500);
  if (activation?.status !== "active" || !activation.team_id) return reply({ error: "An activated ChurchFlow Pro team computer is required." }, 403);

  const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
    .select("team_id,role,church_teams(owner_user_id)").eq("team_id", activation.team_id)
    .eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (membershipError) return reply({ error: "Could not verify your team membership." }, 500);
  const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
  if (!membership || !team?.owner_user_id) return reply({ error: "Your ChurchFlow team membership is no longer active." }, 403);
  const { data: entitlement, error: entitlementError } = await admin.from("pro_entitlements")
    .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
  if (entitlementError) return reply({ error: "Could not verify the team's Pro subscription." }, 500);
  if (entitlement?.status !== "active" || (entitlement.expires_at && new Date(entitlement.expires_at).getTime() <= Date.now())) {
    return reply({ error: "The team's ChurchFlow Pro subscription is not active." }, 403);
  }

  if (action === "list") {
    const { data, error } = await admin.from("church_team_media").select("id,file_name,mime_type,size_bytes,uploaded_by,created_at")
      .eq("team_id", activation.team_id).eq("status", "ready").order("created_at", { ascending: false }).limit(200);
    if (error) return reply({ error: "Could not load the team media library." }, 500);
    return reply({ items: (data || []).map((item) => ({ ...item, canDelete: membership.role === "owner" || membership.role === "admin" || item.uploaded_by === user.id })) });
  }

  if (action === "prepare-upload") {
    const fileName = String(body.fileName || "").replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 180);
    const mimeType = String(body.mimeType || "").toLowerCase();
    const sizeBytes = Number(body.sizeBytes);
    if (!fileName || !allowed.has(mimeType) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
      return reply({ error: "Choose a supported PowerPoint, PDF, image or video file no larger than 300 MB." }, 400);
    }
    const { data: existing, error: quotaError } = await admin.from("church_team_media")
      .select("size_bytes").eq("team_id", activation.team_id).eq("status", "ready");
    if (quotaError) return reply({ error: "Could not check team storage usage." }, 500);
    const used = (existing || []).reduce((sum, item) => sum + Number(item.size_bytes || 0), 0);
    if (used + sizeBytes > TEAM_QUOTA_BYTES) return reply({ error: "The team media storage limit of 5 GB has been reached. Remove unused shared files first." }, 413);

    const id = crypto.randomUUID();
    const objectPath = activation.team_id + "/" + id;
    const { error: insertError } = await admin.from("church_team_media").insert({
      id, team_id: activation.team_id, uploaded_by: user.id, object_path: objectPath,
      file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes, status: "uploading",
    });
    if (insertError) return reply({ error: "Could not prepare the shared upload." }, 500);
    const { data: signed, error: signedError } = await admin.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: false });
    if (signedError || !signed?.signedUrl || !signed?.token) {
      await admin.from("church_team_media").delete().eq("id", id);
      return reply({ error: "Could not create a secure upload link." }, 500);
    }
    return reply({ id, objectPath, signedUrl: signed.signedUrl, token: signed.token, fileName, sizeBytes });
  }

  if (action === "complete-upload") {
    const id = String(body.id || "");
    if (!/^[a-f0-9-]{36}$/i.test(id)) return reply({ error: "Invalid shared file reference." }, 400);
    const { data: item, error } = await admin.from("church_team_media").select("id,object_path,size_bytes,status")
      .eq("id", id).eq("team_id", activation.team_id).eq("uploaded_by", user.id).maybeSingle();
    if (error || !item) return reply({ error: "The shared upload could not be found." }, 404);
    const { data: files, error: listError } = await admin.storage.from(BUCKET).list(activation.team_id, { search: id, limit: 10 });
    const stored = (files || []).find((file) => file.name === id);
    if (listError || !stored || Number(stored.metadata?.size || 0) !== Number(item.size_bytes)) {
      return reply({ error: "The uploaded file could not be verified. Please try again." }, 409);
    }
    const { error: updateError } = await admin.from("church_team_media").update({ status: "ready" })
      .eq("id", id).eq("team_id", activation.team_id);
    if (updateError) return reply({ error: "The uploaded file could not be published to the team library." }, 500);
    return reply({ uploaded: true, id });
  }

  if (action === "download") {
    const id = String(body.id || "");
    const { data: item, error } = await admin.from("church_team_media")
      .select("id,object_path,file_name,mime_type,size_bytes").eq("id", id)
      .eq("team_id", activation.team_id).eq("status", "ready").maybeSingle();
    if (error || !item) return reply({ error: "That shared file is no longer available." }, 404);
    const { data: signed, error: signedError } = await admin.storage.from(BUCKET).createSignedUrl(item.object_path, 300, { download: item.file_name });
    if (signedError || !signed?.signedUrl) return reply({ error: "Could not create a secure download link." }, 500);
    return reply({ downloadUrl: signed.signedUrl, fileName: item.file_name, mimeType: item.mime_type, sizeBytes: item.size_bytes });
  }

  if (action === "delete") {
    const id = String(body.id || "");
    const { data: item, error } = await admin.from("church_team_media").select("id,object_path,uploaded_by")
      .eq("id", id).eq("team_id", activation.team_id).maybeSingle();
    if (error || !item) return reply({ error: "That shared file was not found." }, 404);
    const isAdmin = membership.role === "owner" || membership.role === "admin";
    if (!isAdmin && item.uploaded_by !== user.id) return reply({ error: "You can only remove files you uploaded." }, 403);
    const { error: storageError } = await admin.storage.from(BUCKET).remove([item.object_path]);
    if (storageError) return reply({ error: "Could not remove the shared file from storage." }, 500);
    const { error: deleteError } = await admin.from("church_team_media").delete().eq("id", id).eq("team_id", activation.team_id);
    if (deleteError) return reply({ error: "The file was removed from storage but its library record could not be cleared." }, 500);
    return reply({ deleted: true });
  }

  return reply({ error: "Unsupported team media action." }, 400);
});
