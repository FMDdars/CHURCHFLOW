import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendChurchFlowTransactionalEmail } from "../_shared/email-delivery.ts";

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

  // Notify the ChurchFlow team. Resend is primary; the connected Gmail mailbox is automatic backup.
  let notificationSent = false;
  let notificationProvider: string | null = null;
  const openAiKey = Deno.env.get("CHURCHFLOW_OPENAI_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  const geminiKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_API_KEY");
  const groqKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_API_KEY") || Deno.env.get("GROQ_API_KEY");
  const claudeKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_API_KEY") || Deno.env.get("ANTHROPIC_API_KEY");
  if (openAiKey || geminiKey || groqKey || claudeKey) {
    try {
      const systemPrompt = "Write a concise internal ChurchFlow Support notification email. Return JSON with subject and body strings. Summarise the customer's message accurately, do not invent facts, and tell the team to review the ticket in the Admin Support Centre.";
      const userPrompt = JSON.stringify({ reference, type, subject, customerName: name || "Visitor", customerEmail: email, message });
      let draft: any = null;
      let primaryFailure = "OpenAI is not configured.";
      if (openAiKey) {
        try {
          const generated = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST", headers: { Authorization: "Bearer " + openAiKey, "Content-Type": "application/json" },
            body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_MODEL") || "gpt-4o-mini", temperature: 0.2,
              response_format: { type: "json_object" }, messages: [
                { role: "system", content: systemPrompt }, { role: "user", content: userPrompt },
              ] }),
          });
          const generatedData = await generated.json().catch(() => ({}));
          if (!generated.ok) throw new Error("OpenAI HTTP " + generated.status);
          draft = JSON.parse(generatedData?.choices?.[0]?.message?.content || "{}");
          if (!String(draft?.subject || "").trim() || !String(draft?.body || "").trim()) throw new Error("OpenAI returned an incomplete draft.");
        } catch (error) {
          primaryFailure = error instanceof Error ? error.message : "OpenAI request failed.";
          console.warn("Support notification AI primary failed; trying Gemini backup:", primaryFailure);
          draft = null;
        }
      }
      if (!draft && geminiKey) {
        try {
          const model = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_MODEL") || "gemini-2.5-flash";
          const generated = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
            method: "POST", headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
            body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: { responseMimeType: "application/json" } }),
          });
          const generatedData = await generated.json().catch(() => ({}));
          if (!generated.ok) throw new Error("Gemini HTTP " + generated.status);
          const raw = (generatedData?.candidates?.[0]?.content?.parts || []).map((part: any) => String(part?.text || "")).join("\n");
          draft = JSON.parse(raw || "{}");
        } catch (error) {
          console.warn("Support notification Gemini writer failed; trying Groq:", error instanceof Error ? error.message : "provider error");
          draft = null;
        }
      }
      if (!draft && groqKey) {
        try {
          const generated = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST", headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
            body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_MODEL") || "openai/gpt-oss-20b",
              temperature: 0.2, response_format: { type: "json_object" },
              messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }] }),
          });
          const data = await generated.json().catch(() => ({}));
          if (!generated.ok) throw new Error("Groq backup failed (HTTP " + generated.status + ").");
          draft = JSON.parse(data?.choices?.[0]?.message?.content || "{}");
        } catch (error) {
          console.warn("Support notification Groq writer failed; trying Claude:", error instanceof Error ? error.message : "provider error");
          draft = null;
        }
      }
      if (!draft && claudeKey) {
        try {
          const generated = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST", headers: { "x-api-key": claudeKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
            body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_MODEL") || "claude-haiku-4-5-20251001",
              max_tokens: 900, temperature: 0.2, system: systemPrompt,
              messages: [{ role: "user", content: userPrompt }] }),
          });
          const data = await generated.json().catch(() => ({}));
          if (!generated.ok) throw new Error("Claude backup failed (HTTP " + generated.status + ").");
          const raw = (data?.content || []).filter((part: any) => part?.type === "text").map((part: any) => String(part.text || "")).join("\\n");
          draft = JSON.parse(raw || "{}");
        } catch (error) {
          console.warn("Support notification Claude writer failed:", error instanceof Error ? error.message : "provider error");
          draft = null;
        }
      }
      if (!draft) throw new Error("AI email generation unavailable. " + primaryFailure);
      const mailSubject = String(draft.subject || "").trim().slice(0, 180);
      const mailBody = String(draft.body || "").trim().slice(0, 6000);
      if (!mailSubject || !mailBody) throw new Error("AI generated an incomplete support notification.");
      const delivery = await sendChurchFlowTransactionalEmail({
        to: "support.churchflow@gmail.com", replyTo: email,
        subject: "[ChurchFlow Support] " + mailSubject, text: mailBody,
      });
      notificationSent = true;
      notificationProvider = delivery.provider;
    } catch (error) {
      console.error("AI support notification or delivery failed:", error instanceof Error ? error.message : String(error));
    }
  } else {
    console.warn("Support ticket saved without notification: configure OpenAI or the Gemini backup AI key.");
  }

  // Ticket receipt is independent of email delivery; operators can still retrieve it in Support Centre.
  return reply({ received: true, reference, notificationSent, notificationProvider });
});
