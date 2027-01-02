import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchVerifiedDownloadPart } from "./download-integrity.mjs";

const config = window.CHURCHFLOW_CONFIG || {};
const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
const notice = document.getElementById("accountNotice");
const authPanel = document.getElementById("authPanel");
const dashboardPanel = document.getElementById("dashboardPanel");
const signupForm = document.getElementById("signupForm");
const loginForm = document.getElementById("loginForm");
const verificationForm = document.getElementById("verificationForm");
const verificationEmail = document.getElementById("verificationEmail");
const verificationCode = document.getElementById("verificationCode");
const openVerificationForm = document.getElementById("openVerificationForm");
const planGrid = document.getElementById("planGrid");
let supabase = null;
let currentUser = null;
let prices = {};
let entitlement = null;
let hasPersonalProSubscription = false;
let verificationReturnTab = "signup";
let accountPresenceTimer = null;
let accountPresenceClientId = sessionStorage.getItem('churchflow.presence.client') || crypto.randomUUID();
sessionStorage.setItem('churchflow.presence.client', accountPresenceClientId);
let lastAccountActivityAt = Date.now();
function markAccountActivity() { lastAccountActivityAt = Date.now(); }
['pointerdown', 'keydown', 'mousemove', 'touchstart'].forEach((eventName) => document.addEventListener(eventName, markAccountActivity, { passive: true }));
async function sendAccountPresence(state) {
  if (!supabase || !currentUser) return;
  const inferredState = document.visibilityState === 'visible' && Date.now() - lastAccountActivityAt < 120000 ? 'in-use' : 'idle';
  try { await supabase.functions.invoke('account-presence', { body: { action: 'heartbeat', clientId: accountPresenceClientId, clientType: 'web', state: state || inferredState } }); } catch { /* Presence must not interrupt account or checkout workflows. */ }
}
function startAccountPresence() {
  if (accountPresenceTimer) clearInterval(accountPresenceTimer);
  if (!currentUser) return;
  sendAccountPresence();
  accountPresenceTimer = setInterval(() => sendAccountPresence(), 30000);
}
document.addEventListener('visibilitychange', () => sendAccountPresence(document.visibilityState === 'visible' ? 'in-use' : 'idle'));
window.addEventListener('focus', () => sendAccountPresence('in-use'));
window.addEventListener('blur', () => sendAccountPresence('idle'));
window.addEventListener('pagehide', () => { if (accountPresenceTimer) clearInterval(accountPresenceTimer); sendAccountPresence('offline'); });

document.getElementById("accountYear").textContent = String(new Date().getFullYear());
const invitationTokenFromUrl = new URLSearchParams(window.location.search).get("teamInvite") || "";
if (/^[A-Za-z0-9_-]{32,160}$/.test(invitationTokenFromUrl)) {
  sessionStorage.setItem("churchflow.pending-team-invite", invitationTokenFromUrl);
}

function formatAccountDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "date unavailable";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function showNotice(message, kind = "info") {
  notice.textContent = message;
  notice.dataset.kind = kind;
  notice.hidden = !message;
}

async function getFunctionErrorMessage(error, data, fallback) {
  if (typeof data?.error === "string" && data.error.trim()) return data.error.trim();

  // Supabase FunctionsHttpError keeps the non-2xx Response on error.context.
  // Read a clone so diagnostics do not consume a response another handler may need.
  const response = error?.context;
  if (response && typeof response.clone === "function") {
    try {
      const payload = await response.clone().json();
      if (typeof payload?.error === "string" && payload.error.trim()) return payload.error.trim();
      if (typeof payload?.message === "string" && payload.message.trim()) return payload.message.trim();
    } catch {
      // Fall through to a safe status-based message; never expose raw response bodies.
    }
    if (response.status === 401) return "Your sign-in session has expired. Please sign in again, then retry.";
    if (response.status === 403) return "Your account is not permitted to perform this action.";
    if (response.status === 503) return "This ChurchFlow service is temporarily unavailable or is still being configured.";
  }

  if (error?.name === "FunctionsHttpError" && response?.status) {
    return fallback + " (server returned HTTP " + response.status + ").";
  }
  return error?.message || fallback;
}

function setBusy(form, busy) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  button.disabled = busy;
  button.dataset.originalText ||= button.textContent;
  button.textContent = busy ? "Please wait…" : button.dataset.originalText;
}

function setAuthTab(tab) {
  const signup = tab === "signup";
  signupForm.hidden = !signup;
  loginForm.hidden = signup;
  if (verificationForm) verificationForm.hidden = true;
  if (openVerificationForm) openVerificationForm.hidden = false;
  document.getElementById("showSignup").classList.toggle("active", signup);
  document.getElementById("showLogin").classList.toggle("active", !signup);
}

