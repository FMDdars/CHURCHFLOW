import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const config = window.CHURCHFLOW_CONFIG || {};
const root = document.getElementById("adminDashboard");
const loginPanel = document.getElementById("adminLogin");
const loginMessage = document.getElementById("adminLoginMessage");
const notice = document.getElementById("adminNotice");
let supabase = null;
let snapshot = null;
let filteredAccounts = [];
let passwordRecoveryActive = false;

function message(element, text, error = false) {
  element.textContent = text || "";
  element.dataset.kind = error ? "error" : "info";
}
function date(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
}
function node(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}
function renderAccounts() {
  const body = document.getElementById("accountRows");
  body.replaceChildren();
  const rows = filteredAccounts;
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = node("td", "No matching accounts found.");
    td.colSpan = 6; tr.append(td); body.append(tr);
  }
  for (const account of rows) {
    const tr = document.createElement("tr");
    const identity = document.createElement("td");
    identity.append(node("strong", account.name || "ChurchFlow account"), node("small", account.email || "Email unavailable"));
    tr.append(identity, node("td", date(account.createdAt)), node("td", date(account.lastSignInAt)));
    tr.append(node("td", account.accountType, "status-pill"), node("td", account.licenceStatus), node("td", account.plan || "—"));
    body.append(tr);
  }
  document.getElementById("accountCount").textContent = rows.length + " account(s) shown.";
}
function renderDashboard(data) {
  snapshot = data;
  document.getElementById("adminRoleBadge").textContent = data.role.replace("_", " ");
  document.getElementById("statAccounts").textContent = data.summary.totalAccounts.toLocaleString();
  document.getElementById("statPro").textContent = data.summary.activeProAccounts.toLocaleString();
  document.getElementById("statStandard").textContent = data.summary.standardAccounts.toLocaleString();
  document.getElementById("statNew").textContent = data.summary.newAccounts30Days.toLocaleString();
  document.getElementById("statVerified").textContent = data.summary.verifiedAccounts.toLocaleString();
  document.getElementById("statDevices").textContent = data.summary.activeDevices.toLocaleString();
  filteredAccounts = data.accounts;
  renderAccounts();
  document.getElementById("deviceSection").hidden = !data.permissions.viewDeviceDetails;
  if (data.permissions.viewDeviceDetails) {
    const rows = document.getElementById("deviceRows"); rows.replaceChildren();
    const emailById = new Map(data.accounts.map((a) => [a.id, a.email]));
    for (const device of data.devices || []) {
      const tr = document.createElement("tr");
      tr.append(node("td", emailById.get(device.user_id) || "Account"), node("td", device.device_name),
        node("td", date(device.activated_at)), node("td", date(device.last_seen_at)));
      rows.append(tr);
    }
    if (!rows.children.length) { const tr = document.createElement("tr"); const td = node("td", "No active devices."); td.colSpan = 4; tr.append(td); rows.append(tr); }
  }
  const managementSection = document.getElementById("accountManagementSection");
  managementSection.hidden = !data.permissions.manageAdminRoles;
  if (data.permissions.manageAdminRoles) {
    const managed = document.getElementById("managedAccount");
    managed.replaceChildren(new Option("Choose account…", ""));
    for (const account of data.accounts) managed.add(new Option((account.name || account.email) + " · " + account.email, account.id));
    const grantProAccount = document.getElementById("grantProAccount");
    grantProAccount.replaceChildren(new Option("Choose account…", ""));
    for (const account of data.accounts.filter((item) => item.emailVerified)) {
      grantProAccount.add(new Option((account.name || account.email) + " · " + account.email, account.id));
    }
  }
  document.querySelectorAll("[data-requires]").forEach((button) => {
    const permission = button.dataset.requires;
    button.hidden = data.permissions?.[permission] !== true;
  });
  const roleSection = document.getElementById("roleSection");
  roleSection.hidden = !data.permissions.manageAdminRoles;
  if (data.permissions.manageAdminRoles) {
    const list = document.getElementById("adminRoleList"); list.replaceChildren();
    const editor = document.getElementById("editAdminAccount");
    editor.replaceChildren(new Option("Choose administrator…", ""));
    const grantSelect = document.getElementById("grantAdminAccount");
    grantSelect.replaceChildren(new Option("Choose account…", ""));
    const existingAdminIds = new Set((data.adminRoles || []).map((item) => item.userId));
    for (const account of data.accounts.filter((item) => item.emailVerified && !existingAdminIds.has(item.id))) {
      grantSelect.add(new Option((account.name || account.email) + " · " + account.email, account.id));
    }
    for (const adminRole of data.adminRoles || []) {
      const item = document.createElement("div"); item.className = "admin-role-item";
      const access = adminRole.permissions || {};
      const summary = [access.viewContactDetails ? "Contact details" : "", access.viewDeviceDetails ? "Device details" : ""].filter(Boolean).join(" · ") || "Directory only";
      item.append(node("strong", adminRole.email), node("span", adminRole.role.replace("_", " ") + " · " + summary));
      list.append(item);
      if (adminRole.role !== "PRO_CONTROLLER") editor.add(new Option(adminRole.email + " · " + adminRole.role, adminRole.userId));
    }
  }
}
async function loadDashboard() {
  const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: { action: "dashboard" } });
  if (error || data?.error) throw new Error(data?.error || error?.message || "Could not load administration data.");
  root.hidden = false; loginPanel.hidden = true;
  renderDashboard(data);
  message(notice, "");
}
async function start() {
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    message(loginMessage, "Administration service is not configured.", true); return;
  }
  supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      passwordRecoveryActive = true;
      root.hidden = true;
      loginPanel.hidden = false;
      document.getElementById("adminLoginForm").hidden = true;
      document.getElementById("adminPasswordReset").hidden = false;
      message(loginMessage, "Email verified. You can now set a new password for your administrator account.");
    }
    if (!session && !passwordRecoveryActive) { root.hidden = true; loginPanel.hidden = false; }
    if (event === "SIGNED_OUT" && passwordRecoveryActive) {
      passwordRecoveryActive = false;
      document.getElementById("adminPasswordReset").hidden = true;
      document.getElementById("adminLoginForm").hidden = false;
    }
  });
  const { data } = await supabase.auth.getSession();
  if (data.session?.user && !passwordRecoveryActive) {
    try { await loadDashboard(); } catch (error) { message(loginMessage, error.message, true); }
  }
}
document.getElementById("adminLoginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true; message(loginMessage, "Verifying administrator access…");
  const email = document.getElementById("adminEmail").value.trim().toLowerCase();
  const username = document.getElementById("adminUsername").value.trim().toLowerCase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: document.getElementById("adminPassword").value });
  try {
    if (error) throw error;
    const accountUsername = String(data.user?.user_metadata?.username || "").trim().toLowerCase();
    if (!accountUsername || accountUsername !== username) throw new Error("The email and username do not match an authorised administrator account.");
    await loadDashboard();
  } catch (err) {
    await supabase.auth.signOut();
    message(loginMessage, err.message || "This account is not authorised.", true);
  } finally { button.disabled = false; }
});
document.getElementById("adminForgotPassword").addEventListener("click", async () => {
  if (!supabase) return;
  const email = document.getElementById("adminEmail").value.trim().toLowerCase();
  if (!email) {
    message(loginMessage, "Enter your administrator email address first.", true);
    document.getElementById("adminEmail").focus();
    return;
  }
  const button = document.getElementById("adminForgotPassword");
  button.disabled = true;
  message(loginMessage, "Requesting password recovery…");
  try {
    const redirectTo = new URL("./admin.html", window.location.href).href;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    message(loginMessage, "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.");
  } catch (error) {
    message(loginMessage, error.message || "Password recovery could not be requested. Please try again later.", true);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("adminSavePassword").addEventListener("click", async () => {
  const password = document.getElementById("adminNewPassword").value;
  const confirmation = document.getElementById("adminConfirmPassword").value;
  if (password.length < 8) return message(loginMessage, "Use a password with at least 8 characters.", true);
  if (password !== confirmation) return message(loginMessage, "The passwords do not match.", true);
  const button = document.getElementById("adminSavePassword");
  button.disabled = true;
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    await supabase.auth.signOut();
    passwordRecoveryActive = false;
    document.getElementById("adminPasswordReset").hidden = true;
    document.getElementById("adminLoginForm").hidden = false;
    document.getElementById("adminLoginForm").reset();
    document.getElementById("adminNewPassword").value = "";
    document.getElementById("adminConfirmPassword").value = "";
    message(loginMessage, "Your password has been updated. Sign in with your new password.");
  } catch (error) {
    message(loginMessage, error.message || "Your password could not be updated.", true);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("adminSignOut").addEventListener("click", async () => {
  await supabase.auth.signOut(); snapshot = null; root.hidden = true; loginPanel.hidden = false;
});
document.getElementById("accountSearch").addEventListener("input", (event) => {
  const query = event.target.value.trim().toLowerCase();
  filteredAccounts = (snapshot?.accounts || []).filter((account) =>
    [account.name, account.email, account.accountType, account.licenceStatus, account.plan]
      .some((value) => String(value || "").toLowerCase().includes(query)));
  renderAccounts();
});
document.getElementById("inviteAdminForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const reason = document.getElementById("inviteAdminReason").value.trim();
  if (!reason) { message(notice, "A reason is required to invite an administrator.", true); return; }
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: {
      action: "invite-admin", email: document.getElementById("inviteAdminEmail").value.trim(),
      role: document.getElementById("inviteAdminRole").value, reason,
      permissions: { viewAccounts: true, viewContactDetails: document.getElementById("inviteViewContact").checked, viewDeviceDetails: document.getElementById("inviteViewDevices").checked },
    }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Administrator invitation failed.");
    form.reset(); message(notice, "Administrator invitation sent and access assigned."); await loadDashboard();
  } catch (err) { message(notice, err.message, true); }
  finally { button.disabled = false; }
});

document.getElementById("grantExistingAdminForm").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const reason = document.getElementById("grantAdminReason").value.trim();
  const userId = document.getElementById("grantAdminAccount").value;
  if (!userId || !reason) { message(notice, "Choose a verified account and enter a reason.", true); return; }
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: {
      action: "grant-admin-access", userId, role: document.getElementById("grantAdminRole").value, reason,
      permissions: { viewContactDetails: document.getElementById("grantViewContact").checked, viewDeviceDetails: document.getElementById("grantViewDevices").checked },
    }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Administrator access could not be granted.");
    form.reset(); message(notice, "Administrator access granted to the existing account."); await loadDashboard();
  } catch (err) { message(notice, err.message, true); }
  finally { button.disabled = false; }
});

