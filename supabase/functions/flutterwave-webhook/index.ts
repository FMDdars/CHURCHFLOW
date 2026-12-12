import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function normalizeFlutterwaveSecret(value: string | undefined): string {
  let key = (value || "").trim();
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "").trim();
  if (key.length >= 2 && ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'")))) {
    key = key.slice(1, -1).trim();
  }
  return key;
}

function addDays(from: Date, days: number) { const next = new Date(from); next.setUTCDate(next.getUTCDate() + days); return next.toISOString(); }
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function claimWebhookEvent(admin: any, eventKey: string, eventType: string, reference: string): Promise<"claimed" | "processed" | "busy"> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const { error: insertError } = await admin.from("pro_payment_events").insert({
    event_key: eventKey, event_type: eventType, reference, status: "processing", received_at: now.toISOString(),
  });
  if (!insertError) return "claimed";
  if (insertError.code !== "23505") throw insertError;

  const { data: existing, error: readError } = await admin.from("pro_payment_events")
    .select("status,received_at").eq("event_key", eventKey).maybeSingle();
  if (readError) throw readError;
  if (!existing) throw new Error("Could not inspect the existing webhook event.");
  if (existing.status === "processed") return "processed";

  let update = admin.from("pro_payment_events")
    .update({ status: "processing", received_at: now.toISOString(), error_message: null })
    .eq("event_key", eventKey);
  if (existing.status === "failed") {
    update = update.eq("status", "failed");
  } else if (existing.status === "processing") {
    update = update.eq("status", "processing").lt("received_at", staleBefore);
  } else {
    return "busy";
  }
  const { data: claimed, error: claimError } = await update.select("event_key").maybeSingle();
  if (claimError) throw claimError;
  return claimed ? "claimed" : "busy";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  const expectedHash = Deno.env.get("FLUTTERWAVE_WEBHOOK_SECRET_HASH");
  const receivedHash = req.headers.get("verif-hash") || "";
  if (!expectedHash || !receivedHash || !safeEqual(expectedHash, receivedHash)) return new Response("Invalid signature", { status: 401 });

  let event: any;
  try { event = JSON.parse(raw); } catch {
    console.warn("[flutterwave-webhook] Rejected invalid JSON payload.");
    return new Response("Invalid JSON", { status: 400 });
  }

  // Flutterwave integrations and test tools may label the event differently.
  // Log only structural metadata; never log the raw payload or customer details.
  const eventType = String(event?.event || event?.event_type || event?.type || event?.["event.type"] || "").trim().toLowerCase();
  // Flutterwave's hosted payment-page webhook can send a flattened payload:
  // { "event.type": "charge.completed", id, txRef, ... } instead of { event, data }.
  const data = event?.data && typeof event.data === "object" ? event.data : event;
  const transactionId = data?.id ?? data?.transaction_id ?? event?.id ?? event?.transaction_id;
  const webhookReference = data?.tx_ref ?? data?.txRef ?? event?.tx_ref ?? event?.txRef ?? event?.orderRef;
  const isCompletedCharge = eventType === "charge.completed" || eventType === "charge_completed" || eventType === "bank_transfer_transaction";
  if (!isCompletedCharge || transactionId === undefined || transactionId === null || String(transactionId).trim() === "") {
    console.warn("[flutterwave-webhook] Ignored event", {
      eventType: eventType || "(missing)",
      topLevelKeys: Object.keys(event || {}).slice(0, 20),
      dataKeys: Object.keys(data || {}).slice(0, 30),
      hasTransactionId: transactionId !== undefined && transactionId !== null,
    });
    return new Response("Ignored", { status: 200 });
  }
  console.info("[flutterwave-webhook] Accepted completed-charge event", {
    eventType,
    hasTransactionId: true,
    dataKeys: Object.keys(data || {}).slice(0, 30),
  });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  const secret = normalizeFlutterwaveSecret(Deno.env.get("FLUTTERWAVE_SECRET_KEY"));
  if (!url || !service || !secret) return new Response("Webhook is not configured", { status: 503 });
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const eventKey = "flutterwave:charge.completed:" + String(transactionId);
  let claim: "claimed" | "processed" | "busy";
  try {
    claim = await claimWebhookEvent(admin, eventKey, "flutterwave.charge.completed", String(webhookReference || ""));
  } catch (error) {
    console.error("[flutterwave-webhook] Could not record incoming event:", String(error).slice(0, 300));
    return new Response("Could not claim webhook event", { status: 500 });
  }
  if (claim === "processed") return new Response("Already processed", { status: 200 });
  if (claim === "busy") return new Response("Webhook event is already processing; retry later", { status: 503 });

  try {
    const verifyResponse = await fetch("https://api.flutterwave.com/v3/transactions/" + encodeURIComponent(String(transactionId)) + "/verify", { headers: { Authorization: "Bearer " + secret } });
    const verification = await verifyResponse.json();
    const transaction = verification?.data;
    if (!verifyResponse.ok || verification?.status !== "success" || !transaction) throw new Error("Flutterwave transaction verification failed.");
    const reference = String(transaction.tx_ref || "");
    const orderId = transaction?.meta?.order_id || transaction?.meta?.orderId;
    if (!reference || !orderId) throw new Error("ChurchFlow order metadata is missing.");
    const { data: order, error } = await admin.from("pro_orders").select("*").eq("id", orderId).eq("reference", reference).eq("provider", "flutterwave").single();
    if (error || !order) throw new Error("The matching Flutterwave order was not found.");
    const paidMinor = Math.round(Number(transaction.amount) * 100);
    if (paidMinor !== Number(order.amount_minor) || transaction.currency !== order.currency) throw new Error("Verified amount or currency does not match the order.");
    if (transaction.status === "failed") {
      if (order.status === "pending") {
        const { error: failedOrderError } = await admin.from("pro_orders")
          .update({ status: "failed", updated_at: new Date().toISOString() })
          .eq("id", order.id).eq("status", "pending");
        if (failedOrderError) throw failedOrderError;
      }
      await admin.from("pro_payment_events").update({
        status: "processed", processed_at: new Date().toISOString(), error_message: null,
      }).eq("event_key", eventKey);
      return new Response("Payment not successful", { status: 200 });
    }
    if (transaction.status !== "successful") throw new Error("Flutterwave transaction is not in a final successful or failed state.");
    // A delayed duplicate charge event must never reactivate an order that a verified refund has closed.
    if (order.status === "refunded") {
      await admin.from("pro_payment_events").update({
        status: "processed", processed_at: new Date().toISOString(), error_message: null,
      }).eq("event_key", eventKey);
      return new Response("Order already refunded", { status: 200 });
    }
    if (order.status !== "paid") {
      const now = new Date();
      const { data: previous } = await admin.from("pro_entitlements").select("plan_id,status,expires_at,source_order_id").eq("user_id", order.user_id).maybeSingle();
      let expiresAt: string | null = null;
      if (order.plan_id !== "lifetime" && !(previous?.plan_id === "lifetime" && previous.status === "active")) {
        const expiry = previous?.expires_at ? new Date(previous.expires_at) : now;
        expiresAt = addDays(expiry > now ? expiry : now, order.plan_id === "monthly" ? 30 : 365);
      }
      const keepLifetime = previous?.plan_id === "lifetime" && previous.status === "active";
      const { error: entitlementError } = await admin.from("pro_entitlements").upsert({
        user_id: order.user_id, plan_id: keepLifetime ? "lifetime" : order.plan_id, status: "active",
        starts_at: previous?.status === "active" ? undefined : now.toISOString(), expires_at: keepLifetime ? null : expiresAt,
        source_order_id: keepLifetime ? previous.source_order_id : order.id, updated_at: now.toISOString(),
      }, { onConflict: "user_id" });
      if (entitlementError) throw entitlementError;
      const { error: updateError } = await admin.from("pro_orders").update({ status: "paid", provider_transaction_id: String(transaction.id), paid_at: now.toISOString(), updated_at: now.toISOString() }).eq("id", order.id);
      if (updateError) throw updateError;
    }
    await admin.from("pro_payment_events").update({ status: "processed", processed_at: new Date().toISOString(), error_message: null }).eq("event_key", eventKey);
    return new Response("OK", { status: 200 });
  } catch (error) {
    await admin.from("pro_payment_events").update({ status: "failed", error_message: String(error).slice(0, 500) }).eq("event_key", eventKey);
    return new Response("Webhook processing failed", { status: 500 });
  }
});