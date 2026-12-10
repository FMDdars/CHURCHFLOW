import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store, max-age=0" },
});
const validRoles = ["PRO_CONTROLLER", "CONTROLLER", "OPERATOR"] as const;
type AdminRole = typeof validRoles[number];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in with an authorised ChurchFlow administrator account." }, 401);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData?.user || !authData.user.email_confirmed_at) {
    return reply({ error: "Your verified sign-in session could not be confirmed." }, 401);
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: access, error: accessError } = await admin.from("churchflow_admin_roles")
    .select("role").eq("user_id", authData.user.id).maybeSingle();
  if (accessError) return reply({ error: "Administrator access could not be verified." }, 503);
  if (!access || !validRoles.includes(access.role as AdminRole)) {
    return reply({ error: "This account is not authorised to access ChurchFlow administration." }, 403);
  }
  const role = access.role as AdminRole;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const action = String(body.action || "dashboard");

  if (action === "set-role") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can manage administrator roles." }, 403);
    const targetUserId = String(body.userId || "");
    const nextRole = String(body.role || "") as AdminRole;
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId) || !validRoles.includes(nextRole)) {
      return reply({ error: "Choose a valid account and administrator role." }, 400);
    }
    if (targetUserId === authData.user.id && nextRole !== "PRO_CONTROLLER") {
      return reply({ error: "You cannot remove your own highest-level access here." }, 409);
    }
    if (nextRole === "PRO_CONTROLLER") {
      return reply({ error: "A PRO CONTROLLER can only be appointed by the project owner through the secure Supabase SQL process." }, 403);
    }
    const { data: target } = await admin.auth.admin.getUserById(targetUserId);
    if (!target?.user || !target.user.email_confirmed_at) return reply({ error: "The selected account must exist and have a verified email." }, 404);
    const { error } = await admin.from("churchflow_admin_roles").upsert({
      user_id: targetUserId, role: nextRole, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) return reply({ error: "The administrator role could not be saved." }, 500);
    return reply({ updated: true });
  }

  if (action !== "dashboard") return reply({ error: "Unsupported administration action." }, 400);

  const [{ data: entitlements, error: entitlementError }, { count: deviceCount, error: deviceError }, { data: adminRoles, error: rolesError }] = await Promise.all([
    admin.from("pro_entitlements").select("user_id,plan_id,status,starts_at,expires_at,updated_at"),
    admin.from("pro_device_activations").select("id", { count: "exact", head: true }).eq("status", "active"),
    role === "PRO_CONTROLLER"
      ? admin.from("churchflow_admin_roles").select("user_id,role,created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (entitlementError || deviceError || rolesError) return reply({ error: "Account overview data could not be loaded." }, 503);

  const entitlementsByUser = new Map((entitlements || []).map((item) => [item.user_id, item]));
  const users: Array<{ id: string; email?: string; created_at: string; last_sign_in_at?: string | null; email_confirmed_at?: string | null; user_metadata?: { full_name?: unknown; name?: unknown } }> = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return reply({ error: "The account directory could not be loaded." }, 503);
    users.push(...((data?.users || []) as unknown as typeof users));
    if (!data?.users || data.users.length < 1000) break;
  }

  const now = Date.now();
  const accounts = users.map((user) => {
    const entitlement = entitlementsByUser.get(user.id);
    const activePro = entitlement?.status === "active" &&
      (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > now);
    const expired = entitlement?.status === "active" && !activePro;
    const profile = {
      id: user.id,
      name: String(user.user_metadata?.full_name || user.user_metadata?.name || ""),
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at || null,
      emailVerified: Boolean(user.email_confirmed_at),
      accountType: activePro ? "PRO" : "STANDARD",
      licenceStatus: activePro ? "ACTIVE" : expired ? "EXPIRED" : entitlement?.status?.toUpperCase() || "NONE",
      plan: activePro ? entitlement.plan_id : null,
      expiresAt: entitlement?.expires_at || null,
    };
    if (role === "OPERATOR") {
      const email = String(user.email || "");
      const parts = email.split("@");
      return { ...profile, email: parts.length === 2 ? parts[0].slice(0, 1) + "•••@" + parts[1] : "Hidden" };
    }
    return { ...profile, email: user.email || "" };
  }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const activeProCount = accounts.filter((item) => item.licenceStatus === "ACTIVE").length;
  const verifiedCount = accounts.filter((item) => item.emailVerified).length;
  const newAccounts = accounts.filter((item) => now - new Date(String(item.createdAt)).getTime() <= 30 * 86400000).length;
  const summary = {
    totalAccounts: accounts.length,
    activeProAccounts: activeProCount,
    standardAccounts: accounts.length - activeProCount,
    newAccounts30Days: newAccounts,
    verifiedAccounts: verifiedCount,
    activeDevices: deviceCount || 0,
  };

  const result: Record<string, unknown> = { role, permissions: {
    viewAccounts: true,
    viewContactDetails: role !== "OPERATOR",
    viewDeviceDetails: role !== "OPERATOR",
    manageAdminRoles: role === "PRO_CONTROLLER",
  }, summary, accounts };
  if (role !== "OPERATOR") {
    const { data: devices, error: detailsError } = await admin.from("pro_device_activations")
      .select("user_id,device_name,status,activated_at,last_seen_at")
      .eq("status", "active").order("last_seen_at", { ascending: false }).limit(500);
    if (detailsError) return reply({ error: "Device activity could not be loaded." }, 503);
    result.devices = devices || [];
  }
  if (role === "PRO_CONTROLLER") {
    const roleUsers = await Promise.all((adminRoles || []).map(async (entry) => {
      const { data } = await admin.auth.admin.getUserById(entry.user_id);
      return { userId: entry.user_id, email: data?.user?.email || "", role: entry.role, createdAt: entry.created_at };
    }));
    result.adminRoles = roleUsers;
  }
  return reply(result);
});
