import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://churchflow.ing.ng",
  "https://www.churchflow.ing.ng",
  "https://fmddars.github.io",
]);
const corsHeaders = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, origin: string | null = null) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const digest = async (value: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, origin);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const clientId = Deno.env.get("GMAIL_OAUTH_CLIENT_ID");
    const redirectUri = Deno.env.get("GMAIL_OAUTH_REDIRECT_URI") || "https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/gmail-oauth-callback";
    const stateSecret = Deno.env.get("GMAIL_OAUTH_STATE_SECRET");
    if (!url || !service || !clientId || !stateSecret) return json({ error: "Gmail OAuth is not configured yet." }, 503, origin);

    // No ChurchFlow user account is required. The callback independently verifies
    // the Google identity against GMAIL_OAUTH_OWNER_EMAIL before saving any token.
    const nonce = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const payload = b64url(new TextEncoder().encode(JSON.stringify({ nonce, iat: Math.floor(Date.now() / 1000) })));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(stateSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))));
    const state = payload + "." + signature;

    const admin = createClient(url, service, { auth: { persistSession: false } });
    await admin.from("gmail_oauth_states").delete().lt("expires_at", new Date().toISOString());
    const { error: insertError } = await admin.from("gmail_oauth_states").insert({
      nonce_hash: await digest(nonce), user_id: null,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) {
      console.error("Gmail OAuth state creation failed:", insertError.message);
      return json({ error: "A secure Gmail authorization session could not be created." }, 500, origin);
    }

    const params = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code",
      scope: "https://www.googleapis.com/auth/gmail.send openid email",
      access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    });
    return json({ authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() }, 200, origin);
  } catch (error) {
    console.error("Gmail OAuth start failed:", error);
    return json({ error: "Could not start Gmail authorization." }, 500, origin);
  }
});
