import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret: string, message: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const exactBytes = new Uint8Array(message.byteLength);
  exactBytes.set(message);
  return hex(await crypto.subtle.sign("HMAC", key, exactBytes.buffer as ArrayBuffer));
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function validSignature(rawBody: string, req: Request) {
  const webhookSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  const currentHeader = req.headers.get("Paystack-Signature");
  if (webhookSecret && currentHeader) {
    let timestamp: string | null = null;
    const signatures: string[] = [];
    for (const part of currentHeader.split(",")) {
      const splitAt = part.indexOf("=");
      if (splitAt < 0) continue;
      const key = part.slice(0, splitAt).trim();
      const value = part.slice(splitAt + 1).trim();
      if (key === "t") {
        if (timestamp !== null || !/^\d+$/.test(value)) return false;
        timestamp = value;
      } else if (key === "v1") {
        const colon = value.indexOf(":");
        if (colon >= 0) signatures.push(value.slice(colon + 1));
      }
    }
    if (!timestamp || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
    const message = new TextEncoder().encode(timestamp + "." + rawBody);
    const expected = await hmac(webhookSecret, message);
    return signatures.some((signature) => /^[0-9a-f]{128}$/.test(signature) && constantTimeEqual(expected, signature));
  }

  const legacySecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const legacyHeader = req.headers.get("x-paystack-signature");
  if (legacySecret && legacyHeader && /^[0-9a-f]{128}$/.test(legacyHeader)) {
    const expected = await hmac(legacySecret, new TextEncoder().encode(rawBody));
    return constantTimeEqual(expected, legacyHeader);
  }
  return false;
}

function addDays(from: Date, days: number) {
  const next = new Date(from);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = await req.text();
  if (!(await validSignature(rawBody, req))) return new Response("Invalid signature", { status: 401 });

  let event: any;
  try { event = JSON.parse(rawBody); } catch { return new Response("Invalid JSON", { status: 400 }); }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!url || !serviceKey || !paystackSecret) return new Response("Webhook is not configured", { status: 503 });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const data = event?.data || {};
  const reference = String(data.reference || "");
  const eventKey = String(event.event || "unknown") + ":" +
    String(reference || data.invoice_code || data.subscription?.subscription_code || data.id || "no-reference");

  const { data: existing } = await admin.from("pro_payment_events").select("status").eq("event_key", eventKey).maybeSingle();
  if (existing?.status === "processed") return new Response("Already processed", { status: 200 });
  if (!existing) {
    const { error: insertError } = await admin.from("pro_payment_events").insert({
      event_key: eventKey, event_type: String(event.event || "unknown"), reference, status: "processing",
    });
    if (insertError && insertError.code !== "23505") return new Response("Could not record event", { status: 500 });
  } else {
    await admin.from("pro_payment_events").update({ status: "processing", error_message: null }).eq("event_key", eventKey);
  }

  try {
    if (event.event === "charge.success") {
      if (!reference) throw new Error("Payment reference is missing.");
      const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
        headers: { Authorization: "Bearer " + paystackSecret },
      });
      const verification = await verifyResponse.json();
      const transaction = verification?.data;
      if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") {
        throw new Error("Paystack transaction verification failed.");
      }
      const orderId = transaction?.metadata?.order_id;
      if (!orderId) throw new Error("ChurchFlow order metadata is missing.");
      const { data: order, error: orderError } = await admin.from("pro_orders")
        .select("*").eq("id", orderId).eq("reference", reference).single();
      if (orderError || !order) throw new Error("The matching ChurchFlow order was not found.");
      if (Number(transaction.amount) !== Number(order.amount_minor) || transaction.currency !== order.currency) {
        throw new Error("The verified amount or currency does not match the order.");
      }
      if (order.status !== "paid") {
        const now = new Date();
        const { data: previous } = await admin.from("pro_entitlements")
          .select("plan_id,status,expires_at,source_order_id").eq("user_id", order.user_id).maybeSingle();
        let expiresAt: string | null = null;
        if (order.plan_id !== "lifetime" && !(previous?.plan_id === "lifetime" && previous.status === "active")) {
          const currentExpiry = previous?.expires_at ? new Date(previous.expires_at) : now;
          const base = currentExpiry > now ? currentExpiry : now;
          expiresAt = addDays(base, order.plan_id === "monthly" ? 30 : 365);
        }
        const subscriptionCode = data.subscription?.subscription_code || null;
        const { error: entitlementError } = await admin.from("pro_entitlements").upsert({
          user_id: order.user_id,
          plan_id: previous?.plan_id === "lifetime" && previous.status === "active" ? "lifetime" : order.plan_id,
          status: "active",
          starts_at: previous?.status === "active" ? undefined : now.toISOString(),
          expires_at: expiresAt,
          provider_subscription_code: subscriptionCode,
          source_order_id: previous?.plan_id === "lifetime" && previous.status === "active" ? previous.source_order_id : order.id,
          updated_at: now.toISOString(),
        }, { onConflict: "user_id" });
        if (entitlementError) throw entitlementError;
        const { error: orderUpdateError } = await admin.from("pro_orders").update({
          status: "paid", paid_at: now.toISOString(), provider_subscription_code: subscriptionCode, updated_at: now.toISOString(),
        }).eq("id", order.id);
        if (orderUpdateError) throw orderUpdateError;
      }
    } else if (event.event === "invoice.update" && (Boolean(data.paid) || data.status === "success")) {
      const subscriptionCode = data.subscription?.subscription_code;
      if (subscriptionCode) {
        const { data: entitlement } = await admin.from("pro_entitlements")
          .select("user_id,plan_id,expires_at,status").eq("provider_subscription_code", subscriptionCode).maybeSingle();
        if (entitlement && entitlement.plan_id !== "lifetime" && entitlement.status === "active") {
          const now = new Date();
          const currentExpiry = entitlement.expires_at ? new Date(entitlement.expires_at) : now;
          const base = currentExpiry > now ? currentExpiry : now;
          const { error } = await admin.from("pro_entitlements").update({
            expires_at: addDays(base, entitlement.plan_id === "monthly" ? 30 : 365),
            updated_at: now.toISOString(),
          }).eq("user_id", entitlement.user_id);
          if (error) throw error;
        }
      }
    } else if (event.event === "refund.processed" && reference) {
      const { data: order } = await admin.from("pro_orders").select("id,user_id").eq("reference", reference).maybeSingle();
      if (order?.user_id) {
        await admin.from("pro_orders").update({ status: "refunded", updated_at: new Date().toISOString() }).eq("reference", reference);
        await admin.from("pro_entitlements").update({ status: "inactive", updated_at: new Date().toISOString() })
          .eq("user_id", order.user_id).eq("source_order_id", order.id);
      }
    }

    await admin.from("pro_payment_events").update({
      status: "processed", processed_at: new Date().toISOString(), error_message: null,
    }).eq("event_key", eventKey);
    return new Response("OK", { status: 200 });
  } catch (error) {
    await admin.from("pro_payment_events").update({
      status: "failed", error_message: String(error).slice(0, 500),
    }).eq("event_key", eventKey);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
