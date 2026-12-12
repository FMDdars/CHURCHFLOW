import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendChurchFlowTransactionalEmail } from "../_shared/email-delivery.ts";

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const siteUrl = Deno.env.get("CHURCHFLOW_SITE_URL") || "https://fmddars.github.io/CHURCHFLOW";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const normalizeEmail = (value: unknown) => String(value || "").trim().toLowerCase();
const validRole = (value: unknown): value is "admin" | "operator" | "pastor" => value === "admin" || value === "operator" || value === "pastor";
const digest = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((part) => part.toString(16).padStart(2, "0")).join("");
};


async function composeTeamInviteEmail(teamName: string, role: string, email: string, expiresAt: string, inviteUrl: string) {
  const openAiKey = Deno.env.get("CHURCHFLOW_OPENAI_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  const geminiKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_API_KEY");
  const groqKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_API_KEY") || Deno.env.get("GROQ_API_KEY");
  const claudeKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_API_KEY") || Deno.env.get("ANTHROPIC_API_KEY");
  if (!openAiKey && !geminiKey && !groqKey && !claudeKey) throw new Error("Configure an OpenAI, Gemini, Groq or Claude key for AI invitation writing.");
  const systemPrompt = "Write a concise, friendly, professional ChurchFlow team invitation email. Return JSON with subject and body strings. Do not invent terms or dates. Explain team name, role, invited email, sign-in/verification and invitation expiry.";
  const userPrompt = JSON.stringify({ team: teamName, role, invitedEmail: email, expiresAt, acceptanceLink: inviteUrl });
  const parse = (raw: string) => {
    let draft: any;
    try { draft = JSON.parse(raw); } catch { throw new Error("AI invitation email returned invalid JSON."); }
    const subject = String(draft?.subject || "").trim().slice(0, 160);
    const body = String(draft?.body || "").trim().slice(0, 6000);
    if (!subject || !body) throw new Error("AI invitation email was incomplete.");
    return { subject, body: body + "\n\nAccept your invitation securely: " + inviteUrl };
  };
  let primaryFailure = "OpenAI is not configured.";
  if (openAiKey) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + openAiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_MODEL") || "gpt-4o-mini", temperature: 0.3,
          response_format: { type: "json_object" }, messages: [
            { role: "system", content: systemPrompt }, { role: "user", content: userPrompt },
          ] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("OpenAI HTTP " + response.status);
      return parse(data?.choices?.[0]?.message?.content || "{}");
    } catch (error) {
      primaryFailure = error instanceof Error ? error.message : "OpenAI request failed.";
      console.warn("Team invitation AI primary failed; trying Gemini backup:", primaryFailure);
    }
  }
  if (geminiKey) {
    try {
      const model = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_MODEL") || "gemini-2.5-flash";
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST", headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { responseMimeType: "application/json" } }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Gemini backup failed (HTTP " + response.status + ").");
      const raw = (data?.candidates?.[0]?.content?.parts || []).map((part: any) => String(part?.text || "")).join("\n");
      return parse(raw);
    } catch (error) {
      console.warn("Team invitation Gemini writer failed; trying Groq:", error instanceof Error ? error.message : "provider error");
    }
  }
  if (groqKey) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_MODEL") || "openai/gpt-oss-20b",
          temperature: 0.3, response_format: { type: "json_object" },
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Groq backup failed (HTTP " + response.status + ").");
      return parse(data?.choices?.[0]?.message?.content || "{}");
    } catch (error) {
      console.warn("Team invitation Groq writer failed; trying Claude:", error instanceof Error ? error.message : "provider error");
    }
  }
  if (claudeKey) {
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": claudeKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_MODEL") || "claude-haiku-4-5-20251001",
          max_tokens: 900, temperature: 0.3, system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Claude backup failed (HTTP " + response.status + ").");
      const raw = (data?.content || []).filter((part: any) => part?.type === "text").map((part: any) => String(part.text || "")).join("\\n");
      return parse(raw);
    } catch (error) {
      console.warn("Team invitation Claude writer failed:", error instanceof Error ? error.message : "provider error");
    }
  }
  throw new Error("AI invitation email failed with all configured providers. " + primaryFailure);
}
async function sendTeamInviteEmail(email: string, subject: string, body: string) {
  return await sendChurchFlowTransactionalEmail({ to: email, subject, text: body });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in to manage your ChurchFlow team." }, 401);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return reply({ error: "Your account session could not be verified." }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const action = String(body.action || "");
  const admin = createClient(url, service, { auth: { persistSession: false } });

  if (action === "accept-invitation") {
    const token = String(body.token || "");
    const email = normalizeEmail(user.email);
    if (!/^[A-Za-z0-9_-]{32,160}$/.test(token) || !email) return reply({ error: "This invitation link is invalid." }, 400);
    if (!user.email_confirmed_at) return reply({ error: "Verify your email address before accepting a team invitation." }, 403);
    const tokenHash = await digest(token);
    const { data, error } = await admin.rpc("accept_church_team_invitation", {
      p_token_hash: tokenHash,
      p_user_id: user.id,
      p_email_normalized: email,
    });
    if (error) return reply({ error: "This invitation could not be accepted. It may have expired, been revoked, or already been used." }, 409);
    if (!data?.ok) return reply({ error: data?.message || "This invitation is no longer available." }, 409);
    return reply({ accepted: true, teamId: data.teamId, teamName: data.teamName, role: data.role });
  }

  if (action === "create-team") {
    const name = String(body.name || "").trim().slice(0, 120);
    if (name.length < 2) return reply({ error: "Enter a church or organisation name (at least 2 characters)." }, 400);
    const { data: entitlement, error: entitlementError } = await admin.from("pro_entitlements")
      .select("status,expires_at").eq("user_id", user.id).maybeSingle();
    const active = entitlement?.status === "active" &&
      (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());
    if (entitlementError) return reply({ error: "Could not verify the ChurchFlow Pro subscription." }, 500);
    if (!active) return reply({ error: "An active ChurchFlow Pro subscription is required to create a team." }, 403);
    const [{ data: existing }, { data: activeMembership }] = await Promise.all([
      admin.from("church_teams").select("id").eq("owner_user_id", user.id).maybeSingle(),
      admin.from("church_team_memberships").select("id").eq("user_id", user.id).eq("status", "active").maybeSingle(),
    ]);
    if (existing || activeMembership) return reply({ error: "Your account already owns or belongs to a ChurchFlow team." }, 409);
    const { data: team, error } = await admin.from("church_teams").insert({ name, owner_user_id: user.id }).select("id,name").single();
    if (error || !team) return reply({ error: "Could not create your ChurchFlow team." }, 500);
    const { error: memberError } = await admin.from("church_team_memberships").insert({
      team_id: team.id, user_id: user.id, role: "owner", status: "active",
    });
    if (memberError) {
      await admin.from("church_teams").delete().eq("id", team.id);
      return reply({ error: "Could not finish setting up the team. Please try again." }, 500);
    }
    return reply({ created: true, team: { id: team.id, name: team.name, role: "owner" } });
  }

  const { data: membership, error: membershipError } = await admin.from("church_team_memberships")
    .select("team_id,role,status,church_teams(id,name,owner_user_id)")
    .eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (membershipError) return reply({ error: "Could not load your team membership." }, 500);
  if (!membership) {
    if (action === "list") return reply({ team: null, members: [], invitations: [] });
    return reply({ error: "You are not a member of a ChurchFlow team." }, 404);
  }
  const team = Array.isArray(membership.church_teams) ? membership.church_teams[0] : membership.church_teams;
  const isOwner = membership.role === "owner" && team?.owner_user_id === user.id;
  const isAdmin = isOwner || membership.role === "admin";

  if (action === "list") {
    const [{ data: members, error: membersError }, { data: invitations, error: invitationsError }] = await Promise.all([
      admin.from("church_team_memberships").select("user_id,role,status,joined_at").eq("team_id", membership.team_id).eq("status", "active").order("joined_at"),
      isAdmin
        ? admin.from("church_team_invitations").select("id,email_normalized,role,expires_at,created_at,accepted_at,revoked_at").eq("team_id", membership.team_id).order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (membersError || invitationsError) return reply({ error: "Could not load team details." }, 500);
    const userIds = (members || []).map((member) => member.user_id);
    const profiles = await Promise.all(userIds.map(async (id) => {
      const { data } = await admin.auth.admin.getUserById(id);
      return { id, email: data?.user?.email || "", name: data?.user?.user_metadata?.full_name || "" };
    }));
    const { data: teamEntitlement, error: teamEntitlementError } = await admin.from("pro_entitlements")
      .select("plan_id,status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
    if (teamEntitlementError) return reply({ error: "Could not verify the team's subscription." }, 500);
    const subscriptionActive = teamEntitlement?.status === "active" &&
      (!teamEntitlement.expires_at || new Date(teamEntitlement.expires_at).getTime() > Date.now());
    return reply({ team: { id: team.id, name: team.name, role: membership.role,
      subscriptionActive, planId: subscriptionActive ? teamEntitlement.plan_id : null,
      expiresAt: teamEntitlement?.expires_at || null }, members: (members || []).map((member) => ({
      ...member, email: profiles.find((profile) => profile.id === member.user_id)?.email || "",
      name: profiles.find((profile) => profile.id === member.user_id)?.name || "",
    })), invitations: invitations || [] });
  }

  if (action === "invite") {
    if (!isAdmin) return reply({ error: "Only team owners and administrators can invite members." }, 403);
    const { data: currentSubscription, error: subscriptionError } = await admin.from("pro_entitlements")
      .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
    if (subscriptionError) return reply({ error: "Could not verify the team's Pro subscription." }, 500);
    if (!currentSubscription || currentSubscription.status !== "active" ||
        (currentSubscription.expires_at && new Date(currentSubscription.expires_at).getTime() <= Date.now())) {
      return reply({ error: "An active team Pro subscription is required to invite members." }, 403);
    }
    const email = normalizeEmail(body.email);
    const role = body.role;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validRole(role)) return reply({ error: "Enter a valid email address and team role." }, 400);
    if (email === normalizeEmail(user.email)) return reply({ error: "You are already a member of this team." }, 409);
    if (role === "admin" && !isOwner) return reply({ error: "Only the team owner can invite another administrator." }, 403);
    await admin.from("church_team_invitations").update({ revoked_at: new Date().toISOString() })
      .eq("team_id", membership.team_id).eq("email_normalized", email)
      .is("accepted_at", null).is("revoked_at", null);
    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = [...tokenBytes].map((part) => part.toString(16).padStart(2, "0")).join("");
    const tokenHash = await digest(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { error } = await admin.from("church_team_invitations").insert({
      team_id: membership.team_id, email_normalized: email, role, token_hash: tokenHash,
      invited_by: user.id, expires_at: expiresAt,
    });
    if (error) return reply({ error: "Could not create the invitation. Check for an existing pending invitation." }, 409);
    const inviteUrl = new URL(siteUrl.replace(/\/$/, "") + "/account.html");
    inviteUrl.searchParams.set("teamInvite", token);

    let emailSent = false;
    let emailMessage = "Invitation was saved, but email was not sent.";
    let emailDeliveryId: string | null = null;
    try {
      const draft = await composeTeamInviteEmail(team.name, role, email, expiresAt, inviteUrl.toString());
      const sent = await sendTeamInviteEmail(email, "You're invited to join " + team.name + " on ChurchFlow · " + draft.subject, draft.body);
      emailSent = true; emailDeliveryId = String(sent?.id || "") || null;
      emailMessage = "Invitation email sent.";
    } catch (error) {
      emailMessage = error instanceof Error ? error.message : "Invitation email could not be sent.";
      console.error("ChurchFlow team invitation email failed:", emailMessage);
    }
    return reply({ invited: true, email, role, expiresAt, inviteUrl: inviteUrl.toString(), emailSent, emailMessage, emailDeliveryId });
  }

  if (action === "revoke-invitation") {
    if (!isAdmin) return reply({ error: "Only team owners and administrators can revoke invitations." }, 403);
    const invitationId = String(body.invitationId || "");
    const { data, error } = await admin.from("church_team_invitations")
      .update({ revoked_at: new Date().toISOString() }).eq("id", invitationId)
      .eq("team_id", membership.team_id).is("accepted_at", null).is("revoked_at", null).select("id").maybeSingle();
    if (error || !data) return reply({ error: "The pending invitation could not be revoked." }, 404);
    return reply({ revoked: true });
  }

  if (action === "remove-member") {
    if (!isAdmin) return reply({ error: "Only team owners and administrators can remove members." }, 403);
    const targetUserId = String(body.userId || "");
    const { data: target } = await admin.from("church_team_memberships").select("role")
      .eq("team_id", membership.team_id).eq("user_id", targetUserId).eq("status", "active").maybeSingle();
    if (!target || target.role === "owner" || targetUserId === user.id) return reply({ error: "That member cannot be removed by this action." }, 403);
    if (!isOwner && target.role !== "operator") return reply({ error: "Administrators can only remove operators." }, 403);
    const { error } = await admin.from("church_team_memberships").update({ status: "suspended" })
      .eq("team_id", membership.team_id).eq("user_id", targetUserId);
    if (error) return reply({ error: "Could not remove this member." }, 500);
    await admin.from("pro_device_activations").update({ status: "inactive", deactivated_at: new Date().toISOString() })
      .eq("user_id", targetUserId).eq("team_id", membership.team_id).eq("status", "active");
    return reply({ removed: true });
  }

  if (action === "change-role") {
    if (!isOwner) return reply({ error: "Only the team owner can change administrator roles." }, 403);
    const targetUserId = String(body.userId || "");
    const role = body.role;
    if (!validRole(role) || targetUserId === user.id) return reply({ error: "Choose admin or operator for another member." }, 400);
    const { data, error } = await admin.from("church_team_memberships").update({ role })
      .eq("team_id", membership.team_id).eq("user_id", targetUserId).eq("status", "active")
      .neq("role", "owner").select("user_id").maybeSingle();
    if (error || !data) return reply({ error: "Could not change that member's role." }, 404);
    return reply({ changed: true });
  }

  if (action === "rename-team") {
    if (!isOwner) return reply({ error: "Only the team owner can rename the team." }, 403);
    const name = String(body.name || "").trim().slice(0, 120);
    if (name.length < 2) return reply({ error: "Team name must be at least 2 characters." }, 400);
    const { error } = await admin.from("church_teams").update({ name, updated_at: new Date().toISOString() })
      .eq("id", membership.team_id);
    if (error) return reply({ error: "Could not update the team name." }, 500);
    return reply({ updated: true, name });
  }

  return reply({ error: "Unsupported team action." }, 400);
});
