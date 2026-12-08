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
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in to manage your devices." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return reply({ error: "Your session could not be verified." }, 401);
  let body: { deviceId?: string };
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const deviceId = String(body.deviceId || "");
  if (!/^[a-f0-9-]{36}$/i.test(deviceId)) return reply({ error: "Invalid device identifier." }, 400);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { error } = await admin.from("pro_device_activations").update({ status: "inactive", deactivated_at: new Date().toISOString() }).eq("user_id", authData.user.id).eq("device_id", deviceId);
  if (error) return reply({ error: "Could not deactivate this device." }, 500);
  return reply({ deactivated: true });
});