document.getElementById("showSignup").addEventListener("click", () => setAuthTab("signup"));
document.getElementById("showLogin").addEventListener("click", () => setAuthTab("login"));

openVerificationForm?.addEventListener("click", () => {
  verificationReturnTab = document.getElementById("showSignup").classList.contains("active") ? "signup" : "login";
  document.getElementById("backToSignup").textContent = verificationReturnTab === "login" ? "Back to sign in" : "Back to create account";
  const activeEmail = verificationReturnTab === "signup"
    ? document.getElementById("signupEmail")?.value.trim()
    : document.getElementById("loginEmail")?.value.trim();
  verificationEmail.value = activeEmail;
  signupForm.hidden = true;
  loginForm.hidden = true;
  verificationForm.hidden = false;
  openVerificationForm.hidden = true;
  document.getElementById("showSignup").classList.remove("active");
  document.getElementById("showLogin").classList.add("active");
  verificationCode.focus();
});

function formatPrice(currency, minor) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(Number(minor) / 100);
}

async function loadPrices() {
  const { data, error } = await supabase.functions.invoke("get-pro-prices", { method: "GET" });
  if (error) throw error;
  prices = data?.plans || {};
  renderPlans();
}

function renderPlans() {
  const currency = "NGN";
  const currencyPlans = prices.NGN || {};
  const definitions = [
    { id: "monthly", title: "Monthly Pro", note: "30 days of ChurchFlow Pro access." },
    { id: "annual", title: "Annual Pro", note: "365 days of ChurchFlow Pro access.", featured: true },
    { id: "lifetime", title: "Lifetime Pro", note: "One payment for permanent Pro access." }
  ];
  if (!planGrid) throw new Error("The account page is missing its plan list container. Please refresh the website.");
  planGrid.replaceChildren();

  for (const plan of definitions) {
    const price = currencyPlans[plan.id];
    const card = document.createElement("article");
    card.className = "plan-card" + (plan.featured ? " featured" : "");
    const heading = document.createElement("h3");
    heading.textContent = plan.title;
    const amount = document.createElement("div");
    amount.className = "plan-price";
    amount.textContent = price ? (price.displayPrice || formatPrice(currency, price.amountMinor)) : "Not available";
    const description = document.createElement("p");
    description.className = "plan-note";
    description.textContent = plan.note;
    const action = document.createElement("button");
    action.className = "button button-primary";
    action.type = "button";
    action.textContent = hasPersonalProSubscription ? "Renew subscription" : "Choose plan";
    action.disabled = !price || !price.flutterwaveEnabled;
    action.dataset.planId = plan.id;
    if (price && !price.flutterwaveEnabled) action.textContent = "Unavailable with Flutterwave";
    const checkoutStatus = document.createElement("p");
    checkoutStatus.className = "plan-checkout-status";
    checkoutStatus.setAttribute("role", "status");
    checkoutStatus.setAttribute("aria-live", "polite");
    checkoutStatus.hidden = true;
    action.addEventListener("click", () => beginCheckout(plan.id, currency, action, checkoutStatus));
    card.append(heading, amount, description);
    if (price && plan.id !== "lifetime") {
      const renewal = document.createElement("p");
      renewal.className = "plan-note";
      renewal.textContent = "Renew manually when this access period ends.";
      card.append(renewal);
    }
    card.append(action, checkoutStatus);
    planGrid.append(card);
  }

  if (!Object.keys(currencyPlans).length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "ChurchFlow Pro prices are being configured. Checkout will become available once the official prices are published.";
    planGrid.append(empty);
  }
}

async function beginCheckout(planId, currency, button, statusElement) {
  // Keep one active checkout error visible; do not leave stale failures under every plan card.
  planGrid?.querySelectorAll(".plan-checkout-status").forEach((status) => { status.hidden = true; status.textContent = ""; });
  if (!supabase) {
    const message = "The account service is not ready. Refresh the page and sign in again.";
    showNotice(message, "error");
    statusElement.textContent = message;
    statusElement.hidden = false;
    return;
  }

  // Show progress beside the selected plan as well as in the page-level notice,
  // which may be outside the user's current scroll position.
  const originalText = button.textContent;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Connecting…";
  statusElement.textContent = "Preparing secure Flutterwave checkout…";
  statusElement.hidden = false;
  showNotice("Preparing secure Flutterwave checkout…");

  try {
    const { data, error } = await supabase.functions.invoke("create-flutterwave-checkout", {
      body: { planId, currency }
    });
    if (error || !data?.authorizationUrl) {
      const message = await getFunctionErrorMessage(error, data, "Checkout could not be started. Please try again.");
      statusElement.textContent = message;
      showNotice(message, "error");
      return;
    }
    statusElement.textContent = "Secure checkout is ready. Opening Flutterwave…";
    window.location.assign(data.authorizationUrl);
  } catch (error) {
    const message = await getFunctionErrorMessage(error, null, "Checkout could not be started. Please try again.");
    statusElement.textContent = message;
    showNotice(message, "error");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = originalText;
  }
}

