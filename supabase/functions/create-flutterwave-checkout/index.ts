import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function normalizeFlutterwaveSecret(value: string | undefined): string {
  let key = (value || "").trim();
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "").trim();
  if (key.length >= 2 && ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'")))) {
    key = key.slice(1, -1).trim();
  }
  return key;
}

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-requested-with", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply({ error: "Sign in before purchasing ChurchFlow Pro." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  const secret = normalizeFlutterwaveSecret(Deno.env.get("FLUTTERWAVE_SECRET_KEY"));
  const catalogRaw = Deno.env.get("CHURCHFLOW_PRO_PRICE_CATALOG");
  const siteUrl = Deno.env.get("CHURCHFLOW_SITE_URL");
  if (!url || !anon || !service || !secret || !catalogRaw || !siteUrl) return reply({ error: "Flutterwave checkout is not configured yet." }, 503);

  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user?.email) return reply({ error: "Your session could not be verified. Please sign in again." }, 401);

  let body: { planId?: string; currency?: string };
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const planId = String(body.planId || "");
  const currency = String(body.currency || "");
  if (!["monthly", "annual", "lifetime"].includes(planId) || currency !== "NGN") return reply({ error: "ChurchFlow Pro checkout is available in Nigerian Naira (NGN) only." }, 400);

  let catalog: Record<string, Record<string, { amountMinor?: number; flutterwaveEnabled?: boolean }>>;
  try { catalog = JSON.parse(catalogRaw); } catch { return reply({ error: "The Pro price catalogue is invalid." }, 503); }
  const price = catalog?.[currency]?.[planId];
  const amountMinor = Number(price?.amountMinor);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || price?.flutterwaveEnabled !== true) return reply({ error: "This plan is not enabled for Flutterwave in the selected currency." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const txRef = "CFPRO_FW_" + crypto.randomUUID().replaceAll("-", "");
  const { data: order, error: orderError } = await admin.from("pro_orders").insert({
    user_id: authData.user.id, plan_id: planId, currency, amount_minor: amountMinor,
    reference: txRef, provider: "flutterwave", status: "pending",
  }).select("id").single();
  if (orderError || !order) return reply({ error: "Could not create your order. Please try again." }, 500);

  const payload = {
    tx_ref: txRef,
    amount: amountMinor / 100,
    currency,
    redirect_url: siteUrl.replace(/\/$/, "") + "/account.html",
    customer: { email: authData.user.email, name: String(authData.user.user_metadata?.full_name || "") },
    meta: { order_id: order.id, user_id: authData.user.id, plan_id: planId, product: "ChurchFlow Pro" },
    customizations: { title: "ChurchFlow Pro", description: planId + " ChurchFlow Pro licence", logo: siteUrl.replace(/\/$/, "") + "/assets/CHURCHFLOW%20MONOGRAM.svg" },
  };

  let response: Response;
  try {
    response = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
  } catch {
    await admin.from("pro_orders").update({ status: "failed" }).eq("id", order.id);
    return reply({ error: "Flutterwave could not be reached. Please try again." }, 502);
  }
  let result: any;
  try {
    result = await response.json();
  } catch {
    await admin.from("pro_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id).eq("status", "pending");
    return reply({ error: "Flutterwave returned an invalid response. Please try again." }, 502);
  }
  if (!response.ok || result?.status !== "success" || typeof result?.data?.link !== "string" ||
      !/^https:\/\//i.test(result.data.link)) {
    await admin.from("pro_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id).eq("status", "pending");
    // Keep provider diagnostics out of secrets/logs; Flutterwave's message is safe to
    // surface after length/control-character filtering and makes configuration errors actionable.
    const providerMessage = String(result?.message || result?.data?.message || "")
      .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    console.error("Flutterwave checkout rejected", {
      httpStatus: response.status,
      providerStatus: String(result?.status || "unknown").slice(0, 24),
      providerMessage: providerMessage || "No provider message returned",
      planId,
      currency,
    });
    return reply({
      error: /invalid authorization key/i.test(providerMessage)
        ? "Flutterwave rejected ChurchFlow’s configured secret key. In Supabase Edge Function secrets, replace FLUTTERWAVE_SECRET_KEY with the Secret Key from the same Flutterwave Test/Live mode (not the Public Key, Encryption Key or webhook hash). Do not add “Bearer ”; ChurchFlow adds it automatically. Then redeploy the checkout and webhook functions."
        : providerMessage
        ? "Flutterwave rejected the checkout: " + providerMessage
        : "Flutterwave could not start checkout (HTTP " + response.status + "). Check the server-side Flutterwave configuration and price catalogue.",
    }, 502);
  }
  const { error: checkoutUrlError } = await admin.from("pro_orders")
    .update({ authorization_url: result.data.link, updated_at: new Date().toISOString() })
    .eq("id", order.id).eq("status", "pending");
  if (checkoutUrlError) {
    // The order remains pending and can still be reconciled by its verified webhook.
    return reply({ error: "Checkout was created but ChurchFlow could not save its checkout details. Please contact support before retrying." }, 503);
  }
  return reply({ authorizationUrl: result.data.link, reference: txRef, provider: "flutterwave" });
});