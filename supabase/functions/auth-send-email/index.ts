import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { renderChurchFlowEmail } from "../_shared/email-template.ts";
import { sendChurchFlowTransactionalEmail } from "../_shared/email-delivery.ts";

type EmailData = {
  token?: string;
  token_hash?: string;
  redirect_to?: string;
  email_action_type?: string;
  site_url?: string;
  token_new?: string;
  token_hash_new?: string;
  old_email?: string;
  old_phone?: string;
  provider?: string;
  factor_type?: string;
};
type HookPayload = {
  user?: { email?: string; new_email?: string };
  email_data?: EmailData;
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));

function actionUrl(data: EmailData, tokenHash: string, actionType: string, supabaseUrl: string) {
  // Supabase normally supplies redirect_to. Some Auth hook events omit it;
  // use the configured site URL (or the public ChurchFlow account page) rather
  // than failing an otherwise valid signup confirmation.
  const redirectTarget = data.redirect_to || data.site_url || "https://fmddars.github.io/CHURCHFLOW/website/account.html";
  const authOrigin = new URL(supabaseUrl);
  if (authOrigin.protocol !== "https:") {
    throw new Error("Supabase Auth URL must use HTTPS.");
  }
  const redirect = new URL(redirectTarget);
  if (redirect.protocol !== "https:" && redirect.hostname !== "localhost") {
    throw new Error("Auth redirect URL must use HTTPS.");
  }
  const url = new URL("/auth/v1/verify", authOrigin);
  url.searchParams.set("token", tokenHash);
  url.searchParams.set("type", actionType);
  url.searchParams.set("redirect_to", redirect.toString());
  return url.toString();
}

function emailContent(actionType: string, link?: string, otp?: string, extra?: string) {
  const button = link
    ? '<p style="margin:28px 0"><a href="' + escapeHtml(link) + '" style="display:inline-block;background:#2563eb;color:#fff;padding:13px 22px;border-radius:8px;text-decoration:none;font-weight:600">Continue to ChurchFlow</a></p><p style="font-size:13px;color:#64748b">If the button does not work, copy this secure link into your browser:<br><a href="' + escapeHtml(link) + '" style="color:#2563eb;word-break:break-all">' + escapeHtml(link) + '</a></p>'
    : "";
  const code = otp
    ? '<p style="margin:20px 0;font-size:28px;font-weight:700;letter-spacing:6px;color:#172554">' + escapeHtml(otp) + "</p>"
    : "";
  const details = extra ? '<p style="margin:16px 0">' + escapeHtml(extra) + "</p>" : "";
  const heading = ({
    signup: "Confirm your email address",
    invite: "You have been invited to ChurchFlow",
    magiclink: "Sign in to ChurchFlow",
    recovery: "Reset your ChurchFlow password",
    email_change: "Confirm your email change",
    email: "Confirm your email address",
    reauthentication: "Verify your ChurchFlow account",
    password_changed_notification: "Your ChurchFlow password was changed",
    email_changed_notification: "Your ChurchFlow email was changed",
    phone_changed_notification: "Your ChurchFlow phone settings changed",
    identity_linked_notification: "An identity was linked to your ChurchFlow account",
    identity_unlinked_notification: "An identity was unlinked from your ChurchFlow account",
    mfa_factor_enrolled_notification: "A security factor was added to your ChurchFlow account",
    mfa_factor_unenrolled_notification: "A security factor was removed from your ChurchFlow account",
  } as Record<string, string>)[actionType] || "ChurchFlow account notification";
  const intro = ({
    signup: "Please confirm this email address to finish creating your ChurchFlow account.",
    invite: "Use the button below to continue with your ChurchFlow invitation.",
    magiclink: "Use the button below to securely sign in to ChurchFlow.",
    recovery: "Use the button below to continue resetting your ChurchFlow password.",
    email_change: "Use the button below to confirm this change to your email address.",
    email: "Please confirm this email address for your ChurchFlow account.",
    reauthentication: "Enter this verification code to continue.",
  } as Record<string, string>)[actionType] || "This is a security notification about your ChurchFlow account.";
  const contentHtml = button + code + details +
    '<p style="margin:24px 0 0;font-size:13px;color:#64748b">If you did not request this, you can ignore this email. For help, contact <a href="mailto:support.churchflow@gmail.com" style="color:#2563eb">ChurchFlow Support</a>.</p>';
  return {
    subject: heading,
    html: renderChurchFlowEmail({ heading, intro, contentHtml, preheader: intro }),
  };
}