function renderEntitlement() {
  const status = document.getElementById("licenceStatus");
  const details = document.getElementById("licenceDetails");
  const download = document.getElementById("downloadPro");
  const active = entitlement?.status === "active" &&
    (!entitlement.expires_at || new Date(entitlement.expires_at).getTime() > Date.now());

  status.textContent = active ? "ChurchFlow Pro is active" : "No active Pro licence";
  if (active && entitlement.expires_at) {
    details.textContent = "Your " + entitlement.plan_id + " licence is active until " +
      formatAccountDate(entitlement.expires_at) + ".";
  } else if (active) {
    details.textContent = "Your lifetime ChurchFlow Pro licence is active.";
  } else if (entitlement?.plan_id) {
    details.textContent = "Your previous Pro subscription has ended or is inactive. Select a plan below to renew access.";
  } else {
    details.textContent = "Choose a plan below to unlock ChurchFlow Pro.";
  }

  const renewalNotice = document.getElementById("licenceRenewalNotice");
  if (renewalNotice) {
    renewalNotice.hidden = true;
    renewalNotice.textContent = "";
    if (entitlement?.plan_id && entitlement.expires_at) {
      const expiryTime = new Date(entitlement.expires_at).getTime();
      if (Number.isFinite(expiryTime)) {
        const remainingMs = expiryTime - Date.now();
        const daysRemaining = Math.ceil(remainingMs / 86400000);
        if (remainingMs <= 0) {
          renewalNotice.textContent = "Your Pro subscription has expired. Renew your subscription below to restore access.";
          renewalNotice.dataset.state = "expired";
          renewalNotice.hidden = false;
        } else if (daysRemaining <= 10) {
          renewalNotice.textContent = daysRemaining <= 1
            ? "Your Pro subscription expires within 24 hours. Renew your subscription below to avoid interruption."
            : "Your Pro subscription expires in " + daysRemaining + " days. Renew your subscription below to avoid interruption.";
          renewalNotice.dataset.state = "soon";
          renewalNotice.hidden = false;
        } else {
          renewalNotice.removeAttribute("data-state");
        }
      }
    }
  }
  download.disabled = !active;
}

async function loadDashboard() {
  document.getElementById("welcomeName").textContent =
    "Welcome, " + (currentUser.user_metadata?.full_name || currentUser.email.split("@")[0]);
  document.getElementById("accountEmail").textContent = currentUser.email;

  const [{ data: entitlementData, error: entitlementError }, { data: devices, error: devicesError }] = await Promise.all([
    supabase.from("pro_entitlements").select("plan_id,status,starts_at,expires_at").maybeSingle(),
    supabase.from("pro_device_activations").select("device_id,device_name,status,activated_at,last_seen_at").order("activated_at", { ascending: false })
  ]);

  if (entitlementError) throw entitlementError;
  if (devicesError) throw devicesError;
  entitlement = entitlementData;
  hasPersonalProSubscription = Boolean(entitlementData?.plan_id && entitlementData.plan_id !== "lifetime" && entitlementData.expires_at);
  const teamState = await loadTeamState();
  if (teamState.team?.role === "owner" && teamState.team.subscriptionActive && teamState.team.expiresAt) {
    hasPersonalProSubscription = true;
  }
  if (entitlement?.status !== "active" && teamState.team?.subscriptionActive) {
    entitlement = { plan_id: teamState.team.planId, status: "active", expires_at: teamState.team.expiresAt, team_id: teamState.team.id };
  }
  renderEntitlement();
  renderDevices(devices || []);
  renderTeam(teamState);
  await loadPrices();
}

