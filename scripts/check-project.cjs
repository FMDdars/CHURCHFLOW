'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const requiredFiles = [
  'index.html', 'display.html', 'manifest.webmanifest', 'main.js', 'preload.js', 'NDI 6 Runtime.exe', 'build/ndi-runtime-installer.nsh',
  'src/app.js', 'src/pro-media-sharing.js', 'src/pro-ai-assistant.js', 'src/pro-live-captions.js', 'src/service-automation.js', 'src/service-history.js', 'src/obs-websocket-client.js', 'src/obs-control.js', 'src/rtmp-studio.js', 'scripts/check-rtmp-studio.cjs', 'src/controller.html', 'src/controller.js', 'src/controller.css', 'src/controller-access.js', 'scripts/check-controller-access.cjs', 'src/output-routing.js', 'scripts/check-output-routing.cjs', 'scripts/check-slide-transitions.cjs', 'src/styles.css', 'assets/churchflow.ico', 'assets/churchflow.png',
  'native/ndi/binding.gyp', 'native/ndi/ndi_sender.cpp', 'native/ndi/include/README.md', 'scripts/check-ndi-receiver.cjs',
  'native/ndi/include/Processing.NDI.Lib.h', 'native/ndi/include/Processing.NDI.compat.h',
  'native/ndi/include/Processing.NDI.structs.h', 'native/ndi/include/Processing.NDI.Find.h',
  'native/ndi/include/Processing.NDI.Recv.h', 'native/ndi/include/Processing.NDI.Recv.ex.h',
  'native/ndi/include/Processing.NDI.RecvAdvertiser.h', 'native/ndi/include/Processing.NDI.RecvListener.h',
  'native/ndi/include/Processing.NDI.Send.h', 'native/ndi/include/Processing.NDI.SendAdvertiser.h',
  'native/ndi/include/Processing.NDI.SendListener.h', 'native/ndi/include/Processing.NDI.Routing.h',
  'native/ndi/include/Processing.NDI.utilities.h', 'native/ndi/include/Processing.NDI.deprecated.h',
  'native/ndi/include/Processing.NDI.FrameSync.h', 'native/ndi/include/Processing.NDI.DynamicLoad.h',
  'native/ndi/include/Processing.NDI.Lib.cplusplus.h',
  '.github/workflows/windows-installer.yml',
  'website/account.html', 'website/account.js', 'website/account.css', 'website/download-integrity.mjs', 'scripts/check-download-integrity.cjs', 'scripts/check-runtime-dependencies.cjs', 'website/remote-controller.html',
  'supabase/functions/team-accounts/index.ts', 'supabase/migrations/20261208000700_pro_team_accounts.sql',
  'supabase/functions/team-media/index.ts', 'supabase/migrations/20261208000800_pro_team_media.sql', 'supabase/functions/team-services/index.ts', 'supabase/migrations/20261208001200_pro_team_services.sql', 'supabase/migrations/20261209000100_team_service_schedule_timezone.sql', 'supabase/migrations/20261209000200_atomic_pro_device_activation.sql'
];
const problems = [];
const iconPath = path.join(root, 'assets/churchflow.ico');
if (fs.existsSync(iconPath)) {
  const iconHeader = fs.readFileSync(iconPath).subarray(0, 6);
  if (iconHeader.length !== 6 || iconHeader[0] !== 0 || iconHeader[1] !== 0 || iconHeader[2] !== 1 || iconHeader[3] !== 0 || (iconHeader[4] | (iconHeader[5] << 8)) === 0) problems.push('assets/churchflow.ico is not a valid Windows icon file.');
}
const ndiAddonPath = path.join(root, 'native/ndi/build/Release/churchflow_ndi.node');
if (process.env.CI === 'true' && !fs.existsSync(ndiAddonPath)) {
  problems.push('The Electron-compatible NDI native addon was not built before packaging.');
}
for (const relative of requiredFiles) {
  if (!fs.existsSync(path.join(root, relative))) problems.push(`Missing required file: ${relative}`);
}

for (const relative of ['main.js', 'preload.js', 'src/app.js', 'src/controller.js', 'src/pro-media-sharing.js', 'src/pro-ai-assistant.js', 'src/pro-live-captions.js', 'src/service-automation.js', 'src/service-history.js', 'src/obs-websocket-client.js', 'src/obs-control.js', 'src/rtmp-studio.js', 'src/controller-access.js', 'src/output-routing.js']) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) continue;
  try { new vm.Script(fs.readFileSync(file, 'utf8'), { filename: relative }); }
  catch (error) { problems.push(`${relative} syntax error: ${error.message}`); }
}

const html = fs.existsSync(path.join(root, 'index.html')) ? fs.readFileSync(path.join(root, 'index.html'), 'utf8') : '';
const appJs = fs.existsSync(path.join(root, 'src/app.js')) ? fs.readFileSync(path.join(root, 'src/app.js'), 'utf8') : '';
const serviceAutomationJs = fs.existsSync(path.join(root, 'src/service-automation.js')) ? fs.readFileSync(path.join(root, 'src/service-automation.js'), 'utf8') : '';
const serviceHistoryJs = fs.existsSync(path.join(root, 'src/service-history.js')) ? fs.readFileSync(path.join(root, 'src/service-history.js'), 'utf8') : '';
const obsClientJs = fs.existsSync(path.join(root, 'src/obs-websocket-client.js')) ? fs.readFileSync(path.join(root, 'src/obs-websocket-client.js'), 'utf8') : '';
const obsControlJs = fs.existsSync(path.join(root, 'src/obs-control.js')) ? fs.readFileSync(path.join(root, 'src/obs-control.js'), 'utf8') : '';
const controllerJs = fs.existsSync(path.join(root, 'src/controller.js')) ? fs.readFileSync(path.join(root, 'src/controller.js'), 'utf8') : '';
const controllerHtml = fs.existsSync(path.join(root, 'src/controller.html')) ? fs.readFileSync(path.join(root, 'src/controller.html'), 'utf8') : '';
const css = fs.existsSync(path.join(root, 'src/styles.css')) ? fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8') : '';
const accountHtml = fs.existsSync(path.join(root, 'website/account.html')) ? fs.readFileSync(path.join(root, 'website/account.html'), 'utf8') : '';
const accountJs = fs.existsSync(path.join(root, 'website/account.js')) ? fs.readFileSync(path.join(root, 'website/account.js'), 'utf8') : '';
const teamFunction = fs.existsSync(path.join(root, 'supabase/functions/team-accounts/index.ts')) ? fs.readFileSync(path.join(root, 'supabase/functions/team-accounts/index.ts'), 'utf8') : '';
const teamMigration = fs.existsSync(path.join(root, 'supabase/migrations/20261208000700_pro_team_accounts.sql')) ? fs.readFileSync(path.join(root, 'supabase/migrations/20261208000700_pro_team_accounts.sql'), 'utf8') : '';
const proDownloadFunction = fs.readFileSync(path.join(root, 'supabase/functions/request-download/index.ts'), 'utf8');
const proDownloadWorkflow = fs.readFileSync(path.join(root, '.github/workflows/build-pro-installer.yml'), 'utf8');

const packageLock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const expectedLockedVersions = { 'adm-zip': '0.6.1', 'pdfjs-dist': '6.5.438', 'electron-builder': '26.18.1', 'node-gyp': '13.2.0', 'node-addon-api': '8.9.2', 'tar': '8.1.5' };
for (const [name, version] of Object.entries(expectedLockedVersions)) {
  if (packageLock.packages?.[`node_modules/${name}`]?.version !== version) problems.push(`The npm lockfile must pin ${name} to ${version}.`);
}
for (const workflowPath of ['.github/workflows/validate-windows-pr.yml', '.github/workflows/windows-installer.yml', '.github/workflows/build-pro-installer.yml']) {
  const workflow = fs.readFileSync(path.join(root, workflowPath), 'utf8');
  if (!workflow.includes('run: npm ci')) problems.push(`The ${workflowPath} workflow must use npm ci and the committed lockfile.`);
}
const supabaseDeployHelper = fs.readFileSync(path.join(root, 'scripts/deploy-supabase.ps1'), 'utf8');
const supabaseDeployWorkflow = fs.readFileSync(path.join(root, '.github/workflows/deploy-supabase.yml'), 'utf8');
const supabaseReadme = fs.readFileSync(path.join(root, 'supabase/README.md'), 'utf8');
const requiredEdgeFunctions = ['get-pro-prices', 'create-flutterwave-checkout', 'flutterwave-webhook', 'flutterwave-refund-webhook', 'activate-device', 'validate-device', 'deactivate-device', 'request-download', 'cloud-backup', 'team-accounts', 'team-media', 'team-services', 'remote-control'];
for (const name of requiredEdgeFunctions) {
  if (!supabaseDeployHelper.includes(`"${name}"`) || !supabaseDeployWorkflow.includes(name) || !supabaseReadme.includes(`\`${name}\``)) problems.push(`Supabase deployment documentation and helpers must include ${name}.`);
}
const requiredMigrations = ['20261209000200_atomic_pro_device_activation.sql', '20261208000700_pro_team_accounts.sql', '20261208000800_pro_team_media.sql', '20261208000900_pro_download_bucket_size.sql', '20261208001000_pro_remote_control.sql', '20261208001100_pro_pastor_role.sql', '20261208001200_pro_team_services.sql', '20261209000100_team_service_schedule_timezone.sql'];
for (const name of requiredMigrations) if (!supabaseReadme.includes(name)) problems.push(`Supabase production documentation is missing migration ${name}.`);
if (!supabaseDeployHelper.includes('Read-Host') || !supabaseDeployHelper.includes('DEPLOY') || !supabaseDeployWorkflow.includes("inputs.confirm_deployment == 'DEPLOY'")) problems.push('Production Supabase deployment must require explicit DEPLOY confirmation.');

