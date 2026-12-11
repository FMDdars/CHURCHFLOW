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
  if (!authorization || !url || !anon || !service) return reply({ active: false, error: "Sign in to validate this licence." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return reply({ active: false, error: "Your session could not be verified." }, 401);
  let body: { deviceId?: string; action?: string; client?: string };
  try { body = await req.json(); } catch { return reply({ active: false, error: "Invalid request." }, 400); }
  if (body.action === "heartbeat") {
    const clientType = body.client === "desktop" ? "desktop" : "web";
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const now = new Date().toISOString();
    const { error: presenceError } = await admin.from("churchflow_account_presence").upsert({
      user_id: authData.user.id, last_seen_at: now, client_type: clientType,
    }, { onConflict: "user_id" });
    if (presenceError) return reply({ error: "Could not update account presence." }, 503);
    return reply({ presence: true, lastSeenAt: now });
  }
  const deviceId = String(body.deviceId || "");
  if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ active: false, error: "Invalid device identifier." }, 400);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: activation, error } = await admin.from("pro_device_activations")
    .select("id,status,team_id").eq("user_id", authData.user.id).eq("device_id", deviceId).maybeSingle();
  if (error) return reply({ active: false, error: "Could not verify device activation." }, 500);
  if (!activation || activation.status !== "active") return reply({ active: false, planId: null, expiresAt: null });

  let entitlement: { plan_id: string; status: string; expires_at: string | null } | null = null;
  let teamId: string | null = null;
  let membership: { team_id: string; church_teams: { owner_user_id: string } | { owner_user_id: string }[] | null } | null = null;
  if (activation.team_id) {
    const { data, error: membershipError } = await admin.from("church_team_memberships")
      .select("team_id,church_teams(owner_user_id)").eq("team_id", activation.team_id)
      .eq("user_id", authData.user.id).eq("status", "active").maybeSingle();
    if (membershipError) return reply({ active: false, error: "Could not verify team membership." }, 500);
    membership = data;
    if (!membership) return reply({ active: false, planId: null, expiresAt: null });
  } else {
    const { data, error: membershipError } = await admin.from("church_team_memberships")
      .select("team_id,church_teams(owner_user_id)").eq("user_id", authData.user.id)
      .eq("status", "active").maybeSingle();
    if (membershipError) return reply({ active: false, error: "Could not verify team membership." }, 500);
    membership = data;
  }

  if (membership) {
    const team = Array.isArray(membership.church_teams) ? membership.church_teams[0] : membership.church_teams;
    if (team?.owner_user_id) {
      const { data, error: entitlementError } = await admin.from("pro_entitlements")
        .select("plan_id,status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
      if (entitlementError) return reply({ active: false, error: "Could not verify the team's Pro subscription." }, 500);
      if (isActive(data)) {
        entitlement = data;
        teamId = membership.team_id;
        if (activation.team_id !== teamId) {
          const { error: attachError } = await admin.from("pro_device_activations").update({ team_id: teamId }).eq("id", activation.id);
          if (attachError) return reply({ active: false, error: "Could not attach this computer to the team subscription." }, 500);
        }
      }
    }
  }
  if (!entitlement && !activation.team_id) {
    const { data, error: entitlementError } = await admin.from("pro_entitlements")
      .select("plan_id,status,expires_at").eq("user_id", authData.user.id).maybeSingle();
    if (entitlementError) return reply({ active: false, error: "Could not verify your Pro licence." }, 500);
    if (isActive(data)) entitlement = data;
  }
  if (!entitlement) {
    await admin.from("pro_device_activations").update({ status: "inactive", deactivated_at: new Date().toISOString() }).eq("id", activation.id);
    return reply({ active: false, planId: null, expiresAt: null });
  }
  await admin.from("pro_device_activations").update({ last_seen_at: new Date().toISOString() }).eq("id", activation.id);
  return reply({ active: true, accountId: authData.user.id, planId: entitlement.plan_id, expiresAt: entitlement.expires_at, teamId });
});
