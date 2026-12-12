export type ChurchFlowMailResult = { id: string | null; provider: "gmail" | "mailjet" | "resend" };

const SAFE_REJECTION_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);
function isExplicitRejection(status: number): boolean {
  return SAFE_REJECTION_STATUSES.has(status);
}

export function churchFlowEmailHtml(body: string): string {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return "<div style='font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#172033;line-height:1.65;white-space:pre-wrap'>" + escaped + "<p style='margin-top:28px;color:#52647a'>ChurchFlow Support</p></div>";
}

/** Gmail primary, Mailjet first backup, Resend final backup.
 * Stop on network exceptions or ambiguous 5xx outcomes to avoid duplicate mail.
 */
export async function sendChurchFlowTransactionalEmail(input: {
  to: string; subject: string; text: string; html?: string; replyTo?: string;
}): Promise<ChurchFlowMailResult> {
  const { to, subject, text } = input;
  const html = input.html || churchFlowEmailHtml(text);
  const replyTo = input.replyTo || "support.churchflow@gmail.com";
  let mayTryBackup = true;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const gmailInternalKey = Deno.env.get("GMAIL_INTERNAL_API_KEY");
  if (supabaseUrl && gmailInternalKey) {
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
      throw new Error("Gmail delivery outcome is unknown. Backup providers were not attempted to avoid duplicate email.");
    }
    if (response.ok && result.sent === true) return { id: typeof result.id === "string" ? result.id : null, provider: "gmail" };
    if (result.safe_to_fallback !== true) {
      mayTryBackup = false;
      console.error("Gmail outcome not confirmed safe for failover:", response.status);
    } else {
      console.warn("Gmail explicitly rejected delivery; trying Mailjet:", response.status);
    }
  }

  if (mayTryBackup) {
    const key = Deno.env.get("MAILJET_API_KEY");
    const secret = Deno.env.get("MAILJET_SECRET_KEY");
    const from = Deno.env.get("CHURCHFLOW_MAILJET_FROM_EMAIL");
    const fromName = Deno.env.get("CHURCHFLOW_MAILJET_FROM_NAME") || "ChurchFlow";
    if (key && secret && from) {
      let response: Response;
      let result: Record<string, unknown> = {};
      try {
        response = await fetch("https://api.mailjet.com/v3.1/send", {
          method: "POST",
          headers: { Authorization: "Basic " + btoa(key + ":" + secret), "Content-Type": "application/json" },
          body: JSON.stringify({ Messages: [{ From: { Email: from, Name: fromName }, To: [{ Email: to }], ReplyTo: { Email: replyTo }, Subject: subject, TextPart: text, HTMLPart: html }] }),
        });
        result = await response.json().catch(() => ({}));
      } catch (error) {
        console.error("Mailjet outcome ambiguous; suppressing Resend:", error instanceof Error ? error.name : "network error");
        throw new Error("Mailjet delivery outcome is unknown. Resend was not attempted to avoid duplicate email.");
      }
      const messages = Array.isArray(result.Messages) ? result.Messages as Array<Record<string, unknown>> : [];
      const first = messages[0] || {};
      if (response.ok && first.Status === "success") {
        const recipients = Array.isArray(first.To) ? first.To as Array<Record<string, unknown>> : [];
        const id = recipients[0]?.MessageID;
        return { id: typeof id === "string" || typeof id === "number" ? String(id) : null, provider: "mailjet" };
      }
      const rejected = (!response.ok && isExplicitRejection(response.status)) || (response.ok && first.Status === "error");
      if (!rejected) throw new Error("Mailjet delivery outcome is ambiguous. Resend was not attempted.");
      console.warn("Mailjet explicitly rejected delivery; trying Resend:", response.status);
    }
  }

  if (mayTryBackup) {
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("CHURCHFLOW_RESEND_FROM_EMAIL") || Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL");
    if (resendKey && from) {
      let response: Response;
      let result: Record<string, unknown> = {};
      try {
        response = await fetch("https://api.resend.com/emails", {
          method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [to], reply_to: [replyTo], subject, text, html }),
        });
        result = await response.json().catch(() => ({}));
      } catch (error) {
        console.error("Resend outcome ambiguous:", error instanceof Error ? error.name : "network error");
        throw new Error("Resend delivery outcome is unknown.");
      }
      if (response.ok) return { id: typeof result.id === "string" ? result.id : null, provider: "resend" };
      if (!isExplicitRejection(response.status)) throw new Error("Resend delivery outcome is ambiguous.");
      console.error("Resend rejected delivery:", response.status, result.message || "unknown");
    }
  }
  throw new Error("ChurchFlow could not deliver through Gmail, Mailjet or Resend. No successful delivery was confirmed.");
}
