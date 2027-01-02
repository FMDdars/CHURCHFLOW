'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const checks = [
  ['Factory reset is exposed only through a dedicated main-process IPC handler', main.includes("ipcMain.handle('churchflow:restore-defaults'") && preload.includes("restoreDefaults: () => ipcRenderer.invoke('churchflow:restore-defaults')")],
  ['Factory reset clears Chromium storage, cache and authentication state', main.includes('session.defaultSession.clearStorageData()') && main.includes('session.defaultSession.clearCache()') && main.includes('session.defaultSession.clearAuthCache()')],
  ['Factory reset removes app user data, cache and session data only after the current process exits', main.includes("app.getPath('userData')") && main.includes("app.getPath('cache')") && main.includes("app.getPath('sessionData')") && main.includes('waitForParentExit()') && main.includes('fs.rmSync(userData') && main.includes('removeDirectory(resolved, userData)')],
  ['Factory reset restarts the installed executable without invoking a shell', main.includes('ELECTRON_RUN_AS_NODE') && main.includes('spawn(config.executable, config.launchArgs') && main.includes('shell: false') && main.includes('helper.unref()') && main.includes("!String(argument).startsWith('churchflow://auth')")],
  ['Factory reset stops local controller, streaming, NDI, OBS and managed AI processes', main.includes('stopControllerServer();') && main.includes('stopCloudRemoteHost()') && main.includes('obsClient.disconnect()') && main.includes('rtmpStudioProcess.kill()') && main.includes('ndiNative.close()') && main.includes('managedAiRuntime.stopManagedRuntime()')],
  ['Settings include a dedicated Restore to default action and an explicit confirmation dialog', html.includes('id="restoreDefaultsButton"') && html.includes('id="restoreDefaultsDialog"') && html.includes('id="confirmRestoreDefaults"') && html.includes('id="confirmRestoreDefaultsButton"')],
  ['Confirmation explains the local data categories and distinguishes online accounts and cloud backups', html.includes('Search records, saved preferences and display settings') && html.includes('Saved sign-in sessions, device credentials and controller pairings') && html.includes('does not cancel a Pro purchase') && html.includes('does not delete cloud backups')],
  ['Reset requires an affirmative checkbox and tells operators not to reopen the app during restart', app.includes('!restoreDefaultsCheckbox?.checked') && app.includes('do not open another ChurchFlow window or interrupt this process') && app.includes('setTimeout((resolve) => setTimeout(resolve, 2500))') === false && app.includes('setTimeout(resolve, 2500)') && app.includes('churchflowDesktop.restoreDefaults()')],
  ['Update restart shows a warning and waits before invoking the installer', app.includes('The verified update is about to install') && app.includes('Please do not open another ChurchFlow window or interrupt the process') && app.slice(app.indexOf("$('#installUpdate').onclick"), app.indexOf('window.churchflowDesktop?.onUpdateStatus')).indexOf('setTimeout(resolve, 2500)') < app.slice(app.indexOf("$('#installUpdate').onclick"), app.indexOf('window.churchflowDesktop?.onUpdateStatus')).indexOf('window.churchflowDesktop.installUpdate()')],
  ['Factory reset confirmation has visible destructive styling and mobile layout', styles.includes('.factory-reset-panel') && styles.includes('.factory-reset-dialog') && styles.includes('.factory-reset-confirm-check')],
  ['Factory-reset checks are included in the project validation command', packageJson.scripts.check.includes('scripts/check-factory-reset.cjs')]
];
const failed = checks.filter(([, passed]) => !passed);
for (const [name, passed] of checks) console.log((passed ? 'PASS ' : 'FAIL ') + name);
if (failed.length) process.exitCode = 1;
