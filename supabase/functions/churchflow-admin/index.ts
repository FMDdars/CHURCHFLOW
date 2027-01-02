import { generateChurchFlowAIText, churchFlowAIProviderStatus } from "../_shared/churchflow-ai.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendChurchFlowTransactionalEmail } from "../_shared/email-delivery.ts";

const siteUrl = (Deno.env.get("CHURCHFLOW_SITE_URL") || "https://fmddars.github.io/CHURCHFLOW").replace(/\/+$/, "");
const accountUrl = siteUrl + "/account/";
const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || new URL(siteUrl).origin;
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-requested-with",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store, max-age=0" },
});
const validRoles = ["PRO_CONTROLLER", "CONTROLLER", "OPERATOR"] as const;
type AdminRole = typeof validRoles[number];
type EmailContext = { purpose: string; emailAction?: string; recipientName?: string; reason: string; timeframe?: string; facts?: string; requestedSubject?: string };
async function composeChurchFlowEmail(input: EmailContext): Promise<{ subject: string; body: string }> {
  const openAiKey = Deno.env.get("CHURCHFLOW_OPENAI_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  const geminiKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_API_KEY");
  const groqKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_API_KEY") || Deno.env.get("GROQ_API_KEY");
  const claudeKey = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_API_KEY") || Deno.env.get("ANTHROPIC_API_KEY");
  if (!openAiKey && !geminiKey && !groqKey && !claudeKey) {
    throw new Error("AI email composition is not configured. Add at least one server-side key for OpenAI, Gemini, Groq or Claude. No generic template was substituted.");
  }

  const systemPrompt = "You are ChurchFlow’s professional customer-communications writer. Compose a complete, natural email tailored to the selected email action and purpose. Return JSON with exactly two string fields: subject and body. The body must read like a real email written by a thoughtful support or product-communications team member, not a form, report, data dump, or merged list of input fields. Start with an appropriate greeting, then write a clear opening that explains why the recipient is being contacted. Weave the supplied reason and confirmed facts into well-formed paragraphs in a logical order; rewrite fragments and ALL-CAPS notes into polished prose while preserving their meaning. Include the timeframe naturally only when supplied. Explain what the information means for the recipient and give a practical next step when the supplied facts support one. Use a tone suited to the action: welcoming for onboarding, reassuring and helpful for support, clear and factual for account/licence notices, and engaging but restrained for product announcements. Do not use labels such as Details:, Reason:, Facts:, or Additional information:. Do not merely repeat the purpose as the opening. Do not invent features, benefits, policies, payment status, promises, dates, deadlines, or actions. If the supplied notes are too brief to support extra claims, write a concise but complete message without adding unsupported details. End courteously as ChurchFlow Support. Do not include a second duplicate signature. Do not mention AI or internal systems. Never invent, guess, or substitute a website, app, login, or account URL. Only include URLs explicitly supplied in confirmedFacts. Use the official ChurchFlow sign-in URL exactly as supplied in confirmedFacts. The body is plain text.";
  const userPrompt = JSON.stringify({
    purpose: input.purpose,
    selectedEmailAction: input.emailAction || "",
    recipientName: input.recipientName || "ChurchFlow customer",
    reason: input.reason,
    timeframe: input.timeframe || "Not specified",
    confirmedFacts: input.facts || "",
    requestedSubject: input.requestedSubject || "",
  });
  const parseDraft = (raw: unknown, provider: string): { subject: string; body: string } => {
    let draft: any;
    try { draft = typeof raw === "string" ? JSON.parse(raw) : raw; }
    catch { throw new Error(provider + " returned invalid JSON."); }
    const subject = String(draft?.subject || "").trim().slice(0, 180);
    const body = String(draft?.body || "").trim().slice(0, 12000).replace(new RegExp("https?://(?:www\\\\.)?app\\\\.churchflow\\\\.com(?:/[^\\\\s<]*)?", "gi"), accountUrl).replace(/app\\.churchflow\\.com/gi, accountUrl);
    if (!subject || !body) throw new Error(provider + " returned an incomplete email draft.");
    if (/^\s*(details|reason|facts|additional information)\s*:/im.test(body)) {
      throw new Error(provider + " returned a field-dump instead of a composed email.");
    }
    const roughNotes = [input.reason, input.facts].map((value) => String(value || "").trim()).filter(Boolean);
    if (roughNotes.some((note) => note.length >= 4 && /^[A-Z0-9\s!?.,'’()-]+$/.test(note) && body.includes(note))) {
      throw new Error(provider + " repeated rough notes instead of rewriting them.");
    }
    return { subject, body };
  };

  let primaryFailure = "not configured";
  if (openAiKey) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + openAiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: Deno.env.get("CHURCHFLOW_EMAIL_MODEL") || "gpt-4o-mini",
          temperature: 0.35,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        primaryFailure = "HTTP " + response.status;
        console.warn("ChurchFlow primary AI email provider failed; attempting configured backup:", primaryFailure);
      } else {
        const raw = payload?.choices?.[0]?.message?.content;
        try { return parseDraft(raw, "The primary AI email provider"); }
        catch (error) {
          primaryFailure = error instanceof Error ? error.message : "invalid response";
          console.warn("ChurchFlow primary AI email provider returned an unusable draft; attempting configured backup.");
        }
      }
    } catch (error) {
      primaryFailure = error instanceof Error ? error.name : "network error";
      console.warn("ChurchFlow primary AI email provider could not be reached; attempting configured backup:", primaryFailure);
    }
  }

  if (geminiKey) {
    try {
      const model = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GEMINI_MODEL") || "gemini-2.5-flash";
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST",
        headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error("ChurchFlow backup AI email provider failed:", response.status);
        throw new Error("backup HTTP " + response.status);
      }
      const raw = (payload?.candidates?.[0]?.content?.parts || [])
        .map((part: any) => String(part?.text || ""))
        .join("\n");
      return parseDraft(raw, "The backup AI email provider");
    } catch (error) {
      console.warn("ChurchFlow Gemini email provider could not produce a usable draft; attempting Groq fallback:", error instanceof Error ? error.name : "provider error");
    }
  }

  if (groqKey) {
    try {
      const model = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_GROQ_MODEL") || "openai/gpt-oss-20b";
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0.35,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Groq HTTP " + response.status);
      const raw = payload?.choices?.[0]?.message?.content;
      return parseDraft(raw, "The Groq backup AI provider");
    } catch (error) {
      console.error("ChurchFlow Groq email provider could not produce a usable draft:", error instanceof Error ? error.name : "provider error");
    }
  }

  if (claudeKey) {
    try {
      const model = Deno.env.get("CHURCHFLOW_EMAIL_BACKUP_CLAUDE_MODEL") || "claude-haiku-4-5-20251001";
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": claudeKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({
          model, max_tokens: 1200, temperature: 0.35, system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Claude HTTP " + response.status);
      const raw = (payload?.content || []).filter((part: any) => part?.type === "text").map((part: any) => String(part.text || "")).join("\\n");
      return parseDraft(raw, "The Claude backup AI provider");
    } catch (error) {
      console.error("ChurchFlow Claude email provider could not produce a usable draft:", error instanceof Error ? error.name : "provider error");
    }
  }

  throw new Error("AI email composition failed with all configured providers (OpenAI, Gemini, Groq and Claude). No generic template was substituted.");
}
function buildAccountStatusNotice(input: { actionLabel: string; recipientName?: string; reason: string; timeframe: string; facts: string }): { subject: string; body: string } {
  const name = String(input.recipientName || "ChurchFlow customer").trim().slice(0, 160) || "ChurchFlow customer";
  const subject = "ChurchFlow account access update";
  const body = [
    "Hello " + name + ",",
    "",
    "We are writing to let you know about a change to your ChurchFlow account.",
    "",
    "Update: " + input.actionLabel + ".",
    "Reason: " + input.reason,
    "Duration / status: " + input.timeframe,
    "",
    input.facts,
    "",
    "If you believe this action was made in error or need clarification, contact ChurchFlow Support at support.churchflow@gmail.com.",
    "",
  ].join("\n");
  return { subject, body };
}