document.getElementById("editAdminAccount").addEventListener("change", (event) => {
  const entry = (snapshot?.adminRoles || []).find((item) => item.userId === event.target.value);
  if (!entry) return;
  document.getElementById("editAdminRole").value = entry.role;
  document.getElementById("editViewContact").checked = entry.permissions?.viewContactDetails === true;
  document.getElementById("editViewDevices").checked = entry.permissions?.viewDeviceDetails === true;
});

document.getElementById("editAdminForm").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const reason = document.getElementById("editAdminReason").value.trim();
  const userId = document.getElementById("editAdminAccount").value;
  if (!userId || !reason) { message(notice, "Choose an administrator and enter a reason.", true); return; }
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: {
      action: "set-admin-access", operation: "update", userId, role: document.getElementById("editAdminRole").value, reason,
      permissions: { viewAccounts: true, viewContactDetails: document.getElementById("editViewContact").checked, viewDeviceDetails: document.getElementById("editViewDevices").checked },
    }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Administrator access update failed.");
    form.reset(); message(notice, "Administrator role and permissions updated."); await loadDashboard();
  } catch (err) { message(notice, err.message, true); }
  finally { button.disabled = false; }
});

document.getElementById("revokeAdminAccess").addEventListener("click", async () => {
  const userId = document.getElementById("editAdminAccount").value;
  const reason = document.getElementById("editAdminReason").value.trim();
  if (!userId || !reason) { message(notice, "Choose an administrator and enter a reason for revocation.", true); return; }
  if (!confirm("This immediately removes this administrator’s ChurchFlow admin access. Continue?")) return;
  const button = document.getElementById("revokeAdminAccess"); button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: { action: "set-admin-access", operation: "revoke", userId, reason }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Administrator access could not be revoked.");
    document.getElementById("editAdminForm").reset(); message(notice, "Administrator access revoked."); await loadDashboard();
  } catch (err) { message(notice, err.message, true); }
  finally { button.disabled = false; }
});