function renderDevices(devices) {
  const list = document.getElementById("deviceList");
  if (!list) throw new Error("The account page is missing its activated-devices container. Please refresh the website.");
  list.replaceChildren();
  if (!devices.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No computers have been activated yet.";
    list.append(empty);
    return;
  }
  for (const device of devices) {
    const row = document.createElement("div");
    row.className = "order-row";
    const left = document.createElement("span");
    left.textContent = device.device_name + " · " + (device.status === "active" ? "Active" : "Deactivated");
    const right = document.createElement("span");
    right.textContent = "Last used " + formatAccountDate(device.last_seen_at);
    if (device.status === "active") {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "text-action";
      action.textContent = "Deactivate";
      action.addEventListener("click", async () => {
        action.disabled = true;
        const { data, error } = await supabase.functions.invoke("deactivate-device", { body: { deviceId: device.device_id } });
        if (error || !data?.deactivated) {
          action.disabled = false;
          showNotice(data?.error || error?.message || "Could not deactivate this device.", "error");
          return;
        }
        showNotice("Device deactivated.", "success");
        await loadDashboard();
      });
      right.append(" · ", action);
    }
    row.append(left, right);
    list.append(row);
  }
}

async function teamRequest(action, extra = {}) {
  const { data, error } = await supabase.functions.invoke("team-accounts", { body: { action, ...extra } });
  if (error || data?.error) throw new Error(data?.error || error?.message || "Team request failed.");
  return data;
}

function renderTeam(teamState) {
  const section = document.querySelector(".team-account-section");
  if (section) section.hidden = Boolean(teamState?.unavailable);
  if (teamState?.unavailable) return;
  const status = document.getElementById("teamStatus");
  const createForm = document.getElementById("createTeamForm");
  const manage = document.getElementById("teamManage");
  const inviteLink = document.getElementById("teamInviteLink");
  inviteLink.hidden = true;
  if (!teamState?.team) {
    status.textContent = entitlement?.status === "active"
      ? "Your Pro subscription can create one church team."
      : "A ChurchFlow Pro subscription is required to create a team. You can still accept an invitation from another church.";
    createForm.hidden = entitlement?.status !== "active";
    manage.hidden = true;
    return;
  }
  const team = teamState.team;
  const adminRoleOption = document.querySelector('#teamInviteRole option[value="admin"]');
  if (adminRoleOption) adminRoleOption.hidden = team.role !== "owner";
  status.textContent = team.name + " · " + team.role + (team.subscriptionActive ? " · Pro subscription active" : " · Team subscription inactive");
  createForm.hidden = true;
  manage.hidden = !["owner", "admin"].includes(team.role);
  const members = document.getElementById("teamMembers");
  if (!members) { showNotice("Team member information is temporarily unavailable. The rest of your account remains accessible.", "warning"); return; }
  members.replaceChildren();
  for (const member of teamState.members || []) {
    const row = document.createElement("div");
    row.className = "order-row";
    const label = document.createElement("span");
    label.textContent = (member.name || member.email || member.user_id) + " · " + member.role;
    row.append(label);
    if (team.role === "owner" && member.role !== "owner") {
      const controls = document.createElement("span");
      const role = document.createElement("select");
      role.setAttribute("aria-label", "Role for " + (member.email || member.user_id));
      role.innerHTML = '<option value="operator">Operator</option><option value="pastor">Pastor</option><option value="admin">Administrator</option>';
      role.value = member.role;
      role.addEventListener("change", async () => {
        role.disabled = true;
        try { await teamRequest("change-role", { userId: member.user_id, role: role.value }); showNotice("Team role updated.", "success"); await loadDashboard(); }
        catch (error) { showNotice(error.message, "error"); role.disabled = false; }
      });
      controls.append(role);
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "text-action"; remove.textContent = "Remove";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try { await teamRequest("remove-member", { userId: member.user_id }); showNotice("Member removed from the team.", "success"); await loadDashboard(); }
        catch (error) { showNotice(error.message, "error"); remove.disabled = false; }
      });
      controls.append(" ", remove);
      row.append(controls);
    } else if (team.role === "admin" && member.role === "operator") {
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "text-action"; remove.textContent = "Remove";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try { await teamRequest("remove-member", { userId: member.user_id }); showNotice("Member removed from the team.", "success"); await loadDashboard(); }
        catch (error) { showNotice(error.message, "error"); remove.disabled = false; }
      });
      row.append(remove);
    }
    members.append(row);
  }
  if (!teamState.members?.length) members.textContent = "No members yet.";
  const invitations = document.getElementById("teamInvitations");
  if (!invitations) return;
  invitations.replaceChildren();
  const pending = (teamState.invitations || []).filter((item) => !item.accepted_at && !item.revoked_at && new Date(item.expires_at).getTime() > Date.now());
  for (const invite of pending) {
    const row = document.createElement("div");
    row.className = "order-row";
    const label = document.createElement("span");
    label.textContent = invite.email_normalized + " · " + invite.role + " · expires " + formatAccountDate(invite.expires_at);
    const revoke = document.createElement("button");
    revoke.type = "button"; revoke.className = "text-action"; revoke.textContent = "Revoke";
    revoke.addEventListener("click", async () => {
      revoke.disabled = true;
      try { await teamRequest("revoke-invitation", { invitationId: invite.id }); showNotice("Invitation revoked.", "success"); await loadDashboard(); }
      catch (error) { showNotice(error.message, "error"); revoke.disabled = false; }
    });
    row.append(label, revoke);
    invitations.append(row);
  }
  if (!pending.length) invitations.textContent = "No pending invitations.";
}