if (!proDownloadWorkflow.includes('Get-FileHash -LiteralPath $partPath -Algorithm SHA256') || !proDownloadWorkflow.includes('sha256 = $partHash') || !proDownloadWorkflow.includes('size = $read')) problems.push('Private Pro installer builds must publish a SHA-256 digest and byte size for every uploaded chunk.');
if (!proDownloadWorkflow.includes('github.event.workflow_run.head_sha') || !proDownloadWorkflow.includes('Verify the packaged source commit') || !proDownloadWorkflow.includes('git rev-parse HEAD')) problems.push('Workflow-triggered Pro installer builds must pin and verify the exact Standard release source commit.');
if (!proDownloadWorkflow.includes('github.event.workflow_run.run_number') || !proDownloadWorkflow.includes('Match the exact triggering ChurchFlow release version and source') || !proDownloadWorkflow.includes('commits/$tag') || !proDownloadWorkflow.includes('must be dispatched from the exact published Standard release commit')) problems.push('Pro installer builds must match the exact triggering Standard release version and verify that its tag resolves to the packaged source commit.');
if (!proDownloadWorkflow.includes('$tag -notmatch') || !proDownloadWorkflow.includes('$version = $Matches[1]') || !proDownloadWorkflow.includes('npm version $version --no-git-tag-version') || !proDownloadWorkflow.includes('CHURCHFLOW_PRO_VERSION=$version') || !proDownloadWorkflow.includes('Could not determine the latest stable ChurchFlow 0.9.x release version.')) problems.push('Pro installer version selection must include a complete, validated manual-release fallback and publish the selected version to the build environment.');
if (!proDownloadFunction.includes('part.sha256') || !proDownloadFunction.includes('manifestBytes !== manifest.totalBytes') || !proDownloadFunction.includes('part.size') || !proDownloadFunction.includes('part.path')) problems.push('The private Pro download API must validate chunk hashes, sizes, safe object paths and total manifest size.');
const downloadIntegrityHelper = fs.readFileSync(path.join(root, 'website/download-integrity.mjs'), 'utf8');
if (!accountJs.includes('fetchVerifiedDownloadPart(part') || !downloadIntegrityHelper.includes('verifyDownloadPart(bytes') || !downloadIntegrityHelper.includes('crypto.subtle.digest("SHA-256"') || !downloadIntegrityHelper.includes('bytes.byteLength !== expected.size') || !downloadIntegrityHelper.includes('actualHash !== expected.sha256.toLowerCase()')) problems.push('The Pro account download must verify every chunk size and SHA-256 digest before assembling the installer.');
if (!fs.readFileSync(path.join(root, 'package.json'), 'utf8').includes('check-download-integrity.cjs')) problems.push('The Pro installer integrity tests must run as part of npm check.');

try {
  const accountSyntax = accountJs
    .replace(/^import\s+\{\s*createClient\s*\}\s+from\s+[^;]+;\s*/m, 'const createClient = () => {};')
    .replace(/import\s+\{\s*fetchVerifiedDownloadPart\s*\}\s+from\s+[^;]+;\s*/, '');
  new vm.Script(accountSyntax, { filename: 'website/account.js' });
} catch (error) { problems.push(`website/account.js syntax error: ${error.message}`); }
if (!accountJs.includes('params.get("tx_ref")') || !accountJs.includes('params.get("reference")')) problems.push('Flutterwave return handling must recognise both tx_ref and reference callback parameters.');
if (!accountJs.includes('order.status === "paid"') || !accountJs.includes('server-side verification') || !accountJs.includes('transaction_id')) problems.push('Flutterwave return handling must poll the server-owned order state and never trust browser callback status.');
const flutterwaveWebhook = fs.readFileSync(path.join(root, 'supabase/functions/flutterwave-webhook/index.ts'), 'utf8');
if (!flutterwaveWebhook.includes('transaction.status === "failed"') || !flutterwaveWebhook.includes('status: "failed"')) problems.push('Verified failed Flutterwave transactions must mark pending orders failed so the account return can show the correct outcome.');
if (!flutterwaveWebhook.includes('order.status === "refunded"') || !flutterwaveWebhook.includes('Order already refunded')) problems.push('A delayed successful charge webhook must not reactivate an order already marked refunded.');
const flutterwaveRefundWebhook = fs.readFileSync(path.join(root, 'supabase/functions/flutterwave-refund-webhook/index.ts'), 'utf8');
for (const [name, source] of [['charge', flutterwaveWebhook], ['refund', flutterwaveRefundWebhook]]) {
  if (!source.includes('claimWebhookEvent') || !source.includes('staleBefore') || !source.includes('.lt("received_at", staleBefore)') || !source.includes('return new Response("') || !source.includes('status: 503')) problems.push(`The Flutterwave ${name} webhook must claim event processing atomically and ask the provider to retry while another delivery owns the event.`);
}
if (!accountJs.includes('await reconcileFlutterwaveReturn()')) problems.push('Signed-in customers must reconcile Flutterwave payment returns after loading their account.');
const activateDeviceFunction = fs.readFileSync(path.join(root, 'supabase/functions/activate-device/index.ts'), 'utf8');
const atomicActivationMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209000200_atomic_pro_device_activation.sql'), 'utf8');
if (!activateDeviceFunction.includes('admin.rpc("activate_pro_device"') || activateDeviceFunction.includes('select("id", { count: "exact", head: true })') || !atomicActivationMigration.includes('pg_advisory_xact_lock') || !atomicActivationMigration.includes('DEVICE_LIMIT') || !atomicActivationMigration.includes('to service_role')) problems.push('Pro device activation limits must be enforced atomically by a service-role-only database function.');
if (!supabaseReadme.includes('20261209000200_atomic_pro_device_activation.sql')) problems.push('Supabase production documentation is missing the atomic Pro device activation migration.');
for (const id of ['createTeamForm', 'teamInviteForm', 'teamMembers', 'teamInvitations']) {
  if (!accountHtml.includes(`id="${id}"`)) problems.push(`ChurchFlow team account interface is missing #${id}.`);
}
for (const action of ['create-team', 'accept-invitation', 'invite', 'remove-member', 'change-role', 'revoke-invitation']) {
  if (!teamFunction.includes(action)) problems.push(`ChurchFlow team account endpoint is missing action: ${action}`);
}
for (const required of ['church_teams', 'church_team_memberships', 'church_team_invitations', 'accept_church_team_invitation', 'is_church_team_member']) {
  if (!teamMigration.includes(required)) problems.push(`ChurchFlow team migration is missing: ${required}`);
}
if (!teamFunction.includes('auth.getUser()') || !teamFunction.includes('if (authError || !user)')) problems.push('Team account mutations must verify the authenticated user server-side.');
if (!teamFunction.includes('expires_at') || !teamFunction.includes('token_hash')) problems.push('Team invitations must be expiring and store only token hashes.');
const teamServicesFunction = fs.readFileSync(path.join(root, 'supabase/functions/team-services/index.ts'), 'utf8');
const teamServicesMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209000100_team_service_schedule_timezone.sql'), 'utf8');
if (!teamServicesFunction.includes('schedule_timezone') || !teamServicesFunction.includes('expectedUpdatedAt') || !teamServicesFunction.includes('changed by another team member')) problems.push('Shared service plans must preserve their IANA time zone and reject stale concurrent edits.');
if (!teamServicesMigration.includes('schedule_timezone') || !teamServicesMigration.includes("default 'UTC'")) problems.push('Shared service schedule time-zone migration is incomplete.');
if (!appJs.includes('TEAM_SERVICE_CACHE_KEY') || !appJs.includes('readCachedTeamServicePlans') || !appJs.includes('Offline: showing saved plans')) problems.push('Shared service plans must show a clearly labelled offline cached read-only view.');
if (!appJs.includes('zonedDateTimeToIso') || !appJs.includes('formatTeamSchedule') || !appJs.includes('expectedUpdatedAt')) problems.push('Shared service plan scheduling must use explicit time zones and optimistic concurrency.');
if (!html.includes('id="teamServiceTimezone"') || !html.includes('id="teamServiceCancelEdit"')) problems.push('Shared service plan editing and time-zone controls are missing.');
if (!appJs.includes('editingTeamServiceOrder') || !appJs.includes('teamServiceUseCurrentOrder')) problems.push('Editing a scheduled plan must preserve its saved service order unless the operator explicitly replaces it.');

const ndiSender = fs.readFileSync(path.join(root, 'native/ndi/ndi_sender.cpp'), 'utf8');
if (!ndiSender.includes('GetConnections') || !ndiSender.includes('send_get_no_connections')) problems.push('The NDI sender must expose the native receiver connection count for operator diagnostics.');
if (!html.includes('id="ndiReceiverStatus"') || !appJs.includes('updateNdiReceiverStatus')) problems.push('The NDI receiver connection status panel is incomplete.');
const mediaFunction = fs.existsSync(path.join(root, 'supabase/functions/team-media/index.ts')) ? fs.readFileSync(path.join(root, 'supabase/functions/team-media/index.ts'), 'utf8') : '';
const mediaMigration = fs.existsSync(path.join(root, 'supabase/migrations/20261208000800_pro_team_media.sql')) ? fs.readFileSync(path.join(root, 'supabase/migrations/20261208000800_pro_team_media.sql'), 'utf8') : '';
for (const action of ['prepare-upload', 'complete-upload', 'download', 'delete']) if (!mediaFunction.includes(action)) problems.push(`Team media API is missing action: ${action}`);
for (const required of ['church_team_media', 'churchflow-team-media', 'is_church_team_member']) if (!mediaMigration.includes(required)) problems.push(`Team media migration is missing: ${required}`);
if (!mediaFunction.includes('auth.getUser()') || !mediaFunction.includes('activation.team_id')) problems.push('Team media operations must verify the signed-in team member and activated device.');



