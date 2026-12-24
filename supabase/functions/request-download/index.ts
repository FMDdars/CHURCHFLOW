import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const siteOrigin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": siteOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return reply({ error: "Sign in to access your download." }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || publishableKeys.default;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || secretKeys.default;
  const bucket = Deno.env.get("CHURCHFLOW_PRO_DOWNLOAD_BUCKET") || "pro-downloads";
  const objectPath = Deno.env.get("CHURCHFLOW_PRO_DOWNLOAD_OBJECT") || "ChurchFlow-Pro-Setup-x64.exe";
  if (!url || !anon || !service || !objectPath) return reply({ error: "The Pro download is not published yet." }, 503);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return reply({ error: "Your session could not be verified." }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  let requestBody: { deviceId?: string } = {};
  const rawBody = await req.text();
  if (rawBody.trim()) {
    try { requestBody = JSON.parse(rawBody); }
    catch { return reply({ error: "Invalid download request." }, 400); }
  }
  const requestedDeviceId = String(requestBody.deviceId || "").trim();
  if (requestedDeviceId) {
    if (!/^[a-f0-9-]{36}$/i.test(requestedDeviceId)) return reply({ error: "Invalid device identifier." }, 400);
    const { data: activation, error: activationError } = await admin.from("pro_device_activations")
      .select("id,status").eq("user_id", userData.user.id).eq("device_id", requestedDeviceId).maybeSingle();
    if (activationError) return reply({ error: "Could not verify this computer's Pro activation." }, 500);
    if (!activation || activation.status !== "active") {
      return reply({ error: "This computer is not actively registered to your ChurchFlow Pro account." }, 403);
    }
  }
  const { data: personalEntitlement, error } = await admin.from("pro_entitlements")
    .select("status,expires_at").eq("user_id", userData.user.id).maybeSingle();
  if (error) return reply({ error: "Could not check your licence." }, 500);
  let entitlement = personalEntitlement;
  const personallyActive = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
  if (!personallyActive) {
    const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
      .select("church_teams(owner_user_id)").eq("user_id", userData.user.id).eq("status", "active").maybeSingle();
    if (membershipError) return reply({ error: "Could not verify your team membership." }, 500);
    const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
    if (team?.owner_user_id) {
      const { data: teamEntitlement, error: teamError } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
      if (teamError) return reply({ error: "Could not verify the team's Pro subscription." }, 500);
      entitlement = teamEntitlement;
    }
  }
  const active = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
  if (!active) return reply({ error: "An active ChurchFlow Pro or team subscription is required to download this edition." }, 403);

  // Publish the large installer as 32 MiB private parts to fit project object limits.
  const manifestPath = `${objectPath}.manifest.json`;
  const { data: manifestFile, error: manifestError } = await admin.storage.from(bucket).download(manifestPath);
  if (manifestError || !manifestFile) return reply({ error: "The Pro installer is not available yet." }, 503);
  let manifest: { fileName?: string; parts?: Array<{ path?: string; sha256?: string; size?: number }>; totalBytes?: number };
  try { manifest = JSON.parse(await manifestFile.text()); }
  catch { return reply({ error: "The Pro download manifest is invalid." }, 503); }
  const prefix = `${objectPath}.parts/`;
  const validFileName = typeof manifest.fileName === "string" && /^ChurchFlow-Pro-Setup-0\.9\.\d+-x64\.exe$/.test(manifest.fileName);
  const validTotal = Number.isSafeInteger(manifest.totalBytes) && Number(manifest.totalBytes) > 0 && Number(manifest.totalBytes) <= 536870912;
  if (!validFileName || !validTotal || !Array.isArray(manifest.parts) || !manifest.parts.length ||
      manifest.parts.length > 16 || manifest.parts.some((part) =>
        !part || typeof part.path !== "string" || !part.path.startsWith(prefix) || part.path.includes("..") ||
        typeof part.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(part.sha256) ||
        !Number.isSafeInteger(part.size) || Number(part.size) <= 0 || Number(part.size) > 33554432)) {
    return reply({ error: "The Pro download manifest is invalid." }, 503);
  }
  const manifestBytes = manifest.parts.reduce((total, part) => total + Number(part.size), 0);
  if (manifestBytes !== manifest.totalBytes) return reply({ error: "The Pro download manifest size is inconsistent." }, 503);
  const signedParts = await Promise.all(manifest.parts.map(async (part) => {
    const { data, error: partError } = await admin.storage.from(bucket).createSignedUrl(part.path!, 600);
    return partError || !data?.signedUrl ? null : { url: data.signedUrl, sha256: part.sha256, size: part.size };
  }));
  if (signedParts.some((part) => !part)) return reply({ error: "A Pro installer part is missing. Please try again later." }, 503);
  return reply({ fileName: manifest.fileName, totalBytes: manifest.totalBytes, parts: signedParts, expiresIn: 600 });
});
