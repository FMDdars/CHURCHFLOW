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
let adminPresenceTimer = null;
let adminPresenceLastActivity = Date.now();
const adminPresenceClientId = sessionStorage.getItem('churchflow.admin-presence.client') || crypto.randomUUID();
sessionStorage.setItem('churchflow.admin-presence.client', adminPresenceClientId);
function markAdminPresenceActivity() { adminPresenceLastActivity = Date.now(); }
['pointerdown','keydown','mousemove','touchstart'].forEach((name) => document.addEventListener(name, markAdminPresenceActivity, { passive: true }));
async function sendAdminPresence(state) {
  if (!supabase) return;
  const inferred = document.visibilityState === 'visible' && document.hasFocus() && Date.now() - adminPresenceLastActivity < 120000 ? 'in-use' : 'idle';
  try { await supabase.functions.invoke('account-presence', { body: { action: 'heartbeat', clientId: adminPresenceClientId, clientType: 'web', state: state || inferred } }); } catch { /* Presence is best-effort. */ }
}
function startAdminPresence() {
  if (adminPresenceTimer) clearInterval(adminPresenceTimer);
  sendAdminPresence();
  adminPresenceTimer = setInterval(() => sendAdminPresence(), 30000);
}
window.addEventListener('pagehide', () => { if (adminPresenceTimer) clearInterval(adminPresenceTimer); sendAdminPresence('offline'); });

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
    td.colSpan = 9; tr.append(td); body.append(tr);
  }
  for (const account of rows) {
    const tr = document.createElement("tr");
    const identity = document.createElement("td");
    identity.append(node("strong", account.name || "ChurchFlow account"), node("small", account.email || "Email unavailable"));
    tr.append(identity, node("td", date(account.createdAt)), node("td", date(account.lastSignInAt)));
    tr.append(node("td", account.accountType, "status-pill"), node("td", account.licenceStatus), node("td", account.plan || "—"), node("td", account.expiresAt ? date(account.expiresAt) + " · " + (account.daysRemaining > 0 ? account.daysRemaining + " days left" : "Expired") : (account.licenceStatus === "ACTIVE" ? "No scheduled expiry" : "—")));
    const presence = account.presence || "OFFLINE";
    const presenceLabel = presence === "IN_USE" ? "In use" : presence === "IDLE" ? "Online · idle" : "Offline";
    const presenceCell = node("td", presenceLabel, "presence-status presence-" + presence.toLowerCase().replace("_", "-"));
    if (account.presenceLastSeenAt) presenceCell.title = "Last heartbeat " + new Date(account.presenceLastSeenAt).toLocaleString() + (account.activeSessions ? " · " + account.activeSessions + " active session(s)" : "");
    tr.append(presenceCell);
    const actions = document.createElement("td");
    if (snapshot?.permissions?.manageAdminRoles === true) {
      const manage = node("button", "Manage", "account-manage-button");
      manage.type = "button";
      manage.addEventListener("click", () => openAccountModal(account.id));
      actions.append(manage);
    } else actions.textContent = "—";
    tr.append(actions);
    body.append(tr);
  }
  document.getElementById("accountCount").textContent = rows.length + " account(s) shown.";
}
function renderDashboard(data) {
  snapshot = data;
  configureEmailStudio(data);
  document.getElementById("adminRoleBadge").textContent = data.role.replace("_", " ");
  document.getElementById("statAccounts").textContent = data.summary.totalAccounts.toLocaleString();
  document.getElementById("statPro").textContent = data.summary.activeProAccounts.toLocaleString();
  document.getElementById("statStandard").textContent = data.summary.standardAccounts.toLocaleString();
  document.getElementById("statNew").textContent = data.summary.newAccounts30Days.toLocaleString();
  document.getElementById("statVerified").textContent = data.summary.verifiedAccounts.toLocaleString();
  document.getElementById("statDevices").textContent = data.summary.activeDevices.toLocaleString();
  document.getElementById("statExpiring").textContent = (data.summary.expiringSoonProAccounts || 0).toLocaleString();
  document.getElementById("statSuspended").textContent = (data.summary.suspendedProAccounts || 0).toLocaleString();
  document.getElementById("statOnline").textContent = Number(data.summary.onlineAccounts || 0).toLocaleString();
  document.getElementById("statInUse").textContent = Number(data.summary.inUseAccounts || 0).toLocaleString();
  filteredAccounts = data.accounts;
  renderAccounts();
  renderSubscriptions(data);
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

function renderSubscriptions(data) {
  const body = document.getElementById("subscriptionRows");
  if (!body) return;
  body.replaceChildren();
  const rows = (data.accounts || []).filter((account) => account.licenceStatus && account.licenceStatus !== "NONE");
  for (const account of rows) {
    const tr = document.createElement("tr");
    const identity = document.createElement("td");
    identity.append(node("strong", account.name || "ChurchFlow account"), node("small", account.email || "Email unavailable"));
    const status = account.licenceStatus === "ACTIVE" ? "Active" : account.licenceStatus === "SUSPENDED" ? "Suspended" : account.licenceStatus === "EXPIRED" ? "Expired" : account.licenceStatus;
    const expiry = account.expiresAt ? date(account.expiresAt) : (account.licenceStatus === "ACTIVE" || account.licenceStatus === "SUSPENDED" ? "No scheduled expiry" : "—");
    const days = account.licenceStatus === "ACTIVE" || account.licenceStatus === "SUSPENDED"
      ? (account.expiresAt ? (account.daysRemaining > 0 ? account.daysRemaining + " days" : "Expired") : "Unlimited")
      : "—";
    tr.append(identity, node("td", account.plan || "—"), node("td", status, "status-pill"), node("td", expiry), node("td", days));
    const actions = document.createElement("td");
    if (data.role === "PRO_CONTROLLER" && account.licenceStatus === "ACTIVE") {
      const button = node("button", "Suspend Pro", "account-manage-button");
      button.type = "button"; button.addEventListener("click", () => changeProAccess(account, "suspended")); actions.append(button);
    } else if (data.role === "PRO_CONTROLLER" && account.licenceStatus === "SUSPENDED" && (!account.expiresAt || account.daysRemaining > 0)) {
      const button = node("button", "Restore Pro", "account-manage-button");
      button.type = "button"; button.addEventListener("click", () => changeProAccess(account, "active")); actions.append(button);
    } else actions.textContent = account.licenceStatus === "EXPIRED" ? "Renewal required" : "—";
    tr.append(actions); body.append(tr);
  }
  if (!rows.length) { const tr = document.createElement("tr"); const td = node("td", "No Pro entitlements found."); td.colSpan = 6; tr.append(td); body.append(tr); }
  document.getElementById("subscriptionCount").textContent = rows.length + " Pro entitlement(s).";
}
async function changeProAccess(account, status) {
  const actionLabel = status === "suspended" ? "suspend Pro feature access" : "restore Pro feature access";
  const reason = window.prompt("Enter the reason to " + actionLabel + " for " + (account.email || "this account") + ":");
  if (!reason || !reason.trim()) return;
  if (!window.confirm("ChurchFlow will email the account holder and " + actionLabel + ". Their subscription and expiry record will be preserved. Continue?")) return;
  message(notice, "Processing Pro access change…");
  try {
    const result = await invokeAdmin({ action: "set-pro-access", userId: account.id, status, reason: reason.trim() });
    message(notice, result.warning || ("Pro access " + status + " successfully. Customer notice accepted."));
    await loadDashboard();
  } catch (error) { message(notice, error.message, true); }
}
async function invokeAdmin(body) {
  const { data, error } = await supabase.functions.invoke("churchflow-admin", { body });
  if (!error && !data?.error) return data;
  let detail = data?.error || error?.message || "The administration request failed.";
  const context = error?.context;
  if (context && typeof context.json === "function") {
    try {
      const payload = await context.clone().json();
      if (payload?.error) detail = payload.error;
    } catch {
      try {
        const raw = await context.clone().text();
        if (raw) detail = raw.slice(0, 600);
      } catch {}
    }
  }
  throw new Error(detail);
}
function openAccountModal(userId) {
  const account = snapshot?.accounts?.find((item) => item.id === userId);
  if (!account) return;
  window.currentManagedAccountId = userId;
  document.getElementById("accountModalTitle").textContent = account.name || "Manage account";
  document.getElementById("accountModalIdentity").textContent = account.email || "Email hidden by administrator permissions";
  document.getElementById("modalAccountActionForm").reset();
  document.getElementById("modalGrantProForm").reset();
  const status = document.getElementById("accountModalStatus");
  message(status, account.emailVerified ? "Verified account" : "Email is not verified; complimentary Pro cannot be granted.");
  document.getElementById("modalGrantProForm").querySelector("button[type=submit]").disabled = !account.emailVerified;
  document.getElementById("adminDeleteAccountPanel").hidden = snapshot?.role !== "PRO_CONTROLLER" || account.id === snapshot?.currentAdminUserId;
  document.getElementById("accountManageModal").hidden = false;
  document.getElementById("closeAccountModal").focus();
}
function closeAccountModal() {
  document.getElementById("accountManageModal").hidden = true;
  window.currentManagedAccountId = null;
}
document.getElementById("closeAccountModal").addEventListener("click", closeAccountModal);
document.getElementById("accountManageModal").addEventListener("click", (event) => {
  if (event.target.id === "accountManageModal") closeAccountModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.getElementById("accountManageModal").hidden) closeAccountModal();
});
document.getElementById("modalAccountActionForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget, button = form.querySelector("button[type=submit]");
  const action = document.getElementById("modalAccountAction").value;
  const reason = document.getElementById("modalAccountReason").value.trim();
  const durationHours = Number(document.getElementById("modalBanDuration").value);
  if (!window.currentManagedAccountId || !reason) return message(document.getElementById("accountModalStatus"), "Select an account and enter a reason.", true);
  if (action === "temporary-ban" && (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 8760)) return message(document.getElementById("accountModalStatus"), "Temporary ban duration must be 1–8,760 hours.", true);
  if (!confirm(action === "restore" ? "Email the account holder and restore access?" : "Email the account holder first, then apply this restriction?")) return;
  button.disabled = true;
  message(document.getElementById("accountModalStatus"), "Processing account action…");
  try {
    const result = await invokeAdmin({
      action: action === "temporary-ban" || action === "permanent-ban" ? "ban-account" : action === "suspend" ? "suspend-account" : "restore-account",
      kind: action === "temporary-ban" ? "temporary" : action === "permanent-ban" ? "permanent" : "",
      durationHours, userId: window.currentManagedAccountId, reason
    });
    message(document.getElementById("accountModalStatus"), "Email accepted and account action completed: " + result.status + ".");
    await loadDashboard();
  } catch (error) {
    message(document.getElementById("accountModalStatus"), error.message, true);
  } finally { button.disabled = false; }
});
document.getElementById("adminDeleteAccount").addEventListener("click", async () => {
  const account = snapshot?.accounts?.find((item) => item.id === window.currentManagedAccountId);
  if (!account) return;
  const typed = window.prompt("Permanently delete " + (account.email || "this account") + "? Type DELETE to continue:");
  if (typed !== "DELETE") return message(document.getElementById("accountModalStatus"), "Account deletion cancelled.");
  const reason = window.prompt("Enter the reason for this permanent account deletion:");
  if (!reason || !reason.trim()) return message(document.getElementById("accountModalStatus"), "A deletion reason is required.", true);
  if (!window.confirm("This action cannot be undone. Delete the account and its associated ChurchFlow access now?")) return;
  const button = document.getElementById("adminDeleteAccount");
  button.disabled = true;
  message(document.getElementById("accountModalStatus"), "Deleting account securely…");
  try {
    const result = await invokeAdmin({ action: "delete-account", userId: account.id, reason: reason.trim() });
    closeAccountModal();
    message(notice, result.warning || "Account permanently deleted.");
    await loadDashboard();
  } catch (error) {
    message(document.getElementById("accountModalStatus"), error.message, true);
  } finally { button.disabled = false; }
});

