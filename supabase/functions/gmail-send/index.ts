import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderChurchFlowEmail } from "../_shared/email-template.ts";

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
const base64Utf8 = (value: string) => {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
};
const base64Lines = (value: string) => base64Utf8(value).match(/.{1,76}/g)?.join("\r\n") || "";
const b64url = (value: string) => base64Utf8(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const mimeSubject = (value: string) => {
  if (/^[\x00-\x7F]*$/.test(value)) return value;
  const chunks: string[] = [];
  let current = "";
  for (const character of value) {
    if (current && new TextEncoder().encode(current + character).length > 42) {
      chunks.push(current);
      current = character;
    } else current += character;
  }
  if (current) chunks.push(current);
  return chunks.map((chunk) => "=?UTF-8?B?" + base64Utf8(chunk) + "?=").join("\r\n ");
};
function htmlToPlainText(value: string) {
  return String(value || "")
    // Hidden preheaders are HTML-only; exclude them from text/plain to avoid
    // repeating the opening sentence in plain-text messages and previews.
    .replace(/<div\b[^>]*style="[^"]*display:none[^"]*"[^>]*>[\s\S]*?<\/div>/gi, " ")
    .replace(/<\s*(head|style|script)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/(p|div|tr|li|h[1-6])\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}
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
    const to = String(body.to || "").trim(), subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim();
    const suppliedHtml = String(body.html || "");
    const suppliedText = String(body.text || "").trim();
    const html = suppliedHtml.includes("data-churchflow-email-brand")
      ? suppliedHtml
      : renderChurchFlowEmail({ heading: subject, preheader: subject, contentHtml: suppliedHtml });
    const plainText = suppliedText || htmlToPlainText(html);
    const replyTo = String(body.reply_to || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || subject.length < 1 || subject.length > 180 || html.length > 50000 || plainText.length > 30000 || !html || !plainText) return json({ error: "Invalid email content.", safe_to_fallback: true }, 400);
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
    // Send a standards-compliant multipart/alternative message. A real
    // text/plain part improves compatibility with strict mail clients and
    // accessibility tools; the branded HTML remains the rich presentation.
    // The sender identity is the Google account verified during OAuth.
    const boundary = "churchflow_" + Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, "0")).join("");
    const headers = [
      "To: " + to,
      "From: ChurchFlow Support <" + connection.connected_email + ">",
      "Subject: " + mimeSubject(subject),
      "Date: " + new Date().toUTCString(),
      "MIME-Version: 1.0",
      "Content-Type: multipart/alternative; boundary=\"" + boundary + "\"",
    ];
    if (replyTo) headers.push("Reply-To: " + replyTo);
    const mimeBody = [
      "--" + boundary,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      base64Lines(plainText),
      "--" + boundary,
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      base64Lines(html),
      "--" + boundary + "--",
      "",
    ].join("\r\n");
    const raw = b64url(headers.join("\r\n") + "\r\n\r\n" + mimeBody);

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
