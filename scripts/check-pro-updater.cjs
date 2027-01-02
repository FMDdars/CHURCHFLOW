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
  ['Packaged Pro startup uses protected updater', main.includes("isProDesktopEdition() ? checkForProUpdatesWithLock() : checkForUpdatesWithRetry()")],
  ['Pro and Standard editions use separate update paths', main.includes("if (isProDesktopEdition()) return await checkForProUpdatesWithLock();") && main.includes('await checkForUpdatesWithRetry();')],
  ['Pro update checks validate the activated device', main.includes("proFunction('validate-device', { deviceId })")],
  ['Pro updates use the authenticated download manifest endpoint', main.includes("proFunction('request-download', { deviceId }, 30000)")],
  ['Pro downloads refresh the authenticated update manifest instead of trusting stale renderer state', main.includes('await checkForProUpdatesWithLock();') && main.includes('downloadProUpdate(proUpdateManifest)')],
  ['Concurrent Pro update checks share one in-flight manifest request', main.includes('function checkForProUpdatesWithLock()') && main.includes('if (proUpdateCheckPromise) return proUpdateCheckPromise;')],
  ['Pro installer staging uses the writable per-user application data directory instead of Windows Temp', main.includes("path.join(app.getPath('userData'), 'updates')") && !main.includes("path.join(os.tmpdir(), 'churchflow-pro-update-')")],
  ['Pro per-machine updates use the packaged Windows elevation helper', main.includes("path.join(process.resourcesPath, 'elevate.exe')") && main.includes("spawn(elevationHelper, [installer, '--updated', '/S', '--force-run']")],
  ['Pro updates remain silent, in-place NSIS updates and automatically relaunch ChurchFlow', main.includes("spawn(elevationHelper, [installer, '--updated', '/S', '--force-run']") && main.includes('will restart automatically')],
  ['Pro updater fails safely if the required elevation helper is missing', main.includes('The Windows update elevation helper is missing')],
  ['Pro updater never falls back to opening an interactive installer window', !main.includes('shell.openPath(installer)') && !main.includes('Windows installer fallback failed')],
  ['Pro update installation reports success only after a launch path succeeds', main.includes("publishUpdateState('installing'") && main.includes('proUpdateInstallPromise')],

  ['Pro installer parts use Electron Windows network settings before the Node transport fallback', main.includes('async function fetchProUpdatePart(part, index)') && main.includes('fetchLyricsResponse(part.url,') && main.includes("headers: { Accept: 'application/octet-stream' }")],
  ['Pro installer downloads follow signed-storage redirects and authenticate the final bytes by SHA-256', main.includes("redirect: 'follow'") && main.includes("createHash('sha256').update(bytes).digest('hex') !== part.sha256")],
  ['Pro installer part downloads retry transient network failures four times with backoff', main.includes('const attempts = 4;') && main.includes('attempt <= attempts') && main.includes('1000 * attempt')],
  ['Pro installer network errors identify the failing part and preserve the installed version', main.includes('could not retrieve update file part') && main.includes('Your installed version has not been changed.')],
  ['Installer filenames and part counts are validated', main.includes('ChurchFlow-Pro-Setup-(0\\.9\\.\\d+)-x64\\.exe') && main.includes('manifest.parts.length > 16')],
  ['Signed URLs are restricted to the configured private Supabase project', main.includes('partUrl.origin !== expectedOrigin') && main.includes('/storage/v1/object/sign/pro-downloads/')],
  ['Installer parts are checked against SHA-256 and byte size', main.includes("createHash('sha256').update(bytes).digest('hex') !== part.sha256") && main.includes('bytes.length !== part.size')],
  ['Assembled installer size matches the manifest', main.includes('stat.size !== manifest.totalBytes')],
  ['Updater progress is published', main.includes("publishUpdateState('downloading'") && main.includes("publishUpdateState('downloaded'")],
  ['Pro installer elevation helper is launched without a command shell', (() => { const start = main.indexOf('const elevationHelper = path.join(process.resourcesPath, \'elevate.exe\')'); const end = main.indexOf("child.once('error'", start); const block = start >= 0 && end > start ? main.slice(start, end) : ''; return block.includes("spawn(elevationHelper, [installer, '--updated', '/S', '--force-run']") && block.includes('shell: false') && !block.includes('cmd.exe'); })()],
  ['Portable builds use authenticated account downloads', main.includes('PORTABLE_EXECUTABLE_FILE') && main.includes("shell.openExternal('https://fmddars.github.io/CHURCHFLOW/account/')") && appUi.includes('Open account downloads')],
  ['Preload updater API remains unchanged', preload.includes("ipcRenderer.invoke('churchflow:check-for-updates')") && preload.includes("ipcRenderer.invoke('churchflow:download-update')") && preload.includes("ipcRenderer.invoke('churchflow:install-update')")],
  ['Desktop download endpoint validates active device ownership', download.includes('requestedDeviceId') && download.includes('.eq("device_id", requestedDeviceId)') && download.includes('activation.status !== "active"')],
  ['Signed private download URLs remain short-lived', download.includes('createSignedUrl(part.path!, 600)')],
  ['Pro download bucket remains private', !download.includes('update storage.buckets set public = true')]
];
for (const [label, ok] of checks) if (!ok) problems.push(label);
if (problems.length) {
  for (const problem of problems) console.error('FAIL:', problem);
  process.exitCode = 1;
} else console.log('ChurchFlow Pro protected updater checks passed.');
