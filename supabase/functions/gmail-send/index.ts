import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fromB64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const decodeEncryptionKey = (value: string) => {
  const normalized = value.trim();
  if (/^[0-9a-fA-F]{64}$/.test(normalized)) {
    return Uint8Array.from(normalized.match(/.{2}/g)!, byte => parseInt(byte, 16));
  }
  const base64url = normalized.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/g, "");
  if (!/^[A-Za-z0-9+/]*$/.test(base64url) || base64url.length % 4 === 1) {
    throw new Error("Invalid Gmail token encryption key encoding.");
  }
  const decoded = atob(base64url + "=".repeat((4 - base64url.length % 4) % 4));
  return Uint8Array.from(decoded, c => c.charCodeAt(0));
};
const b64url = (value: string) => btoa(unescape(encodeURIComponent(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

const withChurchFlowBranding = (content: string) => {
  if (content.includes("data-churchflow-email-brand")) return content;
  const logo = '<div data-churchflow-email-brand="true" style="text-align:center;padding:24px 0 18px"><img src="https://fmddars.github.io/CHURCHFLOW/assets/CHURCHFLOW%20MONOGRAM.svg" width="68" height="68" alt="ChurchFlow" style="display:block;width:68px;height:68px;margin:0 auto;border:0" /></div>';
  const bodyStart = content.toLowerCase().indexOf("<body");
  const bodyEnd = bodyStart >= 0 ? content.indexOf(">", bodyStart) : -1;
  if (bodyEnd >= 0) return content.slice(0, bodyEnd + 1) + logo + content.slice(bodyEnd + 1);
  return '<!doctype html><html><body style="margin:0;font-family:Arial,sans-serif;color:#172033">' + logo + content + '</body></html>';
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed.", safe_to_fallback: true }, 405);
  const internalKey = Deno.env.get("GMAIL_INTERNAL_API_KEY") || "";
  const supplied = req.headers.get("x-churchflow-internal-key") || "";
  if (!internalKey || supplied.length !== internalKey.length || !crypto.subtle) return json({ error: "Not authorised.", safe_to_fallback: true }, 401);
  const a = new TextEncoder().encode(supplied), b = new TextEncoder().encode(internalKey);
  const digestA = await crypto.subtle.digest("SHA-256", a), digestB = await crypto.subtle.digest("SHA-256", b);
  const left = new Uint8Array(digestA), right = new Uint8Array(digestB);
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left[i] ^ right[i];
  if (mismatch !== 0) return json({ error: "Not authorised.", safe_to_fallback: true }, 401);

  let stage = "initialization";
  try {
    stage = "configuration";
    const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const encryptionKey = Deno.env.get("GMAIL_TOKEN_ENCRYPTION_KEY"), clientId = Deno.env.get("GMAIL_OAUTH_CLIENT_ID"), clientSecret = Deno.env.get("GMAIL_OAUTH_CLIENT_SECRET");
    if (!url || !service || !encryptionKey || !clientId || !clientSecret) return json({ error: "Gmail sender is not configured.", safe_to_fallback: true }, 503);

    stage = "request_validation";
    const body = await req.json();
    const to = String(body.to || "").trim(), subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim(), html = withChurchFlowBranding(String(body.html || ""));
    const replyTo = String(body.reply_to || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || subject.length < 1 || subject.length > 180 || html.length > 50000 || !html) return json({ error: "Invalid email content.", safe_to_fallback: true }, 400);
    if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) return json({ error: "Invalid reply-to address.", safe_to_fallback: true }, 400);

    stage = "gmail_connection_lookup";
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: connection, error } = await admin.from("gmail_oauth_connections").select("*").eq("singleton", true).maybeSingle();
    if (error || !connection) return json({ error: "ChurchFlow Gmail has not been connected yet.", safe_to_fallback: true }, 503);

    stage = "refresh_token_decryption";
    const rawKey = decodeEncryptionKey(encryptionKey);
    if (rawKey.length !== 32) throw new Error("Gmail token encryption key must decode to exactly 32 bytes.");
    const aesKey = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
    const refreshToken = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(connection.iv) }, aesKey, fromB64(connection.refresh_token_ciphertext)));

    stage = "google_access_token_refresh";
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("Gmail access-token refresh failed:", tokenResponse.status, tokenData.error || "unknown");
      return json({ error: "Gmail authorization needs to be reconnected.", safe_to_fallback: true }, 503);
    }

    stage = "gmail_message_build";
    const headers = ["To: " + to, "From: " + connection.connected_email, "Subject: " + subject, "MIME-Version: 1.0", "Content-Type: text/html; charset=UTF-8"];
    if (replyTo) headers.push("Reply-To: " + replyTo);
    const raw = b64url(headers.join("\r\n") + "\r\n\r\n" + html);

    stage = "gmail_api_send";
    const sendResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST", headers: { Authorization: "Bearer " + tokenData.access_token, "Content-Type": "application/json" }, body: JSON.stringify({ raw }),
    });
    stage = "gmail_api_response";
    const result = await sendResponse.json().catch(() => ({}));
    if (!sendResponse.ok) {
      console.error("Gmail send failed:", sendResponse.status, result.error?.message || "unknown");
      return json({ error: "Gmail rejected the message.", safe_to_fallback: sendResponse.status >= 400 && sendResponse.status < 500 }, 502);
    }
    return json({ sent: true, id: result.id || null });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Gmail send endpoint failed at stage:", stage, "error type:", errorName);
    return json({
      error: "Gmail delivery failed during " + stage + " (diagnostic " + stage.toUpperCase() + ").",
      diagnostic_code: "GMAIL_" + stage.toUpperCase(),
      safe_to_fallback: false,
    }, 500);
  }
});