document.getElementById("grantProAccessForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const userId = document.getElementById("grantProAccount").value;
  const reason = document.getElementById("grantProReason").value.trim();
  const durationDays = Number(document.getElementById("grantProDuration").value);
  if (!userId || !reason || !Number.isInteger(durationDays) || durationDays < 0 || durationDays > 3650) {
    message(notice, "Choose a verified beneficiary, a valid duration, and enter a reason.", true); return;
  }
  if (!confirm("Grant complimentary ChurchFlow Pro access and send an email to the beneficiary?")) return;
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: {
      action: "grant-pro-access", userId, reason, durationDays,
    }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Pro access could not be granted.");
    form.reset();
    message(notice, data.warning || ("Complimentary Pro access granted. Beneficiary email sent" + (data.expiresAt ? "; access expires " + date(data.expiresAt) + "." : " with no scheduled expiry.")));
    await loadDashboard();
  } catch (error) { message(notice, error.message, true); }
  finally { button.disabled = false; }
});

document.getElementById("createAccountForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: {
      action: "create-account",
      email: document.getElementById("newAccountEmail").value.trim(),
      reason: document.getElementById("newAccountReason").value.trim(),
    }});
    if (error || data?.error) throw new Error(data?.error || error?.message || "Invitation failed.");
    form.reset();
    message(notice, "Account invitation sent successfully.");
    await loadDashboard();
  } catch (error) { message(notice, error.message, true); }
  finally { button.disabled = false; }
});
document.getElementById("accountActionForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const action = document.getElementById("accountAction").value;
  const reason = document.getElementById("accountActionReason").value.trim();
  if (!reason) { message(notice, "A reason is required before this action.", true); return; }
  if ((action === "temporary-ban" || action === "permanent-ban" || action === "suspend") &&
      !confirm("ChurchFlow will email the affected account with this reason before applying the restriction. Continue?")) return;
  button.disabled = true;
  try {
    const payload = {
      action: action === "temporary-ban" || action === "permanent-ban" ? "ban-account" :
        action === "suspend" ? "suspend-account" : "restore-account",
      kind: action === "temporary-ban" ? "temporary" : action === "permanent-ban" ? "permanent" : "",
      durationHours: Number(document.getElementById("banDuration").value),
      userId: document.getElementById("managedAccount").value,
      reason,
    };
    const { data, error } = await supabase.functions.invoke("churchflow-admin", { body: payload });
    if (error || data?.error) throw new Error(data?.error || error?.message || "Account action failed.");
    form.reset();
    message(notice, "Notice email sent and account action recorded: " + data.status + ".");
    await loadDashboard();
  } catch (error) { message(notice, error.message, true); }
  finally { button.disabled = false; }
});

start().catch((error) => message(loginMessage, error.message, true));


// Dashboard workspace navigation: keep all existing permission checks and actions intact.
function activateAdminView(viewName) {
  const available = Array.from(document.querySelectorAll("[data-admin-panel]"))
    .find((panel) => panel.dataset.adminPanel === viewName && !panel.hidden);
  if (!available) return;
  document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.adminPanel === viewName);
  });
  document.querySelectorAll("[data-admin-view]").forEach((button) => {
    const active = button.dataset.adminView === viewName;
    button.classList.toggle("is-active", active);
    if (button.matches("button")) button.setAttribute("aria-current", active ? "page" : "false");
  });
  const titles = { overview: "Platform overview", accounts: "Account directory", "account-tools": "Account controls", devices: "Active devices", admins: "Administrator access" };
  const heading = document.querySelector(".admin-heading h1");
  if (heading) heading.textContent = titles[viewName] || "Control centre";
}
document.querySelectorAll("[data-admin-view]").forEach((button) => {
  button.addEventListener("click", () => activateAdminView(button.dataset.adminView));
});
