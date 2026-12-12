export type ChurchFlowMailResult = { id: string | null; provider: "gmail" | "resend" | "mailjet" };

export function churchFlowEmailHtml(body: string): string {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return "<div style='font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#172033;line-height:1.65;white-space:pre-wrap'>" + escaped + "<p style='margin-top:28px;color:#52647a'>ChurchFlow Support</p></div>";
}

function deliveryError(provider: string, status?: number): Error {
  return new Error("ChurchFlow " + provider + " delivery was not confirmed" + (status ? " (HTTP " + status + ")" : "") + ". No automatic provider retry was attempted because the outcome may be ambiguous.");
}

/** Gmail is primary, Resend secondary, and Mailjet tertiary.
 * Provider credentials stay server-side. Only explicit pre-acceptance rejections
 * permit failover; network errors and server errors stop to avoid duplicate mail.
 */
export async function sendChurchFlowTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}): Promise<ChurchFlowMailResult> {
  const { to, subject, text } = input;
  const html = input.html || churchFlowEmailHtml(text);
  const replyTo = input.replyTo || "support.churchflow@gmail.com";

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const gmailInternalKey = Deno.env.get("GMAIL_INTERNAL_API_KEY");
  if (supabaseUrl && gmailInternalKey) {
    let response: Response;
    try {
      response = await fetch(supabaseUrl.replace(/\\/+$/, "") + "/functions/v1/gmail-send", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-churchflow-internal-key": gmailInternalKey },
        body: JSON.stringify({ to, subject, html, reply_to: replyTo }),
      });
    } catch (error) {
      console.error("ChurchFlow Gmail delivery outcome is ambiguous; stopping failover:", error instanceof Error ? error.name : "network error");
      throw deliveryError("Gmail");
    }
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.sent) return { id: typeof result.id === "string" ? result.id : null, provider: "gmail" };
    // These responses are produced before Gmail's send API is called.
    if (response.status !== 401 && response.status !== 503) {
      console.error("ChurchFlow Gmail delivery was not safely retryable:", response.status, result.error || "unknown");
      throw deliveryError("Gmail", response.status);
    }
    console.warn("ChurchFlow Gmail is unavailable before message submission; trying configured backup:", response.status);
  }

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const resendFrom = Deno.env.get("CHURCHFLOW_RESEND_FROM_EMAIL") || Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL");
  if (resendKey && resendFrom) {
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from: resendFrom, to: [to], reply_to: [replyTo], subject, text, html }),
      });
    } catch (error) {
      console.error("ChurchFlow Resend delivery outcome is ambiguous; stopping failover:", error instanceof Error ? error.name : "network error");
      throw deliveryError("Resend");
    }
    const result = await response.json().catch(() => ({}));
    if (response.ok) return { id: typeof result.id === "string" ? result.id : null, provider: "resend" };
    if (![400, 401, 403, 404, 422].includes(response.status)) {
      console.error("ChurchFlow Resend response is not safe for automatic failover:", response.status);
      throw deliveryError("Resend", response.status);
    }
    console.warn("ChurchFlow Resend explicitly rejected the message before acceptance; trying Mailjet:", response.status);
  }

  const mailjetKey = Deno.env.get("MAILJET_API_KEY");
  const mailjetSecret = Deno.env.get("MAILJET_API_SECRET");
  const mailjetFrom = Deno.env.get("CHURCHFLOW_MAILJET_FROM_EMAIL");
  const mailjetFromName = Deno.env.get("CHURCHFLOW_MAILJET_FROM_NAME") || "ChurchFlow Support";
  if (mailjetKey && mailjetSecret && mailjetFrom) {
    let response: Response;
    try {
      response = await fetch("https://api.mailjet.com/v3.1/send", {
        method: "POST",
        headers: {
          Authorization: "Basic " + btoa(mailjetKey + ":" + mailjetSecret),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          Messages: [{
            From: { Email: mailjetFrom, Name: mailjetFromName },
            To: [{ Email: to }],
            ReplyTo: { Email: replyTo },
            Subject: subject,
            TextPart: text,
            HTMLPart: html,
          }],
        }),
      });
    } catch (error) {
      console.error("ChurchFlow Mailjet delivery outcome is ambiguous:", error instanceof Error ? error.name : "network error");
      throw deliveryError("Mailjet");
    }
    const result = await response.json().catch(() => ({}));
    const message = Array.isArray(result.Messages) ? result.Messages[0] : null;
    if (response.ok && message?.Status === "success") {
      const recipient = Array.isArray(message.To) ? message.To[0] : null;
      return { id: recipient?.MessageID ? String(recipient.MessageID) : null, provider: "mailjet" };
    }
    console.error("ChurchFlow Mailjet rejected or did not confirm delivery:", response.status, message?.Errors?.[0]?.ErrorMessage || "unknown");
    throw deliveryError("Mailjet", response.status);
  }

  throw new Error("ChurchFlow email delivery is not configured or no provider confirmed delivery. Configure Gmail, Resend or Mailjet server-side and check provider logs.");
}
