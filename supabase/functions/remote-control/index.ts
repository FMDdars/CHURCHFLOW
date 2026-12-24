import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization,x-client-info,apikey,content-type,x-churchflow-host-token",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const digest = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((part) => part.toString(16).padStart(2, "0")).join("");
};
const randomToken = (bytes = 32) => {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return [...value].map((part) => part.toString(16).padStart(2, "0")).join("");
};
const uuid = (value: unknown) => /^[a-f0-9-]{36}$/i.test(String(value || ""));
const active = (row: any) => row?.status === "active" &&
  (!row.expires_at || new Date(row.expires_at).getTime() > Date.now());
const allowedCommands: Record<string, Set<string>> = {
  owner: new Set(["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"]),
  admin: new Set(["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"]),
  operator: new Set(["previous","next","go-live","blackout","clear","select","service-add","service-reorder","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"]),
  pastor: new Set(["previous","next","go-live","blackout","clear","select","select-slide","go-live-slide","scripture-previous","scripture-next","scripture-open"]),
  viewer: new Set(),
};
const validCommand = (value: unknown): value is string =>
  ["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"].includes(String(value));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !anon || !service) return reply({ error: "Remote control service is not configured." }, 503);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  let body: Record<string, any>;
  try {
    const raw = await req.text();
    if (raw.length > 64 * 1024) return reply({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid object");
  } catch { return reply({ error: "Invalid request body." }, 400); }
  const action = String(body.action || "");

  // The desktop host authenticates with a random, high-entropy token stored only
  // in Electron safeStorage. The database stores only its SHA-256 digest.
  if (["host-heartbeat","host-poll","host-ack","host-unregister"].includes(action)) {
    const token = req.headers.get("x-churchflow-host-token") || "";
    if (!/^[a-f0-9]{64}$/i.test(token)) return reply({ error: "Host authentication required." }, 401);
    const { data: session, error } = await admin.from("church_remote_sessions")
      .select("id,team_id,host_user_id,host_device_id,expires_at,revoked_at")
      .eq("host_token_hash", await digest(token)).maybeSingle();
    if (error) return reply({ error: "Could not verify the presentation host." }, 500);
    if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
      return reply({ error: "This remote-control host session has expired or been revoked." }, 401);
    }
    const { data: activeDevice } = await admin.from("pro_device_activations")
      .select("status,team_id").eq("user_id", session.host_user_id).eq("device_id", session.host_device_id).maybeSingle();
    let hostMembership: any = null;
    let hostEntitlement: any = null;
    if (session.team_id) {
      const { data } = await admin.from("church_team_memberships")
        .select("team_id,church_teams(owner_user_id)").eq("team_id", session.team_id)
        .eq("user_id", session.host_user_id).eq("status", "active").maybeSingle();
      hostMembership = data;
      const hostTeam = Array.isArray(hostMembership?.church_teams) ? hostMembership.church_teams[0] : hostMembership?.church_teams;
      if (hostTeam?.owner_user_id) {
        const { data: entitlement } = await admin.from("pro_entitlements")
          .select("status,expires_at").eq("user_id", hostTeam.owner_user_id).maybeSingle();
        hostEntitlement = entitlement;
      }
    } else {
      const { data: entitlement } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", session.host_user_id).maybeSingle();
      hostEntitlement = entitlement;
    }
    if (activeDevice?.status !== "active" || activeDevice.team_id !== session.team_id ||
        (Boolean(session.team_id) && !hostMembership) || !active(hostEntitlement)) {
      await admin.from("church_remote_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", session.id);
      return reply({ error: "The host device, team membership or Pro entitlement is no longer active." }, 403);
    }
    const now = new Date().toISOString();
    if (action === "host-heartbeat") {
      const { error: updateError } = await admin.from("church_remote_sessions")
        .update({ host_last_seen_at: now, last_seen_at: now }).eq("id", session.id);
      if (updateError) return reply({ error: "Could not update host status." }, 500);
      return reply({ ok: true, serverTime: now });
    }
    if (action === "host-poll") {
      const snapshot = body.state && typeof body.state === "object" && !Array.isArray(body.state) ? body.state : {};
      const safeState = {
        liveTitle: String(snapshot.liveTitle || "").slice(0,160),
        liveIndex: Math.max(0,Math.min(10000,Number(snapshot.liveIndex)||0)),
        slideCount: Math.max(0,Math.min(10000,Number(snapshot.slideCount)||0)),
        liveBlank: Boolean(snapshot.liveBlank),
        liveCleared: Boolean(snapshot.liveCleared),
        livePreview: typeof snapshot.livePreview === "string" && snapshot.livePreview.length <= 48_000 && /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(snapshot.livePreview) ? snapshot.livePreview : "",
        selectedTitle: String(snapshot.selectedTitle || "").slice(0,160),
        selectedId: String(snapshot.selectedId || "").slice(0,100),
        slideIndex: Math.max(0,Math.min(10000,Number(snapshot.slideIndex)||0)),
        items: Array.isArray(snapshot.items) ? snapshot.items.slice(0,15).map((item:any)=>({id:String(item.id||"").slice(0,100),title:String(item.title||"").slice(0,160),type:String(item.type||"song").slice(0,30),slideCount:Math.max(0,Number(item.slideCount)||0)})) : [],
        selectedSlides: Array.isArray(snapshot.selectedSlides) ? snapshot.selectedSlides.slice(0,8).map((slide:any)=>({text:String(slide.text||"").slice(0,160)})) : [],
        selectedSongBody: String(snapshot.selectedSongBody||"").slice(0,4000),
        selectedSongBodyTruncated: Boolean(snapshot.selectedSongBodyTruncated),
        selectedSongStyle: snapshot.selectedSongStyle && typeof snapshot.selectedSongStyle === "object" ? snapshot.selectedSongStyle : {},
        onlineResults: Array.isArray(snapshot.onlineResults) ? snapshot.onlineResults.slice(0,6).map((item:any)=>({id:String(item.id||"").slice(0,100),title:String(item.title||"").slice(0,160),artist:String(item.artist||"").slice(0,120),provider:String(item.provider||"").slice(0,40)})) : [],
        onlineStatus: String(snapshot.onlineStatus||"").slice(0,240),
        onlinePreview: snapshot.onlinePreview && typeof snapshot.onlinePreview === "object" ? { title: String(snapshot.onlinePreview.title||"").slice(0,160), artist: String(snapshot.onlinePreview.artist||"").slice(0,120), source: String(snapshot.onlinePreview.source||"").slice(0,80) } : null,
        service: Array.isArray(snapshot.service) ? snapshot.service.slice(0,40).map((id:any)=>String(id).slice(0,100)) : [],
        serviceTruncated: Boolean(snapshot.serviceTruncated),
        outputMode: snapshot.outputMode === "lower-third" ? "lower-third" : "full",
        lines: Math.max(1,Math.min(8,Number(snapshot.lines)||4)),
        ndiActive: Boolean(snapshot.ndiActive),
        updatedAt: now
      };
      const { error: stateError } = await admin.from("church_remote_sessions")
        .update({ host_state: safeState, host_last_seen_at: now, last_seen_at: now }).eq("id", session.id);
      if (stateError) return reply({ error: "Could not update presentation status." }, 500);
      const { data, error: pollError } = await admin.from("church_remote_commands")
        .select("id,command,payload,issued_at,expires_at")
        .eq("session_id", session.id).is("consumed_at", null)
        .gt("expires_at", now).order("issued_at", { ascending: true }).limit(20);
      if (pollError) return reply({ error: "Could not retrieve remote commands." }, 500);
      return reply({ commands: data || [], serverTime: now });
    }
    if (action === "host-ack") {
      const commandId = String(body.commandId || "");
      if (!uuid(commandId)) return reply({ error: "Invalid command reference." }, 400);
      const { data, error: ackError } = await admin.from("church_remote_commands")
        .update({ consumed_at: now, acknowledged_by: session.host_user_id, result: body.result && typeof body.result === "object" ? body.result : {} })
        .eq("id", commandId).eq("session_id", session.id).is("consumed_at", null)
        .gt("expires_at", now).select("id").maybeSingle();
      if (ackError || !data) return reply({ error: "Command is expired, already acknowledged, or unavailable." }, 409);
      return reply({ acknowledged: true });
    }
    await admin.from("church_remote_sessions").update({ revoked_at: now }).eq("id", session.id);
    return reply({ revoked: true });
  }

  // All browser and desktop account operations require a verified Supabase user.
  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply({ error: "Sign in to ChurchFlow Pro first." }, 401);
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return reply({ error: "Your account session could not be verified." }, 401);

  if (action === "host-register") {
    const deviceId = String(body.deviceId || "");
    if (!uuid(deviceId)) return reply({ error: "Invalid activated computer." }, 400);
    const { data: device, error: deviceError } = await admin.from("pro_device_activations")
      .select("status,team_id").eq("user_id", user.id).eq("device_id", deviceId).maybeSingle();
    if (deviceError) return reply({ error: "Could not verify this computer's activation." }, 500);
    if (device?.status !== "active") return reply({ error: "An active ChurchFlow Pro computer is required." }, 403);

    const teamId = device.team_id || null;
    let entitlement: any = null;
    if (teamId) {
      const { data: membership, error: memberError } = await admin.from("church_team_memberships")
        .select("team_id,role,church_teams(owner_user_id)")
        .eq("team_id", teamId).eq("user_id", user.id).eq("status", "active").maybeSingle();
      if (memberError) return reply({ error: "Could not verify team membership." }, 500);
      const team = Array.isArray(membership?.church_teams) ? membership.church_teams[0] : membership?.church_teams;
      if (!membership || !team?.owner_user_id || !["owner","admin"].includes(membership.role)) {
        return reply({ error: "Only a team owner or administrator can register a team presentation host." }, 403);
      }
      const { data, error: entitlementError } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", team.owner_user_id).maybeSingle();
      if (entitlementError) return reply({ error: "Could not verify the team's Pro entitlement." }, 500);
      entitlement = data;
    } else {
      const { data, error: entitlementError } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", user.id).maybeSingle();
      if (entitlementError) return reply({ error: "Could not verify your Pro entitlement." }, 500);
      entitlement = data;
    }
    if (!active(entitlement)) return reply({ error: "An active ChurchFlow Pro entitlement is required." }, 403);

    const hostToken = randomToken();
    const pairingCode = randomToken(4).slice(0, 8);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const pairingExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { data: created, error: createError } = await admin.from("church_remote_sessions").insert({
      team_id: teamId, host_user_id: user.id, host_device_id: deviceId,
      host_token_hash: await digest(hostToken), pairing_code_hash: await digest(pairingCode),
      pairing_expires_at: pairingExpiresAt, expires_at: expiresAt,
    }).select("id,expires_at").single();
    if (createError || !created) return reply({ error: "Could not register this presentation host." }, 500);
    return reply({ sessionId: created.id, hostToken, pairingCode, expiresAt, pairingExpiresAt });
  }

  if (action === "pair") {
    const code = String(body.pairingCode || "");
    const requestedRole = String(body.role || "operator");
    const name = String(body.name || "").trim().slice(0, 48);
    if (!/^[a-f0-9]{8}$/i.test(code) || !["admin","operator","pastor","viewer"].includes(requestedRole) || name.length < 1) {
      return reply({ error: "Enter a valid pairing code, role and display name." }, 400);
    }
    const { data: teamSession, error: sessionError } = await admin.from("church_remote_sessions")
      .select("id,team_id,host_user_id,expires_at,revoked_at,pairing_expires_at")
      .eq("pairing_code_hash", await digest(code)).is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()).gt("pairing_expires_at", new Date().toISOString()).maybeSingle();
    if (sessionError) return reply({ error: "Could not verify the pairing code." }, 500);
    if (!teamSession) return reply({ error: "Pairing code expired or does not belong to your account or team." }, 404);

    let roleAllowed = false;
    if (teamSession.team_id) {
      const { data: membership, error: memberError } = await admin.from("church_team_memberships")
        .select("team_id,role").eq("team_id", teamSession.team_id)
        .eq("user_id", user.id).eq("status", "active").maybeSingle();
      if (memberError) return reply({ error: "Could not verify team membership." }, 500);
      if (!membership) return reply({ error: "You are not an active member of this ChurchFlow team." }, 403);
      const membershipRole = String(membership.role);
      roleAllowed = requestedRole === "viewer" ||
        (requestedRole === "pastor" && ["owner","admin","operator","pastor"].includes(membershipRole)) ||
        (requestedRole === "operator" && ["owner","admin","operator"].includes(membershipRole)) ||
        (requestedRole === "admin" && ["owner","admin"].includes(membershipRole));
    } else {
      if (teamSession.host_user_id !== user.id) return reply({ error: "Personal Pro controllers must sign in with the host account." }, 403);
      const { data: personalEntitlement, error: personalError } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", user.id).maybeSingle();
      if (personalError) return reply({ error: "Could not verify your personal Pro entitlement." }, 500);
      roleAllowed = active(personalEntitlement);
    }
    if (!roleAllowed) return reply({ error: "Your account does not permit the requested controller role." }, 403);

    const now = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin.from("church_remote_sessions")
      .update({ pairing_code_hash: null, pairing_expires_at: null, controller_user_id: user.id, controller_role: requestedRole, last_seen_at: now })
      .eq("id", teamSession.id).eq("pairing_code_hash", await digest(code)).is("revoked_at", null)
      .gt("pairing_expires_at", now).select("id").maybeSingle();
    if (claimError || !claimed) return reply({ error: "This pairing code has already been used. Generate a new code on the host." }, 409);
    const { error: controllerError } = await admin.from("church_remote_session_controllers").upsert({
      session_id: teamSession.id, user_id: user.id, role: requestedRole, revoked_at: null,
    });
    if (controllerError) {
      await admin.from("church_remote_sessions").update({ controller_user_id: null, controller_role: null, pairing_code_hash: null }).eq("id", teamSession.id);
      return reply({ error: "Could not finish pairing this controller." }, 500);
    }
    return reply({ paired: true, sessionId: teamSession.id, role: requestedRole, name, expiresAt: teamSession.expires_at });
  }

  const sessionId = String(body.sessionId || "");
  if (!uuid(sessionId)) return reply({ error: "Invalid remote session." }, 400);
  const { data: controller, error: controllerError } = await admin.from("church_remote_session_controllers")
    .select("role,revoked_at,church_remote_sessions(id,team_id,host_user_id,expires_at,revoked_at,host_last_seen_at)")
    .eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();
  if (controllerError) return reply({ error: "Could not verify controller access." }, 500);
  const session = Array.isArray(controller?.church_remote_sessions) ? controller.church_remote_sessions[0] : controller?.church_remote_sessions;
  if (!controller || controller.revoked_at || !session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    return reply({ error: "This controller session has expired or been revoked." }, 401);
  }
  let currentMembership: any = null;
  let currentEntitlement: any = null;
  let controllerRoleStillAllowed = false;
  if (session.team_id) {
    const { data } = await admin.from("church_team_memberships")
      .select("role,church_teams(owner_user_id)").eq("team_id", session.team_id)
      .eq("user_id", user.id).eq("status", "active").maybeSingle();
    currentMembership = data;
    const currentTeam = Array.isArray(currentMembership?.church_teams) ? currentMembership.church_teams[0] : currentMembership?.church_teams;
    if (currentTeam?.owner_user_id) {
      const { data: entitlement } = await admin.from("pro_entitlements")
        .select("status,expires_at").eq("user_id", currentTeam.owner_user_id).maybeSingle();
      currentEntitlement = entitlement;
    }
    controllerRoleStillAllowed = controller.role === "viewer" ||
      (controller.role === "pastor" && ["owner","admin","operator","pastor"].includes(String(currentMembership?.role))) ||
      (controller.role === "operator" && ["owner","admin","operator"].includes(String(currentMembership?.role))) ||
      (controller.role === "admin" && ["owner","admin"].includes(String(currentMembership?.role)));
  } else if (session.host_user_id === user.id) {
    const { data: entitlement } = await admin.from("pro_entitlements")
      .select("status,expires_at").eq("user_id", user.id).maybeSingle();
    currentEntitlement = entitlement;
    controllerRoleStillAllowed = ["admin","operator","pastor","viewer"].includes(String(controller.role));
  }
  if (!active(currentEntitlement) || !controllerRoleStillAllowed) {
    await admin.from("church_remote_session_controllers").update({ revoked_at: new Date().toISOString() })
      .eq("session_id", sessionId).eq("user_id", user.id);
    return reply({ error: "Your team membership, role or Pro entitlement is no longer active." }, 403);
  }

  if (action === "command") {
    const command = body.command;
    const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload) ? body.payload : {};
    if (!validCommand(command) || !allowedCommands[controller.role]?.has(command)) return reply({ error: "Your assigned role cannot send this command." }, 403);
    if (JSON.stringify(payload).length > 8_000) return reply({ error: "Command payload is too large." }, 413);
    const now = new Date().toISOString();
    const windowStart = new Date(Date.now() - 60_000).toISOString();
    const { count: recentCommands, error: rateError } = await admin.from("church_remote_commands")
      .select("id", { count: "exact", head: true }).eq("session_id", sessionId)
      .eq("issued_by", user.id).gt("issued_at", windowStart);
    if (rateError) return reply({ error: "Could not check the remote command rate limit." }, 500);
    if ((recentCommands || 0) >= 30) return reply({ error: "Too many commands. Wait a moment and try again." }, 429);
    const { data: inserted, error: insertError } = await admin.from("church_remote_commands").insert({
      session_id: sessionId, issued_by: user.id, command, payload,
      expires_at: new Date(Date.now() + 30_000).toISOString(),
    }).select("id,issued_at,expires_at").single();
    if (insertError || !inserted) return reply({ error: "Could not queue the remote command." }, 500);
    return reply({ queued: true, commandId: inserted.id, issuedAt: inserted.issued_at, expiresAt: inserted.expires_at });
  }

  if (action === "status") {
    const { data: latest, error: stateError } = await admin.from("church_remote_sessions")
      .select("host_last_seen_at,host_state").eq("id", sessionId).maybeSingle();
    if (stateError) return reply({ error: "Could not load presentation status." }, 500);
    let activity: { command: string; issuedAt: string }[] = [];
    if (["owner", "admin", "operator", "pastor"].includes(String(controller.role))) {
      const { data: recent, error: activityError } = await admin.from("church_remote_commands")
        .select("command,issued_at").eq("session_id", sessionId)
        .order("issued_at", { ascending: false }).limit(12);
      if (activityError) return reply({ error: "Could not load controller activity." }, 500);
      activity = (recent || []).map((entry) => ({ command: String(entry.command), issuedAt: String(entry.issued_at) }));
    }
    const fullState = latest?.host_state || {};
    const role = String(controller.role || "viewer");
    // Enforce least-privilege data visibility at the relay, not just in browser UI.
    const liveOnly = {
      liveTitle: fullState.liveTitle || "",
      liveIndex: fullState.liveIndex || 0,
      slideCount: fullState.slideCount || 0,
      liveBlank: Boolean(fullState.liveBlank),
      liveCleared: Boolean(fullState.liveCleared),
      livePreview: fullState.livePreview || ""
    };
    const pastorState = {
      ...liveOnly,
      selectedTitle: fullState.selectedTitle || "",
      selectedId: fullState.selectedId || "",
      slideIndex: fullState.slideIndex || 0,
      selectedSlides: fullState.selectedSlides || [],
      scriptureControls: fullState.scriptureControls || { available: false }
    };
    const operatorState = {
      ...pastorState,
      selectedSongBody: fullState.selectedSongBody || "",
      selectedSongStyle: fullState.selectedSongStyle || {},
      onlineResults: fullState.onlineResults || [],
      onlineStatus: fullState.onlineStatus || "",
      onlinePreview: fullState.onlinePreview || null,
      items: fullState.items || [],
      service: fullState.service || [],
      lines: fullState.lines || 4,
      ndiActive: Boolean(fullState.ndiActive)
    };
    const visibleState = role === "viewer" ? liveOnly
      : role === "pastor" ? pastorState
      : role === "operator" ? operatorState
      : fullState;
    return reply({
      connected: Boolean(latest?.host_last_seen_at && Date.now() - new Date(latest.host_last_seen_at).getTime() < 15_000),
      role,
      expiresAt: session.expires_at,
      hostState: visibleState,
      activity
    });
  }

  if (action === "unpair") {
    const { error: unpairError } = await admin.from("church_remote_session_controllers")
      .update({ revoked_at: new Date().toISOString() }).eq("session_id", sessionId).eq("user_id", user.id).is("revoked_at", null);
    if (unpairError) return reply({ error: "Could not unpair this browser controller." }, 500);
    return reply({ unpaired: true });
  }

  if (action === "revoke") {
    if (session.team_id) {
      const { data: membership } = await admin.from("church_team_memberships")
        .select("role").eq("team_id", session.team_id).eq("user_id", user.id).eq("status", "active").maybeSingle();
      if (!["owner","admin"].includes(String(membership?.role))) return reply({ error: "Only team administrators can revoke a remote host." }, 403);
    } else if (session.host_user_id !== user.id) {
      return reply({ error: "Only the host account can revoke this personal remote session." }, 403);
    }
    await admin.from("church_remote_sessions").update({ revoked_at: new Date().toISOString(), revoked_by: user.id }).eq("id", sessionId);
    await admin.from("church_remote_session_controllers").update({ revoked_at: new Date().toISOString() }).eq("session_id", sessionId).is("revoked_at", null);
    return reply({ revoked: true });
  }

  return reply({ error: "Unsupported remote-control action." }, 400);
});
