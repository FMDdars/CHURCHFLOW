'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const appUi = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const download = fs.readFileSync(path.join(root, 'supabase/functions/request-download/index.ts'), 'utf8');
const problems = [];

const checks = [
  ['Packaged Pro startup checks use the protected updater, not the Standard release feed', main.includes("isProDesktopEdition() ? checkForProUpdates() : checkForUpdatesWithRetry()")],
  ['Pro and Standard editions use separate update paths', main.includes("if (isProDesktopEdition()) return await checkForProUpdates();") && main.includes('await checkForUpdatesWithRetry();')],
  ['Pro update checks validate the activated device', main.includes("proFunction('validate-device', { deviceId: getProDeviceId() })")],
  ['Pro updates use the authenticated download manifest endpoint', main.includes("proFunction('request-download', { deviceId: getProDeviceId() }, 30000)")],
  ['Installer names are version-validated', main.includes("const match = /^ChurchFlow-Pro-Setup-") && main.includes(".exec(String(manifest.fileName || ''))") && main.includes('manifest.parts.length > 16')],
  ['Signed URLs are restricted to the configured private Supabase project', main.includes('partUrl.origin !== expectedOrigin') && main.includes('/storage/v1/object/sign/pro-downloads/')],
  ['Installer parts are checked against SHA-256 and byte size', main.includes("createHash('sha256').update(bytes).digest('hex') !== part.sha256") && main.includes('bytes.length !== part.size')],
  ['Assembled installer size matches the manifest', main.includes('stat.size !== manifest.totalBytes')],
  ['Updater progress is published', main.includes("publishUpdateState('downloading'") && main.includes("publishUpdateState('downloaded'")],
  ['Pro installer is launched directly without a command shell', main.includes("spawn(installer, ['/S']") && main.includes('shell: false') && !main.includes("spawn('cmd.exe'") && !main.includes("const command = 'start")],
  ['Portable builds use authenticated account downloads', main.includes('PORTABLE_EXECUTABLE_FILE') && main.includes("shell.openExternal('https://fmddars.github.io/CHURCHFLOW/account.html')") && appUi.includes('Open account downloads')],
  ['Preload updater API remains unchanged', preload.includes("ipcRenderer.invoke('churchflow:check-for-updates')") && preload.includes("ipcRenderer.invoke('churchflow:download-update')") && preload.includes("ipcRenderer.invoke('churchflow:install-update')")],
  ['Desktop download endpoint validates the requested active device', download.includes('requestedDeviceId') && download.includes('.eq("device_id", requestedDeviceId)') && download.includes('activation.status !== "active"')],
  ['Signed private download URLs remain short-lived', download.includes('createSignedUrl(part.path!, 600)')],
  ['The Pro download bucket remains private', !download.includes('update storage.buckets set public = true')]
];
for (const [label, ok] of checks) if (!ok) problems.push(label);
if (problems.length) {
  for (const problem of problems) console.error('FAIL:', problem);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow Pro protected updater checks passed.');
}