function emailHtml(body: string) {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return "<div style='font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#172033;line-height:1.65;white-space:pre-wrap'>" + escaped + "<p style='margin-top:28px;color:#52647a'>ChurchFlow Support</p></div>";
}
async function sendChurchFlowEmail(to: string, subject: string, body: string) {
  return await sendChurchFlowTransactionalEmail({ to, subject, text: body });
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  try {

  const authorization = req.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!authorization || !url || !anon || !service) return reply({ error: "Sign in with an authorised ChurchFlow administrator account." }, 401);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData?.user || !authData.user.email_confirmed_at) {
    return reply({ error: "Your verified sign-in session could not be confirmed." }, 401);
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: access, error: accessError } = await admin.from("churchflow_admin_roles")
    .select("role,permissions").eq("user_id", authData.user.id).maybeSingle();
  if (accessError) return reply({ error: "Administrator access could not be verified." }, 503);
  if (!access || !validRoles.includes(access.role as AdminRole)) {
    return reply({ error: "This account is not authorised to access ChurchFlow administration." }, 403);
  }
  const role = access.role as AdminRole;
  const roleDefaults = role === "PRO_CONTROLLER"
    ? { viewAccounts: true, viewContactDetails: true, viewDeviceDetails: true, manageAdminRoles: true }
    : role === "CONTROLLER"
      ? { viewAccounts: true, viewContactDetails: true, viewDeviceDetails: true, manageAdminRoles: false }
      : { viewAccounts: true, viewContactDetails: false, viewDeviceDetails: false, manageAdminRoles: false };
  const savedPermissions = access.permissions && typeof access.permissions === "object" && !Array.isArray(access.permissions) ? access.permissions as Record<string, unknown> : {};
  const permissions = {
    viewAccounts: typeof savedPermissions.viewAccounts === "boolean" ? savedPermissions.viewAccounts : roleDefaults.viewAccounts,
    // Stored permission flags may only narrow a role's access, never elevate OPERATOR.
    viewContactDetails: role === "OPERATOR" ? false
      : typeof savedPermissions.viewContactDetails === "boolean" ? savedPermissions.viewContactDetails : roleDefaults.viewContactDetails,
    viewDeviceDetails: role === "OPERATOR" ? false
      : typeof savedPermissions.viewDeviceDetails === "boolean" ? savedPermissions.viewDeviceDetails : roleDefaults.viewDeviceDetails,
    manageAdminRoles: role === "PRO_CONTROLLER",
  };
  if (!permissions.viewAccounts) return reply({ error: "Your administrator role does not include account-directory access." }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const action = String(body.action || "dashboard");

  if (action === "admin-ai") {
    const prompt = String(body.prompt || "").trim();
    if (!prompt || prompt.length > 4000) return reply({ error: "Enter a question of no more than 4,000 characters." }, 400);
    const roleSummary = role === "PRO_CONTROLLER"
      ? "PRO_CONTROLLER: full platform administration, including administrator access, account controls, licence controls, support and authorised account deletion."
      : role === "CONTROLLER"
        ? "CONTROLLER: account and licence oversight plus support/contact workflows allowed by the current permission flags; cannot manage administrator roles or perform PRO_CONTROLLER-only actions."
        : "OPERATOR: account-directory read access only; no contact details, device details, role management, account enforcement, customer email or licence-changing permissions.";

    // Build a live, aggregate-only dashboard snapshot on the server. No names,
    // email addresses, user IDs, device identifiers, ticket contents or secrets
    // are sent to the model. Each optional metric follows the actor's permissions.
    const [entitlementResult, deviceResult, presenceResult, supportResult, adminRoleResult] = await Promise.all([
      admin.from("pro_entitlements").select("status,expires_at"),
      permissions.viewDeviceDetails
        ? admin.from("pro_device_activations").select("id", { count: "exact", head: true }).eq("status", "active")
        : Promise.resolve({ count: null, error: null }),
      admin.from("churchflow_account_presence").select("user_id,activity_state,last_seen_at").limit(5000),
      permissions.viewContactDetails && role !== "OPERATOR"
        ? admin.from("churchflow_support_tickets").select("id", { count: "exact", head: true }).in("status", ["new", "in_progress"])
        : Promise.resolve({ count: null, error: null }),
      role === "PRO_CONTROLLER"
        ? admin.from("churchflow_admin_roles").select("user_id", { count: "exact", head: true })
        : Promise.resolve({ count: null, error: null }),
    ]);
    let accountTotal: number | null = null;
    let verifiedTotal: number | null = null;
    let newAccounts30Days: number | null = null;
    try {
      let total = 0, verified = 0, recent = 0;
      const cutoff = Date.now() - 30 * 86400000;
      for (let page = 1; page <= 20; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const users = data?.users || [];
        total += users.length;
        for (const user of users) {
          if (user.email_confirmed_at) verified += 1;
          if (new Date(user.created_at).getTime() >= cutoff) recent += 1;
        }
        if (users.length < 1000) break;
      }
      accountTotal = total;
      verifiedTotal = verified;
      newAccounts30Days = recent;
    } catch (error) {
      console.warn("Admin AI aggregate account count unavailable:", error instanceof Error ? error.name : "lookup error");
    }
    const now = Date.now();
    const entitlements = entitlementResult.data || [];
    const activePro = entitlements.filter((item) => item.status === "active" && (!item.expires_at || new Date(item.expires_at).getTime() > now)).length;
    const expiringSoon = entitlements.filter((item) => item.status === "active" && item.expires_at
      && new Date(item.expires_at).getTime() > now && new Date(item.expires_at).getTime() <= now + 30 * 86400000).length;
    const suspendedPro = entitlements.filter((item) => item.status === "suspended").length;
    const presenceRows = presenceResult.data || [];
    const onlineUsers = new Set(presenceRows.filter((item) => {
      const seen = new Date(item.last_seen_at).getTime();
      return Number.isFinite(seen) && now - seen <= 90000;
    }).map((item) => item.user_id));
    const inUseUsers = new Set(presenceRows.filter((item) => {
      const seen = new Date(item.last_seen_at).getTime();
      return item.activity_state === "in-use" && Number.isFinite(seen) && now - seen <= 90000;
    }).map((item) => item.user_id));
    const dashboardContext = {
      generatedAt: new Date(now).toISOString(),
      totalAccounts: accountTotal,
      verifiedAccounts: verifiedTotal,
      newAccounts30Days,
      activeProAccounts: entitlementResult.error ? null : activePro,
      standardOrNonActiveAccounts: accountTotal === null || entitlementResult.error ? null : Math.max(0, accountTotal - activePro),
      expiringSoonProAccounts: entitlementResult.error ? null : expiringSoon,
      suspendedProAccounts: entitlementResult.error ? null : suspendedPro,
      activeDevices: permissions.viewDeviceDetails && !deviceResult.error ? deviceResult.count : null,
      onlineAccounts: presenceResult.error ? null : onlineUsers.size,
      inUseAccounts: presenceResult.error ? null : inUseUsers.size,
      openSupportTickets: permissions.viewContactDetails && role !== "OPERATOR" && !supportResult.error ? supportResult.count : null,
      administratorCount: role === "PRO_CONTROLLER" && !adminRoleResult.error ? adminRoleResult.count : null,
      unavailableMetrics: [
        ...(entitlementResult.error ? ["licence metrics"] : []),
        ...(permissions.viewDeviceDetails && deviceResult.error ? ["device metrics"] : []),
        ...(presenceResult.error ? ["presence metrics"] : []),
        ...(permissions.viewContactDetails && supportResult.error ? ["support metrics"] : []),
        ...(role === "PRO_CONTROLLER" && adminRoleResult.error ? ["administrator metrics"] : []),
        ...(accountTotal === null ? ["account totals"] : []),
      ],
    };
    const allowedViews = ["overview", "accounts", "admin-ai"];
    if (role === "PRO_CONTROLLER" || role === "CONTROLLER") allowedViews.push("subscriptions");
    if (role === "PRO_CONTROLLER") allowedViews.push("account-tools", "admins");
    if (permissions.viewDeviceDetails) allowedViews.push("devices");
    if (permissions.viewContactDetails && role !== "OPERATOR") allowedViews.push("support", "email");
    const systemPrompt = [
      "You are ChurchFlow Admin AI, the role-aware assistant embedded in the private administration dashboard.",
      "Return ONLY valid JSON with exactly these keys: answer (string) and actions (array).",
      "Explain dashboard features, role boundaries, safe troubleshooting and administrative procedures clearly.",
      "The authenticated administrator role is " + role + ".",
      "Effective permissions: " + JSON.stringify(permissions) + ".",
      "Role description: " + roleSummary,
      "Live aggregate dashboard snapshot (server-generated at " + dashboardContext.generatedAt + "): " + JSON.stringify(dashboardContext) + ".",
      "Use this snapshot to answer current high-level account, licence, presence, device and support-count questions only where the corresponding metric is not null. If a metric is null or listed as unavailable, say it is unavailable; do not estimate or invent it. The snapshot contains aggregate counts only, not customer identities or private record details.",
      "The only executable actions you may propose are: {type:\"refresh_dashboard\"} or {type:\"navigate_view\",view:<one allowed view>}.",
      "Allowed dashboard views for this session: " + allowedViews.join(", ") + ".",
      "Only propose an action when the administrator explicitly asks to refresh/reload the dashboard or open/navigate to a specific allowed dashboard view. Otherwise actions must be an empty array.",
      "Never propose account, licence, administrator-role, support-ticket, email, deletion, restriction, restoration, or other data-changing actions. Those workflows are not available to Admin AI.",
      "Never claim to have performed an action. Actions are proposals only and require an explicit confirmation in the dashboard.",
      "Never ask for passwords, API keys, tokens, or other credentials. Do not expose customer personal data.",
      "For permanent or destructive operations, explain that the existing dashboard workflow requires its own confirmation and reason requirements and only the authorised role can proceed.",
      "If the question requires live account-specific information, explain that you cannot inspect private customer records through this assistant and point to the relevant permitted dashboard view.",
      "Be concise, factual, and do not invent policies or capabilities."
    ].join("\\n");
    try {
      const providerStatus = churchFlowAIProviderStatus();
      if (!providerStatus.configured) return reply({ error: "ChurchFlow AI providers are not configured. An authorised administrator must configure the shared CHURCHFLOW_ASSISTANTS provider secrets." }, 503);
      const generated = await generateChurchFlowAIText(systemPrompt, prompt);
      let proposal: any;
      try {
        const cleaned = generated.text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
        proposal = JSON.parse(cleaned);
      } catch {
        proposal = { answer: generated.text, actions: [] };
      }
      const answer = String(proposal?.answer || generated.text || "").trim().slice(0, 12000);
      const actions = Array.isArray(proposal?.actions) ? proposal.actions.slice(0, 2).filter((item: any) => {
        if (!item || typeof item !== "object") return false;
        if (item.type === "refresh_dashboard") return Object.keys(item).every((key) => key === "type");
        return item.type === "navigate_view" && Object.keys(item).every((key) => key === "type" || key === "view")
          && typeof item.view === "string" && allowedViews.includes(item.view);
      }) : [];
      if (!answer) return reply({ error: "Admin AI returned an empty response. Please try again." }, 502);
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
        actor_user_id: authData.user.id,
        action: "admin-ai-shared-provider-query",
        reason: "Admin AI response and safe dashboard action proposal",
        new_status: "answered",
      });
      if (auditError) {
        console.error("ChurchFlow Admin AI query audit could not be recorded; withholding response.");
        return reply({ error: "Admin AI could not record this request securely. Please try again." }, 503);
      }
      return reply({ answer, actions, provider: generated.provider, model: generated.model, providerStatus, auditRecorded: true });
    } catch (error) {
      console.error("ChurchFlow Admin AI shared provider request failed:", error instanceof Error ? error.name : "unknown error");
      return reply({ error: "Admin AI is temporarily unavailable. Please try again later." }, 502);
    }
  }



  if (action === "admin-ai-confirm") {
    const proposal = body.proposal && typeof body.proposal === "object" ? body.proposal as Record<string, unknown> : {};
    const type = String(proposal.type || "");
    const view = String(proposal.view || "");
    const allowedViews = ["overview", "accounts", "admin-ai"];
    if (role === "PRO_CONTROLLER" || role === "CONTROLLER") allowedViews.push("subscriptions");
    if (role === "PRO_CONTROLLER") allowedViews.push("account-tools", "admins");
    if (permissions.viewDeviceDetails) allowedViews.push("devices");
    if (permissions.viewContactDetails && role !== "OPERATOR") allowedViews.push("support", "email");
    if (type === "refresh_dashboard") {
      if (Object.keys(proposal).some((key) => key !== "type")) return reply({ error: "Invalid dashboard refresh proposal." }, 400);
    } else if (type === "navigate_view") {
      if (Object.keys(proposal).some((key) => key !== "type" && key !== "view") || !allowedViews.includes(view)) {
        return reply({ error: "This dashboard view is not available to your current administrator permissions." }, 403);
      }
    } else return reply({ error: "This Admin AI action is not supported." }, 400);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: authData.user.id,
      action: "admin-ai-action-confirmed",
      reason: "Administrator explicitly confirmed a safe dashboard navigation or refresh action.",
      new_status: type === "navigate_view" ? "navigate:" + view : "refresh-dashboard",
    });
    if (auditError) return reply({ error: "The action could not be recorded, so it was not approved." }, 503);
    return reply({ approved: true, type, view: type === "navigate_view" ? view : null });
  }

  if (action === "invite-admin" || action === "grant-admin-access" || action === "set-admin-access" || action === "set-role") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can manage administrator access." }, 403);
    const reason = String(body.reason || "").trim();
    if (!reason || reason.length > 2000) return reply({ error: "A reason is required for every administrator access change." }, 400);

    if (action === "invite-admin") {
      const email = String(body.email || "").trim().toLowerCase();
      const nextRole = String(body.role || "") as AdminRole;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["PRO_CONTROLLER", "CONTROLLER", "OPERATOR"].includes(nextRole)) {
        return reply({ error: "Enter a valid email and choose PRO_CONTROLLER, CONTROLLER or OPERATOR." }, 400);
      }
      const { data: inviteLink, error: inviteError } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: siteUrl + "/admin.html" } });
      const actionLink = inviteLink?.properties?.action_link;
      if (inviteError || !inviteLink?.user || !actionLink) return reply({ error: inviteError?.message || "Administrator invitation link could not be generated." }, 502);
      let invitedEmail: any;
      try {
        const subject = "You are invited to ChurchFlow administration · " + nextRole;
        const bodyText = [
          "Hello,", "",
          "You have been invited to join the ChurchFlow administration team.", "",
          "Your assigned role is " + nextRole + ".",
          nextRole === "PRO_CONTROLLER"
            ? "This role provides full ChurchFlow administration access, including customer account management, administrator invitations and role management, Pro licence controls, support oversight, and authorised customer-account deletion. The last PRO_CONTROLLER account remains protected."
            : nextRole === "CONTROLLER"
              ? "This role provides the customer account and licence oversight permissions selected by the platform owner."
              : "This role provides the account-directory access selected by the platform owner.",
          "", "Reason for this invitation: " + reason, "",
          "To securely accept your invitation and set up your access, use this personal invitation link:",
          actionLink, "",
          "This link is issued by ChurchFlow account security and expires according to the configured invitation policy. Do not forward it to anyone else.", "",
          "If you were not expecting this invitation, you can ignore this email and contact ChurchFlow Support at support.churchflow@gmail.com.", "",
          "ChurchFlow Support",
        ].join("\\n");
        invitedEmail = await sendChurchFlowEmail(email, subject, bodyText);
      } catch (error) {
        console.error("ChurchFlow administrator invitation delivery failed:", error instanceof Error ? error.message : "unknown error");
        return reply({ error: "The secure invitation was created, but the invitation email could not be delivered. Check the configured Gmail/Mailjet sender and Edge Function logs before retrying." }, 502);
      }
      const invited = inviteLink;
      const requested = body.permissions && typeof body.permissions === "object" ? body.permissions as Record<string, unknown> : {};
      const nextPermissions = nextRole === "PRO_CONTROLLER"
        ? { viewAccounts: true, viewContactDetails: true, viewDeviceDetails: true }
        : {
          viewAccounts: requested.viewAccounts !== false,
          viewContactDetails: requested.viewContactDetails === true,
          viewDeviceDetails: requested.viewDeviceDetails === true,
        };
      const { error: roleError } = await admin.from("churchflow_admin_roles").upsert({
        user_id: invited.user.id, role: nextRole, permissions: nextPermissions,
        updated_by: authData.user.id, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (roleError) return reply({ error: "The invitation was sent, but administrator access could not be assigned. Review the invitation before retrying." }, 500);
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
        actor_user_id: authData.user.id, affected_user_id: invited.user.id,
        action: "invite-admin", reason, new_status: nextRole,
      });
      if (auditError) return reply({ error: "Administrator invitation and access were created, but audit recording failed. Contact support." }, 500);
      return reply({ invited: true, email, role: nextRole, emailSent: true, emailDeliveryId: invitedEmail?.id || null });
    }

    if (action === "grant-admin-access") {
      const targetUserId = String(body.userId || "");
      const nextRole = String(body.role || "") as AdminRole;
      if (!/^[0-9a-f-]{36}$/i.test(targetUserId) || !["PRO_CONTROLLER", "CONTROLLER", "OPERATOR"].includes(nextRole)) {
        return reply({ error: "Choose a verified account and PRO_CONTROLLER, CONTROLLER or OPERATOR role." }, 400);
      }
      if (targetUserId === authData.user.id) return reply({ error: "You cannot change your own PRO CONTROLLER access." }, 409);
      const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
      if (targetError || !target?.user?.email_confirmed_at) return reply({ error: "The selected account must exist and have a verified email." }, 404);
      const { data: existingRole } = await admin.from("churchflow_admin_roles").select("role").eq("user_id", targetUserId).maybeSingle();
      if (existingRole) return reply({ error: "This account already has administrator access. Use Edit administrator access instead." }, 409);
      const requested = body.permissions && typeof body.permissions === "object" ? body.permissions as Record<string, unknown> : {};
      const nextPermissions = nextRole === "PRO_CONTROLLER"
        ? { viewAccounts: true, viewContactDetails: true, viewDeviceDetails: true }
        : {
          viewAccounts: true,
          viewContactDetails: requested.viewContactDetails === true,
          viewDeviceDetails: requested.viewDeviceDetails === true,
        };
      const { error: grantError } = await admin.from("churchflow_admin_roles").insert({
        user_id: targetUserId, role: nextRole, permissions: nextPermissions,
        updated_by: authData.user.id,
      });
      if (grantError) return reply({ error: "Administrator access could not be assigned." }, 500);
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
        actor_user_id: authData.user.id, affected_user_id: targetUserId,
        action: "grant-admin-access", reason, new_status: nextRole,
      });
      if (auditError) return reply({ error: "Administrator access was assigned, but audit recording failed. Contact support." }, 500);
      return reply({ granted: true, email: target.user.email, role: nextRole, permissions: nextPermissions });
    }

    const targetUserId = String(body.userId || "");
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return reply({ error: "Choose a valid administrator account." }, 400);
    if (targetUserId === authData.user.id) return reply({ error: "You cannot change or revoke your own PRO CONTROLLER access." }, 409);
    const { data: existing, error: existingError } = await admin.from("churchflow_admin_roles")
      .select("role,permissions").eq("user_id", targetUserId).maybeSingle();
    if (existingError || !existing) return reply({ error: "The selected account is not an administrator." }, 404);
    if (existing.role === "PRO_CONTROLLER") return reply({ error: "PRO CONTROLLER access cannot be changed or revoked from this dashboard." }, 403);
    const { data: target } = await admin.auth.admin.getUserById(targetUserId);
    if (!target?.user) return reply({ error: "The administrator account could not be verified." }, 404);

    if (body.operation === "revoke") {
      const { error: deleteError } = await admin.from("churchflow_admin_roles").delete().eq("user_id", targetUserId);
      if (deleteError) return reply({ error: "Administrator access could not be revoked." }, 500);
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
        actor_user_id: authData.user.id, affected_user_id: targetUserId,
        action: "revoke-admin-access", reason, previous_status: existing.role, new_status: "revoked",
      });
      if (auditError) return reply({ error: "Access was revoked, but audit recording failed. Contact support." }, 500);
      return reply({ updated: true, revoked: true });
    }

    const nextRole = String(body.role || existing.role) as AdminRole;
    if (!["CONTROLLER", "OPERATOR"].includes(nextRole)) return reply({ error: "Choose CONTROLLER or OPERATOR. PRO CONTROLLER is owner-appointed." }, 400);
    const requested = body.permissions && typeof body.permissions === "object" ? body.permissions as Record<string, unknown> : {};
    for (const key of ["viewAccounts", "viewContactDetails", "viewDeviceDetails"]) {
      if (typeof requested[key] !== "boolean") return reply({ error: "Choose all three read permissions explicitly." }, 400);
    }
    const nextPermissions = {
      viewAccounts: requested.viewAccounts,
      viewContactDetails: requested.viewContactDetails,
      viewDeviceDetails: requested.viewDeviceDetails,
    };
    if (!nextPermissions.viewAccounts) return reply({ error: "At least account-directory access is required for an administrator." }, 400);
    const { error: updateError } = await admin.from("churchflow_admin_roles").update({
      role: nextRole, permissions: nextPermissions, updated_by: authData.user.id,
      updated_at: new Date().toISOString(),
    }).eq("user_id", targetUserId);
    if (updateError) return reply({ error: "Administrator permissions could not be saved." }, 500);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: authData.user.id, affected_user_id: targetUserId,
      action: "update-admin-access", reason, previous_status: existing.role,
      new_status: nextRole,
    });
    if (auditError) return reply({ error: "Permissions were updated, but audit recording failed. Contact support." }, 500);
    return reply({ updated: true, role: nextRole, permissions: nextPermissions });
  }

  if (action === "support-list") {
    if (role === "OPERATOR" || !permissions.viewContactDetails) return reply({ error: "Only administrators with customer-contact access can review support submissions." }, 403);
    const { data: tickets, error } = await admin.from("churchflow_support_tickets")
      .select("id,reference,type,subject,message,name,email,status,priority,admin_response,created_at,updated_at")
      .order("created_at", { ascending: false }).limit(500);
    if (error) return reply({ error: "Support submissions could not be loaded." }, 503);
    return reply({ tickets: tickets || [] });
  }
  if (action === "support-update") {
    if (role !== "PRO_CONTROLLER" && role !== "CONTROLLER") return reply({ error: "Only a CONTROLLER or PRO CONTROLLER can update support submissions." }, 403);
    const ticketId = String(body.ticketId || ""), status = String(body.status || ""), priority = String(body.priority || "");
    const responseText = String(body.response || "").trim(), responseTimeframe = String(body.timeframe || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !["new","in_progress","resolved","closed"].includes(status) || !["low","normal","high","urgent"].includes(priority) || responseText.length > 5000 || responseTimeframe.length > 500) return reply({ error: "Check the support update fields." }, 400);
    const { data: ticket, error: ticketError } = await admin.from("churchflow_support_tickets").select("id,email,reference,subject,message,name").eq("id",ticketId).maybeSingle();
    if (ticketError || !ticket) return reply({ error: "Support submission not found." }, 404);
    let emailSent = false, emailError: string | null = null, emailDeliveryId: string | null = null, generatedResponse = responseText;
    if (responseText) {
      try {
        const draft = await composeChurchFlowEmail({ purpose: "Reply to a ChurchFlow Support Centre ticket. Acknowledge the customer's actual issue and provide only the response guidance supplied by the administrator.", recipientName: ticket.name || "ChurchFlow customer", reason: responseText, timeframe: responseTimeframe || "No additional deadline was specified.", facts: "Ticket reference: " + ticket.reference + ". Subject: " + ticket.subject + ". Customer message: " + ticket.message + ". Ticket status after this update: " + status + ". Priority: " + priority + "." });
        generatedResponse = draft.body;
        const sent = await sendChurchFlowEmail(ticket.email, "ChurchFlow Support · " + ticket.reference + " · " + draft.subject, draft.body);
        emailSent = true; emailDeliveryId = String(sent?.id || "") || null;
      } catch (error) { emailError = error instanceof Error ? error.message : "AI email generation or delivery failed."; }
    }
    const { error: updateError } = await admin.from("churchflow_support_tickets").update({ status, priority, admin_response: generatedResponse || null, updated_at: new Date().toISOString() }).eq("id",ticketId);
    if (updateError) return reply({ error: "Support submission could not be updated." }, 500);
    return reply({ updated:true, emailSent, emailError, emailDeliveryId, generatedResponse });
  }
  if (action === "create-account" || action === "ban-account" || action === "suspend-account" || action === "restore-account") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can manage accounts." }, 403);
    const targetUserId = String(body.userId || "");
    const reason = String(body.reason || "").trim();
    const kind = String(body.kind || "");
    const durationHours = Number(body.durationHours || 0);
    if (!reason || reason.length > 2000) return reply({ error: "Enter a reason (up to 2,000 characters) before continuing." }, 400);
    if (action === "create-account") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400);
      const { data: inviteLink, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: siteUrl + "/account.html" } });
      const actionLink = inviteLink?.properties?.action_link;
      if (error || !inviteLink?.user || !actionLink) return reply({ error: error?.message || "The account invitation link could not be generated." }, 502);
      let inviteMail: any;
      try {
        const draft = await composeChurchFlowEmail({ purpose: "Invite a new customer to create and verify their ChurchFlow account. Explain that this is the account setup invitation.", recipientName: email, reason, timeframe: "Use the secure invitation link before it expires under ChurchFlow account security settings.", facts: "Secure account invitation link: " + actionLink + ". The customer must complete email verification and account setup." });
        inviteMail = await sendChurchFlowEmail(email, "Welcome to ChurchFlow · " + draft.subject, draft.body + "\\n\\nCreate your ChurchFlow account securely: " + actionLink);
      } catch (error) { return reply({ error: (error instanceof Error ? error.message : "AI invitation email failed.") + " The account invitation was not completed." }, 502); }
      const invited = inviteLink;
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({ actor_user_id: authData.user.id, affected_user_id: invited.user.id, action: "create-account-invitation", reason, new_status: "invited" });
      if (auditError) return reply({ error: "Invitation was sent, but audit recording failed. Contact support before retrying." }, 500);
      return reply({ created: true, email, emailSent: true, emailDeliveryId: inviteMail?.id || null });
    }
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return reply({ error: "Choose a valid account." }, 400);
    if (targetUserId === authData.user.id) return reply({ error: "You cannot ban or suspend your own administrator account." }, 409);
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
    if (targetError || !target?.user?.email) return reply({ error: "The selected account or its email address could not be verified." }, 404);
    if (action === "ban-account" && kind !== "temporary" && kind !== "permanent") return reply({ error: "Choose a temporary or permanent ban." }, 400);
    if (action === "ban-account" && kind === "temporary" && (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 8760)) return reply({ error: "Temporary bans must be between 1 and 8,760 hours." }, 400);
    const expiresAt = action === "ban-account" && kind === "temporary" ? new Date(Date.now() + durationHours * 3600000).toISOString() : null;
    const status = action === "restore-account" ? "active" : action === "suspend-account" ? "suspended" : kind === "temporary" ? "temporarily_banned" : "permanently_banned";
    const actionLabel = action === "restore-account" ? "Account access restored" : action === "suspend-account" ? "Account suspended" : kind === "temporary" ? "Temporary account ban" : "Permanent account ban";
    const timeframe = expiresAt ? "Temporary restriction for " + durationHours + " hours; automatically expires " + expiresAt + " UTC." : status === "permanently_banned" ? "Permanent restriction with no automatic expiry." : status === "suspended" ? "Suspension with no scheduled expiry until reviewed or restored by ChurchFlow." : "Access restored; no restriction remains.";
    let mailResult: any;
    try {
      const notice = buildAccountStatusNotice({
        actionLabel,
        recipientName: String(target.user.user_metadata?.full_name || target.user.user_metadata?.name || "ChurchFlow customer"),
        reason,
        timeframe,
        facts: "The account access change will take effect after this notice is sent. " + (expiresAt ? "The temporary restriction is scheduled to end on " + expiresAt + " UTC." : status === "active" ? "Your account access has been restored." : "This restriction has no automatic end date and must be reviewed or restored by an authorised administrator."),
      });
      mailResult = await sendChurchFlowEmail(target.user.email, notice.subject, notice.body);
    } catch (error) { return reply({ error: (error instanceof Error ? error.message : "Customer notice could not be delivered.") + " No account restriction was applied." }, 502); }
    const banDuration = status === "active" ? "none" : status === "temporarily_banned" ? durationHours + "h" : "876000h";
    const { error: authUpdateError } = await admin.auth.admin.updateUserById(targetUserId, { ban_duration: banDuration });
    if (authUpdateError) return reply({ error: "Notice email was accepted, but the account restriction could not be applied. Contact support and quote the email delivery ID." }, 502);
    const { error: controlError } = await admin.from("churchflow_account_controls").upsert({ user_id: targetUserId, status, reason, expires_at: expiresAt, actor_user_id: authData.user.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (controlError) return reply({ error: "Account restriction was applied, but its control record failed. Contact support immediately." }, 500);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({ actor_user_id: authData.user.id, affected_user_id: targetUserId, action: status, reason, duration_hours: durationHours || null, previous_status: "unknown", new_status: status, email_delivery_id: mailResult.id || null });
    if (auditError) return reply({ error: "Account restriction and notice were processed, but audit recording failed. Contact support immediately." }, 500);
    return reply({ updated: true, emailSent: true, emailDeliveryId: mailResult.id || null, status, expiresAt });
  }


  if (action === "set-pro-access") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can suspend or restore Pro feature access." }, 403);
    const targetUserId = String(body.userId || "");
    const nextStatus = String(body.status || "");
    const reason = String(body.reason || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return reply({ error: "Choose a valid customer account." }, 400);
    if (targetUserId === authData.user.id) return reply({ error: "You cannot suspend or change your own administrator account's Pro access here." }, 409);
    if (nextStatus !== "active" && nextStatus !== "suspended") return reply({ error: "Choose suspend or restore Pro access." }, 400);
    if (!reason || reason.length > 2000) return reply({ error: "A reason is required for every Pro access change." }, 400);
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
    if (targetError || !target?.user?.email || !target.user.email_confirmed_at) return reply({ error: "The selected account must have a verified email address." }, 404);
    const { data: entitlement, error: entitlementError } = await admin.from("pro_entitlements")
      .select("user_id,plan_id,status,starts_at,expires_at,provider_subscription_code,source_order_id")
      .eq("user_id", targetUserId).maybeSingle();
    if (entitlementError) return reply({ error: "The current Pro entitlement could not be loaded." }, 503);
    if (!entitlement) return reply({ error: "This account has no Pro entitlement to manage." }, 404);
    if (nextStatus === "suspended" && entitlement.status !== "active") return reply({ error: "Only an active Pro entitlement can be suspended." }, 409);
    if (nextStatus === "active" && entitlement.status !== "suspended") return reply({ error: "This Pro entitlement is not suspended." }, 409);
    if (nextStatus === "active" && entitlement.expires_at && new Date(entitlement.expires_at).getTime() <= Date.now()) {
      return reply({ error: "This subscription has expired. Use the normal renewal or an authorised complimentary Pro grant; restoring a suspension cannot extend its paid term." }, 409);
    }
    const actionLabel = nextStatus === "suspended" ? "ChurchFlow Pro feature access suspended" : "ChurchFlow Pro feature access restored";
    const timeframe = entitlement.expires_at ? "The recorded subscription expiry remains " + entitlement.expires_at + " UTC." : "The entitlement has no scheduled expiry.";
    let mailResult: any;
    try {
      const notice = buildAccountStatusNotice({
        actionLabel,
        recipientName: String(target.user.user_metadata?.full_name || target.user.user_metadata?.name || "ChurchFlow customer"),
        reason,
        timeframe,
        facts: "Pro entitlement status: " + nextStatus + ". Plan: " + String(entitlement.plan_id || "ChurchFlow Pro") + ". This changes Pro feature access only; ChurchFlow account sign-in and payment records are unchanged. The original subscription expiry and payment references are preserved.",
      });
      mailResult = await sendChurchFlowEmail(target.user.email, notice.subject, notice.body);
    } catch (error) { return reply({ error: (error instanceof Error ? error.message : "Customer notice could not be delivered.") + " No Pro access change was applied." }, 502); }
    const { error: updateError } = await admin.from("pro_entitlements")
      .update({ status: nextStatus, updated_at: new Date().toISOString() }).eq("user_id", targetUserId);
    if (updateError) return reply({ error: "The notice was accepted, but Pro access could not be updated. Contact support and quote the email delivery ID." }, 500);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: authData.user.id, affected_user_id: targetUserId,
      action: nextStatus === "suspended" ? "suspend-pro-access" : "restore-pro-access",
      reason, previous_status: entitlement.status, new_status: nextStatus, email_delivery_id: mailResult?.id || null,
    });
    if (auditError) return reply({ updated: true, emailSent: true, status: nextStatus, warning: "Pro access was updated and the notice was accepted, but the audit entry could not be saved. Contact support immediately." }, 200);
    return reply({ updated: true, emailSent: true, emailDeliveryId: mailResult?.id || null, status: nextStatus, expiresAt: entitlement.expires_at });
  }

  if (action === "grant-pro-access") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can grant complimentary Pro access." }, 403);
    const targetUserId = String(body.userId || "");
    const reason = String(body.reason || "").trim();
    const durationDays = Number(body.durationDays);
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return reply({ error: "Choose a valid customer account." }, 400);
    if (targetUserId === authData.user.id) return reply({ error: "Choose the beneficiary account; self-grants are not available here." }, 409);
    if (!reason || reason.length > 2000) return reply({ error: "A reason is required for every complimentary Pro grant." }, 400);
    if (!Number.isInteger(durationDays) || durationDays < 0 || durationDays > 3650) return reply({ error: "Choose 0 for lifetime access or a whole number from 1 to 3,650 days." }, 400);
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
    if (targetError || !target?.user?.email || !target.user.email_confirmed_at) {
      return reply({ error: "The beneficiary must have an existing account with a verified email address." }, 404);
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const requestedExpiry = durationDays === 0 ? null : new Date(now.getTime() + durationDays * 86400000).toISOString();
    const { data: previous, error: previousError } = await admin.from("pro_entitlements")
      .select("plan_id,status,starts_at,expires_at,provider_subscription_code,source_order_id")
      .eq("user_id", targetUserId).maybeSingle();
    if (previousError) return reply({ error: "The beneficiary's current Pro entitlement could not be checked." }, 503);
    const previousActive = previous?.status === "active" && (!previous.expires_at || new Date(previous.expires_at).getTime() > now.getTime());
    let finalExpiry = requestedExpiry;
    if (previousActive && (!previous.expires_at || !requestedExpiry)) finalExpiry = null;
    else if (previousActive && previous.expires_at && requestedExpiry && new Date(previous.expires_at).getTime() > new Date(requestedExpiry).getTime()) finalExpiry = previous.expires_at;
    const nextPlan = previousActive ? previous.plan_id : (durationDays === 0 ? "lifetime" : "monthly");
    const nextEntitlement = { user_id: targetUserId, plan_id: nextPlan, status: "active", starts_at: previousActive ? previous.starts_at : nowIso,
      expires_at: finalExpiry, provider_subscription_code: previousActive ? previous.provider_subscription_code : null,
      source_order_id: previousActive ? previous.source_order_id : null, updated_at: nowIso };
    const { error: entitlementError } = await admin.from("pro_entitlements").upsert(nextEntitlement, { onConflict: "user_id" });
    if (entitlementError) return reply({ error: "Complimentary Pro access could not be applied." }, 500);
    const expiryLabel = finalExpiry ? "until " + new Date(finalExpiry).toUTCString() : "with no scheduled expiry (lifetime access)";
    let mailResult: any;
    try {
      const draft = await composeChurchFlowEmail({ purpose: "Notify a customer that ChurchFlow Pro access has been granted. Clearly state the plan, exact access duration and reason. Explain how to sign in and access Pro.", recipientName: String(target.user.user_metadata?.full_name || "ChurchFlow customer"), reason, timeframe: finalExpiry ? "Complimentary access expires " + finalExpiry + " UTC." : "Lifetime access; no scheduled expiry.", facts: "Pro access has been applied. Plan: " + nextPlan + ". Access " + expiryLabel + ". Official sign-in page: " + accountUrl + ". Use this exact URL; do not substitute another domain." });
      mailResult = await sendChurchFlowEmail(target.user.email, "ChurchFlow Pro access has been granted · " + draft.subject, draft.body);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "AI email generation or delivery failed.";
      if (previous) await admin.from("pro_entitlements").upsert({ ...previous, user_id: targetUserId, updated_at: nowIso }, { onConflict: "user_id" });
      else await admin.from("pro_entitlements").delete().eq("user_id", targetUserId);
      return reply({ error: detail + " The complimentary Pro grant was rolled back." }, 502);
    }
    const durationHours = durationDays === 0 ? null : durationDays * 24;
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: authData.user.id,
      affected_user_id: targetUserId,
      action: "grant-complimentary-pro",
      reason,
      duration_hours: durationHours,
      previous_status: previous?.status || "none",
      new_status: "active",
      email_delivery_id: mailResult.id || null,
    });
    if (auditError) return reply({ granted: true, emailSent: true, warning: "Pro access and email were completed, but the audit entry could not be saved. Contact support.", expiresAt: finalExpiry }, 200);
    return reply({ granted: true, emailSent: true, email: target.user.email, expiresAt: finalExpiry, durationDays });
  }


  const emailActionPermissions: Record<string, string[]> = {
    PRO_CONTROLLER: ["account_welcome","account_update","licence_notice","support_follow_up","product_announcement","maintenance_notice"],
    CONTROLLER: ["account_update","licence_notice","support_follow_up"],
  };
  async function resolveEmailRecipient(): Promise<{ id: string; email: string; name: string } | null> {
    const recipientUserId = String(body.recipientUserId || "");
    if (!/^[0-9a-f-]{36}$/i.test(recipientUserId)) return null;
    const { data: target, error } = await admin.auth.admin.getUserById(recipientUserId);
    if (error || !target?.user?.email || !target.user.email_confirmed_at) return null;
    return { id: recipientUserId, email: target.user.email.toLowerCase(), name: String(target.user.user_metadata?.full_name || target.user.user_metadata?.name || "ChurchFlow customer") };
  }
  if (action === "compose-email") {
    if (!emailActionPermissions[role]?.includes(String(body.emailAction || "")) || !permissions.viewContactDetails) return reply({ error: "Your administrator role or contact-data permissions do not allow this email action." }, 403);
    const reason = String(body.reason || "").trim(), timeframe = String(body.timeframe || "").trim();
    if (!reason || reason.length > 5000 || timeframe.length > 500) return reply({ error: "Enter the email reason and a valid timeframe." }, 400);
    const recipient = await resolveEmailRecipient();
    if (!recipient) return reply({ error: "Choose an existing ChurchFlow account with a verified email address." }, 404);
    try {
      const draft = await composeChurchFlowEmail({ purpose: String(body.purpose || body.emailAction).slice(0, 500), emailAction: String(body.emailAction || "").slice(0, 100), recipientName: recipient.name, reason, timeframe, facts: String(body.facts || "").slice(0, 3000), requestedSubject: String(body.subject || "").slice(0, 180) });
      return reply({ draft, recipient: { userId: recipient.id, email: recipient.email, name: recipient.name }, emailAction: String(body.emailAction) });
    } catch (error) { return reply({ error: error instanceof Error ? error.message : "AI email composition failed." }, 503); }
  }
  if (action === "send-email") {
    const emailAction = String(body.emailAction || "");
    if (!emailActionPermissions[role]?.includes(emailAction) || !permissions.viewContactDetails) return reply({ error: "Your administrator role or contact-data permissions do not allow this email action." }, 403);
    const subject = String(body.subject || "").trim(), emailBody = String(body.emailBody || "").trim(), reason = String(body.reason || "").trim();
    if (!subject || subject.length > 180 || !emailBody || emailBody.length > 12000 || !reason || reason.length > 5000) return reply({ error: "Check the subject, message and reason fields." }, 400);
    const recipient = await resolveEmailRecipient();
    if (!recipient) return reply({ error: "Choose an existing ChurchFlow account with a verified email address." }, 404);
    try {
      const sent = await sendChurchFlowEmail(recipient.email, subject, emailBody);
      const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({ actor_user_id: authData.user.id, affected_user_id: recipient.id, action: "admin-send-email:" + emailAction, reason, new_status: "email-sent", email_delivery_id: sent?.id || null });
      if (auditError) return reply({ sent: true, recipient: recipient.email, emailDeliveryId: sent?.id || null, warning: "Email was accepted by the provider, but the audit entry could not be saved. Contact support." }, 200);
      return reply({ sent: true, recipient: recipient.email, emailDeliveryId: sent?.id || null });
    } catch (error) { return reply({ error: error instanceof Error ? error.message : "Email could not be sent." }, 502); }
  }


  if (action === "delete-account") {
    if (role !== "PRO_CONTROLLER") return reply({ error: "Only a PRO CONTROLLER can permanently delete customer accounts." }, 403);
    const targetUserId = String(body.userId || "");
    const reason = String(body.reason || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return reply({ error: "Choose a valid account." }, 400);
    if (targetUserId === authData.user.id) return reply({ error: "You cannot delete the account you are currently using from the Admin Dashboard. Use the account page instead." }, 409);
    if (!reason || reason.length > 2000) return reply({ error: "A reason of no more than 2,000 characters is required." }, 400);
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
    if (targetError || !target?.user) return reply({ error: "The selected account no longer exists." }, 404);
    const { data: ownedTeams, error: teamError } = await admin.from("church_teams").select("id").eq("owner_user_id", targetUserId).limit(1);
    if (teamError) return reply({ error: "Team ownership could not be checked. No account was deleted." }, 503);
    if (ownedTeams?.length) return reply({ error: "This account owns a Church Team. Transfer team ownership to another member before deleting this account." }, 409);
    const { data: targetRole, error: targetRoleError } = await admin.from("churchflow_admin_roles").select("role").eq("user_id", targetUserId).maybeSingle();
    if (targetRoleError) return reply({ error: "Administrator access could not be checked. No account was deleted." }, 503);
    if (targetRole?.role === "PRO_CONTROLLER") {
      const { count, error: countError } = await admin.from("churchflow_admin_roles").select("user_id", { count: "exact", head: true }).eq("role", "PRO_CONTROLLER");
      if (countError || (count || 0) <= 1) return reply({ error: "The last PRO CONTROLLER account is protected and cannot be deleted." }, 409);
    }
    const targetEmail = String(target.user.email || "");
    const { error: deleteError } = await admin.auth.admin.deleteUser(targetUserId);
    if (deleteError) return reply({ error: "The account could not be deleted. " + deleteError.message }, 500);
    const { error: auditError } = await admin.from("churchflow_admin_audit_log").insert({
      actor_user_id: authData.user.id, actor_email: authData.user.email || null,
      affected_user_id: null, affected_email: targetEmail || null,
      action: "admin-delete-account", reason, previous_status: "existing", new_status: "deleted",
    });
    if (auditError) return reply({ deleted: true, email: targetEmail, warning: "The account was deleted, but the audit record could not be saved. Review the administration logs." }, 200);
    return reply({ deleted: true, email: targetEmail });
  }

  if (action !== "dashboard") return reply({ error: "Unsupported administration action." }, 400);

  const [{ data: entitlements, error: entitlementError }, { count: deviceCount, error: deviceError }, { data: adminRoles, error: rolesError }] = await Promise.all([
    admin.from("pro_entitlements").select("user_id,plan_id,status,starts_at,expires_at,updated_at"),
    admin.from("pro_device_activations").select("id", { count: "exact", head: true }).eq("status", "active"),
    role === "PRO_CONTROLLER"
      ? admin.from("churchflow_admin_roles").select("user_id,role,permissions,created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (entitlementError || deviceError || rolesError) return reply({ error: "Account overview data could not be loaded." }, 503);

  const entitlementsByUser = new Map((entitlements || []).map((item) => [item.user_id, item]));
  const users: Array<{ id: string; email?: string; created_at: string; last_sign_in_at?: string | null; email_confirmed_at?: string | null; user_metadata?: { full_name?: unknown; name?: unknown } }> = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return reply({ error: "The account directory could not be loaded." }, 503);
    users.push(...((data?.users || []) as unknown as typeof users));
    if (!data?.users || data.users.length < 1000) break;
  }

  const now = Date.now();
  const accounts: any[] = users.map((user) => {
    const entitlement = entitlementsByUser.get(user.id);
    const activePro = entitlement?.status === "active" &&
      (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > now);
    const expired = entitlement?.status === "active" && !activePro;
    const profile = {
      id: user.id,
      name: String(user.user_metadata?.full_name || user.user_metadata?.name || ""),
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at || null,
      emailVerified: Boolean(user.email_confirmed_at),
      accountType: activePro ? "PRO" : "STANDARD",
      licenceStatus: activePro ? "ACTIVE" : expired ? "EXPIRED" : entitlement?.status?.toUpperCase() || "NONE",
      plan: entitlement?.plan_id || null,
      expiresAt: entitlement?.expires_at || null,
      daysRemaining: entitlement?.expires_at ? Math.max(0, Math.ceil((new Date(entitlement.expires_at).getTime() - now) / 86400000)) : null,
    };
    if (!permissions.viewContactDetails) {
      const email = String(user.email || "");
      const parts = email.split("@");
      return { ...profile, email: parts.length === 2 ? parts[0].slice(0, 1) + "•••@" + parts[1] : "Hidden" };
    }
    return { ...profile, email: user.email || "" };
  }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const { data: presenceRows } = await admin.from("churchflow_account_presence")
    .select("user_id,client_type,activity_state,last_seen_at").order("last_seen_at", { ascending: false }).limit(5000);
  const presenceByUser = new Map<string, { status: string; lastSeenAt: string | null; activeSessions: number; clientTypes: string[] }>();
  for (const row of presenceRows || []) {
    const lastSeen = new Date(row.last_seen_at).getTime();
    const online = Number.isFinite(lastSeen) && now - lastSeen <= 90_000;
    const previous = presenceByUser.get(row.user_id) || { status: "OFFLINE", lastSeenAt: null, activeSessions: 0, clientTypes: [] };
    if (online) {
      previous.activeSessions += 1;
      if (row.activity_state === "in-use") previous.status = "IN_USE";
      else if (previous.status !== "IN_USE" && row.activity_state === "idle") previous.status = "IDLE";
      if (row.client_type && !previous.clientTypes.includes(row.client_type)) previous.clientTypes.push(row.client_type);
    }
    if (!previous.lastSeenAt || lastSeen > new Date(previous.lastSeenAt).getTime()) previous.lastSeenAt = row.last_seen_at;
    presenceByUser.set(row.user_id, previous);
  }
  for (const account of accounts) {
    const presence = presenceByUser.get(account.id) || { status: "OFFLINE", lastSeenAt: null, activeSessions: 0, clientTypes: [] };
    account.presence = presence.status;
    account.presenceLastSeenAt = presence.lastSeenAt;
    account.activeSessions = presence.activeSessions;
    account.presenceClients = presence.clientTypes;
  }

  const activeProCount = accounts.filter((item) => item.licenceStatus === "ACTIVE").length;
  const verifiedCount = accounts.filter((item) => item.emailVerified).length;
  const newAccounts = accounts.filter((item) => now - new Date(String(item.createdAt)).getTime() <= 30 * 86400000).length;
  const summary = {
    totalAccounts: accounts.length,
    activeProAccounts: activeProCount,
    standardAccounts: accounts.length - activeProCount,
    newAccounts30Days: newAccounts,
    verifiedAccounts: verifiedCount,
    activeDevices: deviceCount || 0,
    expiringSoonProAccounts: accounts.filter((item) => item.licenceStatus === "ACTIVE" && item.expiresAt && item.daysRemaining !== null && item.daysRemaining > 0 && item.daysRemaining <= 30).length,
    suspendedProAccounts: accounts.filter((item) => item.licenceStatus === "SUSPENDED").length,
    onlineAccounts: accounts.filter((item) => ["IN_USE", "IDLE"].includes(item.presence)).length,
    inUseAccounts: accounts.filter((item) => item.presence === "IN_USE").length,
  };

  const result: Record<string, unknown> = { role, permissions: {
    ...permissions,
  }, summary, accounts };
  if (permissions.viewDeviceDetails) {
    const { data: devices, error: detailsError } = await admin.from("pro_device_activations")
      .select("user_id,device_name,status,activated_at,last_seen_at")
      .eq("status", "active").order("last_seen_at", { ascending: false }).limit(500);
    if (detailsError) return reply({ error: "Device activity could not be loaded." }, 503);
    result.devices = devices || [];
  }
  if (role === "PRO_CONTROLLER") {
    const roleUsers = await Promise.all((adminRoles || []).map(async (entry) => {
      const { data } = await admin.auth.admin.getUserById(entry.user_id);
      return { userId: entry.user_id, email: data?.user?.email || "", role: entry.role, permissions: entry.permissions || {}, createdAt: entry.created_at };
    }));
    result.adminRoles = roleUsers;
  }
  return reply(result);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("churchflow-admin request failed:", detail);
    return reply({ error: "ChurchFlow administration could not complete this request. Check the Edge Function logs for the server-side error." }, 500);
  }
});