if (!html.includes('id="enableWebController"') || !html.includes('id="disableWebController"')) problems.push('Web Controller enable/disable controls are missing from Settings.');
if (!controllerHtml.includes('id="pairCode"') || !controllerHtml.includes('id="libraryList"') || !controllerHtml.includes('id="serviceList"')) problems.push('Web Controller pairing, library or service interface is incomplete.');
for (const endpoint of ['/api/state', '/api/library', '/api/select', '/api/service/add', '/api/service/reorder', '/api/settings', '/api/action']) if (!fs.readFileSync(path.join(root, 'main.js'), 'utf8').includes(endpoint)) problems.push(`Web Controller API endpoint is missing: ${endpoint}`);
if (!controllerJs.includes("'/api/service/reorder'")) problems.push('Web Controller service reorder is not wired to its API.');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
const appSelectors = [...appJs.matchAll(/\$\(['"]#([A-Za-z][A-Za-z0-9_-]*)['"]\)/g)].map((match) => match[1]);
if (!htmlIds.has('settingsButton') || !htmlIds.has('settingsDialog')) problems.push('The Settings button or Settings dialog is missing from index.html.');
if (/data-tab=["']slides["']/.test(html)) problems.push('The Library must not show a separate Slides tab.');
if (/tab\s*=\s*['"]slides['"]/.test(appJs)) problems.push('Announcement slides should return to the Songs Library tab, not a removed Slides tab.');
if (!appJs.includes('element.draggable = true') || !appJs.includes("dataset.dropPosition")) problems.push('Service items must support drag-and-drop reordering.');
if (!appJs.includes("settingsButton?.addEventListener('click', openSettingsDialog)")) problems.push('The Settings button is not wired to open the Settings dialog.');
if (!appJs.includes('settingsDialog.showModal') || !appJs.includes("settingsDialog.setAttribute('open', '')")) problems.push('The Settings dialog is missing its native and fallback open paths.');
const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preloadJs = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
if (!preloadJs.includes('teamMediaShare') || !mainJs.includes("ipcMain.handle('churchflow:team-media-share'")) problems.push('The desktop team media sharing bridge is missing.');
if (!html.includes('id="teamMediaShare"') || !html.includes('id="teamMediaList"') || !html.includes('src/pro-media-sharing.js')) problems.push('The ChurchFlow Pro team media interface is incomplete.');
if (!html.includes('id="commandCentrePanel"') || !html.includes('id="commandCentreLiveState"') || !html.includes('id="commandCentreRefresh"') || !html.includes('id="commandCentreProgressBar"') || !html.includes('id="commandCentreActivity"') || !html.includes('id="commandCentrePrepareNext"')) problems.push('The Pro Command Centre monitoring, service-progress and operator-activity panel is incomplete.');
if (!appJs.includes("checkProFeatureAccess?.('command-centre')") || !appJs.includes('renderCommandCentre()') || !appJs.includes('commandCentreControllerRunning') || !appJs.includes('prepareNextServiceItem') || !appJs.includes('commandCentreServiceProgress') || !appJs.includes('commandCentreActivity')) problems.push('The Pro Command Centre must be entitlement-gated, monitor outputs and provide safe service navigation and activity.');
if (!appJs.includes('commandCentreAccessCheckAt') || !appJs.includes('commandCentreAccessCheckInFlight') || !appJs.includes('>= 30000')) problems.push('The Pro Command Centre must periodically revalidate its licence and hide controls after access is revoked or expires.');
if (!appJs.includes("event.data.type !== 'health-pong'") || !appJs.includes('display.__healthAckAt') || !appJs.includes("type: 'health-ping'") || !appJs.includes("display.location.reload()") || !appJs.includes("health-sync-request") || !fs.readFileSync(path.join(root, 'display.html'), 'utf8').includes("data.type === 'health-ping'")) problems.push('The Pro output health monitor must heartbeat, recover unresponsive renderers and resynchronise their live output.');
if (!html.includes('id="serviceAutomationPanel"') || !html.includes('id="serviceAutomationClock"') || !html.includes('src/service-automation.js')) problems.push('The Pro service automation panel or script is missing.');
if (!serviceAutomationJs.includes("checkProFeatureAccess?.('service-automation')") || !serviceAutomationJs.includes('setInterval(')) problems.push('Service automation must be Pro-gated and provide a working segment timer.');
if (!serviceAutomationJs.includes('audience output was not changed') || !serviceAutomationJs.includes('items[index + 1].click()') || !serviceAutomationJs.includes('use Go live when ready')) problems.push('Service automation must keep live output manual and make next-item selection non-live.');
if (!serviceAutomationJs.includes('localStorage') || !serviceAutomationJs.includes('Cue notes')) problems.push('Service automation must persist per-item timing and operator cue notes.');
if (!serviceAutomationJs.includes('getRecentActivity()') || !serviceAutomationJs.includes('getTimerStatus()')) problems.push('The Command Centre must receive recent local operator activity and service timer status.');
if (!html.includes('id="serviceHistoryPanel"') || !html.includes('id="serviceHistoryList"') || !html.includes('id="serviceHistoryClear"')) problems.push('The Pro service activity history interface is incomplete.');
if (!serviceAutomationJs.includes("checkProFeatureAccess?.('service-history')") || !serviceAutomationJs.includes('Timer completed') || !serviceAutomationJs.includes('RUNTIME_KEY') || !serviceAutomationJs.includes('restoreTimer()')) problems.push('Pro service history must be entitlement-gated and timer state must recover after restart.');
if (!html.includes('id="serviceOrderHistoryPanel"') || !html.includes('id="serviceOrderHistoryList"') || !html.includes('src/service-history.js')) problems.push('The offline Pro service-order archive and restore interface is missing.');
if (!serviceHistoryJs.includes("checkProFeatureAccess?.('service-history')") || !serviceHistoryJs.includes('MAX_RECORDS = 40') || !serviceHistoryJs.includes('async function archive(') || !serviceHistoryJs.includes('function restore(') || !serviceHistoryJs.includes('Live output was not changed')) problems.push('Offline service-order history must be Pro-gated, capped at 40 records and restore without changing live output.');
if (!html.includes('id="obsControlPanel"') || !html.includes('id="obsConnect"') || !html.includes('id="obsStartStream"') || !html.includes('id="obsSceneSelect"') || !html.includes('src/obs-control.js')) problems.push('The ChurchFlow Pro OBS WebSocket interface is incomplete.');
if (!mainJs.includes("churchflow:obs-connect") || !mainJs.includes("churchflow:obs-stream-start") || !mainJs.includes('safeStorage.encryptString') || !mainJs.includes('isPrivateIPv4(host)') || !preloadJs.includes('obsConfigSave') || !preloadJs.includes('obsStreamStop')) problems.push('OBS integration must use private LAN hosts, encrypted credentials and a main-process WebSocket bridge.');
if (!obsClientJs.includes('makeAuthentication') || !obsClientJs.includes("request('GetStreamStatus')") || !obsClientJs.includes("request('GetSceneList')") || !obsClientJs.includes("request('SetCurrentProgramScene',")) problems.push('OBS WebSocket v5 authentication, stream status and scene control are incomplete.');
if (!obsClientJs.includes('validateRtmpServerUrl') || !obsClientJs.includes("request('SetStreamServiceSettings'")) problems.push('OBS-backed RTMP destination validation and service configuration are incomplete.');
if (!html.includes('id="obsRtmpServer"') || !html.includes('id="obsRtmpKey"') || !html.includes('id="obsRtmpStart"') || !html.includes('not a standalone ChurchFlow encoder')) problems.push('OBS-backed RTMP settings must clearly disclose their OBS encoder dependency.');
if (!mainJs.includes("churchflow:obs-rtmp-start") || !mainJs.includes('OBS_RTMP_CONFIG_PATH') || !mainJs.includes("['127.0.0.1', 'localhost'].includes(obsStatus.host)")) problems.push('RTMP stream keys must be encrypted and only sent to local OBS over loopback.');
if (!preloadJs.includes('obsRtmpStart') || !preloadJs.includes('obsRtmpStop') || !obsControlJs.includes('obsRtmpStart')) problems.push('The OBS-backed RTMP controls are not connected to the secure desktop bridge.');
if (!obsControlJs.includes("checkProFeatureAccess('livestream-outputs')") || !obsControlJs.includes('obsStreamStart') || !obsControlJs.includes('obsSetScene')) problems.push('OBS controls must be Pro-gated and connected to working stream and scene actions.');
if (!appJs.includes("churchflowServiceHistory?.archive('New service started')")) problems.push('Starting a new service must archive the previous service order first.');


if (!html.includes('id="churchBrandingPanel"') || !html.includes('id="churchBrandName"') || !html.includes('id="churchBrandLogoFile"') || !html.includes('id="churchBrandShowOnAnnouncements"')) problems.push('The ChurchFlow Pro branding controls are incomplete.');
if (!appJs.includes("checkProFeatureAccess?.('church-branding')") || !appJs.includes('let churchBrandingEntitled = false;') || !appJs.includes('if (!churchBrandingEntitled || item?.type !== \'slide\' || !branding.showOnAnnouncements) return;') || !appJs.includes('await drawChurchBranding(ctx, item)')) problems.push('Church branding must require a successful main-process Pro entitlement check before rendering and apply only to announcement slides, never lyrics or imported presentations.');

for (const feature of ['cloud-backup', 'team-accounts', 'advanced-screen-layouts', 'service-automation', 'media-sharing', 'command-centre', 'confidence-monitor', 'advanced-automation', 'motion-backgrounds', 'ai-live-captions', 'ai-slide-designer', 'scripture-assistant', 'song-assistant', 'livestream-outputs', 'lower-thirds-designer', 'cloud-library', 'service-history', 'church-branding', 'output-health', 'remote-operator-management']) {
  if (!mainJs.includes(`'${feature}'`)) problems.push(`Pro feature access registry is missing: ${feature}`);
}
if (!mainJs.includes("ipcMain.handle('churchflow:pro-feature-access'") || !mainJs.includes("device.active !== true")) problems.push('Pro feature access must verify an active entitlement and activated device, and fail closed.');
const proAiJs = fs.existsSync(path.join(root, 'src/pro-ai-assistant.js')) ? fs.readFileSync(path.join(root, 'src/pro-ai-assistant.js'), 'utf8') : '';
const liveCaptionsJs = fs.existsSync(path.join(root, 'src/pro-live-captions.js')) ? fs.readFileSync(path.join(root, 'src/pro-live-captions.js'), 'utf8') : '';
if (!html.includes('id="proAiApiKey"') || !html.includes('id="proAiAction"') || !html.includes('id="proAiRun"') || !html.includes('src/pro-ai-assistant.js')) problems.push('The ChurchFlow Pro AI assistant settings and actions are incomplete.');
if (!mainJs.includes("ipcMain.handle('churchflow:pro-ai-save-config'") || !mainJs.includes('safeStorage.encryptString') || !mainJs.includes('config.apiKey') || !mainJs.includes('Authorization')) problems.push('ChurchFlow AI credentials must be encrypted in the Electron main process and used only by the main-process provider request.');
if (!preloadJs.includes('proAiSaveConfig') || !preloadJs.includes('proAiRun')) problems.push('The secure ChurchFlow Pro AI bridge is missing.');
for (const action of ['slides', 'scripture', 'song']) if (!mainJs.includes(action+':') || !html.includes('value="'+action+'"')) problems.push('The ChurchFlow Pro '+action+' assistant is not wired.');
if (!mainJs.includes('Do not provide, complete, or reproduce copyrighted song lyrics') || !mainJs.includes('Do not invent verse wording')) problems.push('ChurchFlow AI assistants must preserve scripture-source accuracy and avoid reproducing copyrighted song lyrics.');
if (!html.includes('id="proLiveCaptionsPanel"') || !html.includes('id="captionConsent"') || !html.includes('id="captionShowOutput"') || !html.includes('src/pro-live-captions.js')) problems.push('The opt-in Pro live sermon caption interface is incomplete.');
if (!mainJs.includes("ipcMain.handle('churchflow:pro-ai-transcribe-audio'") || !mainJs.includes("checkProFeatureAccess('ai-live-captions')") || !mainJs.includes('https://api.openai.com/v1/audio/transcriptions') || !mainJs.includes('microphoneOnly')) problems.push('Live captions must use an explicitly requested microphone permission and a Pro-gated OpenAI transcription request.');
if (!preloadJs.includes('proAiTranscribeAudio') || !liveCaptionsJs.includes('!consent.checked') || !liveCaptionsJs.includes('getUserMedia({') || !liveCaptionsJs.includes('recorder.start(5000)')) problems.push('Live captions must require explicit consent, use the microphone and transcribe short audio chunks through the secure bridge.');
if (!appJs.includes('function drawCaptionOverlay(ctx)') || !appJs.includes('window.churchflowLiveCaptions') || !appJs.includes('sendDisplays().catch')) problems.push('Live captions must render on the audience canvas and refresh display/NDI output.');
const captionStart = mainJs.indexOf("ipcMain.handle('churchflow:pro-ai-transcribe-audio'");
const captionEnd = mainJs.indexOf('\n});', captionStart);
const captionHandler = captionStart >= 0 && captionEnd > captionStart ? mainJs.slice(captionStart, captionEnd) : '';
if (captionHandler.includes('fs.writeFileSync') || captionHandler.includes('createWriteStream')) problems.push('Live microphone audio must not be written to local files.');

if (!mainJs.includes('hasProAccess: entitlement?.active === true && deviceActive === true')) problems.push('Pro status must require both an active entitlement and an activated device.');
if (!preloadJs.includes('checkProFeatureAccess')) problems.push('The secure Pro feature-access bridge is missing from preload.js.');
if (!html.includes('id="displayOutputMode"') || !html.includes('id="displayLayoutStatus"')) problems.push('Independent display layout controls are missing from Settings.');
if (!html.includes('value="confidence"') || !appJs.includes("checkProFeatureAccess?.(feature)") || !appJs.includes("display.__churchflowOutputRole === 'confidence'") || !appJs.includes('async function confidenceDisplayPayload()') || !appJs.includes('currentImage') || !appJs.includes('nextImage') || !fs.readFileSync(path.join(root, 'display.html'), 'utf8').includes("data.type === 'renderConfidence'")) problems.push('The Pro confidence monitor must be independently gated and receive private current/next slide and speaker-note data.');
if (!appJs.includes("checkProFeatureAccess?.(feature)") || !appJs.includes("const feature = confidence ? 'confidence-monitor' : 'advanced-screen-layouts'") || !appJs.includes('display.__churchflowOutputMode')) problems.push('Independent display layouts must be Pro-gated and stored per output window.');
if (!appJs.includes('churchflowOutputRouting.resolveDisplayRoute') || !appJs.includes('createOutputCanvas(route.item, route.index, route.blank, route.mode)')) problems.push('Audience displays must render their assigned output route and layout independently.');

if (html.includes('internet remote session') || html.includes('enableProRemoteController') || preloadJs.includes('startProRemoteController') || mainJs.includes('churchflow:remote-controller-start') || appJs.includes('refreshProRemoteController') || appJs.includes('onRemoteControllerCommand')) problems.push('ChurchFlow Web Controller must remain LAN-only; internet remote-control UI and IPC must not be exposed.');
const remoteControlFunction = fs.readFileSync(path.join(root, 'supabase/functions/remote-control/index.ts'), 'utf8');
if (!remoteControlFunction.includes('Internet remote control is disabled') || !remoteControlFunction.includes('status: 410')) problems.push('The retired internet remote-control endpoint must return HTTP 410 and direct users to LAN-only control.');
if (!fs.readFileSync(path.join(root, 'website/remote-controller.html'), 'utf8').includes('Local network access only')) problems.push('The old internet remote-controller URL must explain the LAN-only replacement.');
if (mainJs.includes("'0.0.0.0'") || !mainJs.includes('server.listen(CONTROLLER_PORT, address, resolve)') || !mainJs.includes('controllerServers = listeners.map') || !mainJs.includes('requires an active private IPv4 LAN connection')) problems.push('The Web Controller must listen on each detected private Wi-Fi/LAN address without binding to all network interfaces.');
if (!css.includes('html[data-theme="light"] .slide-preview') || !css.includes('html[data-theme="light"] .live-screen{background:#050914!important') || !css.includes('color:inherit')) problems.push('Slide and audience previews must retain a dark presentation background in light workspace mode.');
if (!mainJs.includes('new URL(`http://${qrHost}:${CONTROLLER_PORT}/controller`)') || !appJs.includes('`http://${host}:${state.port}/controller?roles=') || !controllerHtml.includes('HTTPS certificates and internet access are not required')) problems.push('Web Controller must use ordinary HTTP on private local Wi-Fi/LAN addresses without requiring HTTPS.');

if (!controllerHtml.includes('id="selectedSlidesList"') || !controllerHtml.includes('id="livePreviewImage"') || !controllerHtml.includes('id="remoteOnlineSearchForm"') || !controllerHtml.includes('id="remoteSongBody"')) problems.push('The LAN Web Controller must show live output, selected song slides, song editing and online lyrics search.');
if (!controllerJs.includes("'/api/slide/live'") || !controllerJs.includes("'/api/song/save'") || !controllerJs.includes("'/api/online/search'") || !controllerJs.includes('function renderSelectedSlides()')) problems.push('The LAN Web Controller slide, editor and online-search actions are incomplete.');
if (!appJs.includes('async function moveLiveSlide(direction)') || !appJs.includes("command==='previous'||command==='next'")) problems.push('Web Controller navigation must advance slides directly without relying on focused keyboard events.');
if (!mainJs.includes('controllerSessions = new Map()') || !mainJs.includes('controllerAccess.canAccessRoute') || !mainJs.includes('controllerAccess.canRunCommand') || !preloadJs.includes('revokeWebControllerSession')) problems.push('LAN Web Controller must use individual sessions, role-based server permissions and session revocation.');
if (!html.includes('id="displayRoutingPanel"') || !html.includes('id="displayRoutingList"') || !html.includes('src/output-routing.js') || !appJs.includes('churchflowOutputRouting.resolveDisplayRoute')) problems.push('Independent display content routing must be present and wired into each display output.');
if (!html.includes('id="commandCentreOperators"') || !html.includes('id="commandCentreOperatorList"') || !html.includes('id="commandCentreDisplayRoutes"') || !html.includes('Screen assignments') || !appJs.includes('commandCentreControllerSessions')) problems.push('Command Centre must display connected LAN operators and per-screen output assignments.');
if (!controllerHtml.includes('id="operatorRole"') || !controllerHtml.includes('id="operatorName"') || !controllerJs.includes("pairingQuery.get('roles')||'operator'") || !controllerJs.includes('option.remove()') || !mainJs.includes("qrUrl.searchParams.set('roles', availableRoles.join(','))")) problems.push('Web Controller pairing must show only roles allowed by the active edition and Pro entitlement.');
if (!html.includes('id="controllerRoleCodes"') || !html.includes('id="controllerSessionsList"') || !appJs.includes('controllerSessionsList') || !appJs.includes("rolePanel.hidden = !Object.keys(state.pairingCodes || {}).some((role) => role !== 'operator')") || !mainJs.includes("checkProFeatureAccess('remote-operator-management')") || !mainJs.includes("roleAccess.allowed ? CONTROLLER_ROLES : ['operator']")) problems.push('Web Controller role-specific pairing codes and multi-operator sessions must be Pro-gated; standard editions must expose only the Operator code.');
if (!html.includes('Control ChurchFlow from a phone or tablet over Wi-Fi') || !html.includes('same router')) problems.push('Web Controller settings must explain Wi-Fi phone access through the same router.');
if (!appJs.includes('function getLyricsStyle(item)') || !appJs.includes('item.lyricsStyle = { ...(editingLyricsStyle')) problems.push('Song typography and position settings must be saved and rendered with the song.');
if (!appJs.includes('startBackgroundRefreshLoop') || !appJs.includes('publishNdiFrame(frame)')) problems.push('Video backgrounds must refresh continuously for audience displays and NDI.');

if (!html.includes('id="splashMotion"') || !appJs.includes('}, 7000);')) problems.push('The branded motion splash must play for seven seconds with a fallback logo.');
if (!html.includes('id="cameraInputSelect"') || !html.includes('id="cameraProgramOverlay"') || !appJs.includes('async function startCameraInput()') || !appJs.includes('function drawCameraOverlay(ctx)')) problems.push('ChurchFlow Pro camera inputs must be selectable and composited into production output.');
const proBuildConfigPathForChecks = path.join(root, 'build/electron-builder.pro.yml');
if (fs.existsSync(proBuildConfigPathForChecks)) {
  const proInstallerConfig = fs.readFileSync(proBuildConfigPathForChecks, 'utf8');
  for (const marker of ['native/ndi/build/Release/**/*.node','build/ndi-runtime-installer.nsh','NDI 6 Runtime.exe','ChurchFlow-Pro-Setup-']) if (!proInstallerConfig.includes(marker)) problems.push('The ChurchFlow Pro installer configuration is missing required NDI runtime or native-addon packaging: ' + marker);
}

if (!html.includes('id="teamServicePlansPanel"') || !html.includes('id="teamServiceSave"') || !appJs.includes('function refreshTeamServicePlans()') || !preloadJs.includes('teamServicesList') || !mainJs.includes("proFunction('team-services'")) problems.push('ChurchFlow Pro shared team service plans are incomplete.');
const proBuildConfigPath = path.join(root, 'build/electron-builder.pro.yml');
if (!fs.existsSync(proBuildConfigPath)) problems.push('The separate private ChurchFlow Pro installer build configuration is missing.');
else {
  const proBuildConfig = fs.readFileSync(proBuildConfigPath, 'utf8');
  if (!proBuildConfig.includes('ChurchFlow-Pro-Setup-') || !proBuildConfig.includes('dist-pro')) problems.push('The Pro installer must have a distinct output filename and isolated build directory.');
  if (!proBuildConfig.includes('org.churchflow.presentation')) problems.push('The Pro installer must retain the ChurchFlow application identity and updater compatibility.');
}

if (!appJs.includes('function onlineMetadataMatchesQuery(result, queryText)')) problems.push('Online lyrics search must match song title or artist metadata only.');
if (!appJs.includes('filter((item) => onlineMetadataMatchesQuery(item, query))')) problems.push('Online lyrics provider results must exclude lyric-line-only matches.');
if (!appJs.includes('Search online catalogues by song title or artist. Lyric-line searches are available in the Songs tab.')) problems.push('Online lyrics search guidance must distinguish title/artist search from local lyric-line search.');



for (const id of new Set(appSelectors)) {
  if (!htmlIds.has(id)) problems.push(`Renderer references missing HTML id: #${id}`);
}

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!/^0\.9\.\d+$/.test(pkg.version)) problems.push(`Expected a 0.9.x release version, found ${pkg.version}`);
  if (!pkg.scripts?.['dist:win']) problems.push('Missing dist:win build script.');
  const updaterSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const updaterUi = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  if (!updaterSource.includes('download-retrying') || !updaterSource.includes('download-error') || !updaterSource.includes('const delays = [0, 2000, 5000]')) problems.push('The desktop updater must retry interrupted downloads and expose a recoverable download error.');
  if (!updaterSource.includes('Date.now() - updateLastProgressAt < 45000') || !updaterSource.includes('cancellationToken.cancel()') || !updaterSource.includes('new CancellationToken()') || !updaterSource.includes('downloadUpdate(cancellationToken)')) problems.push('The desktop updater must cancel and retry downloads that stall without progress.');
  if (!updaterSource.includes('Math.min(99, Math.floor((updateDownloadTransferred / updateDownloadTotal) * 100))') && !updaterSource.includes('Math.min(99, Math.max(0, (updateDownloadTransferred / updateDownloadTotal) * 100))')) problems.push('Updater progress must be based on transferred bytes and only reach 100% after integrity verification.');
  if (!updaterUi.includes('percent.toFixed(1)')) problems.push('Updater progress must show fractional percentages for large downloads instead of displaying 0% for the first transferred megabytes.');
  if (!updaterUi.includes('Retry download') || !updaterUi.includes('Update download interrupted') || !updaterUi.includes('Try again')) problems.push('The updater dialog must let operators retry failed downloads and update checks.');
  if (updaterUi.includes('version: updateState.version')) problems.push('Renderer updater error handling must not reference main-process-only state.');

  if (pkg.devDependencies?.electron !== '45.2.3') problems.push('Electron must remain pinned to the v0.7 tested release.');
  if (pkg.engines?.node !== '>=24.0.0 <27') problems.push('Node.js engine range must allow supported major versions 24 through 26.');
  if (!pkg.build?.files?.includes('manifest.webmanifest')) problems.push('manifest.webmanifest is not included in the packaged application.');
  const ndiUnpack = pkg.build?.asarUnpack || [];
  for (const pattern of ['native/ndi/build/Release/**/*.node']) {
    if (!ndiUnpack.includes(pattern)) problems.push(`NDI release packaging is missing asarUnpack pattern: ${pattern}`);
  }
  if (!pkg.build?.win?.target?.includes('nsis') || !pkg.build?.win?.target?.includes('portable')) problems.push('Windows NSIS and portable targets must both be configured.');
  if (!pkg.build?.extraResources?.some((resource) => String(resource.from || '').toLowerCase() === 'ndi 6 runtime.exe')) problems.push('The official NDI Runtime installer must be bundled for automatic setup and portable-build installation.');
  if (pkg.build?.nsis?.include !== 'build/ndi-runtime-installer.nsh') problems.push('The NSIS installer must automatically install the NDI Runtime when it is missing.');
  const nsisScript = path.join(root, 'build/ndi-runtime-installer.nsh');
  if (fs.existsSync(nsisScript)) {
    const nsis = fs.readFileSync(nsisScript, 'utf8');
    if (!nsis.includes('/VERYSILENT') || !nsis.includes('NDI 6 Runtime.exe')) problems.push('The NSIS NDI Runtime installation must run silently from the bundled redistributable.');
  }
  if (/promptAndLaunchNdiRuntimeInstaller|Download and install|Not now/.test(fs.readFileSync(path.join(root, 'main.js'), 'utf8'))) problems.push('NDI startup must install the missing runtime automatically instead of asking whether to install it.');
  try { JSON.parse(fs.readFileSync(path.join(root, 'native/ndi/binding.gyp'), 'utf8')); } catch (error) { problems.push(`NDI binding.gyp is not valid JSON: ${error.message}`); }
} catch (error) { problems.push(`package.json could not be read: ${error.message}`); }

if (problems.length) {
  console.error('ChurchFlow project check FAILED:');
  for (const problem of problems) console.error(` - ${problem}`);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow project check passed.');
  console.log(`Checked ${requiredFiles.length} required files, 4 JavaScript files and ${new Set(appSelectors).size} renderer selectors.`);
  if (!fs.existsSync(ndiAddonPath)) console.warn('NDI native addon has not been built locally. The Windows release workflow builds it before packaging. The NDI Runtime is bundled and installed automatically when missing.');
}
") || !proDownloadWorkflow.includes('$version = $Matches[1]') || !proDownloadWorkflow.includes('npm version $version --no-git-tag-version') || !proDownloadWorkflow.includes('CHURCHFLOW_PRO_VERSION=$version') || !proDownloadWorkflow.includes('Could not determine the latest stable ChurchFlow 0.9.x release version.')) problems.push('Pro installer version selection must include a complete, validated manual-release fallback and publish the selected version to the build environment.');
if (!proDownloadFunction.includes('part.sha256') || !proDownloadFunction.includes('manifestBytes !== manifest.totalBytes') || !proDownloadFunction.includes('part.size') || !proDownloadFunction.includes('part.path')) problems.push('The private Pro download API must validate chunk hashes, sizes, safe object paths and total manifest size.');
const downloadIntegrityHelper = fs.readFileSync(path.join(root, 'website/download-integrity.mjs'), 'utf8');
if (!accountJs.includes('fetchVerifiedDownloadPart(part') || !downloadIntegrityHelper.includes('verifyDownloadPart(bytes') || !downloadIntegrityHelper.includes('crypto.subtle.digest("SHA-256"') || !downloadIntegrityHelper.includes('bytes.byteLength !== expected.size') || !downloadIntegrityHelper.includes('actualHash !== expected.sha256.toLowerCase()')) problems.push('The Pro account download must verify every chunk size and SHA-256 digest before assembling the installer.');
if (!fs.readFileSync(path.join(root, 'package.json'), 'utf8').includes('check-download-integrity.cjs')) problems.push('The Pro installer integrity tests must run as part of npm check.');

try {
  const accountSyntax = accountJs
    .replace(/^import\s+\{\s*createClient\s*\}\s+from\s+[^;]+;\s*/m, 'const createClient = () => {};')
    .replace(/import\s+\{\s*fetchVerifiedDownloadPart\s*\}\s+from\s+[^;]+;\s*/, '');
  new vm.Script(accountSyntax, { filename: 'website/account.js' });
} catch (error) { problems.push(`website/account.js syntax error: ${error.message}`); }
if (!accountJs.includes('params.get("tx_ref")') || !accountJs.includes('params.get("reference")')) problems.push('Flutterwave return handling must recognise both tx_ref and reference callback parameters.');
if (!accountJs.includes('order.status === "paid"') || !accountJs.includes('server-side verification') || !accountJs.includes('transaction_id')) problems.push('Flutterwave return handling must poll the server-owned order state and never trust browser callback status.');
const flutterwaveWebhook = fs.readFileSync(path.join(root, 'supabase/functions/flutterwave-webhook/index.ts'), 'utf8');
if (!flutterwaveWebhook.includes('transaction.status === "failed"') || !flutterwaveWebhook.includes('status: "failed"')) problems.push('Verified failed Flutterwave transactions must mark pending orders failed so the account return can show the correct outcome.');
if (!flutterwaveWebhook.includes('order.status === "refunded"') || !flutterwaveWebhook.includes('Order already refunded')) problems.push('A delayed successful charge webhook must not reactivate an order already marked refunded.');
const flutterwaveRefundWebhook = fs.readFileSync(path.join(root, 'supabase/functions/flutterwave-refund-webhook/index.ts'), 'utf8');
for (const [name, source] of [['charge', flutterwaveWebhook], ['refund', flutterwaveRefundWebhook]]) {
  if (!source.includes('claimWebhookEvent') || !source.includes('staleBefore') || !source.includes('.lt("received_at", staleBefore)') || !source.includes('return new Response("') || !source.includes('status: 503')) problems.push(`The Flutterwave ${name} webhook must claim event processing atomically and ask the provider to retry while another delivery owns the event.`);
}
if (!accountJs.includes('await reconcileFlutterwaveReturn()')) problems.push('Signed-in customers must reconcile Flutterwave payment returns after loading their account.');
const activateDeviceFunction = fs.readFileSync(path.join(root, 'supabase/functions/activate-device/index.ts'), 'utf8');
const atomicActivationMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209000200_atomic_pro_device_activation.sql'), 'utf8');
if (!activateDeviceFunction.includes('admin.rpc("activate_pro_device"') || activateDeviceFunction.includes('select("id", { count: "exact", head: true })') || !atomicActivationMigration.includes('pg_advisory_xact_lock') || !atomicActivationMigration.includes('DEVICE_LIMIT') || !atomicActivationMigration.includes('to service_role')) problems.push('Pro device activation limits must be enforced atomically by a service-role-only database function.');
if (!supabaseReadme.includes('20261209000200_atomic_pro_device_activation.sql')) problems.push('Supabase production documentation is missing the atomic Pro device activation migration.');
for (const id of ['createTeamForm', 'teamInviteForm', 'teamMembers', 'teamInvitations']) {
  if (!accountHtml.includes(`id="${id}"`)) problems.push(`ChurchFlow team account interface is missing #${id}.`);
}
for (const action of ['create-team', 'accept-invitation', 'invite', 'remove-member', 'change-role', 'revoke-invitation']) {
  if (!teamFunction.includes(action)) problems.push(`ChurchFlow team account endpoint is missing action: ${action}`);
}
for (const required of ['church_teams', 'church_team_memberships', 'church_team_invitations', 'accept_church_team_invitation', 'is_church_team_member']) {
  if (!teamMigration.includes(required)) problems.push(`ChurchFlow team migration is missing: ${required}`);
}
if (!teamFunction.includes('auth.getUser()') || !teamFunction.includes('if (authError || !user)')) problems.push('Team account mutations must verify the authenticated user server-side.');
if (!teamFunction.includes('expires_at') || !teamFunction.includes('token_hash')) problems.push('Team invitations must be expiring and store only token hashes.');
const teamServicesFunction = fs.readFileSync(path.join(root, 'supabase/functions/team-services/index.ts'), 'utf8');
const teamServicesMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209000100_team_service_schedule_timezone.sql'), 'utf8');
if (!teamServicesFunction.includes('schedule_timezone') || !teamServicesFunction.includes('expectedUpdatedAt') || !teamServicesFunction.includes('changed by another team member')) problems.push('Shared service plans must preserve their IANA time zone and reject stale concurrent edits.');
if (!teamServicesMigration.includes('schedule_timezone') || !teamServicesMigration.includes("default 'UTC'")) problems.push('Shared service schedule time-zone migration is incomplete.');
if (!appJs.includes('TEAM_SERVICE_CACHE_KEY') || !appJs.includes('readCachedTeamServicePlans') || !appJs.includes('Offline: showing saved plans')) problems.push('Shared service plans must show a clearly labelled offline cached read-only view.');
if (!appJs.includes('zonedDateTimeToIso') || !appJs.includes('formatTeamSchedule') || !appJs.includes('expectedUpdatedAt')) problems.push('Shared service plan scheduling must use explicit time zones and optimistic concurrency.');
if (!html.includes('id="teamServiceTimezone"') || !html.includes('id="teamServiceCancelEdit"')) problems.push('Shared service plan editing and time-zone controls are missing.');
if (!appJs.includes('editingTeamServiceOrder') || !appJs.includes('teamServiceUseCurrentOrder')) problems.push('Editing a scheduled plan must preserve its saved service order unless the operator explicitly replaces it.');

const ndiSender = fs.readFileSync(path.join(root, 'native/ndi/ndi_sender.cpp'), 'utf8');
if (!ndiSender.includes('GetConnections') || !ndiSender.includes('send_get_no_connections')) problems.push('The NDI sender must expose the native receiver connection count for operator diagnostics.');
if (!html.includes('id="ndiReceiverStatus"') || !appJs.includes('updateNdiReceiverStatus')) problems.push('The NDI receiver connection status panel is incomplete.');
const mediaFunction = fs.existsSync(path.join(root, 'supabase/functions/team-media/index.ts')) ? fs.readFileSync(path.join(root, 'supabase/functions/team-media/index.ts'), 'utf8') : '';
const mediaMigration = fs.existsSync(path.join(root, 'supabase/migrations/20261208000800_pro_team_media.sql')) ? fs.readFileSync(path.join(root, 'supabase/migrations/20261208000800_pro_team_media.sql'), 'utf8') : '';
for (const action of ['prepare-upload', 'complete-upload', 'download', 'delete']) if (!mediaFunction.includes(action)) problems.push(`Team media API is missing action: ${action}`);
for (const required of ['church_team_media', 'churchflow-team-media', 'is_church_team_member']) if (!mediaMigration.includes(required)) problems.push(`Team media migration is missing: ${required}`);
if (!mediaFunction.includes('auth.getUser()') || !mediaFunction.includes('activation.team_id')) problems.push('Team media operations must verify the signed-in team member and activated device.');



if (!html.includes('id="enableWebController"') || !html.includes('id="disableWebController"')) problems.push('Web Controller enable/disable controls are missing from Settings.');
if (!controllerHtml.includes('id="pairCode"') || !controllerHtml.includes('id="libraryList"') || !controllerHtml.includes('id="serviceList"')) problems.push('Web Controller pairing, library or service interface is incomplete.');
for (const endpoint of ['/api/state', '/api/library', '/api/select', '/api/service/add', '/api/service/reorder', '/api/settings', '/api/action']) if (!fs.readFileSync(path.join(root, 'main.js'), 'utf8').includes(endpoint)) problems.push(`Web Controller API endpoint is missing: ${endpoint}`);
if (!controllerJs.includes("'/api/service/reorder'")) problems.push('Web Controller service reorder is not wired to its API.');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
const appSelectors = [...appJs.matchAll(/\$\(['"]#([A-Za-z][A-Za-z0-9_-]*)['"]\)/g)].map((match) => match[1]);
if (!htmlIds.has('settingsButton') || !htmlIds.has('settingsDialog')) problems.push('The Settings button or Settings dialog is missing from index.html.');
if (/data-tab=["']slides["']/.test(html)) problems.push('The Library must not show a separate Slides tab.');
if (/tab\s*=\s*['"]slides['"]/.test(appJs)) problems.push('Announcement slides should return to the Songs Library tab, not a removed Slides tab.');
if (!appJs.includes('element.draggable = true') || !appJs.includes("dataset.dropPosition")) problems.push('Service items must support drag-and-drop reordering.');
if (!appJs.includes("settingsButton?.addEventListener('click', openSettingsDialog)")) problems.push('The Settings button is not wired to open the Settings dialog.');
if (!appJs.includes('settingsDialog.showModal') || !appJs.includes("settingsDialog.setAttribute('open', '')")) problems.push('The Settings dialog is missing its native and fallback open paths.');
const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preloadJs = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
if (!preloadJs.includes('teamMediaShare') || !mainJs.includes("ipcMain.handle('churchflow:team-media-share'")) problems.push('The desktop team media sharing bridge is missing.');
if (!html.includes('id="teamMediaShare"') || !html.includes('id="teamMediaList"') || !html.includes('src/pro-media-sharing.js')) problems.push('The ChurchFlow Pro team media interface is incomplete.');
if (!html.includes('id="commandCentrePanel"') || !html.includes('id="commandCentreLiveState"') || !html.includes('id="commandCentreRefresh"') || !html.includes('id="commandCentreProgressBar"') || !html.includes('id="commandCentreActivity"') || !html.includes('id="commandCentrePrepareNext"')) problems.push('The Pro Command Centre monitoring, service-progress and operator-activity panel is incomplete.');
if (!appJs.includes("checkProFeatureAccess?.('command-centre')") || !appJs.includes('renderCommandCentre()') || !appJs.includes('commandCentreControllerRunning') || !appJs.includes('prepareNextServiceItem') || !appJs.includes('commandCentreServiceProgress') || !appJs.includes('commandCentreActivity')) problems.push('The Pro Command Centre must be entitlement-gated, monitor outputs and provide safe service navigation and activity.');
if (!appJs.includes('commandCentreAccessCheckAt') || !appJs.includes('commandCentreAccessCheckInFlight') || !appJs.includes('>= 30000')) problems.push('The Pro Command Centre must periodically revalidate its licence and hide controls after access is revoked or expires.');
if (!appJs.includes("event.data.type !== 'health-pong'") || !appJs.includes('display.__healthAckAt') || !appJs.includes("type: 'health-ping'") || !appJs.includes("display.location.reload()") || !appJs.includes("health-sync-request") || !fs.readFileSync(path.join(root, 'display.html'), 'utf8').includes("data.type === 'health-ping'")) problems.push('The Pro output health monitor must heartbeat, recover unresponsive renderers and resynchronise their live output.');
if (!html.includes('id="serviceAutomationPanel"') || !html.includes('id="serviceAutomationClock"') || !html.includes('src/service-automation.js')) problems.push('The Pro service automation panel or script is missing.');
if (!serviceAutomationJs.includes("checkProFeatureAccess?.('service-automation')") || !serviceAutomationJs.includes('setInterval(')) problems.push('Service automation must be Pro-gated and provide a working segment timer.');
if (!serviceAutomationJs.includes('audience output was not changed') || !serviceAutomationJs.includes('items[index + 1].click()') || !serviceAutomationJs.includes('use Go live when ready')) problems.push('Service automation must keep live output manual and make next-item selection non-live.');
if (!serviceAutomationJs.includes('localStorage') || !serviceAutomationJs.includes('Cue notes')) problems.push('Service automation must persist per-item timing and operator cue notes.');
if (!serviceAutomationJs.includes('getRecentActivity()') || !serviceAutomationJs.includes('getTimerStatus()')) problems.push('The Command Centre must receive recent local operator activity and service timer status.');
if (!html.includes('id="serviceHistoryPanel"') || !html.includes('id="serviceHistoryList"') || !html.includes('id="serviceHistoryClear"')) problems.push('The Pro service activity history interface is incomplete.');
if (!serviceAutomationJs.includes("checkProFeatureAccess?.('service-history')") || !serviceAutomationJs.includes('Timer completed') || !serviceAutomationJs.includes('RUNTIME_KEY') || !serviceAutomationJs.includes('restoreTimer()')) problems.push('Pro service history must be entitlement-gated and timer state must recover after restart.');
if (!html.includes('id="serviceOrderHistoryPanel"') || !html.includes('id="serviceOrderHistoryList"') || !html.includes('src/service-history.js')) problems.push('The offline Pro service-order archive and restore interface is missing.');
if (!serviceHistoryJs.includes("checkProFeatureAccess?.('service-history')") || !serviceHistoryJs.includes('MAX_RECORDS = 40') || !serviceHistoryJs.includes('async function archive(') || !serviceHistoryJs.includes('function restore(') || !serviceHistoryJs.includes('Live output was not changed')) problems.push('Offline service-order history must be Pro-gated, capped at 40 records and restore without changing live output.');
if (!html.includes('id="obsControlPanel"') || !html.includes('id="obsConnect"') || !html.includes('id="obsStartStream"') || !html.includes('id="obsSceneSelect"') || !html.includes('src/obs-control.js')) problems.push('The ChurchFlow Pro OBS WebSocket interface is incomplete.');
if (!mainJs.includes("churchflow:obs-connect") || !mainJs.includes("churchflow:obs-stream-start") || !mainJs.includes('safeStorage.encryptString') || !mainJs.includes('isPrivateIPv4(host)') || !preloadJs.includes('obsConfigSave') || !preloadJs.includes('obsStreamStop')) problems.push('OBS integration must use private LAN hosts, encrypted credentials and a main-process WebSocket bridge.');
if (!obsClientJs.includes('makeAuthentication') || !obsClientJs.includes("request('GetStreamStatus')") || !obsClientJs.includes("request('GetSceneList')") || !obsClientJs.includes("request('SetCurrentProgramScene',")) problems.push('OBS WebSocket v5 authentication, stream status and scene control are incomplete.');
if (!obsClientJs.includes('validateRtmpServerUrl') || !obsClientJs.includes("request('SetStreamServiceSettings'")) problems.push('OBS-backed RTMP destination validation and service configuration are incomplete.');
if (!html.includes('id="obsRtmpServer"') || !html.includes('id="obsRtmpKey"') || !html.includes('id="obsRtmpStart"') || !html.includes('not a standalone ChurchFlow encoder')) problems.push('OBS-backed RTMP settings must clearly disclose their OBS encoder dependency.');
if (!mainJs.includes("churchflow:obs-rtmp-start") || !mainJs.includes('OBS_RTMP_CONFIG_PATH') || !mainJs.includes("['127.0.0.1', 'localhost'].includes(obsStatus.host)")) problems.push('RTMP stream keys must be encrypted and only sent to local OBS over loopback.');
if (!preloadJs.includes('obsRtmpStart') || !preloadJs.includes('obsRtmpStop') || !obsControlJs.includes('obsRtmpStart')) problems.push('The OBS-backed RTMP controls are not connected to the secure desktop bridge.');
if (!obsControlJs.includes("checkProFeatureAccess('livestream-outputs')") || !obsControlJs.includes('obsStreamStart') || !obsControlJs.includes('obsSetScene')) problems.push('OBS controls must be Pro-gated and connected to working stream and scene actions.');
if (!appJs.includes("churchflowServiceHistory?.archive('New service started')")) problems.push('Starting a new service must archive the previous service order first.');


if (!html.includes('id="churchBrandingPanel"') || !html.includes('id="churchBrandName"') || !html.includes('id="churchBrandLogoFile"') || !html.includes('id="churchBrandShowOnAnnouncements"')) problems.push('The ChurchFlow Pro branding controls are incomplete.');
if (!appJs.includes("checkProFeatureAccess?.('church-branding')") || !appJs.includes('let churchBrandingEntitled = false;') || !appJs.includes('if (!churchBrandingEntitled || item?.type !== \'slide\' || !branding.showOnAnnouncements) return;') || !appJs.includes('await drawChurchBranding(ctx, item)')) problems.push('Church branding must require a successful main-process Pro entitlement check before rendering and apply only to announcement slides, never lyrics or imported presentations.');

for (const feature of ['cloud-backup', 'team-accounts', 'advanced-screen-layouts', 'service-automation', 'media-sharing', 'command-centre', 'confidence-monitor', 'advanced-automation', 'motion-backgrounds', 'ai-live-captions', 'ai-slide-designer', 'scripture-assistant', 'song-assistant', 'livestream-outputs', 'lower-thirds-designer', 'cloud-library', 'service-history', 'church-branding', 'output-health', 'remote-operator-management']) {
  if (!mainJs.includes(`'${feature}'`)) problems.push(`Pro feature access registry is missing: ${feature}`);
}
if (!mainJs.includes("ipcMain.handle('churchflow:pro-feature-access'") || !mainJs.includes("device.active !== true")) problems.push('Pro feature access must verify an active entitlement and activated device, and fail closed.');
const proAiJs = fs.existsSync(path.join(root, 'src/pro-ai-assistant.js')) ? fs.readFileSync(path.join(root, 'src/pro-ai-assistant.js'), 'utf8') : '';
const liveCaptionsJs = fs.existsSync(path.join(root, 'src/pro-live-captions.js')) ? fs.readFileSync(path.join(root, 'src/pro-live-captions.js'), 'utf8') : '';
if (!html.includes('id="proAiApiKey"') || !html.includes('id="proAiAction"') || !html.includes('id="proAiRun"') || !html.includes('src/pro-ai-assistant.js')) problems.push('The ChurchFlow Pro AI assistant settings and actions are incomplete.');
if (!mainJs.includes("ipcMain.handle('churchflow:pro-ai-save-config'") || !mainJs.includes('safeStorage.encryptString') || !mainJs.includes('config.apiKey') || !mainJs.includes('Authorization')) problems.push('ChurchFlow AI credentials must be encrypted in the Electron main process and used only by the main-process provider request.');
if (!preloadJs.includes('proAiSaveConfig') || !preloadJs.includes('proAiRun')) problems.push('The secure ChurchFlow Pro AI bridge is missing.');
for (const action of ['slides', 'scripture', 'song']) if (!mainJs.includes(action+':') || !html.includes('value="'+action+'"')) problems.push('The ChurchFlow Pro '+action+' assistant is not wired.');
if (!mainJs.includes('Do not provide, complete, or reproduce copyrighted song lyrics') || !mainJs.includes('Do not invent verse wording')) problems.push('ChurchFlow AI assistants must preserve scripture-source accuracy and avoid reproducing copyrighted song lyrics.');
if (!html.includes('id="proLiveCaptionsPanel"') || !html.includes('id="captionConsent"') || !html.includes('id="captionShowOutput"') || !html.includes('src/pro-live-captions.js')) problems.push('The opt-in Pro live sermon caption interface is incomplete.');
if (!mainJs.includes("ipcMain.handle('churchflow:pro-ai-transcribe-audio'") || !mainJs.includes("checkProFeatureAccess('ai-live-captions')") || !mainJs.includes('https://api.openai.com/v1/audio/transcriptions') || !mainJs.includes('microphoneOnly')) problems.push('Live captions must use an explicitly requested microphone permission and a Pro-gated OpenAI transcription request.');
if (!preloadJs.includes('proAiTranscribeAudio') || !liveCaptionsJs.includes('!consent.checked') || !liveCaptionsJs.includes('getUserMedia({') || !liveCaptionsJs.includes('recorder.start(5000)')) problems.push('Live captions must require explicit consent, use the microphone and transcribe short audio chunks through the secure bridge.');
if (!appJs.includes('function drawCaptionOverlay(ctx)') || !appJs.includes('window.churchflowLiveCaptions') || !appJs.includes('sendDisplays().catch')) problems.push('Live captions must render on the audience canvas and refresh display/NDI output.');
const captionStart = mainJs.indexOf("ipcMain.handle('churchflow:pro-ai-transcribe-audio'");
const captionEnd = mainJs.indexOf('\n});', captionStart);
const captionHandler = captionStart >= 0 && captionEnd > captionStart ? mainJs.slice(captionStart, captionEnd) : '';
if (captionHandler.includes('fs.writeFileSync') || captionHandler.includes('createWriteStream')) problems.push('Live microphone audio must not be written to local files.');

if (!mainJs.includes('hasProAccess: entitlement?.active === true && deviceActive === true')) problems.push('Pro status must require both an active entitlement and an activated device.');
if (!preloadJs.includes('checkProFeatureAccess')) problems.push('The secure Pro feature-access bridge is missing from preload.js.');
if (!html.includes('id="displayOutputMode"') || !html.includes('id="displayLayoutStatus"')) problems.push('Independent display layout controls are missing from Settings.');
if (!html.includes('value="confidence"') || !appJs.includes("checkProFeatureAccess?.(feature)") || !appJs.includes("display.__churchflowOutputRole === 'confidence'") || !appJs.includes('async function confidenceDisplayPayload()') || !appJs.includes('currentImage') || !appJs.includes('nextImage') || !fs.readFileSync(path.join(root, 'display.html'), 'utf8').includes("data.type === 'renderConfidence'")) problems.push('The Pro confidence monitor must be independently gated and receive private current/next slide and speaker-note data.');
if (!appJs.includes("checkProFeatureAccess?.(feature)") || !appJs.includes("const feature = confidence ? 'confidence-monitor' : 'advanced-screen-layouts'") || !appJs.includes('display.__churchflowOutputMode')) problems.push('Independent display layouts must be Pro-gated and stored per output window.');
if (!appJs.includes('churchflowOutputRouting.resolveDisplayRoute') || !appJs.includes('createOutputCanvas(route.item, route.index, route.blank, route.mode)')) problems.push('Audience displays must render their assigned output route and layout independently.');

if (html.includes('internet remote session') || html.includes('enableProRemoteController') || preloadJs.includes('startProRemoteController') || mainJs.includes('churchflow:remote-controller-start') || appJs.includes('refreshProRemoteController') || appJs.includes('onRemoteControllerCommand')) problems.push('ChurchFlow Web Controller must remain LAN-only; internet remote-control UI and IPC must not be exposed.');
const remoteControlFunction = fs.readFileSync(path.join(root, 'supabase/functions/remote-control/index.ts'), 'utf8');
if (!remoteControlFunction.includes('Internet remote control is disabled') || !remoteControlFunction.includes('status: 410')) problems.push('The retired internet remote-control endpoint must return HTTP 410 and direct users to LAN-only control.');
if (!fs.readFileSync(path.join(root, 'website/remote-controller.html'), 'utf8').includes('Local network access only')) problems.push('The old internet remote-controller URL must explain the LAN-only replacement.');
if (mainJs.includes("'0.0.0.0'") || !mainJs.includes('server.listen(CONTROLLER_PORT, address, resolve)') || !mainJs.includes('controllerServers = listeners.map') || !mainJs.includes('requires an active private IPv4 LAN connection')) problems.push('The Web Controller must listen on each detected private Wi-Fi/LAN address without binding to all network interfaces.');
if (!css.includes('html[data-theme="light"] .slide-preview') || !css.includes('html[data-theme="light"] .live-screen{background:#050914!important') || !css.includes('color:inherit')) problems.push('Slide and audience previews must retain a dark presentation background in light workspace mode.');
if (!mainJs.includes('new URL(`http://${qrHost}:${CONTROLLER_PORT}/controller`)') || !appJs.includes('`http://${host}:${state.port}/controller?roles=') || !controllerHtml.includes('HTTPS certificates and internet access are not required')) problems.push('Web Controller must use ordinary HTTP on private local Wi-Fi/LAN addresses without requiring HTTPS.');

if (!controllerHtml.includes('id="selectedSlidesList"') || !controllerHtml.includes('id="livePreviewImage"') || !controllerHtml.includes('id="remoteOnlineSearchForm"') || !controllerHtml.includes('id="remoteSongBody"')) problems.push('The LAN Web Controller must show live output, selected song slides, song editing and online lyrics search.');
if (!controllerJs.includes("'/api/slide/live'") || !controllerJs.includes("'/api/song/save'") || !controllerJs.includes("'/api/online/search'") || !controllerJs.includes('function renderSelectedSlides()')) problems.push('The LAN Web Controller slide, editor and online-search actions are incomplete.');
if (!appJs.includes('async function moveLiveSlide(direction)') || !appJs.includes("command==='previous'||command==='next'")) problems.push('Web Controller navigation must advance slides directly without relying on focused keyboard events.');
if (!mainJs.includes('controllerSessions = new Map()') || !mainJs.includes('controllerAccess.canAccessRoute') || !mainJs.includes('controllerAccess.canRunCommand') || !preloadJs.includes('revokeWebControllerSession')) problems.push('LAN Web Controller must use individual sessions, role-based server permissions and session revocation.');
if (!html.includes('id="displayRoutingPanel"') || !html.includes('id="displayRoutingList"') || !html.includes('src/output-routing.js') || !appJs.includes('churchflowOutputRouting.resolveDisplayRoute')) problems.push('Independent display content routing must be present and wired into each display output.');
if (!html.includes('id="commandCentreOperators"') || !html.includes('id="commandCentreOperatorList"') || !html.includes('id="commandCentreDisplayRoutes"') || !html.includes('Screen assignments') || !appJs.includes('commandCentreControllerSessions')) problems.push('Command Centre must display connected LAN operators and per-screen output assignments.');
if (!controllerHtml.includes('id="operatorRole"') || !controllerHtml.includes('id="operatorName"') || !controllerJs.includes("pairingQuery.get('roles')||'operator'") || !controllerJs.includes('option.remove()') || !mainJs.includes("qrUrl.searchParams.set('roles', availableRoles.join(','))")) problems.push('Web Controller pairing must show only roles allowed by the active edition and Pro entitlement.');
if (!html.includes('id="controllerRoleCodes"') || !html.includes('id="controllerSessionsList"') || !appJs.includes('controllerSessionsList') || !appJs.includes("rolePanel.hidden = !Object.keys(state.pairingCodes || {}).some((role) => role !== 'operator')") || !mainJs.includes("checkProFeatureAccess('remote-operator-management')") || !mainJs.includes("roleAccess.allowed ? CONTROLLER_ROLES : ['operator']")) problems.push('Web Controller role-specific pairing codes and multi-operator sessions must be Pro-gated; standard editions must expose only the Operator code.');
if (!html.includes('Control ChurchFlow from a phone or tablet over Wi-Fi') || !html.includes('same router')) problems.push('Web Controller settings must explain Wi-Fi phone access through the same router.');
if (!appJs.includes('function getLyricsStyle(item)') || !appJs.includes('item.lyricsStyle = { ...(editingLyricsStyle')) problems.push('Song typography and position settings must be saved and rendered with the song.');
if (!appJs.includes('startBackgroundRefreshLoop') || !appJs.includes('publishNdiFrame(frame)')) problems.push('Video backgrounds must refresh continuously for audience displays and NDI.');

if (!html.includes('id="splashMotion"') || !appJs.includes('}, 7000);')) problems.push('The branded motion splash must play for seven seconds with a fallback logo.');
if (!html.includes('id="cameraInputSelect"') || !html.includes('id="cameraProgramOverlay"') || !appJs.includes('async function startCameraInput()') || !appJs.includes('function drawCameraOverlay(ctx)')) problems.push('ChurchFlow Pro camera inputs must be selectable and composited into production output.');
const proBuildConfigPathForChecks = path.join(root, 'build/electron-builder.pro.yml');
if (fs.existsSync(proBuildConfigPathForChecks)) {
  const proInstallerConfig = fs.readFileSync(proBuildConfigPathForChecks, 'utf8');
  for (const marker of ['native/ndi/build/Release/**/*.node','build/ndi-runtime-installer.nsh','NDI 6 Runtime.exe','ChurchFlow-Pro-Setup-']) if (!proInstallerConfig.includes(marker)) problems.push('The ChurchFlow Pro installer configuration is missing required NDI runtime or native-addon packaging: ' + marker);
}

if (!html.includes('id="teamServicePlansPanel"') || !html.includes('id="teamServiceSave"') || !appJs.includes('function refreshTeamServicePlans()') || !preloadJs.includes('teamServicesList') || !mainJs.includes("proFunction('team-services'")) problems.push('ChurchFlow Pro shared team service plans are incomplete.');
const proBuildConfigPath = path.join(root, 'build/electron-builder.pro.yml');
if (!fs.existsSync(proBuildConfigPath)) problems.push('The separate private ChurchFlow Pro installer build configuration is missing.');
else {
  const proBuildConfig = fs.readFileSync(proBuildConfigPath, 'utf8');
  if (!proBuildConfig.includes('ChurchFlow-Pro-Setup-') || !proBuildConfig.includes('dist-pro')) problems.push('The Pro installer must have a distinct output filename and isolated build directory.');
  if (!proBuildConfig.includes('org.churchflow.presentation')) problems.push('The Pro installer must retain the ChurchFlow application identity and updater compatibility.');
}

if (!appJs.includes('function onlineMetadataMatchesQuery(result, queryText)')) problems.push('Online lyrics search must match song title or artist metadata only.');
if (!appJs.includes('filter((item) => onlineMetadataMatchesQuery(item, query))')) problems.push('Online lyrics provider results must exclude lyric-line-only matches.');
if (!appJs.includes('Search online catalogues by song title or artist. Lyric-line searches are available in the Songs tab.')) problems.push('Online lyrics search guidance must distinguish title/artist search from local lyric-line search.');



for (const id of new Set(appSelectors)) {
  if (!htmlIds.has(id)) problems.push(`Renderer references missing HTML id: #${id}`);
}

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!/^0\.9\.\d+$/.test(pkg.version)) problems.push(`Expected a 0.9.x release version, found ${pkg.version}`);
  if (!pkg.scripts?.['dist:win']) problems.push('Missing dist:win build script.');
  const updaterSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const updaterUi = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  if (!updaterSource.includes('download-retrying') || !updaterSource.includes('download-error') || !updaterSource.includes('const delays = [0, 2000, 5000]')) problems.push('The desktop updater must retry interrupted downloads and expose a recoverable download error.');
  if (!updaterSource.includes('Date.now() - updateLastProgressAt < 45000') || !updaterSource.includes('cancellationToken.cancel()') || !updaterSource.includes('new CancellationToken()') || !updaterSource.includes('downloadUpdate(cancellationToken)')) problems.push('The desktop updater must cancel and retry downloads that stall without progress.');
  if (!updaterSource.includes('Math.min(99, Math.floor((updateDownloadTransferred / updateDownloadTotal) * 100))') && !updaterSource.includes('Math.min(99, Math.max(0, (updateDownloadTransferred / updateDownloadTotal) * 100))')) problems.push('Updater progress must be based on transferred bytes and only reach 100% after integrity verification.');
  if (!updaterUi.includes('percent.toFixed(1)')) problems.push('Updater progress must show fractional percentages for large downloads instead of displaying 0% for the first transferred megabytes.');
  if (!updaterUi.includes('Retry download') || !updaterUi.includes('Update download interrupted') || !updaterUi.includes('Try again')) problems.push('The updater dialog must let operators retry failed downloads and update checks.');
  if (updaterUi.includes('version: updateState.version')) problems.push('Renderer updater error handling must not reference main-process-only state.');

  if (pkg.devDependencies?.electron !== '45.2.3') problems.push('Electron must remain pinned to the v0.7 tested release.');
  if (pkg.engines?.node !== '>=24.0.0 <27') problems.push('Node.js engine range must allow supported major versions 24 through 26.');
  if (!pkg.build?.files?.includes('manifest.webmanifest')) problems.push('manifest.webmanifest is not included in the packaged application.');
  const ndiUnpack = pkg.build?.asarUnpack || [];
  for (const pattern of ['native/ndi/build/Release/**/*.node']) {
    if (!ndiUnpack.includes(pattern)) problems.push(`NDI release packaging is missing asarUnpack pattern: ${pattern}`);
  }
  if (!pkg.build?.win?.target?.includes('nsis') || !pkg.build?.win?.target?.includes('portable')) problems.push('Windows NSIS and portable targets must both be configured.');
  if (!pkg.build?.extraResources?.some((resource) => String(resource.from || '').toLowerCase() === 'ndi 6 runtime.exe')) problems.push('The official NDI Runtime installer must be bundled for automatic setup and portable-build installation.');
  if (pkg.build?.nsis?.include !== 'build/ndi-runtime-installer.nsh') problems.push('The NSIS installer must automatically install the NDI Runtime when it is missing.');
  const nsisScript = path.join(root, 'build/ndi-runtime-installer.nsh');
  if (fs.existsSync(nsisScript)) {
    const nsis = fs.readFileSync(nsisScript, 'utf8');
    if (!nsis.includes('/VERYSILENT') || !nsis.includes('NDI 6 Runtime.exe')) problems.push('The NSIS NDI Runtime installation must run silently from the bundled redistributable.');
  }
  if (/promptAndLaunchNdiRuntimeInstaller|Download and install|Not now/.test(fs.readFileSync(path.join(root, 'main.js'), 'utf8'))) problems.push('NDI startup must install the missing runtime automatically instead of asking whether to install it.');
  try { JSON.parse(fs.readFileSync(path.join(root, 'native/ndi/binding.gyp'), 'utf8')); } catch (error) { problems.push(`NDI binding.gyp is not valid JSON: ${error.message}`); }
} catch (error) { problems.push(`package.json could not be read: ${error.message}`); }

if (problems.length) {
  console.error('ChurchFlow project check FAILED:');
  for (const problem of problems) console.error(` - ${problem}`);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow project check passed.');
  console.log(`Checked ${requiredFiles.length} required files, 4 JavaScript files and ${new Set(appSelectors).size} renderer selectors.`);
  if (!fs.existsSync(ndiAddonPath)) console.warn('NDI native addon has not been built locally. The Windows release workflow builds it before packaging. The NDI Runtime is bundled and installed automatically when missing.');
}
