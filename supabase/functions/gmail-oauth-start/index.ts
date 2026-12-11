import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://fmddars.github.io",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const digest = async (value: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const auth = req.headers.get("Authorization");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const clientId = Deno.env.get("GMAIL_OAUTH_CLIENT_ID");
    const redirectUri = Deno.env.get("GMAIL_OAUTH_REDIRECT_URI") || "https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/gmail-oauth-callback";
    const stateSecret = Deno.env.get("GMAIL_OAUTH_STATE_SECRET");
    const ownerEmail = (Deno.env.get("GMAIL_OAUTH_OWNER_EMAIL") || "churchflow.support@gmail.com").toLowerCase();
    if (!auth || !url || !anon || !service || !clientId || !stateSecret) return json({ error: "Gmail OAuth is not configured yet." }, 503);

    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data, error } = await userClient.auth.getUser();
    if (error || !data.user?.email || data.user.email.toLowerCase() !== ownerEmail || !data.user.email_confirmed_at) {
      return json({ error: "Only the verified ChurchFlow mailbox owner can connect Gmail." }, 403);
    }

    const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
    const nonce = b64url(nonceBytes);
    const payload = b64url(new TextEncoder().encode(JSON.stringify({ nonce, sub: data.user.id, iat: Math.floor(Date.now() / 1000) })));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(stateSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))));
    const state = payload + "." + signature;

    const admin = createClient(url, service, { auth: { persistSession: false } });
    await admin.from("gmail_oauth_states").delete().lt("expires_at", new Date().toISOString());
    const { error: insertError } = await admin.from("gmail_oauth_states").insert({
      nonce_hash: await digest(nonce), user_id: data.user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) return json({ error: "A secure Gmail authorization session could not be created." }, 500);

    const params = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code",
      scope: "https://www.googleapis.com/auth/gmail.send openid email",
      access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    });
    return json({ authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
  } catch (error) {
    console.error("Gmail OAuth start failed:", error);
    return json({ error: "Could not start Gmail authorization." }, 500);
  }
});
