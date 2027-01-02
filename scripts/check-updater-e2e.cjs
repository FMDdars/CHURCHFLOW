'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const runner = fs.readFileSync(path.join(root, 'scripts/run-windows-updater-e2e.cjs'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/windows-installer.yml'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const checks = [
  ['Harness is restricted to packaged builds and explicit test bootstrap; a pending marker restores only the validated loopback config after relaunch', main.includes("process.env.GITHUB_ACTIONS === 'true'") && main.includes("process.env.CHURCHFLOW_UPDATER_E2E === '1'") && main.includes("JSON.parse(fs.readFileSync(markerPath, 'utf8'))") && main.includes('marker.feedUrl') && main.includes('marker.resultPath')],
  ['Harness accepts only a loopback generic update feed', main.includes("provider: 'generic'") && main.includes("['127.0.0.1', 'localhost', '::1']")],
  ['Harness uses production updater IPC for check, download and install', main.includes('api.checkForUpdates()') && main.includes('api.downloadUpdate()') && main.includes('api.installUpdate()')],
  ['Harness persists the loopback feed and result path before the installer restarts the app', main.includes('feedUrl: updaterE2EConfig.feedUrl') && main.includes('resultPath: updaterE2EConfig.resultPath')],
  ['Harness verifies relaunch version, install path and persisted user data', main.includes('sameInstallDirectory') && main.includes('userDataPreserved') && main.includes('marker.previousVersion')],
  ['Runner serves latest.yml and candidate installer over loopback HTTP', runner.includes("pathname === '/latest.yml'") && runner.includes("pathname === '/' + name") && runner.includes("server.listen(0, '127.0.0.1'")],
  ['Runner waits for relaunched app and rejects incomplete validation', runner.includes('Timed out waiting for the updated app to relaunch') && runner.includes("result.status !== 'passed'")],
  ['Harness records initial and relaunched process diagnostics for updater failures', main.includes('function logUpdaterE2E(stage') && main.includes('update-marker-written') && main.includes('relaunch-validated') && runner.includes('Updater diagnostics:')],
  ['Release workflow skips the original 0.9.609 bootstrap installer and only tests after a harness-capable release', workflow.includes("-le [version]'0.9.609'") && workflow.includes('PREVIOUS_CHURCHFLOW_VERSION') && workflow.includes('run-windows-updater-e2e.cjs')],
  ['Static updater E2E checks are part of npm run check', packageJson.scripts.check.includes('scripts/check-updater-e2e.cjs')]
];
const failed = checks.filter(([, passed]) => !passed);
for (const [name, passed] of checks) console.log((passed ? 'PASS ' : 'FAIL ') + name);
if (failed.length) process.exitCode = 1;
