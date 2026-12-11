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

  // Mailjet sends automated support notifications using server-side Basic Auth credentials.
  let notificationSent = false;
  const mailjetApiKey = Deno.env.get("MAILJET_API_KEY");
  const mailjetSecretKey = Deno.env.get("MAILJET_SECRET_KEY");
  const from = Deno.env.get("CHURCHFLOW_SUPPORT_FROM_EMAIL");
  const fromName = Deno.env.get("CHURCHFLOW_SUPPORT_FROM_NAME") || "ChurchFlow Support";
  if (mailjetApiKey && mailjetSecretKey && from) {
    const html = "<h2>New ChurchFlow support submission</h2>"
      + "<p><strong>Reference:</strong> " + reference + "</p>"
      + "<p><strong>Type:</strong> " + escapeHtml(type) + "</p>"
      + "<p><strong>From:</strong> " + escapeHtml(name || "Visitor") + " (" + escapeHtml(email) + ")</p>"
      + "<p><strong>Subject:</strong> " + escapeHtml(subject) + "</p>"
      + "<p>" + escapeHtml(message) + "</p>";
    try {
      const authorization = "Basic " + btoa(mailjetApiKey + ":" + mailjetSecretKey);
      const mail = await fetch("https://api.mailjet.com/v3.1/send", {
        method: "POST",
        headers: { "Authorization": authorization, "accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          Messages: [{
            From: { Email: from, Name: fromName },
            To: [{ Email: "churchflow.support@gmail.com", Name: "ChurchFlow Support" }],
            ReplyTo: { Email: email, Name: name || email },
            Subject: "[ChurchFlow Support] " + subject,
            HTMLPart: html,
            TextPart: "New ChurchFlow support submission\nReference: " + reference + "\nType: " + type + "\nFrom: " + (name || "Visitor") + " (" + email + ")\nSubject: " + subject + "\n\n" + message,
          }],
        }),
      });
      const result = await mail.json().catch(() => null);
      notificationSent = mail.ok && result?.Messages?.[0]?.Status === "success";
      if (!notificationSent) console.error("Mailjet support notification rejected:", mail.status, JSON.stringify(result).slice(0, 500));
    } catch (error) {
      console.error("Mailjet support notification failed:", error);
    }
  } else {
    console.warn("Support ticket saved, but Mailjet notification is not configured.");
  }

  // Ticket receipt is independent of email delivery; operators can still retrieve it in Support Centre.
  return reply({ received: true, reference, notificationSent });
});
