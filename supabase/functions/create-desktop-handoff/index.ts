import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://churchflow.ing.ng",
  "https://www.churchflow.ing.ng",
  "https://fmddars.github.io",
]);

function corsHeadersFor(req: Request) {
  const configuredOrigin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN")?.replace(/\/$/, "");
  if (configuredOrigin) allowedOrigins.add(configuredOrigin);
  const requestOrigin = req.headers.get("Origin") || "";
  const origin = allowedOrigins.has(requestOrigin) ? requestOrigin : "https://churchflow.ing.ng";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reply(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return reply(req, { error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply(req, { error: "Sign in to your ChurchFlow account first." }, 401);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
  if (!url || !anon || !service) return reply(req, { error: "ChurchFlow account services are not configured." }, 503);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  const email = userData.user?.email;
  if (userError || !userData.user || !email) return reply(req, { error: "Your account session could not be verified." }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: personal, error: personalError } = await admin.from("pro_entitlements")
    .select("status,expires_at").eq("user_id", userData.user.id).maybeSingle();
  if (personalError) return reply(req, { error: "Could not verify your Pro licence." }, 500);
  let entitlement = personal;
  const personallyActive = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
  if (!personallyActive) {
    const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
      .select("church_teams(owner_user_id)").eq("user_id", userData.user.id).eq("status", "active").maybeSingle();
    if (membershipError) return reply(req, { error: "Could not verify your church team membership." }, 500);
    const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
    if (team?.owner_user_id) {
      const { data: teamEntitlement, error: teamError } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
      if (teamError) return reply(req, { error: "Could not verify your team's Pro subscription." }, 500);
      entitlement = teamEntitlement;
    }
  }
  const active = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
  if (!active) return reply(req, { error: "An active ChurchFlow Pro or team subscription is required." }, 403);

  // Create a single-use Supabase magic-link hash without sending an email.
  const { data: generated, error: generateError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = generated?.properties?.hashed_token;
  if (generateError || typeof tokenHash !== "string" || !tokenHash) {
    return reply(req, { error: "A secure desktop sign-in could not be prepared. Please try again." }, 503);
  }
  return reply(req, { tokenHash, expiresAt: Date.now() + 10 * 60 * 1000 });
});
