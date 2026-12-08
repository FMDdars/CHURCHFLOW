import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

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
  const { data: entitlement, error } = await admin.from("pro_entitlements").select("plan_id,status,expires_at").eq("user_id", authData.user.id).maybeSingle();
  if (error) return reply({ error: "Could not verify your Pro licence." }, 500);
  if (!entitlement || entitlement.status !== "active" || (entitlement.expires_at && new Date(entitlement.expires_at).getTime() <= Date.now())) return reply({ error: "An active ChurchFlow Pro licence is required." }, 403);

  const maxDevices = Math.max(1, Math.min(10, Number(Deno.env.get("CHURCHFLOW_PRO_MAX_DEVICES") || 2)));
  const { data: existing, error: existingError } = await admin.from("pro_device_activations").select("id,status").eq("user_id", authData.user.id).eq("device_id", deviceId).maybeSingle();
  if (existingError) return reply({ error: "Could not check device activation." }, 500);
  if (!existing) {
    const { count, error: countError } = await admin.from("pro_device_activations").select("id", { count: "exact", head: true }).eq("user_id", authData.user.id).eq("status", "active");
    if (countError) return reply({ error: "Could not check your active devices." }, 500);
    if ((count || 0) >= maxDevices) return reply({ error: "Your device limit has been reached. Deactivate another device from your account first.", code: "DEVICE_LIMIT" }, 409);
    const { error } = await admin.from("pro_device_activations").insert({ user_id: authData.user.id, device_id: deviceId, device_name: deviceName, status: "active", last_seen_at: new Date().toISOString() });
    if (error) return reply({ error: "Could not activate this device." }, 500);
  } else {
    const { error } = await admin.from("pro_device_activations").update({ device_name: deviceName, status: "active", last_seen_at: new Date().toISOString() }).eq("id", existing.id);
    if (error) return reply({ error: "Could not refresh this activation." }, 500);
  }
  return reply({ active: true, planId: entitlement.plan_id, expiresAt: entitlement.expires_at, deviceId, maxDevices });
});