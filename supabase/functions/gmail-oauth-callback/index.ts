import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const html = (message: string, status = 200) => new Response("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>ChurchFlow Gmail setup</title></head><body style=\"font:16px system-ui;max-width:620px;margin:12vh auto;padding:24px;color:#172033\"><h1>ChurchFlow Gmail setup</h1><p>" + message + "</p><p>You can close this page after reading the result.</p></body></html>", { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
const fromB64url = (value: string) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/g, "");
  if (!/^[A-Za-z0-9+/]*$/.test(normalized) || normalized.length % 4 === 1) throw new Error("Invalid Base64URL value.");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
};
const decodeEncryptionKey = (value: string) => {
  const normalized = value.trim();
  if (/^[0-9a-fA-F]{64}$/.test(normalized)) {
    return Uint8Array.from(normalized.match(/.{2}/g)!, byte => parseInt(byte, 16));
  }
  return fromB64url(normalized);
};
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const digest = async (value: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
const hex = (bytes: Uint8Array) => [...bytes].map(v => v.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req) => {
  if (req.method !== "GET") return html("This endpoint accepts Google's authorization redirect only.", 405);
  const params = new URL(req.url).searchParams;
  if (params.get("error")) return html("Google authorization was cancelled or denied. No Gmail connection was saved.", 400);
  const code = params.get("code");
  const state = params.get("state") || "";
  if (!code || !state || state.length > 4096) return html("The authorization response is incomplete. Start the connection again from ChurchFlow.", 400);

  try {
    const [payload, signature, extra] = state.split(".");
    if (!payload || !signature || extra) return html("The authorization state is invalid. Start again from ChurchFlow.", 400);
    const stateSecret = Deno.env.get("GMAIL_OAUTH_STATE_SECRET");
    const clientId = Deno.env.get("GMAIL_OAUTH_CLIENT_ID");
    const clientSecret = Deno.env.get("GMAIL_OAUTH_CLIENT_SECRET");
    const encryptionKey = Deno.env.get("GMAIL_TOKEN_ENCRYPTION_KEY");
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const redirectUri = Deno.env.get("GMAIL_OAUTH_REDIRECT_URI") || "https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/gmail-oauth-callback";
    const ownerEmail = (Deno.env.get("GMAIL_OAUTH_OWNER_EMAIL") || "support.churchflow@gmail.com").toLowerCase();
    if (!stateSecret || !clientId || !clientSecret || !encryptionKey || !url || !service) return html("The secure Gmail connection service is not fully configured.", 503);

    const hmacKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(stateSecret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", hmacKey, fromB64url(signature), new TextEncoder().encode(payload))) return html("The authorization state could not be verified. Start again from ChurchFlow.", 400);
    const stateData = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    const now = Math.floor(Date.now() / 1000);
    if (!stateData.nonce || !Number.isInteger(stateData.iat) || stateData.iat > now + 60 || now - stateData.iat > 600) return html("The authorization session expired. Start again from ChurchFlow.", 400);

    const admin = createClient(url, service, { auth: { persistSession: false } });
    const nonceHash = await digest(stateData.nonce);
    const { data: pending, error: pendingError } = await admin.from("gmail_oauth_states")
      .select("id,expires_at,consumed_at").eq("nonce_hash", nonceHash).maybeSingle();
    if (pendingError || !pending || pending.consumed_at || new Date(pending.expires_at).getTime() < Date.now()) {
      return html("This authorization session is invalid, expired, or already used. Start again from ChurchFlow.", 400);
    }
    const { data: consumed, error: consumeError } = await admin.from("gmail_oauth_states").update({ consumed_at: new Date().toISOString() })
      .eq("id", pending.id).is("consumed_at", null).select("id").maybeSingle();
    if (consumeError || !consumed) return html("This authorization session has already been used. Start again from ChurchFlow.", 409);

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) {
      console.error("Google token exchange failed:", tokenResponse.status, tokens.error || "unknown error");
      return html("Google could not complete the authorization. Check the OAuth client and redirect URI, then try again.", 502);
    }
    if (!tokens.refresh_token) return html("Google did not return a refresh token. Revoke the ChurchFlow grant in your Google Account permissions, then start authorization again.", 502);

    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token },
    });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || String(profile.email || "").toLowerCase() !== ownerEmail) {
      return html("The Google account selected does not match the configured ChurchFlow support mailbox. No connection was saved.", 403);
    }

    const rawKey = decodeEncryptionKey(encryptionKey);
    if (rawKey.length !== 32) return html("The Gmail token encryption key must decode to exactly 32 bytes.", 503);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aesKey = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, new TextEncoder().encode(tokens.refresh_token)));
    const { error: saveError } = await admin.from("gmail_oauth_connections").upsert({
      singleton: true, connected_email: profile.email, refresh_token_ciphertext: b64(encrypted),
      iv: b64(iv), token_fingerprint: hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tokens.refresh_token)))).slice(0, 16),
      granted_scope: tokens.scope || "", connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }, { onConflict: "singleton" });
    if (saveError) {
      console.error("Encrypted Gmail connection save failed:", saveError.message);
      return html("Google authorization succeeded, but ChurchFlow could not securely save the connection. Contact ChurchFlow support.", 500);
    }
    return html("Gmail is now connected to " + ownerEmail + ". ChurchFlow stored the refresh token encrypted on the server. The token itself is never displayed here.");
  } catch (error) {
    console.error("Gmail OAuth callback failed:", error);
    return html("ChurchFlow could not finish the Gmail connection. Review the Supabase function logs and try again.", 500);
  }
});
