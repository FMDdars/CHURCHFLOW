import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

const completedStatuses = new Set([
  "completed-bank-transfer",
  "completed-momo",
  "completed-mpgs",
  "completed-offline",
  "completed-preauth",
]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const expectedHash = Deno.env.get("FLUTTERWAVE_WEBHOOK_SECRET_HASH");
  const receivedHash = req.headers.get("verif-hash") || "";
  if (!expectedHash || !receivedHash || !safeEqual(expectedHash, receivedHash)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let event: any;
  try { event = await req.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const payload = event?.data || event || {};
  const refundId = String(payload.id || "");
  if (!refundId || !(payload.TransactionId || payload.transaction_id || payload.tx_id)) {
    return new Response("Ignored: refund identifiers are missing", { status: 200 });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  const secret = Deno.env.get("FLUTTERWAVE_SECRET_KEY");
  if (!url || !service || !secret) return new Response("Refund webhook is not configured", { status: 503 });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const eventKey = "flutterwave:refund:" + refundId;
  const { data: existingEvent, error: eventReadError } = await admin
    .from("pro_payment_events").select("status").eq("event_key", eventKey).maybeSingle();
  if (eventReadError) return new Response("Could not check refund event", { status: 500 });

  if (!existingEvent) {
    const { error } = await admin.from("pro_payment_events").insert({
      event_key: eventKey, event_type: "flutterwave.refund", reference: refundId, status: "processing",
    });
    if (error && error.code !== "23505") return new Response("Could not record refund event", { status: 500 });
  } else {
    await admin.from("pro_payment_events").update({ status: "processing", error_message: null }).eq("event_key", eventKey);
  }

  try {
    // Never trust refund amounts or statuses from the webhook body alone.
    const verifyResponse = await fetch("https://api.flutterwave.com/v3/refunds/" + encodeURIComponent(refundId), {
      headers: { Authorization: "Bearer " + secret, Accept: "application/json" },
    });
    const verification = await verifyResponse.json();
    const refund = verification?.data || verification;
    if (!verifyResponse.ok || (verification?.status && verification.status !== "success" && !refund?.id)) {
      throw new Error("Flutterwave refund verification failed.");
    }

    const verifiedId = String(refund?.id || "");
    const transactionId = String(refund?.transaction_id || refund?.TransactionId || refund?.tx_id || "");
    const status = String(refund?.status || "").toLowerCase();
    const amount = Number(refund?.amount_refunded ?? refund?.AmountRefunded);
    if (verifiedId !== refundId || !transactionId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("Verified refund details are incomplete.");
    }

    const { data: order, error: orderError } = await admin.from("pro_orders").select("id,user_id,amount_minor,status")
      .eq("provider", "flutterwave").eq("provider_transaction_id", transactionId).maybeSingle();
    if (orderError || !order) throw new Error("The original ChurchFlow Pro payment was not found.");

    const amountMinor = Math.round(amount * 100);
    const countedStatus = completedStatuses.has(status) ? "completed" : status === "completed" ? "initiated" : status === "failed" ? "failed" : "processing";
    const { error: refundUpsertError } = await admin.from("pro_refunds").upsert({
      provider_refund_id: refundId,
      order_id: order.id,
      amount_minor: amountMinor,
      status: countedStatus,
      updated_at: new Date().toISOString(),
    }, { onConflict: "provider_refund_id" });
    if (refundUpsertError) throw refundUpsertError;

    const { data: refunds, error: refundsError } = await admin.from("pro_refunds")
      .select("amount_minor").eq("order_id", order.id).eq("status", "completed");
    if (refundsError) throw refundsError;
    const refundedMinor = (refunds || []).reduce((total, item) => total + Number(item.amount_minor || 0), 0);
    const fullyRefunded = refundedMinor >= Number(order.amount_minor);

    const { error: orderUpdateError } = await admin.from("pro_orders").update({
      refunded_minor: refundedMinor,
      status: fullyRefunded ? "refunded" : order.status === "refunded" ? "paid" : order.status,
      updated_at: new Date().toISOString(),
    }).eq("id", order.id);
    if (orderUpdateError) throw orderUpdateError;

    if (fullyRefunded) {
      // Do not revoke a newer entitlement funded by a different order.
      const { error: entitlementError } = await admin.from("pro_entitlements")
        .update({ status: "inactive", updated_at: new Date().toISOString() })
        .eq("user_id", order.user_id).eq("source_order_id", order.id);
      if (entitlementError) throw entitlementError;
    } else if (order.status === "refunded") {
      // A refund can later fail after initiation; restore only this order's still-valid entitlement.
      const { error: restoreError } = await admin.from("pro_entitlements")
        .update({ status: "active", updated_at: new Date().toISOString() })
        .eq("user_id", order.user_id).eq("source_order_id", order.id).eq("status", "inactive")
        .or("expires_at.is.null,expires_at.gt." + new Date().toISOString());
      if (restoreError) throw restoreError;
    }

    await admin.from("pro_payment_events").update({
      status: "processed", processed_at: new Date().toISOString(), error_message: null,
    }).eq("event_key", eventKey);
    return new Response("OK", { status: 200 });
  } catch (error) {
    await admin.from("pro_payment_events").update({
      status: "failed", error_message: String(error).slice(0, 500),
    }).eq("event_key", eventKey);
    return new Response("Refund processing failed", { status: 500 });
  }
});
