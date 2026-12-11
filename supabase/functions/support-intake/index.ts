import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://fmddars.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/\n/g, "<br>");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !key) return reply({ error: "Support service is not configured." }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Invalid submission." }, 400);
  }
  if (String(body.website || "").trim()) return reply({ reference: "received" });

  const type = String(body.type || "");
  const subject = String(body.subject || "").trim();
  const message = String(body.message || "").trim();
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  if (!["suggestion", "bug", "support", "other"].includes(type)
    || subject.length < 3 || subject.length > 140
    || message.length < 10 || message.length > 6000
    || name.length > 100
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || email.length > 254) {
    return reply({ error: "Please check the required fields and try again." }, 400);
  }

  const admin = createClient(url, key, { auth: { persistSession: false } });
  const reference = "CF-" + new Date().toISOString().slice(0, 10).replace(/-/g, "")
    + "-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const { error } = await admin.from("churchflow_support_tickets").insert({
    reference, type, subject, message, name: name || null, email,
    status: "new", priority: "normal",
  });
  if (error) {
    console.error("Support ticket insert failed:", error.message);
    return reply({ error: "Your message could not be saved right now. Please try again later." }, 500);
  }

  // Notify the ChurchFlow team with an AI-written internal email. The public ticket is retained even if delivery fails.
  let notificationSent = false;
  const openAiKey = Deno.env.get("CHURCHFLOW_OPENAI_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL") || Deno.env.get("CHURCHFLOW_SUPPORT_FROM_EMAIL");
  if (openAiKey && resendKey && from) {
    try {
      const generated = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + openAiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_MODEL") || "gpt-4o-mini", temperature: 0.2,
          response_format: { type: "json_object" }, messages: [
            { role: "system", content: "Write a concise internal ChurchFlow Support notification email. Return JSON with subject and body strings. Summarise the customer's message accurately, do not invent facts, and tell the team to review the ticket in the Admin Support Centre." },
            { role: "user", content: JSON.stringify({ reference, type, subject, customerName: name || "Visitor", customerEmail: email, message }) },
          ] }),
      });
      const generatedData = await generated.json().catch(() => ({}));
      if (!generated.ok) throw new Error("AI email generation failed (HTTP " + generated.status + ").");
      const draft = JSON.parse(generatedData?.choices?.[0]?.message?.content || "{}");
      const mailSubject = String(draft.subject || "").trim().slice(0, 180);
      const mailBody = String(draft.body || "").trim().slice(0, 6000);
      if (!mailSubject || !mailBody) throw new Error("AI generated an incomplete support notification.");
      const escaped = mailBody.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\n/g,"<br>");
      const mail = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: ["churchflow.support@gmail.com"], reply_to: [email], subject: "[ChurchFlow Support] " + mailSubject,
          text: mailBody, html: "<div style='font-family:Arial,sans-serif;line-height:1.6;white-space:pre-wrap'>" + escaped + "<p>ChurchFlow Support Centre</p></div>" }),
      });
      if (!mail.ok) { const detail = await mail.text().catch(()=>""); console.error("Resend support notification rejected:",mail.status,detail.slice(0,1000)); }
      else notificationSent = true;
    } catch (error) {
      console.error("AI support notification failed:", error instanceof Error ? error.message : String(error));
    }
  } else {
    console.warn("Support ticket saved without notification: central AI email writer or Resend sender is not configured.");
  }

  // Ticket receipt is independent of email delivery; operators can still retrieve it in Support Centre.
  return reply({ received: true, reference, notificationSent });
});