document.getElementById("modalGrantProForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget, button = form.querySelector("button[type=submit]");
  const reason = document.getElementById("modalProReason").value.trim();
  const durationDays = Number(document.getElementById("modalProDuration").value);
  if (!window.currentManagedAccountId || !reason || !Number.isInteger(durationDays) || durationDays < 0 || durationDays > 3650) return message(document.getElementById("accountModalStatus"), "Enter a valid duration and reason.", true);
  if (!confirm("Grant complimentary ChurchFlow Pro and email the beneficiary?")) return;
  button.disabled = true;
  message(document.getElementById("accountModalStatus"), "Granting Pro access and sending beneficiary email…");
  try {
    const result = await invokeAdmin({ action: "grant-pro-access", userId: window.currentManagedAccountId, reason, durationDays });
    message(document.getElementById("accountModalStatus"), result.warning || ("Pro access granted. Email accepted" + (result.expiresAt ? "; expires " + date(result.expiresAt) + "." : " with no scheduled expiry.")));
    await loadDashboard();
  } catch (error) {
    message(document.getElementById("accountModalStatus"), error.message, true);
  } finally { button.disabled = false; }
});

const adminAiConversation = [];
let adminAiRecognition = null;
let adminAiVoiceActive = false;
let adminAiVoiceBusy = false;
function setAdminAiState(state, label, hint) {
  const avatar = document.getElementById("adminAiAvatar");
  if (avatar) avatar.dataset.state = state;
  const presence = document.getElementById("adminAiPresence");
  const voiceHint = document.getElementById("adminAiVoiceHint");
  if (presence) presence.textContent = label;
  if (voiceHint) voiceHint.textContent = hint || "";
}
function appendAdminAiMessage(role, content) {
  const log = document.getElementById("adminAiMessages");
  const welcome = log.querySelector(".admin-ai-welcome");
  if (welcome) welcome.remove();
  const item = document.createElement("article");
  item.className = "admin-ai-message admin-ai-" + role;
  const heading = node("strong", role === "user" ? "You" : "ChurchFlow Admin AI");
  const paragraph = node("p", content);
  item.append(heading, paragraph);
  log.append(item);
  log.scrollTop = log.scrollHeight;
  adminAiConversation.push({ role: role === "user" ? "user" : "assistant", content: String(content).slice(0, 4000) });
  if (adminAiConversation.length > 12) adminAiConversation.splice(0, adminAiConversation.length - 12);
}
function speakAdminAiReply(text) {
  if (!adminAiVoiceActive || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.onstart = () => setAdminAiState("speaking", "ChurchFlow is speaking", "You can listen, then continue the conversation.");
  utterance.onend = () => {
    if (adminAiVoiceActive) startAdminAiListening();
    else setAdminAiState("idle", "Ready when you are", "Voice conversation ended.");
  };
  utterance.onerror = () => setAdminAiState("idle", "Ready when you are", "Speech playback is unavailable. You can continue by typing.");
  window.speechSynthesis.speak(utterance);
}
function startAdminAiListening() {
  if (!adminAiVoiceActive || adminAiVoiceBusy || !adminAiRecognition) return;
  try { adminAiRecognition.start(); } catch { /* Recognition may still be transitioning. */ }
}
function stopAdminAiVoice() {
  adminAiVoiceActive = false;
  if (adminAiRecognition) { try { adminAiRecognition.stop(); } catch {} }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  document.getElementById("adminAiVoice").setAttribute("aria-pressed", "false");
  document.getElementById("adminAiVoice").textContent = "Start voice chat";
  document.getElementById("adminAiStopVoice").disabled = true;
  setAdminAiState("idle", "Ready when you are", "Voice conversation ended.");
}
let pendingAdminAiProposal = null;
function renderAdminAiProposal(proposal) {
  pendingAdminAiProposal = proposal;
  const panel = document.getElementById("adminAiActionProposal");
  panel.replaceChildren();
  const heading = node("strong", "Action ready for your review");
  const description = node("p", "Proposed action: " + proposal.action + "\nTarget: " + proposal.target + "\nReason: " + proposal.reason);
  const confirmButton = node("button", "Review and confirm", "button button-primary");
  confirmButton.type = "button";
  confirmButton.addEventListener("click", executeAdminAiProposal);
  const cancelButton = node("button", "Cancel", "button button-quiet");
  cancelButton.type = "button";
  cancelButton.addEventListener("click", () => { pendingAdminAiProposal = null; panel.hidden = true; panel.replaceChildren(); });
  const actions = document.createElement("div"); actions.className = "admin-ai-proposal-actions"; actions.append(confirmButton, cancelButton);
  panel.append(heading, description, actions);
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
async function executeAdminAiProposal() {
  const proposal = pendingAdminAiProposal;
  const panel = document.getElementById("adminAiActionProposal");
  if (!proposal || snapshot?.role !== "PRO_CONTROLLER") return;
  const matches = (snapshot.accounts || []).filter((account) => {
    const target = proposal.target.trim().toLowerCase();
    return String(account.id || "").toLowerCase() === target ||
      String(account.email || "").trim().toLowerCase() === target ||
      String(account.name || "").trim().toLowerCase() === target;
  });
  if (matches.length !== 1) {
    message(document.getElementById("adminAiStatus"), matches.length ? "That account name is not unique. Ask Admin AI to use the exact account email." : "I could not match that target to an account visible in your directory. Use its exact account email or UUID.", true);
    return;
  }
  const account = matches[0];
  if (proposal.action === "delete-account") {
    const typed = window.prompt("Permanently delete " + (account.email || account.name || "this account") + "? Type DELETE to continue:");
    if (typed !== "DELETE") return;
  }
  const confirmation = "Confirm " + proposal.action + " for " + (account.email || account.name || "this account") + "?\n\nReason: " + proposal.reason + "\n\nThe existing server-side permission and safety checks will run.";
  if (!window.confirm(confirmation)) return;
  const button = panel.querySelector("button");
  if (button) button.disabled = true;
  message(document.getElementById("adminAiStatus"), "Submitting the confirmed action to the secure administration service…");
  try {
    const body = { action: proposal.action, userId: account.id, reason: proposal.reason };
    if (proposal.status) body.status = proposal.status;
    if (proposal.kind) body.kind = proposal.kind;
    if (proposal.durationHours) body.durationHours = proposal.durationHours;
    if (Number.isInteger(proposal.durationDays)) body.durationDays = proposal.durationDays;
    const result = await invokeAdmin(body);
    pendingAdminAiProposal = null;
    panel.hidden = true;
    panel.replaceChildren();
    appendAdminAiMessage("assistant", "The administration service completed the confirmed action: " + proposal.action + ". " + (result.warning || result.status || result.emailSent ? "The service returned a completion response." : ""));
    message(document.getElementById("adminAiStatus"), result.warning || "The confirmed action was completed and processed by the administration service.");
    await loadDashboard();
  } catch (error) {
    message(document.getElementById("adminAiStatus"), error.message, true);
    appendAdminAiMessage("assistant", "The action was not confirmed as completed: " + error.message);
  } finally { if (button) button.disabled = false; }
}
async function submitAdminAiPrompt(value, fromVoice = false) {
  const input = document.getElementById("adminAiPrompt");
  const button = document.getElementById("adminAiSubmit");
  const status = document.getElementById("adminAiStatus");
  const prompt = String(value || "").trim();
  if (!prompt || button.disabled) return;
  appendAdminAiMessage("user", prompt);
  input.value = "";
  button.disabled = true;
  adminAiVoiceBusy = true;
  setAdminAiState("thinking", "ChurchFlow is thinking", "Preparing a permission-aware response.");
  message(status, "Preparing a permission-aware response…");
  try {
    const history = adminAiConversation.slice(-8).map((item) => (item.role === "user" ? "Administrator: " : "Admin AI: ") + item.content).join("\n");
    const result = await invokeAdmin({ action: "admin-ai", prompt: history.slice(-12000) });
    appendAdminAiMessage("assistant", result.answer);
    if (result.proposal) renderAdminAiProposal(result.proposal);
    message(status, result.auditRecorded === false ? "Answer provided. The audit log could not be confirmed; notify the platform owner." : "");
    if (fromVoice) speakAdminAiReply(result.answer);
    else setAdminAiState("idle", "Ready when you are", "You can continue by typing or start a voice conversation.");
  } catch (error) {
    appendAdminAiMessage("assistant", "I could not complete that request: " + error.message);
    message(status, error.message, true);
    setAdminAiState("idle", "Ready when you are", "Please try again or continue by typing.");
  } finally {
    button.disabled = false;
    adminAiVoiceBusy = false;
    if (!fromVoice) input.focus();
  }
}
document.getElementById("adminAiForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  await submitAdminAiPrompt(document.getElementById("adminAiPrompt").value, false);
});
const AdminSpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (AdminSpeechRecognition) {
  adminAiRecognition = new AdminSpeechRecognition();
  adminAiRecognition.lang = document.documentElement.lang || navigator.language || "en";
  adminAiRecognition.continuous = false;
  adminAiRecognition.interimResults = true;
  adminAiRecognition.onstart = () => setAdminAiState("listening", "Listening", "Speak naturally. Your speech is transcribed for Admin AI.");
  adminAiRecognition.onresult = (event) => {
    let interim = "", finalText = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const transcript = event.results[index][0]?.transcript || "";
      if (event.results[index].isFinal) finalText += transcript;
      else interim += transcript;
    }
    const input = document.getElementById("adminAiPrompt");
    if (interim) input.value = interim;
    if (finalText.trim()) {
      input.value = finalText.trim();
      adminAiRecognition.stop();
      submitAdminAiPrompt(finalText.trim(), true);
    }
  };
  adminAiRecognition.onerror = (event) => {
    if (event.error !== "no-speech" && event.error !== "aborted") message(document.getElementById("adminAiStatus"), "Voice input error: " + event.error + ". You can continue by typing.", true);
    if (adminAiVoiceActive) setAdminAiState("idle", "Voice input paused", "Tap Start voice chat to try again, or type your message.");
  };
  adminAiRecognition.onend = () => {
    if (adminAiVoiceActive && !adminAiVoiceBusy && document.getElementById("adminAiAvatar").dataset.state === "listening") {
      setAdminAiState("idle", "Ready to listen", "Tap Start voice chat to continue.");
    }
  };
} else {
  document.getElementById("adminAiVoice").disabled = true;
  document.getElementById("adminAiVoiceHint").textContent = "Voice input is not supported by this browser. Text chat is available.";
}
document.getElementById("adminAiVoice").addEventListener("click", async () => {
  if (!adminAiRecognition) return;
  if (!window.isSecureContext) {
    message(document.getElementById("adminAiStatus"), "Voice chat requires a secure HTTPS connection.", true);
    return;
  }
  adminAiVoiceActive = true;
  document.getElementById("adminAiVoice").setAttribute("aria-pressed", "true");
  document.getElementById("adminAiVoice").textContent = "Voice chat active";
  document.getElementById("adminAiStopVoice").disabled = false;
  setAdminAiState("listening", "Requesting microphone", "Allow microphone access in your browser when prompted.");
  startAdminAiListening();
});
document.getElementById("adminAiStopVoice").addEventListener("click", stopAdminAiVoice);