async function deliver(to: string, subject: string, html: string) {
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const result = await sendChurchFlowTransactionalEmail({
    to, subject, text, html, replyTo: "support.churchflow@gmail.com",
  });
  console.info("ChurchFlow Auth email delivery accepted:", JSON.stringify({
    event: "auth_email_delivery_accepted",
    provider: result.provider,
    provider_message_id_present: Boolean(result.id),
  }));
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: { http_code: 405, message: "Method not allowed." } }, 405);
  let stage = "configuration";
  try {
    const hookSecret = (Deno.env.get("SEND_EMAIL_HOOK_SECRET") || "").replace(/^v1,whsec_/, "");
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!hookSecret || !supabaseUrl) {
      return json({ error: { http_code: 503, message: "ChurchFlow Auth email service is not configured." } }, 503);
    }

    stage = "signature_verification";
    const rawBody = await req.text();
    const headers = Object.fromEntries(req.headers.entries());
    const webhook = new Webhook(hookSecret);
    const payload = webhook.verify(rawBody, headers) as HookPayload;
    stage = "payload_validation";
    const user = payload.user;
    const data = payload.email_data;
    if (!user || !data || !data.email_action_type) {
      return json({ error: { http_code: 400, message: "Invalid Auth email payload." } }, 400);
    }

    stage = "message_preparation";
    const action = data.email_action_type;
    console.info("ChurchFlow Auth email hook received:", JSON.stringify({ event: "auth_email_hook_received", action, recipient_present: Boolean(user.email || user.new_email), redirect_present: Boolean(data.redirect_to), token_hash_present: Boolean(data.token_hash) }));
    const jobs: Array<{ to: string; subject: string; html: string }> = [];
    const addLinkEmail = (to: string, tokenHash: string, type: string, otp?: string) => {
      const link = actionUrl(data, tokenHash, type, supabaseUrl);
      const content = emailContent(action, link, otp);
      jobs.push({ to, ...content });
    };

    if (action === "email_change" && data.token_hash_new && data.token_new && data.token_hash && user.email) {
      addLinkEmail(user.email, data.token_hash_new, action, data.token);
      const newAddress = user.new_email;
      if (newAddress) addLinkEmail(newAddress, data.token_hash, action, data.token_new);
    } else if (action === "reauthentication") {
      if (!user.email || !data.token) throw new Error("Reauthentication email is missing its recipient or code.");
      const content = emailContent(action, undefined, data.token);
      jobs.push({ to: user.email, ...content });
    } else if (["signup", "invite", "magiclink", "recovery", "email_change", "email"].includes(action)) {
      const recipient = action === "email_change" ? (user.new_email || user.email) : user.email;
      if (!recipient || !data.token_hash) throw new Error("Auth email is missing its recipient or verification token.");
      addLinkEmail(recipient, data.token_hash, action, data.token);
    } else {
      if (!user.email) throw new Error("Auth notification is missing its recipient.");
      const content = emailContent(action);
      jobs.push({ to: user.email, ...content });
    }

    if (!jobs.length) throw new Error("Auth email hook produced no messages.");
    stage = "email_delivery";
    for (const job of jobs) await deliver(job.to, job.subject, job.html);
    console.info("ChurchFlow Auth email hook completed:", JSON.stringify({ event: "auth_email_hook_completed", action, message_count: jobs.length }));
    return json({}, 200);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    const status = stage === "signature_verification" ? 401
      : stage === "payload_validation" || stage === "message_preparation" ? 400
      : stage === "configuration" ? 503 : 502;
    const diagnosticCode = "AUTH_EMAIL_" + stage.toUpperCase();
    console.error("ChurchFlow Auth email hook failed:", JSON.stringify({
      event: "auth_email_hook_failed",
      stage,
      diagnostic_code: diagnosticCode,
      error_type: errorName,
      // Keep the operational cause in function logs, never return it to the browser.
      reason: error instanceof Error ? error.message.slice(0, 160) : "unknown error",
    }));
    const message = stage === "signature_verification"
      ? "ChurchFlow could not verify the authentication email request. Please contact support."
      : stage === "configuration"
        ? "ChurchFlow authentication email is not configured. Please contact support."
        : stage === "email_delivery"
          ? "ChurchFlow could not deliver the authentication email. Please try again later."
          : "ChurchFlow received an incomplete authentication email request. Please try again.";
    return json({ error: { http_code: status, message }, diagnostic_code: diagnosticCode }, status);
  }
});
