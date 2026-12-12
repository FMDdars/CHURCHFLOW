export type ChurchFlowMailResult = { id: string | null; provider: "resend" | "gmail" };

export function churchFlowEmailHtml(body: string): string {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return "<div style='font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#172033;line-height:1.65;white-space:pre-wrap'>" + escaped + "<p style='margin-top:28px;color:#52647a'>ChurchFlow Support</p></div>";
}

/** Send application-generated mail from the connected ChurchFlow Gmail mailbox first.
 * Resend remains a delivery fallback. Credentials and OAuth tokens stay server-side.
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
    try {
      const response = await fetch(supabaseUrl.replace(/\\/+$/, "") + "/functions/v1/gmail-send", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-churchflow-internal-key": gmailInternalKey },
        body: JSON.stringify({ to, subject, html, reply_to: replyTo }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.sent) return { id: typeof result.id === "string" ? result.id : null, provider: "gmail" };
      console.warn("ChurchFlow primary Gmail delivery failed; attempting Resend fallback:", response.status, result.error || "unknown");
    } catch (error) {
      console.warn("ChurchFlow primary Gmail delivery could not be reached; attempting Resend fallback:", error instanceof Error ? error.name : "network error");
    }
  }

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("CHURCHFLOW_RESEND_FROM_EMAIL") || Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL");
  if (resendKey && from) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], reply_to: [replyTo], subject, text, html }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) return { id: typeof result.id === "string" ? result.id : null, provider: "resend" };
      console.error("ChurchFlow Resend fallback rejected delivery:", response.status, result.message || "unknown");
    } catch (error) {
      console.error("ChurchFlow Resend fallback could not be reached:", error instanceof Error ? error.name : "network error");
    }
  }

  throw new Error("ChurchFlow could not deliver this email through the primary Gmail sender or the Resend fallback. No successful delivery was confirmed. Check the Supabase email-provider logs and Gmail connection.");
}
