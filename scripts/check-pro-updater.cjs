'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const appUi = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const download = fs.readFileSync(path.join(root, 'supabase/functions/request-download/index.ts'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const problems = [];

for (const [label, condition] of [
  ['Pro and Standard editions must use separate update paths', main.includes("if (isProDesktopEdition()) return await checkForProUpdates();") && main.includes('await checkForUpdatesWithRetry();')],
  ['Pro update checks must validate the activated device', main.includes("proFunction('validate-device', { deviceId: getProDeviceId() })")],
  ['Pro updates must obtain the installer manifest through the authenticated endpoint', main.includes("proFunction('request-download', { deviceId: getProDeviceId() }, 30000)")],
  ['Pro installer names must be version-validated', main.includes(String.raw`/^ChurchFlow-Pro-Setup-(0\.9\.\d+)-x64\.exe$/`)],
  ['Signed installer URLs must remain on the configured private Supabase project', main.includes("partUrl.origin !== expectedOrigin") && main.includes('/storage/v1/object/sign/pro-downloads/')],
  ['Every installer part must pass SHA-256 and byte-size verification', main.includes("createHash('sha256').update(bytes).digest('hex') !== part.sha256") && main.includes('bytes.length !== part.size')],
  ['The assembled installer must match the server manifest size', main.includes('stat.size !== manifest.totalBytes')],
  ['Pro update progress must be published to the existing updater UI', main.includes("publishUpdateState('downloading'") && main.includes("publishUpdateState('downloaded'")],
  ['Pro installer updates must use the NSIS silent installer and restart ChurchFlow', main.includes("start \"\" /wait") && main.includes(' /S & start') && main.includes('app.quit()')],
  ['Portable Pro builds must not attempt an unsafe in-place self-update', main.includes('PORTABLE_EXECUTABLE_FILE') && main.includes('portable Pro edition cannot update itself')],
  ['Portable Pro updates must open the protected account download page', main.includes("shell.openExternal('https://fmddars.github.io/CHURCHFLOW/account.html')") && appUi.includes('Open account downloads')],
  ['The existing preload update API remains unchanged', preload.includes("ipcRenderer.invoke('churchflow:check-for-updates')") && preload.includes("ipcRenderer.invoke('churchflow:download-update')") && preload.includes("ipcRenderer.invoke('churchflow:install-update')")],
  ['Desktop Pro downloads must require an active device activation', download.includes('requestedDeviceId') && download.includes('.eq("device_id", requestedDeviceId)') && download.includes('activation.status !== "active"')],
  ['Private Pro download URLs must remain short-lived', download.includes('createSignedUrl(part.path!, 600)')],
  ['The Pro download bucket must not be made public', !download.includes('update storage.buckets set public = true')]
]) {
  if (!condition) problems.push(label);
}

if (!packageJson.scripts.check.includes('scripts/check-pro-updater.cjs')) {
  problems.push('The Pro updater regression checks must run in npm run check.');
}

if (problems.length) {
  for (const problem of problems) console.error('FAIL:', problem);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow Pro protected updater checks passed.');
}
