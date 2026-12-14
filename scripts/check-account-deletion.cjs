const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const accountHtml = read("website/account.html");
const accountJs = read("website/account.js");
const adminHtml = read("website/admin.html");
const adminJs = read("website/admin.js");
const adminFunction = read("supabase/functions/churchflow-admin/index.ts");
const selfFunction = read("supabase/functions/account-self-delete/index.ts");
const migration = read("supabase/migrations/20261214000100_account_deletion_safety.sql");
const adminEdge = read("supabase/functions/churchflow-admin/index.ts");
const config = read("supabase/config.toml");
const checks = [
  ["Account page exposes permanent self-service deletion", accountHtml.includes('id="deleteOwnAccount"') && accountJs.includes('account-self-delete')],
  ["Self-service deletion requires explicit typed confirmation", accountJs.includes('confirmation !== "DELETE"') && accountJs.includes('Permanently delete')],
  ["Self-service endpoint verifies the caller and uses server-side Auth deletion", selfFunction.includes("userClient.auth.getUser()") && selfFunction.includes("admin.auth.admin.deleteUser(userId)")],
  ["Self-service deletion protects Church Team ownership and the last PRO CONTROLLER", selfFunction.includes("church_teams") && selfFunction.includes("last PRO CONTROLLER")],
  ["Admin dashboard exposes permanent deletion only in the account manager", adminHtml.includes('id="adminDeleteAccountPanel"') && adminJs.includes('snapshot?.role !== "PRO_CONTROLLER"')],
  ["Admin deletion requires PRO CONTROLLER, a reason and typed confirmation", adminFunction.includes('action === "delete-account"') && adminFunction.includes('role !== "PRO_CONTROLLER"') && adminJs.includes('typed !== "DELETE"')],
  ["Admin deletion blocks self-deletion, team-owner deletion and removal of the last PRO CONTROLLER", adminFunction.includes("targetUserId === authData.user.id") && adminFunction.includes("church_teams") && adminFunction.includes("last PRO CONTROLLER")],
  ["Deletion preserves audit history and nulls account references safely", migration.includes("actor_email") && migration.includes("affected_email") && migration.includes("on delete set null")],
  ["Self-deletion endpoint is deployed with custom session verification", config.includes("[functions.account-self-delete]") && config.includes("verify_jwt = false")],
  ["Administrator invitations do not depend on optional AI provider configuration", adminEdge.includes("You have been invited to join the ChurchFlow administration team.") && !adminEdge.includes('const draft = await composeChurchFlowEmail({ purpose: "Invite a person to join the ChurchFlow administration team.')],
  ["Administrator access forms use the shared Edge Function error decoder", adminJs.includes("async function invokeAdmin(body)") && adminJs.includes('action: "invite-admin"') && adminJs.includes('action: "grant-admin-access"') && adminJs.includes('operation: "revoke"')],
  ["PRO_CONTROLLER invitations grant full permissions through invite and existing-account flows", adminFunction.includes('["PRO_CONTROLLER", "CONTROLLER", "OPERATOR"].includes(nextRole)') && (adminFunction.match(/nextRole === "PRO_CONTROLLER"\s*\? \{ viewAccounts: true, viewContactDetails: true, viewDeviceDetails: true \}/g) || []).length === 2 && adminJs.includes("syncProControllerPermissionControls") && adminHtml.includes("PRO_CONTROLLER — Full administration")],
];
let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "PASS " : "FAIL ") + label);
  if (!ok) failed = true;
}
if (failed) process.exitCode = 1;
else console.log("ChurchFlow account deletion checks passed.");