async function loadTeamState() {
  try { return await teamRequest("list"); }
  catch (error) {
    if (/not a member/i.test(error.message)) return { team: null, members: [], invitations: [] };
    // Keep the account dashboard usable until the team migration and Edge Function
    // have been deployed to the connected Supabase project.
    return { team: null, members: [], invitations: [], unavailable: true };
  }
}

async function acceptPendingTeamInvitation() {
  const token = new URLSearchParams(window.location.search).get("teamInvite") || sessionStorage.getItem("churchflow.pending-team-invite");
  if (!token || !currentUser) return;
  try {
    const result = await teamRequest("accept-invitation", { token });
    const url = new URL(window.location.href);
    url.searchParams.delete("teamInvite");
    window.history.replaceState({}, "", url.pathname + url.search);
    sessionStorage.removeItem("churchflow.pending-team-invite");
    showNotice("You joined " + result.teamName + " as " + result.role + ".", "success");
    await loadDashboard();
  } catch (error) {
    showNotice(error.message + " Sign in with the email address the invitation was sent to.", "error");
  }
}

document.getElementById("createTeamForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await teamRequest("create-team", { name: document.getElementById("teamName").value.trim() });
    showNotice("Your church team has been created.", "success");
    await loadDashboard();
  } catch (error) { showNotice(error.message, "error"); }
  finally { button.disabled = false; }
});

document.getElementById("teamInviteForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  const box = document.getElementById("teamInviteLink");
  try {
    const result = await teamRequest("invite", {
      email: document.getElementById("teamInviteEmail").value.trim(),
      role: document.getElementById("teamInviteRole").value
    });
    if (!box) throw new Error("The invitation link panel is unavailable. Please refresh the account page.");
    box.replaceChildren();
    const message = document.createElement("p");
    message.textContent = (result.emailSent ? "Invitation email sent to " : "Invitation created for ") + result.email + " · expires " + formatAccountDate(result.expiresAt) + ".";
    const link = document.createElement("a");
    link.href = result.inviteUrl; link.textContent = result.inviteUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
    const copy = document.createElement("button");
    copy.type = "button"; copy.className = "button button-quiet"; copy.textContent = "Copy invitation link";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(result.inviteUrl); showNotice("Invitation link copied. Send it only to the invited person.", "success"); }
      catch { showNotice("Copy was unavailable. Select and copy the invitation link above.", "error"); }
    });
    const delivery = document.createElement("p");
    delivery.textContent = result.emailSent
      ? "The invitee will receive a secure link. They must create or sign in to a ChurchFlow account using this email address, verify the email, and accept the invitation."
       : "The invitation was saved, but " + (result.emailMessage || "email delivery failed") + " Copy this link and send it to the invitee; access is granted after they sign in with this email and accept it.";
    box.append(message, delivery, link, copy); box.hidden = false;
    document.getElementById("teamInviteEmail").value = "";
    await loadDashboard();
    box.hidden = false;
    if (result.emailSent) showNotice("Invitation email sent to " + result.email + ".", "success");
    else showNotice("Invitation created, but the email was not sent. Use the secure link shown below.", "warning");
  } catch (error) { showNotice(error.message, "error"); }
  finally { button.disabled = false; }
});

async function reconcileFlutterwaveReturn() {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get("tx_ref") || params.get("reference");
  if (!reference) return;

  // Remove provider callback parameters, but preserve unrelated state such as a team invitation.
  const returnUrl = new URL(window.location.href);
  for (const key of ["tx_ref", "reference", "transaction_id", "status"]) returnUrl.searchParams.delete(key);
  window.history.replaceState({}, "", returnUrl.pathname + returnUrl.search + returnUrl.hash);

  // Never trust the provider's browser redirect status as proof of payment.
  if (!/^CFPRO_FW_[a-f0-9]{32}$/i.test(reference)) {
    showNotice("The payment reference returned by Flutterwave is invalid. No licence was activated.", "error");
    return;
  }

  showNotice("Flutterwave returned to ChurchFlow. Checking the server-verified payment status…");
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { data: order, error } = await supabase.from("pro_orders")
      .select("status,plan_id,currency,amount_minor")
      .eq("reference", reference)
      .maybeSingle();
    if (error) {
      showNotice("ChurchFlow could not check this payment yet. Your licence will activate only after server-side verification. Please refresh later.", "error");
      return;
    }
    if (!order) {
      showNotice("ChurchFlow could not find the returned payment order. No licence was activated.", "error");
      return;
    }
    if (order.status === "paid") {
      await loadDashboard();
      showNotice("Flutterwave payment confirmed by ChurchFlow. Your Pro licence is active.", "success");
      return;
    }
    if (order.status === "failed" || order.status === "refunded") {
      await loadDashboard();
      showNotice("This payment was not completed or was reversed. No active Pro licence was issued.", "error");
      return;
    }
    if (attempt < 9) await new Promise((resolve) => window.setTimeout(resolve, 2000));
  }

  await loadDashboard();
  showNotice("Payment return received, but server-side confirmation is still pending. ChurchFlow will activate your licence only after Flutterwave verification. Refresh this page later to check again.");
}

