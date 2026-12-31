'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const server = fs.readFileSync('supabase/functions/churchflow-admin/index.ts', 'utf8');
const ui = fs.readFileSync('website/admin.js', 'utf8');
const checks = [
  ['Admin AI imports the shared ChurchFlow AI provider module', server.includes('generateChurchFlowAIText, churchFlowAIProviderStatus') && server.includes('../_shared/churchflow-ai.ts')],
  ['Admin AI calls the shared provider rather than its own model endpoint', server.includes('generateChurchFlowAIText(systemPrompt, prompt)')],
  ['Admin AI returns only safe shared-provider configuration flags', server.includes('providerStatus = churchFlowAIProviderStatus()') && server.includes('providerStatus, auditRecorded: true') && !server.includes('apiKey: providerStatus')],
  ['Admin AI dashboard displays provider configuration without credential values', ui.includes('function renderAdminAiProviderStatus(status)') && ui.includes('adminAiProviderStatus') && ui.includes('Credential values are never displayed.')],
  ['Admin AI requires an authenticated administrator role', server.includes('validRoles.includes(access.role as AdminRole)') && server.includes('if (!permissions.viewAccounts)')],
  ['Operator defaults exclude contact, device and administrator management', server.includes('viewContactDetails: false, viewDeviceDetails: false, manageAdminRoles: false')],
  ['Operator permissions cannot be elevated by stored contact or device flags', server.includes('viewContactDetails: role === "OPERATOR" ? false') && server.includes('viewDeviceDetails: role === "OPERATOR" ? false')],
  ['Dashboard context is aggregate-only and permission-filtered', server.includes('aggregate-only dashboard snapshot') && server.includes('No names,') && server.includes('permissions.viewDeviceDetails') && server.includes('permissions.viewContactDetails')],
  ['Only permitted dashboard views are proposed', server.includes('const allowedViews = ["overview", "accounts", "admin-ai"]') && server.includes('allowedViews.includes(item.view)')],
  ['AI cannot propose account or licence mutations', server.includes('Never propose account, licence, administrator-role, support-ticket, email, deletion, restriction, restoration')],
  ['Confirmation rejects unsupported action types', server.includes('else return reply({ error: "This Admin AI action is not supported." }, 400)')],
  ['Confirmation re-checks the current role and permissions', server.indexOf('const { data: access, error: accessError }') < server.indexOf('if (action === "admin-ai-confirm")')],
  ['Action approval fails closed if audit logging fails', server.includes('if (auditError) return reply({ error: "The action could not be recorded, so it was not approved." }, 503)')],
  ['Admin AI withholds answers when query audit logging fails', server.includes('if (auditError) {') && server.includes('Admin AI could not record this request securely') && server.includes('auditRecorded: true')],
  ['UI requires explicit confirmation and offers cancellation', ui.includes('Confirm action') && ui.includes('Cancel') && ui.includes('admin-ai-confirm')],
  ['UI only renders the supported typed actions', ui.includes('proposal?.type === "refresh_dashboard"') && ui.includes('proposal?.type === "navigate_view"')]
];
for (const [label, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + label);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
else console.log('ChurchFlow Admin AI role and action security checks passed.');