async function loadDashboard() {
  const { data: currentSession } = await supabase.auth.getUser();
  const data = await invokeAdmin({ action: "dashboard" });
  data.currentAdminUserId = currentSession?.user?.id || null;
  root.hidden = false; loginPanel.hidden = true;
  startAdminPresence();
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
    const redirectTo = new URL("/CHURCHFLOW/admin/", window.location.origin).href;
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
  await sendAdminPresence('offline');
  if (adminPresenceTimer) clearInterval(adminPresenceTimer);
  adminPresenceTimer = null;
  await supabase.auth.signOut(); snapshot = null; root.hidden = true; loginPanel.hidden = false;
});
document.getElementById("accountSearch").addEventListener("input", (event) => {
  const query = event.target.value.trim().toLowerCase();
  filteredAccounts = (snapshot?.accounts || []).filter((account) =>
    [account.name, account.email, account.accountType, account.licenceStatus, account.plan]
      .some((value) => String(value || "").toLowerCase().includes(query)));
  renderAccounts();
});
function syncProControllerPermissionControls(roleSelectId, contactCheckboxId, devicesCheckboxId) {
  const isProController = document.getElementById(roleSelectId).value === "PRO_CONTROLLER";
  for (const id of [contactCheckboxId, devicesCheckboxId]) {
    const checkbox = document.getElementById(id);
    checkbox.checked = isProController ? true : checkbox.checked;
    checkbox.disabled = isProController;
  }
}
for (const [roleId, contactId, devicesId] of [
  ["inviteAdminRole", "inviteViewContact", "inviteViewDevices"],
  ["grantAdminRole", "grantViewContact", "grantViewDevices"],
]) {
  const roleSelect = document.getElementById(roleId);
  roleSelect.addEventListener("change", () => syncProControllerPermissionControls(roleId, contactId, devicesId));
  const form = roleSelect.closest("form");
  form.addEventListener("reset", () => queueMicrotask(() => syncProControllerPermissionControls(roleId, contactId, devicesId)));
  syncProControllerPermissionControls(roleId, contactId, devicesId);
}

