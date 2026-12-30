'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const hub = fs.readFileSync(path.join(root, 'src/pro-hub.js'), 'utf8');
const required = [
  ['general Settings no longer has account/licence section', !html.includes('id="proAccountSettingsSection"') || hub.includes("getElementById('proAccountSettingsSection')?.remove()")],
  ['general Settings no longer has broadcast section', !html.includes('id="broadcastSettingsSection"') || hub.includes("getElementById('broadcastSettingsSection')?.remove()")],
  ['premium controls are parked outside Settings on startup', hub.includes("id = 'proFeatureParking'") && hub.includes("parking.append(node)")],
  ['Pro Hub runs before general Settings initialise', html.indexOf('src/pro-hub.js') < html.indexOf('src/app.js')],
  ['premium controls stay parked after closing tool dialogs', hub.includes('parking.append(dialog._proMovedContent)')],
  ['account and licence has its own Pro Studio entry', html.includes('data-pro-target="#proAccountAccessPanel"')],
  ['cloud backup has its own Pro Studio entry', html.includes('data-pro-target="#cloudBackupTools"')],
  ['team media has its own Pro Studio entry', html.includes('data-pro-target="#teamMediaTools"')],
  ['AI assistants has its own Pro Studio entry', html.includes('data-pro-target="#proAiTools"')],
  ['live captions has its own Pro Studio entry', html.includes('data-pro-target="#proLiveCaptionsPanel"')],
  ['multi-screen controls have their own Pro Studio entry', html.includes('data-pro-target="#displayProControls"')],
  ['Standard NDI is not presented as a Pro Studio-only tool', html.includes('id="ndiCard"') && !html.includes('data-pro-target="#ndiCard"')],
  ['OBS has its own Pro Studio entry', html.includes('data-pro-target="#obsControlPanel"')],
  ['standalone RTMP has its own Pro Studio entry', html.includes('data-pro-target="#rtmpStudioPanel"')],
  ['camera controls have their own Pro Studio entry', html.includes('data-pro-target="#cameraInputSection"')],
  ['branding controls have their own Pro Studio entry', html.includes('data-pro-target="#churchBrandingPanel"')],
  ['scheduled backgrounds have their own Pro Studio entry', html.includes('data-pro-target="#backgroundScheduler"')],
  ['internet controller controls have their own Pro Studio entry', html.includes('data-pro-target="#cloudControllerTools"')],
  ['local Wi-Fi controller remains in general Settings', html.includes('id="enableWebController"') && html.includes('id="disableWebController"')],
  ['Pro Studio refreshes the server-verified account and device entitlement', hub.includes('getProAccountStatus') && hub.includes('hasProAccess === true')],
  ['Pro feature dialogs are locked without active account and device access', hub.includes('!hasActivePro') && hub.includes('isAccountPanel')],
  ['Pro account settings remain reachable while other Pro tools are locked', hub.includes("target.id === 'proAccountAccessPanel'")],
  ['Pro entitlement is refreshed when the app regains focus', hub.includes("window.addEventListener('focus', refreshProAccess)")]
];
const failed = required.filter(([, ok]) => !ok);
if (failed.length) {
  for (const [name] of failed) console.error('FAIL:', name);
  process.exitCode = 1;
} else {
  console.log('Pro Settings separation checks passed (' + required.length + ' checks).');
}
