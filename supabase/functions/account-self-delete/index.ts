import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const siteUrl = (Deno.env.get("CHURCHFLOW_SITE_URL") || "https://fmddars.github.io/CHURCHFLOW").replace(/\\/+$/, "");
const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || new URL(siteUrl).origin;
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store, max-age=0" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in again before deleting your account." }, 401);
  try {
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData?.user || !authData.user.email_confirmed_at) return reply({ error: "Your verified sign-in session could not be confirmed. Sign in again." }, 401);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const userId = authData.user.id;
    const { data: ownedTeams, error: teamError } = await admin.from("church_teams").select("id").eq("owner_user_id", userId).limit(1);
    if (teamError) return reply({ error: "Team ownership could not be checked. No account was deleted." }, 503);
    if (ownedTeams?.length) return reply({ error: "Your account owns a Church Team. Transfer team ownership to another member before deleting your account." }, 409);
    const { data: ownRole, error: roleError } = await admin.from("churchflow_admin_roles").select("role").eq("user_id", userId).maybeSingle();
    if (roleError) return reply({ error: "Administrator protection could not be checked. No account was deleted." }, 503);
    if (ownRole?.role === "PRO_CONTROLLER") {
      const { count, error: countError } = await admin.from("churchflow_admin_roles").select("user_id", { count: "exact", head: true }).eq("role", "PRO_CONTROLLER");
      if (countError || (count || 0) <= 1) return reply({ error: "You are the last PRO CONTROLLER account. Transfer that responsibility before deleting this account." }, 409);
    }
    const email = String(authData.user.email || "");
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) return reply({ error: "Your account could not be deleted. " + deleteError.message }, 500);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: null, actor_email: email || null, affected_user_id: null, affected_email: email || null,
      action: "self-delete-account", reason: "Account holder requested permanent account deletion",
      previous_status: "existing", new_status: "deleted",
    });
    if (auditError) console.error("Self-service account deletion audit could not be saved:", auditError.message);
    return reply({ deleted: true, auditRecorded: !auditError });
  } catch (error) {
    console.error("ChurchFlow self-service account deletion failed:", error instanceof Error ? error.message : "unknown error");
    return reply({ error: "Account deletion could not be completed. Please contact ChurchFlow Support." }, 500);
  }
});
