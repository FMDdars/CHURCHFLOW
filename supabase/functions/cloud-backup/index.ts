import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const MAX_BYTES = 64 * 1024 * 1024;
const BUCKET = "churchflow-cloud-backups";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in to ChurchFlow Pro." }, 401);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return reply({ error: "Your account session could not be verified." }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const action = body.action;
  const deviceId = String(body.deviceId || "");
  if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const [{ data: activation, error: activationError }, { data: personalEntitlement, error: entitlementError }] = await Promise.all([
    admin.from("pro_device_activations").select("status,team_id").eq("user_id", authData.user.id).eq("device_id", deviceId).maybeSingle(),
    admin.from("pro_entitlements").select("status,expires_at").eq("user_id", authData.user.id).maybeSingle(),
  ]);
  if (entitlementError || activationError) return reply({ error: "Could not verify Pro access." }, 500);
  let entitlement = personalEntitlement;
  if (activation?.team_id) {
    const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
      .select("church_teams(owner_user_id)").eq("team_id", activation.team_id)
      .eq("user_id", authData.user.id).eq("status", "active").maybeSingle();
    if (membershipError) return reply({ error: "Could not verify team membership." }, 500);
    const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
    if (!team?.owner_user_id) return reply({ error: "Your ChurchFlow team membership is no longer active." }, 403);
    const { data: teamEntitlement, error: teamError } = await admin.from("pro_entitlements")
      .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
    if (teamError) return reply({ error: "Could not verify the team's Pro subscription." }, 500);
    entitlement = teamEntitlement;
  }
  const entitled = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
  if (!entitled || activation?.status !== "active") return reply({ error: "An active Pro or team subscription and activated device are required." }, 403);

  if (action === "status") {
    const { data, error } = await admin.from("pro_cloud_backups")
      .select("revision,updated_at").eq("user_id", authData.user.id).maybeSingle();
    if (error) return reply({ error: "Could not check the cloud backup revision." }, 500);
    if (!data) return reply({ exists: false, revision: 0 });
    return reply({ exists: true, revision: data.revision, updatedAt: data.updated_at });
  }

  if (action === "restore") {
    const { data, error } = await admin.from("pro_cloud_backups")
      .select("revision,format_version,ciphertext,ciphertext_bytes,object_path,updated_at")
      .eq("user_id", authData.user.id).maybeSingle();
    if (error) return reply({ error: "Could not retrieve the cloud backup." }, 500);
    if (!data) return reply({ exists: false, revision: 0 });
    return reply({ exists: true, revision: data.revision, formatVersion: data.format_version,
      ciphertext: data.ciphertext, objectPath: data.object_path,
      ciphertextBytes: data.ciphertext_bytes, updatedAt: data.updated_at });
  }

  if (action === "prepare-upload") {
    const expectedRevision = Number(body.expectedRevision);
    const ciphertextBytes = Number(body.ciphertextBytes);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        !Number.isSafeInteger(ciphertextBytes) || ciphertextBytes < 46 || ciphertextBytes > MAX_BYTES ||
        Number(body.formatVersion) !== 1) {
      return reply({ error: "The encrypted backup size or format is invalid." }, 400);
    }
    const { data: current, error } = await admin.from("pro_cloud_backups")
      .select("revision").eq("user_id", authData.user.id).maybeSingle();
    if (error) return reply({ error: "Could not check the current backup revision." }, 500);
    const revision = Number(current?.revision || 0);
    if (revision !== expectedRevision) {
      return reply({ error: "A newer backup exists on another device.", conflict: true, revision }, 409);
    }
    return reply({
      upload: true,
      objectPath: authData.user.id + "/" + crypto.randomUUID() + ".cfb",
      expectedRevision,
      maxBytes: MAX_BYTES,
    });
  }

  if (action === "finalize-upload") {
    const objectPath = String(body.objectPath || "");
    const expectedRevision = Number(body.expectedRevision);
    const ciphertextBytes = Number(body.ciphertextBytes);
    if (!new RegExp("^" + authData.user.id + "/[a-f0-9-]{36}\\.cfb$").test(objectPath) ||
        !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        !Number.isSafeInteger(ciphertextBytes) || ciphertextBytes < 46 || ciphertextBytes > MAX_BYTES ||
        Number(body.formatVersion) !== 1) {
      return reply({ error: "The uploaded backup reference is invalid." }, 400);
    }
    const { data: storedObject, error: infoError } = await admin.storage.from(BUCKET).info(objectPath);
    const storedBytes = Number(storedObject?.metadata?.size ?? storedObject?.size ?? 0);
    if (infoError || !storedObject || storedBytes !== ciphertextBytes) {
      await admin.storage.from(BUCKET).remove([objectPath]);
      return reply({ error: "The uploaded encrypted backup could not be verified." }, 400);
    }

    const { data, error } = await admin.rpc("save_pro_cloud_backup_object", {
      p_user_id: authData.user.id,
      p_expected_revision: expectedRevision,
      p_format_version: 1,
      p_object_path: objectPath,
      p_ciphertext_bytes: ciphertextBytes,
      p_device_id: deviceId,
    });
    if (error) {
      await admin.storage.from(BUCKET).remove([objectPath]);
      return reply({ error: "Could not register the encrypted cloud backup." }, 500);
    }
    if (!data?.ok && data?.conflict) {
      await admin.storage.from(BUCKET).remove([objectPath]);
      return reply({ error: "A newer backup exists on another device.", conflict: true, revision: data.revision }, 409);
    }
    if (!data?.ok) {
      await admin.storage.from(BUCKET).remove([objectPath]);
      return reply({ error: "The backup could not be saved." }, 500);
    }
    const previousObjectPath = String(data.previousObjectPath || "");
    if (previousObjectPath && previousObjectPath !== objectPath &&
        new RegExp("^" + authData.user.id + "/[a-f0-9-]{36}\\.cfb$").test(previousObjectPath)) {
      await admin.storage.from(BUCKET).remove([previousObjectPath]);
    }
    return reply({ saved: true, revision: data.revision, updatedAt: data.updatedAt });
  }

  // Compatibility path for older desktop releases that still send small payloads as JSON.
  if (action !== "save") return reply({ error: "Unsupported backup action." }, 400);
  const formatVersion = Number(body.formatVersion);
  const expectedRevision = Number(body.expectedRevision);
  const ciphertext = String(body.ciphertext || "");
  if (formatVersion !== 1 || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      !/^(?:CFB1\.)[A-Za-z0-9+/]+={0,2}$/.test(ciphertext) || ciphertext.length < 64) {
    return reply({ error: "The encrypted backup format is invalid." }, 400);
  }
  const encodedPayload = ciphertext.slice(5);
  const decodedBytes = Math.floor(encodedPayload.length * 3 / 4) -
    (encodedPayload.endsWith("==") ? 2 : encodedPayload.endsWith("=") ? 1 : 0);
  if (decodedBytes > MAX_BYTES) return reply({ error: "Backups are limited to 64 MB." }, 413);

  const { data: previousBackup, error: previousError } = await admin.from("pro_cloud_backups")
    .select("object_path").eq("user_id", authData.user.id).maybeSingle();
  if (previousError) return reply({ error: "Could not check the previous cloud backup." }, 500);

  const { data, error } = await admin.rpc("save_pro_cloud_backup", {
    p_user_id: authData.user.id,
    p_expected_revision: expectedRevision,
    p_format_version: formatVersion,
    p_ciphertext: ciphertext,
    p_ciphertext_bytes: decodedBytes,
    p_device_id: deviceId,
  });
  if (error) return reply({ error: "Could not save the encrypted backup." }, 500);
  if (!data?.ok && data?.conflict) return reply({ error: "A newer backup exists on another device.", conflict: true, revision: data.revision }, 409);
  if (!data?.ok) return reply({ error: "The backup could not be saved." }, 500);
  const previousObjectPath = String(previousBackup?.object_path || "");
  if (previousObjectPath && new RegExp("^" + authData.user.id + "/[a-f0-9-]{36}\\.cfb$").test(previousObjectPath)) {
    await admin.storage.from(BUCKET).remove([previousObjectPath]);
  }
  return reply({ saved: true, revision: data.revision, updatedAt: data.updatedAt });
});