async function showDashboard(user) {
  currentUser = user;
  startAccountPresence();
  authPanel.hidden = true;
  dashboardPanel.hidden = false;
  showNotice("");
  await loadDashboard();
  await reconcileFlutterwaveReturn();
  await acceptPendingTeamInvitation();
}

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  setBusy(signupForm, true);
  const form = new FormData(signupForm);
  const { data, error } = await supabase.auth.signUp({
    email: String(form.get("email")).trim(),
    password: String(form.get("password")),
    options: {
      data: { full_name: String(form.get("name")).trim() },
      emailRedirectTo: window.location.href.split("?")[0]
    }
  });
  setBusy(signupForm, false);
  if (error) return showNotice(error.message, "error");
  if (data.session && data.user) {
    showNotice("Your account has been created and your email is verified.", "success");
    await showDashboard(data.user);
  } else {
    verificationReturnTab = "signup";
    document.getElementById("backToSignup").textContent = "Back to create account";
    verificationEmail.value = String(form.get("email")).trim();
    signupForm.hidden = true;
    loginForm.hidden = true;
    verificationForm.hidden = false;
    openVerificationForm.hidden = true;
    document.getElementById("showSignup").classList.remove("active");
    document.getElementById("showLogin").classList.add("active");
    verificationCode.focus();
    showNotice("Account created. Enter the 8-digit code sent to your email, or use the confirmation button in that email.", "success");
  }
});

verificationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  const email = verificationEmail.value.trim();
  const token = verificationCode.value.trim();
  if (!email || !/^[0-9]{8}$/.test(token)) return showNotice("Enter the email address and the complete 8-digit code.", "error");
  setBusy(verificationForm, true);
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "signup" });
  setBusy(verificationForm, false);
  if (error) return showNotice(error.message || "The verification code could not be confirmed. Check the code or request a new one.", "error");
  verificationCode.value = "";
  if (data.session && data.user) {
    showNotice("Email verified successfully. Your ChurchFlow account is ready.", "success");
    await showDashboard(data.user);
  } else {
    setAuthTab("login");
    document.getElementById("loginEmail").value = email;
    showNotice("Email verified successfully. You can now sign in with your password.", "success");
  }
});

document.getElementById("resendVerification").addEventListener("click", async () => {
  if (!supabase) return;
  const email = verificationEmail.value.trim();
  if (!email) return showNotice("Enter the email address first.", "error");
  const button = document.getElementById("resendVerification");
  button.disabled = true;
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: window.location.href.split("?")[0] } });
  button.disabled = false;
  showNotice(error ? error.message : "A new confirmation email has been requested. Use the newest 8-digit code.", error ? "error" : "success");
});

document.getElementById("backToSignup").addEventListener("click", () => setAuthTab(verificationReturnTab));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  setBusy(loginForm, true);
  const form = new FormData(loginForm);
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(form.get("email")).trim(),
    password: String(form.get("password"))
  });
  setBusy(loginForm, false);
  if (error) {
    if (/email not confirmed/i.test(error.message || "")) {
      verificationReturnTab = "login";
      document.getElementById("backToSignup").textContent = "Back to sign in";
      verificationEmail.value = String(form.get("email")).trim();
      signupForm.hidden = true;
      loginForm.hidden = true;
      verificationForm.hidden = false;
      openVerificationForm.hidden = true;
      showNotice("This email address still needs confirmation. Enter the 8-digit code from your email or request a new one.", "warning");
      return;
    }
    return showNotice(error.message, "error");
  }
  await showDashboard(data.user);
});

