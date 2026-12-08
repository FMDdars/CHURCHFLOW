import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const isActive = (item: { status?: string; expires_at?: string | null } | null) => Boolean(item?.status === "active" && (!item.expires_at || new Date(item.expires_at).getTime() > Date.now()));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in to activate this device." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return reply({ error: "Your session could not be verified." }, 401);
  let body: { deviceId?: string; deviceName?: string };
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const deviceId = String(body.deviceId || "");
  const deviceName = String(body.deviceName || "ChurchFlow device").slice(0, 80);
  if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);
  const admin = createClient(url, service, { auth: { persistSession: false } });

  const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
    .select("team_id,church_teams(owner_user_id)").eq("user_id", authData.user.id).eq("status", "active").maybeSingle();
  if (membershipError) return reply({ error: "Could not verify team membership." }, 500);
  const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
  let teamId: string | null = null;
  let entitlement: { plan_id: string; status: string; expires_at: string | null } | null = null;
  if (membership?.team_id && team?.owner_user_id) {
    const { data, error } = await admin.from("pro_entitlements").select("plan_id,status,expires_at")
      .eq("user_id", team.owner_user_id).maybeSingle();
    if (error) return reply({ error: "Could not verify the team's Pro subscription." }, 500);
    if (isActive(data)) { entitlement = data; teamId = membership.team_id; }
  }
  if (!entitlement) {
    const { data, error } = await admin.from("pro_entitlements").select("plan_id,status,expires_at")
      .eq("user_id", authData.user.id).maybeSingle();
    if (error) return reply({ error: "Could not verify your Pro licence." }, 500);
    if (isActive(data)) entitlement = data;
  }
  if (!entitlement) return reply({ error: "An active ChurchFlow Pro licence or team subscription is required." }, 403);

  const maxDevices = teamId
    ? Math.max(1, Math.min(50, Number(Deno.env.get("CHURCHFLOW_TEAM_MAX_DEVICES") || 10)))
    : Math.max(1, Math.min(10, Number(Deno.env.get("CHURCHFLOW_PRO_MAX_DEVICES") || 2)));
  const { data: existing, error: existingError } = await admin.from("pro_device_activations")
    .select("id,status,team_id").eq("user_id", authData.user.id).eq("device_id", deviceId).maybeSingle();
  if (existingError) return reply({ error: "Could not check device activation." }, 500);
  if (!existing || existing.status !== "active" || (existing.team_id || null) !== teamId) {
    let countQuery = admin.from("pro_device_activations").select("id", { count: "exact", head: true }).eq("status", "active");
    countQuery = teamId ? countQuery.eq("team_id", teamId) : countQuery.eq("user_id", authData.user.id).is("team_id", null);
    const { count, error: countError } = await countQuery;
    if (countError) return reply({ error: "Could not check your active devices." }, 500);
    if ((count || 0) >= maxDevices) return reply({ error: "The device limit for this licence has been reached. Deactivate another computer first.", code: "DEVICE_LIMIT" }, 409);
  }
  const values = { device_name: deviceName, status: "active", last_seen_at: new Date().toISOString(), team_id: teamId };
  if (!existing) {
    const { error } = await admin.from("pro_device_activations").insert({ user_id: authData.user.id, device_id: deviceId, ...values });
    if (error) return reply({ error: "Could not activate this device." }, 500);
  } else {
    const { error } = await admin.from("pro_device_activations").update(values).eq("id", existing.id);
    if (error) return reply({ error: "Could not refresh this activation." }, 500);
  }
  return reply({ active: true, planId: entitlement.plan_id, expiresAt: entitlement.expires_at, deviceId, teamId, maxDevices });
});
