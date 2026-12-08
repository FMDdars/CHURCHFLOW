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
  if (!authHeader) return reply({ error: "Sign in before purchasing ChurchFlow Pro." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || publishableKeys.default;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || secretKeys.default;
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const catalogRaw = Deno.env.get("CHURCHFLOW_PRO_PRICE_CATALOG");
  const siteUrl = Deno.env.get("CHURCHFLOW_SITE_URL");

  if (!anonKey || !serviceKey || !paystackSecret || !catalogRaw || !siteUrl) {
    return reply({ error: "ChurchFlow Pro checkout is not configured yet." }, 503);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user?.email) return reply({ error: "Your session could not be verified. Please sign in again." }, 401);

  let body: { planId?: string; currency?: string };
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const planId = body.planId;
  const currency = body.currency;
  if (!["monthly", "annual", "lifetime"].includes(String(planId)) || !["NGN", "USD"].includes(String(currency))) {
    return reply({ error: "Choose a valid ChurchFlow Pro plan and currency." }, 400);
  }

  let catalog: Record<string, Record<string, { amountMinor?: number; planCode?: string }>>;
  try { catalog = JSON.parse(catalogRaw); } catch { return reply({ error: "The Pro price catalogue is invalid." }, 503); }
  const price = catalog?.[currency!]?.[planId!];
  const amount = Number(price?.amountMinor);
  if (!Number.isSafeInteger(amount) || amount <= 0) return reply({ error: "This plan is not available in the selected currency yet." }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const reference = "CFPRO_" + crypto.randomUUID().replaceAll("-", "");
  const { data: order, error: orderError } = await admin.from("pro_orders").insert({
    user_id: userData.user.id,
    plan_id: planId,
    currency,
    amount_minor: amount,
    reference,
    status: "pending",
  }).select("id").single();
  if (orderError || !order) return reply({ error: "Could not create your order. Please try again." }, 500);

  const metadata = {
    order_id: order.id,
    user_id: userData.user.id,
    product: "ChurchFlow Pro",
    plan_id: planId,
  };
  const payload: Record<string, unknown> = {
    email: userData.user.email,
    amount,
    currency,
    reference,
    callback_url: siteUrl.replace(/\/$/, "") + "/account.html",
    metadata,
  };
  if (price?.planCode && planId !== "lifetime") payload.plan = price.planCode;

  let paymentResponse: Response;
  try {
    paymentResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + paystackSecret, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    await admin.from("pro_orders").update({ status: "failed" }).eq("id", order.id);
    return reply({ error: "The payment service could not be reached. Please try again." }, 502);
  }

  const payment = await paymentResponse.json();
  if (!paymentResponse.ok || !payment.status || !payment.data?.authorization_url) {
    await admin.from("pro_orders").update({ status: "failed" }).eq("id", order.id);
    return reply({ error: payment.message || "Could not start checkout." }, 502);
  }

  await admin.from("pro_orders").update({ authorization_url: payment.data.authorization_url }).eq("id", order.id);
  return reply({ authorizationUrl: payment.data.authorization_url, reference });
});