document.getElementById("forgotPassword").addEventListener("click", async () => {
  if (!supabase) return;
  const email = document.getElementById("loginEmail").value.trim();
  if (!email) return showNotice("Enter your email address first.", "error");
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.href.split("?")[0]
  });
  showNotice(error ? error.message : "If an account exists for that email, a password reset link has been sent.", error ? "error" : "success");
});


document.getElementById("deleteOwnAccount")?.addEventListener("click", async () => {
  if (!currentUser || !supabase) return;
  const email = String(currentUser.email || "");
  const confirmation = window.prompt("This permanently deletes your ChurchFlow account. Type DELETE to confirm:");
  if (confirmation !== "DELETE") {
    showNotice("Account deletion was cancelled.");
    return;
  }
  if (!window.confirm("Permanently delete " + email + "? Your account, Pro entitlement and device activations will be removed. This cannot be undone.")) return;
  const button = document.getElementById("deleteOwnAccount");
  const status = document.getElementById("deleteAccountStatus");
  button.disabled = true;
  status.textContent = "Deleting your account securely…";
  try {
    const { data, error } = await supabase.functions.invoke("account-self-delete", { body: {} });
    if (error || !data?.deleted) throw new Error(await getFunctionErrorMessage(error, data, "Your account could not be deleted."));
    if (accountPresenceTimer) clearInterval(accountPresenceTimer);
    accountPresenceTimer = null;
    await supabase.auth.signOut().catch(() => {});
    currentUser = null;
    entitlement = null;
    dashboardPanel.hidden = true;
    authPanel.hidden = false;
    setAuthTab("signup");
    showNotice("Your ChurchFlow account has been permanently deleted.", "success");
  } catch (error) {
    status.textContent = error.message || "Your account could not be deleted.";
    button.disabled = false;
  }
});

document.getElementById("signOut").addEventListener("click", async () => {
  await supabase.auth.signOut();
  currentUser = null;
  entitlement = null;
  dashboardPanel.hidden = true;
  authPanel.hidden = false;
  setAuthTab("login");
  showNotice("You have signed out.");
});


async function createDesktopSignInHandoff() {
  const { data, error } = await supabase.functions.invoke("create-desktop-handoff", { body: {} });
  if (error || typeof data?.tokenHash !== "string" || !/^[A-Za-z0-9_-]{20,256}$/.test(data.tokenHash) ||
      !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= Date.now()) {
    throw new Error(await getFunctionErrorMessage(error, data, "Your installer downloaded, but automatic desktop sign-in could not be prepared."));
  }
  let link = document.getElementById("openChurchFlowAfterInstall");
  if (!link) {
    link = document.createElement("a");
    link.id = "openChurchFlowAfterInstall";
    link.className = "button button-quiet";
    link.textContent = "Open ChurchFlow and sign in";
    link.style.marginInlineStart = "0.75rem";
    document.getElementById("downloadPro").insertAdjacentElement("afterend", link);
  }
  link.href = "churchflow://auth?token_hash=" + encodeURIComponent(data.tokenHash) +
    "&expires_at=" + encodeURIComponent(String(data.expiresAt));
  link.hidden = false;
  const retry = document.getElementById("retryDesktopSignIn");
  if (retry) retry.hidden = true;
  showNotice("Install ChurchFlow Pro, then select “Open ChurchFlow and sign in”. Your account will be connected without entering your password again. This one-time link expires in 10 minutes.", "success");
}

function showDesktopSignInRetry(message) {
  showNotice(message, "warning");
  let retry = document.getElementById("retryDesktopSignIn");
  if (!retry) {
    retry = document.createElement("button");
    retry.id = "retryDesktopSignIn";
    retry.type = "button";
    retry.className = "button button-quiet";
    retry.textContent = "Retry automatic sign-in";
    retry.style.marginInlineStart = "0.75rem";
    document.getElementById("downloadPro").insertAdjacentElement("afterend", retry);
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      retry.textContent = "Preparing sign-in…";
      try {
        await createDesktopSignInHandoff();
      } catch (error) {
        showNotice("Your installer is already downloaded. Automatic sign-in could not be prepared: " +
          (error.message || "Please try again."), "warning");
      } finally {
        retry.disabled = false;
        retry.textContent = "Retry automatic sign-in";
      }
    });
  }
  retry.hidden = false;
}

