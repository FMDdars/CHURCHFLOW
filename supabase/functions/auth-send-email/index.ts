import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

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

function actionUrl(data: EmailData, tokenHash: string, actionType: string) {
  if (!data.site_url || !data.redirect_to) throw new Error("Auth email link metadata is incomplete.");
  const site = new URL(data.site_url);
  if (site.protocol !== "https:" || site.hostname !== "owbmfwnkkcrkeaxetktc.supabase.co") {
    throw new Error("Unexpected Supabase Auth site URL.");
  }
  const redirect = new URL(data.redirect_to);
  if (redirect.protocol !== "https:" && redirect.hostname !== "localhost") {
    throw new Error("Auth redirect URL must use HTTPS.");
  }
  const url = new URL("/auth/v1/verify", site);
  url.searchParams.set("token", tokenHash);
  url.searchParams.set("type", actionType);
  url.searchParams.set("redirect_to", redirect.toString());
  return url.toString();
}

function emailContent(actionType: string, link?: string, otp?: string, extra?: string) {
  const button = link
    ? '<p style="margin:28px 0"><a href="' + escapeHtml(link) + '" style="background:#2563eb;color:#fff;padding:13px 22px;border-radius:8px;text-decoration:none;font-weight:600">Continue to ChurchFlow</a></p><p>If the button does not work, copy this link into your browser:<br><a href="' + escapeHtml(link) + '">' + escapeHtml(link) + '</a></p>'
    : "";
  const code = otp
    ? '<p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#172554">' + escapeHtml(otp) + '</p>'
    : "";
  const details = extra ? "<p>" + escapeHtml(extra) + "</p>" : "";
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
  return {
    subject: heading,
    html: '<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border-radius:14px"><p style="color:#2563eb;font-weight:700;letter-spacing:1px">CHURCHFLOW</p><h2>' + heading + '</h2><p>' + intro + '</p>' + button + code + details + '<p style="font-size:13px;color:#64748b">If you did not request this, you can ignore this email. For help, contact churchflow.support@gmail.com.</p><p style="font-size:12px;color:#94a3b8">ChurchFlow · Made for Church Presentations</p></div></body></html>',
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
    console.error("ChurchFlow Auth email delivery failed:", response.status, result.error || "unknown");
    throw new Error("ChurchFlow could not deliver the authentication email.");
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: { http_code: 405, message: "Method not allowed." } }, 405);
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
    const payload = webhook.verify(rawBody, headers) as HookPayload;
    const user = payload.user;
    const data = payload.email_data;
    if (!user || !data || !data.email_action_type) {
      return json({ error: { http_code: 400, message: "Invalid Auth email payload." } }, 400);
    }

    const action = data.email_action_type;
    const jobs: Array<{ to: string; subject: string; html: string }> = [];
    const addLinkEmail = (to: string, tokenHash: string, type: string, otp?: string) => {
      const link = actionUrl(data, tokenHash, type);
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

    for (const job of jobs) await deliver(job.to, job.subject, job.html, internalKey, supabaseUrl);
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("ChurchFlow Auth email hook failed:", error instanceof Error ? error.message : "unknown error");
    return json({ error: { http_code: 500, message: "ChurchFlow could not send the authentication email. Please try again later." } }, 500);
  }
});
