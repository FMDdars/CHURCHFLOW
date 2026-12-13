export type ChurchFlowMailResult = { id: string | null; provider: "gmail" | "mailjet" | "resend" };

const SAFE_REJECTION_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);
function isExplicitRejection(status: number): boolean {
  return SAFE_REJECTION_STATUSES.has(status);
}
function safeProviderMessage(value: unknown): string {
  return String(value || "No provider explanation was returned.").replace(/[\\r\\n\\t]+/g, " ").slice(0, 240);
}

export function churchFlowEmailHtml(body: string): string {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return "<div style='font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#172033;line-height:1.65;white-space:pre-wrap'>" + escaped + "<p style='margin-top:28px;color:#52647a'>ChurchFlow Support</p></div>";
}

/**
 * Gmail primary, Mailjet first backup, Resend final backup.
 * Fail over only after an explicit rejection. Network errors and ambiguous
 * server responses stop immediately to avoid duplicate customer messages.
 */
export async function sendChurchFlowTransactionalEmail(input: {
  to: string; subject: string; text: string; html?: string; replyTo?: string;
}): Promise<ChurchFlowMailResult> {
  const { to, subject, text } = input;
  const html = input.html || churchFlowEmailHtml(text);
  const replyTo = input.replyTo || "support.churchflow@gmail.com";
  const failures: string[] = [];
  let mayTryBackup = true;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const gmailInternalKey = Deno.env.get("GMAIL_INTERNAL_API_KEY");
  if (!supabaseUrl || !gmailInternalKey) {
    failures.push("Gmail: not configured (SUPABASE_URL or GMAIL_INTERNAL_API_KEY is missing).");
  } else {
    let response: Response;
    let result: Record<string, unknown> = {};
    try {
      response = await fetch(supabaseUrl.replace(/\/+$/, "") + "/functions/v1/gmail-send", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-churchflow-internal-key": gmailInternalKey },
        body: JSON.stringify({ to, subject, html, reply_to: replyTo }),
      });
      result = await response.json().catch(() => ({}));
    } catch (error) {
      console.error("Gmail outcome ambiguous; suppressing backups:", error instanceof Error ? error.name : "network error");
      throw new Error("Gmail delivery outcome is unknown. Mailjet and Resend were not attempted to avoid duplicate email. Check the Gmail function logs before retrying.");
    }
    if (response.ok && result.sent === true) return { id: typeof result.id === "string" ? result.id : null, provider: "gmail" };
    const reason = safeProviderMessage(result.error);
    if (result.safe_to_fallback !== true) {
      console.error("Gmail outcome not confirmed safe for failover:", response.status, reason);
      throw new Error("Gmail did not confirm whether the message was sent (HTTP " + response.status + "). " + reason + " Backups were stopped to prevent duplicates. Check Gmail logs before retrying.");
    }
    failures.push("Gmail: rejected (HTTP " + response.status + "): " + reason);
  }

  const key = Deno.env.get("MAILJET_API_KEY");
  const secret = Deno.env.get("MAILJET_SECRET_KEY");
  const mailjetFrom = Deno.env.get("CHURCHFLOW_MAILJET_FROM_EMAIL");
  if (!key || !secret || !mailjetFrom) {
    failures.push("Mailjet: not configured (MAILJET_API_KEY, MAILJET_SECRET_KEY or CHURCHFLOW_MAILJET_FROM_EMAIL is missing).");
  } else if (mayTryBackup) {
    let response: Response;
    let result: Record<string, unknown> = {};
    try {
      response = await fetch("https://api.mailjet.com/v3.1/send", {
        method: "POST",
        headers: { Authorization: "Basic " + btoa(key + ":" + secret), "Content-Type": "application/json" },
        body: JSON.stringify({ Messages: [{ From: { Email: mailjetFrom, Name: Deno.env.get("CHURCHFLOW_MAILJET_FROM_NAME") || "ChurchFlow" }, To: [{ Email: to }], ReplyTo: { Email: replyTo }, Subject: subject, TextPart: text, HTMLPart: html }] }),
      });
      result = await response.json().catch(() => ({}));
    } catch (error) {
      console.error("Mailjet outcome ambiguous; suppressing Resend:", error instanceof Error ? error.name : "network error");
      throw new Error("Mailjet delivery outcome is unknown. Resend was not attempted to avoid duplicate email. Check Mailjet logs before retrying.");
    }
    const messages = Array.isArray(result.Messages) ? result.Messages as Array<Record<string, unknown>> : [];
    const first = messages[0] || {};
    if (response.ok && first.Status === "success") {
      const recipients = Array.isArray(first.To) ? first.To as Array<Record<string, unknown>> : [];
      const id = recipients[0]?.MessageID;
      return { id: typeof id === "string" || typeof id === "number" ? String(id) : null, provider: "mailjet" };
    }
    const rejected = (!response.ok && isExplicitRejection(response.status)) || (response.ok && first.Status === "error");
    const detail = safeProviderMessage(first.Errors ? JSON.stringify(first.Errors) : result.ErrorMessage || result.error);
    if (!rejected) throw new Error("Mailjet delivery outcome is ambiguous (HTTP " + response.status + "). Resend was not attempted to avoid duplicate email. Check Mailjet logs before retrying.");
    failures.push("Mailjet: rejected (HTTP " + response.status + "): " + detail);
  }

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const resendFrom = Deno.env.get("CHURCHFLOW_RESEND_FROM_EMAIL") || Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL");
  if (!resendKey || !resendFrom) {
    failures.push("Resend: not configured (RESEND_API_KEY or CHURCHFLOW_RESEND_FROM_EMAIL/CHURCHFLOW_ADMIN_FROM_EMAIL is missing).");
  } else {
    let response: Response;
    let result: Record<string, unknown> = {};
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from: resendFrom, to: [to], reply_to: [replyTo], subject, text, html }),
      });
      result = await response.json().catch(() => ({}));
    } catch (error) {
      console.error("Resend outcome ambiguous:", error instanceof Error ? error.name : "network error");
      throw new Error("Resend delivery outcome is unknown. Check Resend logs before retrying.");
    }
    if (response.ok && result.id) return { id: String(result.id), provider: "resend" };
    if (!response.ok && !isExplicitRejection(response.status)) {
      throw new Error("Resend delivery outcome is ambiguous (HTTP " + response.status + "). Check Resend logs before retrying.");
    }
    failures.push("Resend: rejected (HTTP " + response.status + "): " + safeProviderMessage(result.message || result.error));
  }

  console.error("ChurchFlow email delivery failed:", failures);
  throw new Error("ChurchFlow could not confirm email delivery. " + failures.join(" | "));
}
