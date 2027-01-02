'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/validate-windows-pr.yml'), 'utf8');
const proWorkflow = fs.readFileSync(path.join(root, '.github/workflows/build-pro-installer.yml'), 'utf8');
const runner = fs.readFileSync(path.join(root, 'scripts/run-windows-factory-reset-e2e.cjs'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const checks = [
  ['Factory reset is exposed only through a dedicated main-process IPC handler', main.includes("ipcMain.handle('churchflow:restore-defaults'") && preload.includes("restoreDefaults: () => ipcRenderer.invoke('churchflow:restore-defaults')")],
  ['Factory reset clears Chromium storage, cache and authentication state', main.includes('session.defaultSession.clearStorageData()') && main.includes('session.defaultSession.clearCache()') && main.includes('session.defaultSession.clearAuthCache()')],
  ['Factory reset removes app user data, cache and session data only after the current process exits', main.includes("app.getPath('userData')") && main.includes("app.getPath('cache')") && main.includes("app.getPath('sessionData')") && main.includes('waitForParentExit()') && main.includes('fs.rmSync(userData') && main.includes('removeDirectory(resolved, userData)')],
  ['Factory reset restarts the installed executable without invoking a shell', main.includes('ELECTRON_RUN_AS_NODE') && main.includes('spawn(config.executable, config.launchArgs') && main.includes('shell: false') && main.includes('helper.unref()') && main.includes("!String(argument).startsWith('churchflow://auth')")],
  ['Factory reset stops local controller, streaming, NDI, OBS and managed AI processes and unregisters the cloud host before clearing sign-in', main.includes('stopControllerServer();') && main.includes('stopCloudRemoteHost()') && main.includes("proFunction('deactivate-device'") && main.includes('obsClient.disconnect()') && main.includes('rtmpStudioProcess.kill()') && main.includes('ndiNative.close()') && main.includes('await managedAiRuntime.stopManagedRuntime()') && main.slice(main.indexOf("ipcMain.handle('churchflow:restore-defaults'"), main.indexOf("ipcMain.handle('churchflow:app-version'")).indexOf('stopCloudRemoteHost()') < main.slice(main.indexOf("ipcMain.handle('churchflow:restore-defaults'"), main.indexOf("ipcMain.handle('churchflow:app-version'")).indexOf('clearProSession();')],
  ['Settings include a dedicated Restore to default action and an explicit confirmation dialog', html.includes('id="restoreDefaultsButton"') && html.includes('id="restoreDefaultsDialog"') && html.includes('id="confirmRestoreDefaults"') && html.includes('id="confirmRestoreDefaultsButton"')],
  ['Confirmation explains the local data categories and distinguishes online accounts and cloud backups', html.includes('Search records, saved preferences and display settings') && html.includes('Saved sign-in sessions, device credentials and controller pairings') && html.includes('cancel a Pro purchase') && html.includes('original files stored outside ChurchFlow') && html.includes('or delete cloud backups')],
  ['Reset requires an affirmative checkbox and tells operators not to reopen the app during restart', app.includes('!restoreDefaultsCheckbox?.checked') && app.includes('do not open another ChurchFlow window or interrupt this process') && app.includes('setTimeout((resolve) => setTimeout(resolve, 2500))') === false && app.includes('setTimeout(resolve, 2500)') && app.includes('churchflowDesktop.restoreDefaults()')],
  ['Update restart shows a warning and waits before invoking the installer', app.includes('The verified update is about to install') && app.includes('Please do not open another ChurchFlow window or interrupt the process') && app.slice(app.indexOf("$('#installUpdate').onclick"), app.indexOf('window.churchflowDesktop?.onUpdateStatus')).indexOf('setTimeout(resolve, 2500)') < app.slice(app.indexOf("$('#installUpdate').onclick"), app.indexOf('window.churchflowDesktop?.onUpdateStatus')).indexOf('window.churchflowDesktop.installUpdate()')],
  ['Factory reset confirmation has visible destructive styling and mobile layout', styles.includes('.factory-reset-panel') && styles.includes('.factory-reset-dialog') && styles.includes('.factory-reset-confirm-check')],
  ['Packaged factory-reset E2E is restricted to an explicit GitHub Actions test run and uses isolated user-data/cache paths', main.includes("process.env.CHURCHFLOW_FACTORY_RESET_E2E !== '1'") && main.includes("app.setPath('userData', resolvedData)") && main.includes("app.setPath('cache', resolvedCache)")],
  ['Packaged factory-reset E2E seeds and verifies user data, Chromium storage, session, cache and Pro-session removal after relaunch', main.includes('runFactoryResetE2EHarness') && main.includes('factory-reset-e2e-sentinel.txt') && main.includes('searchRecordsCleared') && main.includes('proSessionCleared') && main.includes('sameInstallExecutable')],
  ['Windows runner launches the installed executable, waits for the post-reset result and cleans up', runner.includes("spawn(executable, ['--disable-gpu', '--no-sandbox']") && runner.includes('waitForResult()') && runner.includes("result.status !== 'passed'") && runner.includes('terminate(relaunchedProcessId)')],
  ['Windows validation runs factory-reset and relaunch E2E against Standard and Pro installations', workflow.includes('Verify Standard factory reset clears local data and relaunches') && workflow.includes('Verify Pro factory reset clears local data and relaunches') && workflow.includes('run-windows-factory-reset-e2e.cjs') && proWorkflow.includes('Verify Pro factory reset clears local data and relaunches')],
  ['Factory-reset checks are included in the project validation command', packageJson.scripts.check.includes('scripts/check-factory-reset.cjs')]
];
const failed = checks.filter(([, passed]) => !passed);
for (const [name, passed] of checks) console.log((passed ? 'PASS ' : 'FAIL ') + name);
if (failed.length) process.exitCode = 1;
