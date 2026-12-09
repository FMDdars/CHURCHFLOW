import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function addDays(from: Date, days: number) { const next = new Date(from); next.setUTCDate(next.getUTCDate() + days); return next.toISOString(); }
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  const expectedHash = Deno.env.get("FLUTTERWAVE_WEBHOOK_SECRET_HASH");
  const receivedHash = req.headers.get("verif-hash") || "";
  if (!expectedHash || !receivedHash || !safeEqual(expectedHash, receivedHash)) return new Response("Invalid signature", { status: 401 });

  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const data = event?.data || {};
  if (event?.event !== "charge.completed" || !data.id) return new Response("Ignored", { status: 200 });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  const secret = Deno.env.get("FLUTTERWAVE_SECRET_KEY");
  if (!url || !service || !secret) return new Response("Webhook is not configured", { status: 503 });
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const eventKey = "flutterwave:charge.completed:" + String(data.id);
  const { data: existing } = await admin.from("pro_payment_events").select("status").eq("event_key", eventKey).maybeSingle();
  if (existing?.status === "processed") return new Response("Already processed", { status: 200 });
  if (!existing) {
    const { error } = await admin.from("pro_payment_events").insert({ event_key: eventKey, event_type: "flutterwave.charge.completed", reference: String(data.tx_ref || ""), status: "processing" });
    if (error && error.code !== "23505") return new Response("Could not record event", { status: 500 });
  } else await admin.from("pro_payment_events").update({ status: "processing", error_message: null }).eq("event_key", eventKey);

  try {
    const verifyResponse = await fetch("https://api.flutterwave.com/v3/transactions/" + encodeURIComponent(String(data.id)) + "/verify", { headers: { Authorization: "Bearer " + secret } });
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