document.getElementById("inviteAdminForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const reason = document.getElementById("inviteAdminReason").value.trim();
  if (!reason) { message(notice, "A reason is required to invite an administrator.", true); return; }
  button.disabled = true;
  try {
    const data = await invokeAdmin({
      action: "invite-admin", email: document.getElementById("inviteAdminEmail").value.trim(),
      role: document.getElementById("inviteAdminRole").value, reason,
      permissions: { viewAccounts: true, viewContactDetails: document.getElementById("inviteViewContact").checked, viewDeviceDetails: document.getElementById("inviteViewDevices").checked },
    });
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
    const data = await invokeAdmin({
      action: "grant-admin-access", userId, role: document.getElementById("grantAdminRole").value, reason,
      permissions: { viewContactDetails: document.getElementById("grantViewContact").checked, viewDeviceDetails: document.getElementById("grantViewDevices").checked },
    });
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
    const data = await invokeAdmin({
      action: "set-admin-access", operation: "update", userId, role: document.getElementById("editAdminRole").value, reason,
      permissions: { viewAccounts: true, viewContactDetails: document.getElementById("editViewContact").checked, viewDeviceDetails: document.getElementById("editViewDevices").checked },
    });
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
    await invokeAdmin({ action: "set-admin-access", operation: "revoke", userId, reason });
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

// Refresh account presence automatically while the administrator dashboard is visible.
setInterval(() => {
  const emailPanel=document.querySelector('[data-admin-panel="email"]');
  if (root.hidden || document.visibilityState !== 'visible' || emailPanel?.classList.contains("is-active") || document.activeElement?.matches('input,textarea,select')) return;
  loadDashboard().catch((error) => console.warn('ChurchFlow presence refresh failed:', error));
}, 30000);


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
  const titles = { overview: "Platform overview", accounts: "Account directory", subscriptions: "Pro subscriptions", "account-tools": "Account controls", devices: "Active devices", admins: "Administrator access", support: "Support Centre", email: "Email studio", "admin-ai": "ChurchFlow Admin AI" };
  const heading = document.querySelector(".admin-heading h1");
  if (heading) heading.textContent = titles[viewName] || "Control centre";
}
document.querySelectorAll("[data-admin-view]").forEach((button) => {
  button.addEventListener("click", () => activateAdminView(button.dataset.adminView));
});


// Support Centre: all content is rendered with textContent to avoid interpreting public submissions as HTML.
let supportTickets=[];
let selectedSupportId=null;
async function loadSupportTickets(){
 const list=document.getElementById("supportTicketList");list.textContent="Loading submissions…";
 try {
  const data=await invokeAdmin({action:"support-list"});
  supportTickets=data.tickets||[];renderSupportTickets();
 } catch(error) {
  list.textContent=error.message||"Could not load support submissions.";
  console.error("ChurchFlow Support Centre load failed:",error);
 }
}
function renderSupportTickets(){
 const list=document.getElementById("supportTicketList");list.replaceChildren();
 const query=(document.getElementById("supportSearch")?.value||"").trim().toLowerCase();
 const state=document.getElementById("supportStatusFilter")?.value||"all";
 const type=document.getElementById("supportTypeFilter")?.value||"all";
 const rows=supportTickets.filter(t=>(state==="all"||t.status===state)&&(type==="all"||t.type===type)&&[t.reference,t.subject,t.email,t.name].some(v=>String(v||"").toLowerCase().includes(query)));
 if(!rows.length){list.textContent="No submissions match these filters.";return;}
 for(const ticket of rows){const b=node("button","", "support-ticket-item"+(ticket.id===selectedSupportId?" is-selected":""));b.type="button";const head=node("strong",ticket.subject);const meta=node("small",ticket.reference+" · "+ticket.type+" · "+date(ticket.created_at));const stateNode=node("span",ticket.status.replace("_"," "),"support-status status-"+ticket.status);b.append(head,meta,stateNode);b.addEventListener("click",()=>{selectedSupportId=ticket.id;renderSupportTickets();renderSupportDetail(ticket);});list.append(b);}
 if(selectedSupportId&&!rows.some(t=>t.id===selectedSupportId))selectedSupportId=null;
 if(!selectedSupportId&&rows.length){selectedSupportId=rows[0].id;renderSupportTickets();renderSupportDetail(rows[0]);}
}
function renderSupportDetail(t){
 const detail=document.getElementById("supportTicketDetail");detail.replaceChildren();
 const add=(tag,text,cls)=>detail.append(node(tag,text,cls));
 add("div",t.reference,"eyebrow");add("h3",t.subject);add("p",(t.name||"Visitor")+" · "+t.email,"support-ticket-byline");add("p",t.type+" · Submitted "+date(t.created_at),"support-ticket-byline");add("p",t.message,"support-ticket-message");
 const form=document.createElement("form");form.className="support-response-form";
 const statusLabel=node("label","Status");const statusSelect=document.createElement("select");statusSelect.id="ticketStatus";for(const s of ["new","in_progress","resolved","closed"])statusSelect.add(new Option(s.replace("_"," "),s));statusSelect.value=t.status;
 const priorityLabel=node("label","Priority");const priority=document.createElement("select");priority.id="ticketPriority";for(const p of ["low","normal","high","urgent"])priority.add(new Option(p,p));priority.value=t.priority||"normal";
 const responseLabel=node("label","Response guidance for AI");const response=document.createElement("textarea");response.id="ticketResponse";response.rows=5;response.maxLength=5000;response.value=t.admin_response||"";response.placeholder="Enter the key points the AI should communicate. The AI will compose the customer email.";const timeframeLabel=node("label","Timeframe / expected next update");const timeframe=document.createElement("input");timeframe.id="ticketResponseTimeframe";timeframe.type="text";timeframe.maxLength=500;timeframe.placeholder="e.g. within 2 business days, by 15 Dec 2026, or no deadline";
 const save=document.createElement("button");save.className="button button-primary";save.type="submit";save.textContent="Save update and email response";
 form.append(statusLabel,statusSelect,priorityLabel,priority,responseLabel,response,timeframeLabel,timeframe,save);form.addEventListener("submit",async e=>{e.preventDefault();save.disabled=true;const originalLabel=save.textContent;save.textContent="Saving…";message(notice,"AI is composing the support response…");try{const result=await invokeAdmin({action:"support-update",ticketId:t.id,status:statusSelect.value,priority:priority.value,response:(response.value.trim()===(t.admin_response||"")&&!timeframe.value.trim()?"":response.value.trim()),timeframe:timeframe.value.trim()});if(result.emailSent){message(notice,"AI-composed support response sent successfully.");}else if(result.emailError){message(notice,"Update saved, but email was NOT sent. "+result.emailError,true);}else{message(notice,"Support update saved. No response email was requested.");}await loadSupportTickets();const fresh=supportTickets.find(x=>x.id===t.id);if(fresh)renderSupportDetail(fresh);if(result.generatedResponse)document.getElementById("ticketResponse").value=result.generatedResponse;}catch(err){message(notice,err.message,true);}finally{save.disabled=false;save.textContent=originalLabel;}});
 detail.append(form);
}
for(const id of ["supportSearch","supportStatusFilter","supportTypeFilter"])document.getElementById(id)?.addEventListener(id==="supportSearch"?"input":"change",renderSupportTickets);
document.getElementById("refreshSupport")?.addEventListener("click",loadSupportTickets);
document.getElementById("refreshSubscriptions")?.addEventListener("click",loadDashboard);
const originalActivateAdminView=activateAdminView;
activateAdminView=function(viewName){originalActivateAdminView(viewName);if(viewName==="support")loadSupportTickets();};


// Central AI Email Studio. Recipients are resolved from the live account directory;
// the Edge Function independently verifies the account, email and role permission.
const adminEmailForm=document.getElementById("adminEmailForm");
const adminEmailDraftPanel=document.getElementById("adminEmailDraftPanel");
const adminEmailStatus=document.getElementById("adminEmailStatus");
let latestEmailContext=null;
const EMAIL_ACTIONS={
  PRO_CONTROLLER:[
    ["account_welcome","Welcome / account onboarding","Welcome to ChurchFlow"],
    ["account_update","Account status update","Important update about your ChurchFlow account"],
    ["licence_notice","Pro licence / renewal notice","An update about your ChurchFlow Pro licence"],
    ["support_follow_up","Support follow-up","Following up on your ChurchFlow support request"],
    ["product_announcement","Product announcement","ChurchFlow product announcement"],
    ["maintenance_notice","Maintenance / service notice","ChurchFlow service and maintenance notice"]
  ],
  CONTROLLER:[
    ["account_update","Account status update","Important update about your ChurchFlow account"],
    ["licence_notice","Pro licence / renewal notice","An update about your ChurchFlow Pro licence"],
    ["support_follow_up","Support follow-up","Following up on your ChurchFlow support request"]
  ],
  OPERATOR:[]
};
const STUDIO_ACTIONS={
  PRO_CONTROLLER:[["send_customer_email","Compose and send an AI-assisted customer email"],["account_access","Ban, suspend or restore account access"],["grant_pro_access","Grant complimentary Pro access"]],
  CONTROLLER:[["send_customer_email","Compose and send an AI-assisted customer email"]],
  OPERATOR:[]
};
let emailStudioConfigured=false;
let emailStudioRole=null;
function configureEmailStudio(data){
  const recipient=document.getElementById("adminEmailRecipient");
  const action=document.getElementById("adminEmailAction");
  const messageType=document.getElementById("adminEmailMessageType");
  const draftPanel=document.getElementById("adminEmailDraftPanel");
  const firstConfigure=!emailStudioConfigured;
  const roleChanged=emailStudioRole!==data.role;
  const saved={recipient:recipient.value,action:action.value,messageType:messageType.value,purpose:document.getElementById("adminEmailPurpose").value,reason:document.getElementById("adminEmailReason").value,timeframe:document.getElementById("adminEmailTimeframe").value,facts:document.getElementById("adminEmailFacts").value,subject:document.getElementById("adminEmailSubject").value,body:document.getElementById("adminEmailBody").value,draftVisible:!draftPanel.hidden};
  const canUseEmail=(data.role==="PRO_CONTROLLER"||data.role==="CONTROLLER")&&data.permissions?.viewContactDetails===true;
  const section=document.querySelector('[data-admin-panel="email"]');
  if(section)section.hidden=!canUseEmail;
  const accounts=(data.accounts||[]).filter(account=>account.id&&account.emailVerified&&account.email&&!account.email.includes("•")&&account.email!=="Hidden");
  recipient.replaceChildren(new Option("Choose a registered account…",""));
  for(const account of accounts)recipient.add(new Option((account.name||"ChurchFlow account")+" · "+account.email,account.id));
  action.replaceChildren(new Option("Choose a dashboard action…",""));
  for(const [value,label] of (STUDIO_ACTIONS[data.role]||[]))action.add(new Option(label,value));
  messageType.replaceChildren(new Option("Choose an email template…",""));
  for(const [value,label] of (EMAIL_ACTIONS[data.role]||[]))messageType.add(new Option(label,value));
  recipient.value=accounts.some(account=>account.id===saved.recipient)?saved.recipient:"";
  action.value=(STUDIO_ACTIONS[data.role]||[]).some(item=>item[0]===saved.action)?saved.action:"";
  messageType.value=(EMAIL_ACTIONS[data.role]||[]).some(item=>item[0]===saved.messageType)?saved.messageType:"";
  for(const [id,value] of [["adminEmailPurpose",saved.purpose],["adminEmailReason",saved.reason],["adminEmailTimeframe",saved.timeframe],["adminEmailFacts",saved.facts],["adminEmailSubject",saved.subject],["adminEmailBody",saved.body]])document.getElementById(id).value=value;
  const isEmail=action.value==="send_customer_email";
  messageType.disabled=!canUseEmail;
  messageType.hidden=!isEmail;
  document.querySelector('label[for="adminEmailMessageType"]').hidden=!isEmail;
  document.getElementById("adminEmailGenerate").hidden=!isEmail;
  for(const id of ["adminEmailTimeframe","adminEmailFacts"]){document.getElementById(id).hidden=!isEmail;document.querySelector('label[for="'+id+'"]').hidden=!isEmail;}
  const contextStillMatches=latestEmailContext&&recipient.value===latestEmailContext.recipientUserId&&messageType.value===latestEmailContext.emailAction&&saved.reason.trim()===latestEmailContext.reason;
  draftPanel.hidden=!(isEmail&&saved.draftVisible&&contextStillMatches);
  recipient.disabled=!canUseEmail||accounts.length===0;
  action.disabled=!canUseEmail;
  if(firstConfigure||roleChanged){
    if(!canUseEmail)message(adminEmailStatus,"Email Studio is unavailable for your administrator role or contact-data permissions.",true);
    else if(!accounts.length)message(adminEmailStatus,"No verified registered accounts with available contact details were returned.");
    else message(adminEmailStatus,"Choose a registered account and an action permitted for your role.");
  }
  emailStudioConfigured=true;
  emailStudioRole=data.role;
}
function selectedEmailContext(){
  const accountId=document.getElementById("adminEmailRecipient").value;
  const account=(snapshot?.accounts||[]).find(item=>item.id===accountId);
  const studioAction=document.getElementById("adminEmailAction").value;
  const allowed=(STUDIO_ACTIONS[snapshot?.role]||[]).some(item=>item[0]===studioAction);
  if(!account||!account.emailVerified||!account.email||account.email.includes("•")||!allowed)return null;
  return {recipientUserId:account.id,recipientEmail:account.email,recipientName:account.name||"ChurchFlow customer",studioAction};
}

document.getElementById("adminEmailRecipient")?.addEventListener("change",()=>{
  const account=(snapshot?.accounts||[]).find(item=>item.id===document.getElementById("adminEmailRecipient").value);
  document.getElementById("adminEmailName").value=account?.name||"ChurchFlow customer";
  latestEmailContext=null;adminEmailDraftPanel.hidden=true;
  message(adminEmailStatus,account?.emailVerified?"Registered account selected. Now choose a dashboard action.":"Choose an account with a verified email address.",!account?.emailVerified);
  document.getElementById("adminEmailAction").dispatchEvent(new Event("change"));
});
for(const id of ["adminEmailReason","adminEmailTimeframe","adminEmailFacts"]){
  document.getElementById(id)?.addEventListener("input",()=>{
    if(latestEmailContext){latestEmailContext=null;adminEmailDraftPanel.hidden=true;message(adminEmailStatus,"Email details changed. Generate a fresh draft before sending.");}
  });
}
document.getElementById("adminEmailAction")?.addEventListener("change",()=>{
  latestEmailContext=null;adminEmailDraftPanel.hidden=true;
  const selected=selectedEmailContext();
  const isEmail=selected?.studioAction==="send_customer_email";
  const isAccount=selected?.studioAction==="account_access";
  const isPro=selected?.studioAction==="grant_pro_access";
  adminEmailDraftPanel.hidden=true;
  document.getElementById("adminEmailGenerate").hidden=!isEmail;
  document.getElementById("adminEmailMessageType").hidden=!isEmail;
  document.querySelector('label[for="adminEmailMessageType"]').hidden=!isEmail;
  for(const id of ["adminEmailTimeframe","adminEmailFacts"]){
    document.getElementById(id).hidden=!isEmail;
    document.querySelector('label[for="'+id+'"]').hidden=!isEmail;
  }
  document.getElementById("adminEmailDashboardActionPanel").hidden=!isAccount;
  document.getElementById("adminEmailProActionPanel").hidden=!isPro;
  document.getElementById("adminEmailPurpose").value="";
  document.getElementById("adminEmailMessageType").value="";
  document.getElementById("adminEmailBanDuration").hidden=document.getElementById("adminEmailAccountAction").value!=="temporary-ban";
  document.querySelector('label[for="adminEmailBanDuration"]').hidden=document.getElementById("adminEmailAccountAction").value!=="temporary-ban";
  if(isEmail){
    const type=(EMAIL_ACTIONS[snapshot?.role]||[])[0];
    document.getElementById("adminEmailPurpose").value=type?.[2]||"ChurchFlow customer communication";
    message(adminEmailStatus,"Describe the email reason and timeframe, then generate a draft.");
  }else if(isAccount)message(adminEmailStatus,"Choose the account access action and duration. ChurchFlow will email the registered account before applying the action.");
  else if(isPro)message(adminEmailStatus,"Choose the complimentary Pro duration. ChurchFlow will email the selected account and record the grant.");
  else message(adminEmailStatus,"Choose an action available to your role.");
});
document.getElementById("adminEmailMessageType")?.addEventListener("change",()=>{
  latestEmailContext=null;adminEmailDraftPanel.hidden=true;
  const type=(EMAIL_ACTIONS[snapshot?.role]||[]).find(item=>item[0]===document.getElementById("adminEmailMessageType").value);
  document.getElementById("adminEmailPurpose").value=type?.[2]||"";
});
async function generateAdminEmailDraft(){
  const selected=selectedEmailContext();
  const reason=document.getElementById("adminEmailReason").value.trim();
  const emailAction=document.getElementById("adminEmailMessageType").value;
  const actionMeta=(EMAIL_ACTIONS[snapshot?.role]||[]).find(item=>item[0]===emailAction);
  if(!selected||selected.studioAction!=="send_customer_email"||!actionMeta){message(adminEmailStatus,"Select a verified registered account and an email action allowed for your role.",true);return;}
  if(!reason){message(adminEmailStatus,"Enter the reason and key points first.",true);return;}
  const button=document.getElementById("adminEmailGenerate");
  button.disabled=true;button.textContent="Composing with AI…";
  try{
    const result=await invokeAdmin({action:"compose-email",recipientUserId:selected.recipientUserId,emailAction,purpose:actionMeta[2],recipientName:selected.recipientName,reason,timeframe:document.getElementById("adminEmailTimeframe").value.trim(),facts:document.getElementById("adminEmailFacts").value.trim()});
    document.getElementById("adminEmailSubject").value=result.draft.subject;
    document.getElementById("adminEmailBody").value=result.draft.body;
    latestEmailContext={...selected,emailAction,reason};
    adminEmailDraftPanel.hidden=false;message(adminEmailStatus,"Draft generated for "+selected.recipientEmail+". Review the recipient, action, dates and message before sending.");
  }catch(error){message(adminEmailStatus,error.message||"Could not generate the email.",true);}
  finally{button.disabled=false;button.textContent="Generate AI email draft";}
}
adminEmailForm?.addEventListener("submit",event=>{event.preventDefault();if(selectedEmailContext()?.studioAction==="send_customer_email")generateAdminEmailDraft();});
document.getElementById("adminEmailRegenerate")?.addEventListener("click",generateAdminEmailDraft);
document.getElementById("adminEmailSend")?.addEventListener("click",async()=>{
  const button=document.getElementById("adminEmailSend");
  const selected=selectedEmailContext();
  const subject=document.getElementById("adminEmailSubject").value.trim();
  const emailBody=document.getElementById("adminEmailBody").value.trim();
  const currentReason=document.getElementById("adminEmailReason").value.trim();
  if(!selected||selected.studioAction!=="send_customer_email"||!subject||!emailBody||!latestEmailContext){message(adminEmailStatus,"Generate and review a complete draft for a registered account before sending.",true);return;}
  if(selected.recipientUserId!==latestEmailContext.recipientUserId||document.getElementById("adminEmailMessageType").value!==latestEmailContext.emailAction||currentReason!==latestEmailContext.reason){message(adminEmailStatus,"The recipient, action or reason changed after the draft was generated. Regenerate the email first.",true);return;}
  if(!confirm("Send this "+latestEmailContext.emailAction.replaceAll("_"," ")+" email to "+selected.recipientEmail+"?"))return;
  button.disabled=true;button.textContent="Sending…";
  try{
    const result=await invokeAdmin({action:"send-email",recipientUserId:selected.recipientUserId,emailAction:latestEmailContext.emailAction,subject,emailBody,reason:currentReason});
    message(adminEmailStatus,result.warning||"Email accepted by the configured sender. Delivery ID: "+(result.emailDeliveryId||"recorded"));
    latestEmailContext=null;
  }catch(error){
    message(adminEmailStatus,"EMAIL NOT SENT — "+(error.message||"The configured email provider rejected the request. Your draft has been kept; review this error before retrying."),true);
    console.error("ChurchFlow admin email send failed:",error);
  }
  finally{button.disabled=false;button.textContent="Retry send";}
});
document.getElementById("adminEmailAccountAction")?.addEventListener("change",()=>{
  const temporary=document.getElementById("adminEmailAccountAction").value==="temporary-ban";
  document.getElementById("adminEmailBanDuration").hidden=!temporary;
  document.querySelector('label[for="adminEmailBanDuration"]').hidden=!temporary;
});
document.getElementById("adminEmailApplyAccountAction")?.addEventListener("click",async()=>{
  const selected=selectedEmailContext(), action=document.getElementById("adminEmailAccountAction").value;
  const reason=document.getElementById("adminEmailReason").value.trim();
  if(!selected||selected.studioAction!=="account_access"||!reason){message(adminEmailStatus,"Select a registered account and provide a reason before applying this dashboard action.",true);return;}
  if(!confirm("ChurchFlow will email "+selected.recipientEmail+" before applying this account action. Continue?"))return;
  const button=document.getElementById("adminEmailApplyAccountAction");button.disabled=true;
  try{
    const payload={action:action==="temporary-ban"||action==="permanent-ban"?"ban-account":action==="suspend"?"suspend-account":"restore-account",kind:action==="temporary-ban"?"temporary":action==="permanent-ban"?"permanent":"",durationHours:Number(document.getElementById("adminEmailBanDuration").value),userId:selected.recipientUserId,reason};
    const result=await invokeAdmin(payload);
    message(adminEmailStatus,"Account action completed and notice email accepted for "+selected.recipientEmail+".");
    await loadDashboard();
  }catch(error){message(adminEmailStatus,error.message||"Account action failed.",true);}
  finally{button.disabled=false;}
});
document.getElementById("adminEmailGrantPro")?.addEventListener("click",async()=>{
  const selected=selectedEmailContext(),reason=document.getElementById("adminEmailReason").value.trim(),durationDays=Number(document.getElementById("adminEmailProDuration").value);
  if(!selected||selected.studioAction!=="grant_pro_access"||!reason||!Number.isInteger(durationDays)||durationDays<0||durationDays>3650){message(adminEmailStatus,"Select a registered account, a valid duration and a reason.",true);return;}
  if(!confirm("Grant complimentary Pro to "+selected.recipientEmail+" and send the beneficiary email?"))return;
  const button=document.getElementById("adminEmailGrantPro");button.disabled=true;
  try{
    const result=await invokeAdmin({action:"grant-pro-access",userId:selected.recipientUserId,reason,durationDays});
    message(adminEmailStatus,result.warning||("Complimentary Pro granted and beneficiary email accepted"+(result.expiresAt?"; expires "+date(result.expiresAt):".")));
    await loadDashboard();
  }catch(error){message(adminEmailStatus,error.message||"Pro grant failed.",true);}
  finally{button.disabled=false;}
});
