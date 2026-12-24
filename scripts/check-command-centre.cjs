'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const checks = [
  ['Command Centre opens as a dedicated full-screen operator view', html.includes('id="commandCentreExpand"') && fs.readFileSync(path.join(root, 'src/pro-hub.js'), 'utf8').includes('setCommandCentreExpanded(!commandCentre.classList.contains(\'is-expanded\'))') && fs.readFileSync(path.join(root, 'src/pro-hub.js'), 'utf8').includes('openFeatureDialog(action, target)') && fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8').includes('.command-centre-panel.is-expanded')],
  ['Command Centre panel and live status controls exist', html.includes('id="commandCentrePanel"') && html.includes('id="commandCentreLiveState"') && html.includes('id="commandCentreLiveItem"') && html.includes('id="commandCentreSlide"')],
  ['Service progress and next-item preparation are wired', html.includes('id="commandCentreServiceProgress"') && html.includes('id="commandCentreNextItem"') && html.includes('id="commandCentrePrepareNext"') && app.includes("addEventListener('click', prepareNextServiceItem)")],
  ['Command Centre navigation is wired while primary live controls remain in the Live panel', html.includes('id="commandCentreNextSlide"') && !html.includes('id="commandCentreGoLive"') && !html.includes('id="commandCentreClearInterface"') && !html.includes('id="commandCentreBlackout"') && app.includes("$('#commandCentreNextSlide')?.addEventListener") && html.includes('id="goLive"') && html.includes('id="clearInterface"') && html.includes('id="blackout"')],
  ['Display health is monitored and unresponsive displays are recovered', app.includes('__healthAckAt') && app.includes('__healthUnresponsiveSince') && app.includes('display.location.reload()') && app.includes('health-ping')],
  ['Connected operator sessions and roles are displayed', html.includes('id="commandCentreOperatorList"') && app.includes('commandCentreControllerSessions.forEach') && app.includes('Administrator') && app.includes('Pastor mode') && app.includes('Monitor only')],
  ['Per-display routing and confidence monitor state are displayed', html.includes('id="commandCentreDisplayRoutes"') && app.includes('__churchflowRoutedItemId') && app.includes('Confidence monitor') && app.includes('Follow main audience output')],
  ['NDI and camera production status are displayed', html.includes('id="commandCentreNdi"') && html.includes('id="commandCentreCamera"') && app.includes('ndiActive ?') && app.includes('cameraStream ?')],
  ['Service timer and recent operator activity are displayed', html.includes('id="commandCentreTimer"') && html.includes('id="commandCentreActivity"') && app.includes('getTimerStatus') && app.includes('getRecentActivity')],
  ['Command Centre refresh runs continuously and supports manual refresh', html.includes('id="commandCentreRefresh"') && app.includes("addEventListener('click', refreshCommandCentre)") && app.includes('setInterval(refreshCommandCentre, 2500)')],
  ['Renderer revalidates Pro access every 30 seconds and fails closed', app.includes('commandCentreAccessCheckAt >= 30000') && app.includes("checkProFeatureAccess?.('command-centre')") && app.includes('catch { commandCentreAllowed = false; }')],
  ['Main process recognises and validates the Command Centre Pro feature', main.includes("'command-centre'") && main.includes("ipcMain.handle('churchflow:pro-feature-access'") && main.includes('async function checkProFeatureAccess') && main.includes("device.active !== true") && main.includes("reason: 'verification-unavailable'")]
];

const failures = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failures.length) process.exitCode = 1;
else console.log('ChurchFlow Command Centre integration checks passed.');