document.getElementById("downloadPro").addEventListener("click", async () => {
  const button = document.getElementById("downloadPro");
  // Open the native save dialog while the click still has user activation.
  // This avoids a synthetic download click after long installer fetches.
  let saveFilePromise = null;
  if (typeof window.showSaveFilePicker === "function") {
    try {
      saveFilePromise = window.showSaveFilePicker({
        suggestedName: "ChurchFlow-Pro-Setup.exe",
        types: [{ description: "ChurchFlow Pro Windows installer", accept: { "application/vnd.microsoft.portable-executable": [".exe"] } }],
      });
    } catch (error) {
      saveFilePromise = Promise.reject(error);
    }
  }

  button.disabled = true;
  button.textContent = "Preparing download…";
  let writable = null;
  try {
    const fileHandle = saveFilePromise ? await saveFilePromise : null;
    const { data, error } = await supabase.functions.invoke("request-download", { body: {} });
    if (error || !Array.isArray(data?.parts) || !data.parts.length || data.parts.length > 16 ||
        typeof data.fileName !== "string" || !/^ChurchFlow-Pro-Setup-0\.9\.\d+-x64\.exe$/.test(data.fileName) ||
        !Number.isSafeInteger(data.totalBytes) || data.totalBytes <= 0 || data.totalBytes > 536870912 ||
        !data.parts.every((part) => part && typeof part.url === "string" && /^https:\/\//i.test(part.url) &&
          /^[a-f0-9]{64}$/.test(part.sha256) && Number.isSafeInteger(part.size) && part.size > 0 && part.size <= 33554432) ||
        data.parts.reduce((total, part) => total + part.size, 0) !== data.totalBytes) {
      throw new Error(await getFunctionErrorMessage(error, data, "Your download could not be prepared."));
    }

    // Verify every installer part before opening the destination for writing.
    // Failed requests therefore cannot leave an empty or partial installer.
    const verifiedParts = [];
    for (let index = 0; index < data.parts.length; index += 1) {
      const part = data.parts[index];
      button.textContent = `Downloading and verifying part ${index + 1} of ${data.parts.length}…`;
      const bytes = await fetchVerifiedDownloadPart(part, {
        onRetry: (attempt) => {
          button.textContent = `Retrying part ${index + 1} (attempt ${attempt} of 3)…`;
        },
      });
      verifiedParts.push(new Uint8Array(bytes));
    }
    const verifiedSize = verifiedParts.reduce((total, part) => total + part.byteLength, 0);
    if (verifiedSize !== data.totalBytes) {
      throw new Error("The downloaded installer failed its total-size check. Please retry the download.");
    }
    if (fileHandle) {
      writable = await fileHandle.createWritable();
      for (const part of verifiedParts) await writable.write(part);
      button.textContent = "Finishing installer…";
      await writable.close();
      writable = null;
      showNotice("Your ChurchFlow Pro installer has been saved and verified.", "success");
      try { await createDesktopSignInHandoff(); } catch (handoffError) {
        showDesktopSignInRetry("Your installer was downloaded, but automatic sign-in could not be prepared: " + (handoffError.message || "Please try again."));
      }
    } else {
      button.textContent = "Preparing installer…";
      const installer = new Blob(verifiedParts, { type: "application/octet-stream" });
      if (installer.size !== data.totalBytes) {
        throw new Error("The downloaded installer failed its size check. Please retry the download.");
      }
      const objectUrl = URL.createObjectURL(installer);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = data.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      showNotice("Your ChurchFlow Pro installer download has started.", "success");
      try { await createDesktopSignInHandoff(); } catch (handoffError) {
        showDesktopSignInRetry("Your installer download has started, but automatic sign-in could not be prepared: " + (handoffError.message || "Please try again."));
      }
    }
  } catch (error) {
    if (writable) {
      try { await writable.abort(); } catch { /* discard a partial installer if possible */ }
    }
    const message = error?.name === "AbortError"
      ? "Download cancelled. No installer was saved."
      : error.message || "Your download could not be completed.";
    showNotice(message, "error");
  } finally {
    button.textContent = "Download Pro ↓";
    renderEntitlement();
  }
});

async function start() {
  if (!configured) {
    signupForm.querySelectorAll("input,button").forEach((element) => element.disabled = true);
    loginForm.querySelectorAll("input,button").forEach((element) => element.disabled = true);
    showNotice("The account page is ready, but it needs the public Supabase project URL and publishable key before registration can be enabled. No payment details or passwords are collected by this page until the backend is connected.", "warning");
    planGrid.innerHTML = '<p class="muted">ChurchFlow Pro pricing and checkout will appear here after the secure backend is configured.</p>';
    return;
  }

  try {
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) await showDashboard(data.session.user);
    else showNotice("Create an account or sign in to manage your ChurchFlow Pro licence.");
    supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user && dashboardPanel.hidden) showDashboard(session.user).catch((error) => showNotice(error.message, "error"));
    });

  } catch (error) {
    showNotice("Your account dashboard could not finish loading: " + error.message + " Please refresh the page. If this continues, contact ChurchFlow support.", "error");
  }
}

start();
