import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { renderChurchFlowEmail } from "../_shared/email-template.ts";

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
  if (!data.redirect_to) throw new Error("Auth email redirect metadata is incomplete.");
  const authOrigin = new URL(supabaseUrl);
  if (authOrigin.protocol !== "https:") {
    throw new Error("Supabase Auth URL must use HTTPS.");
  }
  const redirect = new URL(data.redirect_to);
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

async function deliver(to: string, subject: string, html: string, internalKey: string, supabaseUrl: string) {
  const response = await fetch(supabaseUrl.replace(/\/$/, "") + "/functions/v1/gmail-send", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-churchflow-internal-key": internalKey },
    body: JSON.stringify({ to, subject, html, reply_to: "churchflow.support@gmail.com" }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.sent !== true) {
    console.error("ChurchFlow Auth email delivery failed:", JSON.stringify({
      event: "auth_email_delivery_failed",
      http_status: response.status,
      sender_error: typeof result.error === "string" ? result.error.slice(0, 120) : "unknown",
    }));
    throw new Error("ChurchFlow could not deliver the authentication email.");
  }
  console.info("ChurchFlow Auth email delivery accepted:", JSON.stringify({
    event: "auth_email_delivery_accepted",
    http_status: response.status,
    sender_confirmed: result.sent === true,
    provider_message_id_present: Boolean(result.id),
  }));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: { http_code: 405, message: "Method not allowed." } }, 405);
  let diagnosticStage = "initialization";
  let diagnosticAction = "unknown";
  try {
    const hookSecret = (Deno.env.get("SEND_EMAIL_HOOK_SECRET") || "").replace(/^v1,whsec_/, "");
    const internalKey = Deno.env.get("GMAIL_INTERNAL_API_KEY") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!hookSecret || !internalKey || !supabaseUrl) {
      return json({ error: { http_code: 503, message: "ChurchFlow Auth email service is not configured." } }, 503);
    }

    const rawBody = await req.text();
    const headers = Object.fromEntries(req.headers.entries());
    const webhook = new Webhook(hookSecret);
    diagnosticStage = "webhook_verification";
    const payload = webhook.verify(rawBody, headers) as HookPayload;
    const user = payload.user;
    const data = payload.email_data;
    if (!user || !data || !data.email_action_type) {
      return json({ error: { http_code: 400, message: "Invalid Auth email payload." } }, 400);
    }

    const action = data.email_action_type;
    diagnosticAction = action;
    diagnosticStage = "payload_validation";
    console.info("ChurchFlow Auth email hook received:", JSON.stringify({
      event: "auth_email_hook_received",
      action,
      recipient_present: Boolean(user.email || user.new_email),
      redirect_present: Boolean(data.redirect_to),
      token_hash_present: Boolean(data.token_hash),
    }));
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

    diagnosticStage = "message_construction";
    if (!jobs.length) throw new Error("Auth email hook produced no messages.");
    console.info("ChurchFlow Auth email messages prepared:", JSON.stringify({
      event: "auth_email_messages_prepared",
      action,
      message_count: jobs.length,
    }));
    diagnosticStage = "gmail_handoff";
    for (const job of jobs) await deliver(job.to, job.subject, job.html, internalKey, supabaseUrl);
    console.info("ChurchFlow Auth email hook completed:", JSON.stringify({
      event: "auth_email_hook_completed",
      action,
      message_count: jobs.length,
    }));
    return json({}, 200);
  } catch (error) {
    console.error("ChurchFlow Auth email hook failed:", JSON.stringify({
      event: "auth_email_hook_failed",
      stage: diagnosticStage,
      action: diagnosticAction,
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown error",
    }));
    return json({ error: { http_code: 500, message: "ChurchFlow could not send the authentication email. Please try again later." } }, 500);
  }
});
