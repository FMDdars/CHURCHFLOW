const { app, BrowserWindow, Menu, ipcMain, shell, dialog, screen, safeStorage, session, net } = require('electron');
const { autoUpdater, CancellationToken } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { pathToFileURL, fileURLToPath } = require('node:url');
const http = require('node:http');
const QRCode = require('qrcode');
const { createPowerPointBuffer } = require('./src/powerpoint-export.js');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const proConfig = require('./src/pro-config.js');
const { ObsWebSocketClient, isPrivateIPv4, validateRtmpServerUrl } = require('./src/obs-websocket-client.js');
const controllerAccess = require('./src/controller-access.js');
const localAiRuntime = require('./src/ai/local-runtime.js');
const managedAiRuntime = require('./src/ai/managed-runtime.js');
const scriptureMediaRuntime = require('./src/ai/scripture-media-runtime.js');
const { runDownloadWithRetry } = require('./src/updater-download.js');

// Stable feature identifiers shared by the desktop's Pro feature gates.
const PRO_FEATURE_KEYS = new Set([
  'cloud-backup',
  'team-accounts',
  'advanced-screen-layouts',
  'service-automation',
  'media-sharing',
  'command-centre',
  'confidence-monitor',
  'advanced-automation',
  'motion-backgrounds',
  'ai-live-captions',
  'ai-slide-designer',
  'scripture-assistant',
  'song-assistant',
  'livestream-outputs',
  'lower-thirds-designer',
  'cloud-library',
  'service-history',
  'church-branding',
  'output-health',
  'remote-operator-management'
]);

const APP_TITLE = 'ChurchFlow';
const NDI_RUNTIME_DOWNLOAD_URL = 'https://github.com/FMDdars/CHURCHFLOW/releases/latest/download/NDI%206%20Runtime.exe';
const GOSPEL_HYMNS_API = 'https://gospel-hymns.onrender.com/api/v1';
let mainWindow = null;
let quitting = false;
let closePromptOpen = false;
let factoryResetInProgress = false;
let reloading = false;
const audienceWindows = new Map();
const audiencePlacements = new Map();
let ndiNative = null;
let ndiTimer = null;
let ndiHasFrame = false;
let ndiSentFrames = 0;
let ndiMeasuredFps = 0;
let ndiFpsSampleAt = 0;
let ndiFpsSampleFrames = 0;
let rtmpStudioProcess = null;
let rtmpStudioState = { running: false, message: 'RTMP Studio is stopped.' };
let ndiSettings = { name: 'ChurchFlow - Main Output', profile: '1080p · 60 fps' };
let updateState = { status: 'idle' };
let updateDownloadPercent = 0;
let updateDownloadTransferred = 0;
let updateDownloadTotal = 0;
let updateLastProgressAt = 0;
let updateDownloadPromise = null;
let proUpdateInstallerPath = null;
let proUpdateManifest = null;
let proUpdateCheckPromise = null;
let proUpdateInstallPromise = null;

function getUpdaterE2EConfig() {
  if (!app.isPackaged) return null;
  const markerPath = path.join(app.getPath('userData'), 'updater-e2e-state.json');
  const isLoopbackFeed = (feedUrl) => {
    try {
      const feed = new URL(String(feedUrl || ''));
      return feed.protocol === 'http:' && ['127.0.0.1', 'localhost', '::1'].includes(feed.hostname);
    } catch { return false; }
  };

  // The NSIS installer may launch the updated app in a fresh process whose
  // environment no longer contains the temporary GitHub Actions variables.
  // The original, explicitly gated test process persists this loopback-only
  // configuration beside its update marker so the relaunched app can finish
  // the same end-to-end test and report back to the runner.
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.CHURCHFLOW_UPDATER_E2E === '1') {
    const feedUrl = String(process.env.CHURCHFLOW_UPDATER_E2E_FEED_URL || '');
    const resultPath = String(process.env.CHURCHFLOW_UPDATER_E2E_RESULT || '');
    if (isLoopbackFeed(feedUrl) && resultPath) return { feedUrl, resultPath, markerPath };
  }

  try {
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    const feedUrl = String(marker.feedUrl || '');
    const resultPath = String(marker.resultPath || '');
    if (isLoopbackFeed(feedUrl) && resultPath) return { feedUrl, resultPath, markerPath };
  } catch { /* no pending updater E2E run */ }
  return null;
}

function getFactoryResetE2EConfig() {
  if (!app.isPackaged || process.env.GITHUB_ACTIONS !== 'true' || process.env.CHURCHFLOW_FACTORY_RESET_E2E !== '1') return null;
  const resultPath = String(process.env.CHURCHFLOW_FACTORY_RESET_E2E_RESULT || '');
  const userDataPath = String(process.env.CHURCHFLOW_FACTORY_RESET_E2E_DATA_DIR || '');
  const cachePath = String(process.env.CHURCHFLOW_FACTORY_RESET_E2E_CACHE_DIR || '');
  if (!path.isAbsolute(resultPath) || !path.isAbsolute(userDataPath) || !path.isAbsolute(cachePath)) return null;
  const resolvedResult = path.resolve(resultPath);
  const resolvedData = path.resolve(userDataPath);
  const resolvedCache = path.resolve(cachePath);
  if (resolvedResult.startsWith(resolvedData + path.sep) || resolvedResult.startsWith(resolvedCache + path.sep)) return null;
  app.setPath('userData', resolvedData);
  app.setPath('cache', resolvedCache);
  app.setPath('sessionData', path.join(resolvedData, 'SessionData'));
  return { resultPath: resolvedResult, statePath: resolvedResult + '.state', userDataPath: resolvedData, cachePath: resolvedCache };
}
const factoryResetE2EConfig = getFactoryResetE2EConfig();
const updaterE2EConfig = getUpdaterE2EConfig();

function logUpdaterE2E(stage, details = {}) {
  if (!updaterE2EConfig?.resultPath) return;
  try {
    fs.appendFileSync(updaterE2EConfig.resultPath + '.log', JSON.stringify({
      at: new Date().toISOString(),
      stage,
      version: app.getVersion(),
      pid: process.pid,
      executable: process.execPath,
      userData: app.getPath('userData'),
      ...details
    }) + '\n', 'utf8');
  } catch (error) {
    console.warn('Could not write ChurchFlow updater E2E diagnostics:', error.message);
  }
}

async function runFactoryResetE2EHarness() {
  if (!factoryResetE2EConfig || !mainWindow || mainWindow.isDestroyed()) return;
  const config = factoryResetE2EConfig;
  const userDataSentinel = path.join(config.userDataPath, 'factory-reset-e2e-sentinel.txt');
  const cacheSentinel = path.join(config.cachePath, 'factory-reset-e2e-cache-sentinel.txt');
  const sessionSentinel = path.join(app.getPath('sessionData'), 'factory-reset-e2e-session-sentinel.txt');
  try {
    if (fs.existsSync(config.statePath)) {
      const marker = JSON.parse(await fsp.readFile(config.statePath, 'utf8'));
      const storage = await mainWindow.webContents.executeJavaScript("({ library: localStorage.getItem('churchflow-data'), theme: localStorage.getItem('churchflow-theme'), search: localStorage.getItem('churchflow-factory-reset-e2e-search') })", true);
      const checks = {
        userDataCleared: !fs.existsSync(userDataSentinel),
        cacheCleared: !fs.existsSync(cacheSentinel),
        sessionDataCleared: !fs.existsSync(sessionSentinel),
        proSessionCleared: !fs.existsSync(PRO_SESSION_PATH()),
        libraryCleared: !String(storage?.library || '').includes('Factory Reset E2E sentinel'),
        themeCleared: storage?.theme === null,
        searchRecordsCleared: storage?.search === null,
        sameInstallExecutable: path.resolve(app.getPath('exe')).toLowerCase() === String(marker.executable || '').toLowerCase(),
        sameAppVersion: app.getVersion() === marker.version
      };
      const result = { status: Object.values(checks).every(Boolean) ? 'passed' : 'failed', checks, version: app.getVersion(), executable: path.resolve(app.getPath('exe')), processId: process.pid, userDataPath: app.getPath('userData'), completedAt: new Date().toISOString() };
      await fsp.writeFile(config.resultPath, JSON.stringify(result, null, 2));
      await fsp.rm(config.statePath, { force: true });
      setTimeout(() => app.quit(), 1200);
      if (result.status !== 'passed') console.error('ChurchFlow factory reset E2E failed:', result);
      return;
    }
    await fsp.mkdir(config.userDataPath, { recursive: true });
    await fsp.mkdir(config.cachePath, { recursive: true });
    await fsp.mkdir(app.getPath('sessionData'), { recursive: true });
    await fsp.writeFile(userDataSentinel, 'factory reset must remove this local file');
    await fsp.writeFile(cacheSentinel, 'factory reset must remove this cache file');
    await fsp.writeFile(sessionSentinel, 'factory reset must remove this session file');
    await fsp.writeFile(PRO_SESSION_PATH(), 'factory reset must remove the saved Pro session');
    await fsp.writeFile(config.statePath, JSON.stringify({ version: app.getVersion(), executable: path.resolve(app.getPath('exe')) }));
    await mainWindow.webContents.executeJavaScript("localStorage.setItem('churchflow-data', JSON.stringify({ items: [{ id: 'factory-reset-e2e', type: 'song', title: 'Factory Reset E2E sentinel', body: 'Must be removed' }], service: ['factory-reset-e2e'] })); localStorage.setItem('churchflow-theme', 'light'); localStorage.setItem('churchflow-factory-reset-e2e-search', 'must-be-erased');", true);
    const reset = await mainWindow.webContents.executeJavaScript("window.churchflowDesktop.restoreDefaults()", true);
    if (!reset?.accepted) throw new Error('The factory reset IPC did not accept the test request.');
  } catch (error) {
    await fsp.writeFile(config.resultPath, JSON.stringify({ status: 'failed', version: app.getVersion(), processId: process.pid, message: String(error?.stack || error?.message || error), completedAt: new Date().toISOString() }, null, 2)).catch(() => {});
    console.error('ChurchFlow factory reset E2E failed:', error);
  }
}
async function runUpdaterE2EHarness() {
  if (!updaterE2EConfig || !mainWindow || mainWindow.isDestroyed()) return;
  logUpdaterE2E('harness-start', { markerExists: fs.existsSync(updaterE2EConfig.markerPath) });
  const markerPath = path.join(app.getPath('userData'), 'updater-e2e-state.json');
  const persistencePath = path.join(app.getPath('userData'), 'updater-e2e-persistence.txt');
  try {
    if (fs.existsSync(markerPath)) {
      const marker = JSON.parse(await fsp.readFile(markerPath, 'utf8'));
      const currentExe = path.resolve(app.getPath('exe'));
      const persisted = await fsp.readFile(persistencePath, 'utf8').catch(() => '');
      const passed = app.getVersion() !== marker.previousVersion
        && currentExe.toLowerCase() === marker.installExecutable.toLowerCase()
        && persisted === marker.persistenceValue;
      const result = {
        status: passed ? 'passed' : 'failed',
        previousVersion: marker.previousVersion,
        updatedVersion: app.getVersion(),
        updatedProcessId: process.pid,
        installExecutable: currentExe,
        sameInstallDirectory: currentExe.toLowerCase() === marker.installExecutable.toLowerCase(),
        userDataPreserved: persisted === marker.persistenceValue,
        completedAt: new Date().toISOString()
      };
      logUpdaterE2E('relaunch-validated', { result });
      await fsp.writeFile(updaterE2EConfig.resultPath, JSON.stringify(result, null, 2));
      logUpdaterE2E('result-written', { status: result.status });
      await fsp.rm(markerPath, { force: true });
      return;
    }

    autoUpdater.setFeedURL({ provider: 'generic', url: updaterE2EConfig.feedUrl });
    const persistenceValue = 'ChurchFlow updater E2E ' + Date.now() + ' ' + crypto.randomUUID();
    await fsp.writeFile(persistencePath, persistenceValue);
    await fsp.writeFile(markerPath, JSON.stringify({
      previousVersion: app.getVersion(),
      installExecutable: path.resolve(app.getPath('exe')),
      persistenceValue,
      feedUrl: updaterE2EConfig.feedUrl,
      resultPath: updaterE2EConfig.resultPath,
      startedAt: new Date().toISOString()
    }));
    logUpdaterE2E('update-marker-written', { markerPath, feedUrl: updaterE2EConfig.feedUrl });

    const script = "(async () => { const api = window.churchflowDesktop; if (!api) throw new Error('ChurchFlow desktop updater API is unavailable.'); const waitFor = async (expected, timeoutMs) => { const started = Date.now(); while (Date.now() - started < timeoutMs) { const state = await api.getUpdateState(); if (state.status === expected) return state; if (['error', 'download-error', 'install-error'].includes(state.status)) throw new Error(state.message || 'The updater reported ' + state.status + '.'); await new Promise(resolve => setTimeout(resolve, 500)); } throw new Error('Timed out waiting for updater state: ' + expected); }; await api.checkForUpdates(); const available = await waitFor('available', 90000); await api.downloadUpdate(); await waitFor('downloaded', 300000); await api.installUpdate(); return { status: 'install-started', version: available.version }; })()";
    const result = await mainWindow.webContents.executeJavaScript(script, true);
    logUpdaterE2E('renderer-update-script-returned', { result });
    if (!result || result.status !== 'install-started') throw new Error('The in-app updater did not start the installation.');
  } catch (error) {
    logUpdaterE2E('harness-error', { message: String(error?.stack || error?.message || error) });
    await fsp.writeFile(updaterE2EConfig.resultPath, JSON.stringify({
      status: 'failed',
      version: app.getVersion(),
      message: String(error?.stack || error?.message || error),
      completedAt: new Date().toISOString()
    }, null, 2)).catch(() => {});
    console.error('ChurchFlow Windows in-app updater E2E failed:', error);
  }
}

function publishUpdateState(status, details = {}) {
  updateState = { status, currentVersion: app.getVersion(), ...details };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:update-status', updateState);
}

autoUpdater.autoDownload = false;
// Prefer a single full installer download over differential blockmap downloads.
// This avoids per-block progress resets and intermittent differential-download failures.
autoUpdater.disableDifferentialDownload = true;
// Updates install only after the operator explicitly chooses Restart and install.
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.on('checking-for-update', () => publishUpdateState('checking'));
autoUpdater.on('update-available', (info) => {
  updateDownloadPercent = 0;
  updateDownloadTransferred = 0;
  updateDownloadTotal = 0;
  publishUpdateState('available', { version: info.version, releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '' });
});
autoUpdater.on('update-not-available', (info) => publishUpdateState('current', { version: info.version }));
autoUpdater.on('download-progress', (progress) => {
  updateLastProgressAt = Date.now();
  // Keep the displayed percentage monotonic: differential downloads can report
  // per-file progress and otherwise make the UI jump backwards between files.
  updateDownloadTransferred = Math.max(0, Number(progress.transferred) || 0);
  updateDownloadTotal = Math.max(0, Number(progress.total) || 0);
  // Trust actual bytes, not electron-updater's occasionally premature percent.
  // Reserve 100% for update-downloaded, when checksum verification has finished.
  updateDownloadPercent = updateDownloadTotal > 0
    ? Math.min(99, Math.floor((updateDownloadTransferred / updateDownloadTotal) * 100))
    : Math.min(99, Math.max(0, Math.round(progress.percent || 0)));
  publishUpdateState('downloading', { percent: updateDownloadPercent, bytesPerSecond: Number(progress.bytesPerSecond) || 0, transferred: updateDownloadTransferred, total: updateDownloadTotal });
});
autoUpdater.on('update-downloaded', (info) => publishUpdateState('downloaded', { version: info.version }));
autoUpdater.on('error', (error) => {
  const message = error?.message || 'The update request failed.';
  // electron-updater also emits this event for download failures. Keep those
  // separate from metadata/check failures so the UI offers a download retry.
  if (updateDownloadPromise) publishUpdateState('download-error', { message, version: updateState.version });
  else publishUpdateState('error', { message });
});

let updateCheckPromise = null;
async function checkForUpdatesWithRetry() {
  if (updateCheckPromise) return updateCheckPromise;
  updateCheckPromise = (async () => {
    const delays = [0, 2000, 5000];
    let lastError;
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt]) await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      publishUpdateState('checking', {
        attempt: attempt + 1,
        maxAttempts: delays.length,
        message: attempt ? 'The update service did not respond. Retrying…' : 'Checking for updates…'
      });
      try {
        return await autoUpdater.checkForUpdates();
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('The update check failed. Please try again.');
  })();
  try {
    return await updateCheckPromise;
  } finally {
    updateCheckPromise = null;
  }
}

// Electron's default menu also has Close (Ctrl+W), which is too easy to press by mistake during a service.
function setApplicationMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ label: 'Reload', accelerator: 'CmdOrCtrl+R', click: reloadChurchFlow }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] }
  ]));
}

// A frozen page never passes key presses on to the menu, so Ctrl+R is caught before the page sees it.
function reloadOnShortcut(contents) {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt || !(input.control || input.meta) || input.key.toLowerCase() !== 'r') return;
    event.preventDefault();
    if (!input.isAutoRepeat) reloadChurchFlow();
  });
}

// The page puts the live slide and the audience screens back after a reload (restoreLiveSession in src/app.js).
async function reloadChurchFlow() {
  if (reloading || !mainWindow || mainWindow.isDestroyed()) return;
  reloading = true;
  const contents = mainWindow.webContents;
  try {
    const crashed = contents.isCrashed();
    const answers = !crashed && await Promise.race([
      contents.executeJavaScript('true').catch(() => false),
      new Promise((resolve) => setTimeout(resolve, 2000, false))
    ]);
    if (contents.isDestroyed()) return;
    if (!answers) {
      // Audience windows run in the same process as the frozen page, so they stop with it and are reopened where they were.
      for (const [name, window] of audienceWindows) {
        audiencePlacements.set(name, { ...window.getBounds(), fullscreen: window.isFullScreen() });
        window.destroy();
      }
      if (!crashed) await new Promise((resolve) => {
        contents.once('render-process-gone', () => setImmediate(resolve));
        contents.forcefullyCrashRenderer();
      });
    }
    contents.reload();
  } finally { reloading = false; }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: APP_TITLE,
    autoHideMenuBar: true,
    backgroundColor: '#0b101a',
    icon: path.join(__dirname, 'assets', 'churchflow.ico'),
    webPreferences: {
      // Keep live media, camera capture and output frame pumps active when this window is backgrounded.
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Start the operator workspace maximized on every launch. The operator can
    // still restore, resize or maximize the window normally after it appears.
    mainWindow.maximize();
    mainWindow.show();
  });
  reloadOnShortcut(mainWindow.webContents);
  mainWindow.webContents.on('did-create-window', (window, { frameName }) => {
    reloadOnShortcut(window.webContents);
    audienceWindows.set(frameName, window);
    window.once('closed', () => { if (audienceWindows.get(frameName) === window) audienceWindows.delete(frameName); });
  });
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    try {
      const target = new URL(url);
      if (target.protocol === 'file:' && decodeURIComponent(target.pathname).toLowerCase().endsWith('/display.html')) {
        const primaryDisplay = screen.getPrimaryDisplay();
        const secondaryDisplay = screen.getAllDisplays().find((display) => display.id !== primaryDisplay.id);
        const targetBounds = secondaryDisplay?.workArea;
        const placement = audiencePlacements.get(frameName);
        audiencePlacements.delete(frameName);
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            ...(targetBounds ? {
              x: targetBounds.x,
              y: targetBounds.y,
              width: targetBounds.width,
              height: targetBounds.height,
              fullscreen: true
            } : {
              width: 1280,
              height: 720,
              minWidth: 640,
              minHeight: 360
            }),
            ...placement,
            autoHideMenuBar: true,
            backgroundColor: '#00000000',
            transparent: true,
            frame: false,
            webPreferences: {
      // Keep live media, camera capture and output frame pumps active when this window is backgrounded.
      backgroundThrottling: false,
              preload: path.join(__dirname, 'preload.js'),
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true
            }
          }
        };
      }
      if (target.protocol === 'https:') shell.openExternal(url);
    } catch (error) {
      console.error('Blocked unsupported window URL:', error);
    }
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', (event) => {
    const audienceOutputOn = Boolean(ndiTimer) || BrowserWindow.getAllWindows().some((window) => window !== mainWindow && !window.isDestroyed());
    if (quitting || !audienceOutputOn) return;
    event.preventDefault();
    if (closePromptOpen) return;
    closePromptOpen = true;
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: APP_TITLE,
      message: 'Close ChurchFlow while the audience screen is on?',
      detail: 'The audience display and any NDI output will stop.',
      buttons: ['Keep ChurchFlow open', 'Close ChurchFlow'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }).then(({ response }) => {
      closePromptOpen = false;
      if (response === 1) app.quit();
    });
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

async function fetchLyricsResponse(url, options = {}) {
  const { timeoutMs = 18000, ...requestOptions } = options;
  const headers = { Accept: 'application/json', ...requestOptions.headers };
  const hostname = new URL(url).hostname;
  const failures = [];
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Electron's Chromium network stack honours Windows proxy and certificate
  // settings. Do not pass Node's AbortSignal.timeout() into net.fetch(): on
  // some Electron/Windows combinations that signal is rejected by Chromium
  // before a request is sent. Bound the request separately instead.
  const transports = [
    ['Windows system network', async () => {
      let timer;
      try {
        return await Promise.race([
          net.fetch(url, { ...requestOptions, headers }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`request timed out after ${timeoutMs} ms`)), timeoutMs); })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }],
    ['direct network', () => globalThis.fetch(url, { ...requestOptions, headers, signal: AbortSignal.timeout(timeoutMs) })]
  ];

  for (const [label, request] of transports) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await request();
        if (response.status === 403 || response.status >= 500) {
          failures.push(`${label}: HTTP ${response.status}`);
          if (attempt === 0) { await delay(300); continue; }
          break;
        }
        return response;
      } catch (error) {
        const detail = String(error?.message || error).slice(0, 180);
        const code = error?.code || error?.cause?.code;
        failures.push(`${label}${code ? ` (${code})` : ''}: ${detail}`);
        if (attempt === 0) await delay(300);
      }
    }
  }

  const networkState = typeof net.isOnline === 'function' && !net.isOnline()
    ? ' Windows reports that this computer is offline.'
    : '';
  throw new Error(`Could not connect to ${hostname}.${networkState} ${failures.join(' · ')}`);
}

async function fetchJson(url, options = {}) {
  const response = await fetchLyricsResponse(url, options);
  if (response.status === 429) throw new Error('The lyrics provider has reached its request limit. Please try again later.');
  if (!response.ok) throw new Error(`The online lyrics service returned HTTP ${response.status}.`);
  return response.json();
}

function safeId(value) {
  const id = String(value || '');
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid presentation reference.');
  return id;
}

function importRoot() {
  return path.join(app.getPath('userData'), 'imports');
}
function backgroundRoot() {
  return path.join(app.getPath('userData'), 'backgrounds');
}
function mediaRoot() {
  return path.join(app.getPath('userData'), 'media');
}
async function downloadScriptureBackground(asset) {
  if (!asset || typeof asset !== 'object' || typeof asset.url !== 'string') throw new Error('Choose a valid Scripture background.');
  let source;
  try { source = new URL(asset.url); } catch { throw new Error('The background source URL is invalid.'); }
  if (source.protocol === 'file:') {
    const directory = await fsp.realpath(mediaRoot());
    const requestedPath = fileURLToPath(source);
    const target = await fsp.realpath(requestedPath).catch(() => '');
    const relative = target ? path.relative(directory, target) : '';
    if (!target || !relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw new Error('Local Scripture media must be inside ChurchFlow’s managed media folder.');
    }
    const extension = path.extname(target).toLowerCase();
    const localImageExtensions = ['.jpg','.jpeg','.png','.webp','.svg'];
    const localVideoExtensions = ['.mp4','.webm','.ogv'];
    const mediaType = localImageExtensions.includes(extension) ? 'image' : localVideoExtensions.includes(extension) ? 'video' : '';
    if (!mediaType || (asset.type && asset.type !== mediaType)) throw new Error('This local Scripture media format is not supported.');
    const stat = await fsp.stat(target);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 250 * 1024 * 1024) throw new Error('The local Scripture media file is empty or exceeds 250 MB.');
    return {
      name: String(asset.name || 'Scripture background').slice(0, 180),
      type: mediaType,
      url: pathToFileURL(target).toString(),
      local: true,
      license: String(asset.license || '').slice(0, 120),
      attribution: String(asset.attribution || '').slice(0, 500),
      sourcePage: String(asset.sourcePage || '').slice(0, 500)
    };
  }
  const configuredSupabase = proConfig.supabaseUrl ? new URL(proConfig.supabaseUrl) : null;
  const isGeneratedMedia = Boolean(configuredSupabase && source.origin === configuredSupabase.origin &&
    source.pathname.startsWith('/storage/v1/object/sign/churchflow-generated-media/') && source.searchParams.has('token'));
  const isWikimediaMedia = source.protocol === 'https:' && source.hostname === 'upload.wikimedia.org' &&
    source.pathname.startsWith('/wikipedia/commons/');
  if (!isWikimediaMedia && !isGeneratedMedia) throw new Error('Only verified Wikimedia or signed ChurchFlow generated media can be downloaded.');
  const extension = path.extname(source.pathname).toLowerCase();
  const imageExtensions = ['.jpg','.jpeg','.png','.webp'];
  const videoExtensions = ['.mp4','.webm','.ogv'];
  const mediaType = imageExtensions.includes(extension) ? 'image' : videoExtensions.includes(extension) ? 'video' : '';
  if (!mediaType || (asset.type && asset.type !== mediaType)) throw new Error('This background format is not supported by ChurchFlow.');
  const response = await net.fetch(source.toString(), { headers: { Accept: mediaType === 'video' ? 'video/*' : 'image/*' }, redirect: 'error' });
  if (!response.ok) throw new Error('The background source returned HTTP ' + response.status + '.');
  const declaredSize = Number(response.headers.get('content-length') || 0);
  const MAX_SCRIPTURE_BACKGROUND_BYTES = 250 * 1024 * 1024;
  if (declaredSize > MAX_SCRIPTURE_BACKGROUND_BYTES) throw new Error('This background is larger than ChurchFlow’s 250 MB download limit.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_SCRIPTURE_BACKGROUND_BYTES) throw new Error('The downloaded background is empty or exceeds 250 MB.');
  const directory = mediaRoot();
  await fsp.mkdir(directory, { recursive: true });
  const target = path.join(directory, 'scripture-' + crypto.randomUUID() + extension);
  await fsp.writeFile(target, bytes, { flag: 'wx' });
  return {
    name: String(asset.name || 'Scripture background').slice(0, 180),
    type: mediaType,
    url: pathToFileURL(target).toString(),
    license: String(asset.license || '').slice(0, 120),
    attribution: String(asset.attribution || '').slice(0, 500),
    sourcePage: String(asset.sourcePage || '').slice(0, 500)
  };
}
async function importMedia() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose an image or video to display directly in the service',
    properties: ['openFile'],
    filters: [{ name: 'Images and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] }]
  });
  if (result.canceled || !result.filePaths.length) return null;
  const source = result.filePaths[0];
  const extension = path.extname(source).toLowerCase();
  const imageTypes = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
  const videoTypes = ['.mp4', '.webm'];
  if (![...imageTypes, ...videoTypes].includes(extension)) throw new Error('Choose a PNG, JPG, WEBP, GIF, MP4 or WEBM file.');
  const stat = await fsp.stat(source);
  const MAX_MEDIA_BYTES = 1024 * 1024 * 1024;
  if (stat.size > MAX_MEDIA_BYTES) throw new Error('The selected media file is larger than 1 GB.');
  const directory = mediaRoot();
  await fsp.mkdir(directory, { recursive: true });
  const target = path.join(directory, `${crypto.randomUUID()}${extension}`);
  await fsp.copyFile(source, target);
  return { name: path.basename(source), type: videoTypes.includes(extension) ? 'video' : 'image', url: pathToFileURL(target).toString() };
}
async function importBackground(title = 'Choose a background image or video') {
  const result = await dialog.showOpenDialog(mainWindow, {
    title,
    properties: ['openFile'],
    filters: [{ name: 'Images and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] }]
  });
  if (result.canceled || !result.filePaths.length) return null;
  const source = result.filePaths[0];
  const extension = path.extname(source).toLowerCase();
  const imageTypes = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
  const videoTypes = ['.mp4', '.webm'];
  if (![...imageTypes, ...videoTypes].includes(extension)) throw new Error('Choose a PNG, JPG, WEBP, GIF, MP4 or WEBM file.');
  const stat = await fsp.stat(source);
  const MAX_BACKGROUND_BYTES = 1024 * 1024 * 1024;
  if (stat.size > MAX_BACKGROUND_BYTES) throw new Error('The selected background is larger than 1 GB.');
  const directory = backgroundRoot();
  await fsp.mkdir(directory, { recursive: true });
  const target = path.join(directory, `${crypto.randomUUID()}${extension}`);
  await fsp.copyFile(source, target);
  return { name: path.basename(source), type: videoTypes.includes(extension) ? 'video' : 'image', url: pathToFileURL(target).toString() };
}

function findLibreOffice() {
  const candidates = process.platform === 'win32'
    ? [
        process.env.LIBREOFFICE_PATH || '',
        path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'LibreOffice', 'program', 'soffice.exe'),
        ...String(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((directory) => path.join(directory, 'soffice.exe'))
      ]
    : ['/usr/bin/soffice', '/usr/local/bin/soffice', '/snap/bin/libreoffice'];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile())
    || (process.platform === 'win32' ? 'soffice.exe' : 'soffice');
}

async function convertWithPowerPoint(inputPath, outputPdf) {
  if (process.platform !== 'win32') return false;
  const input64 = Buffer.from(inputPath, 'utf8').toString('base64');
  const output64 = Buffer.from(outputPdf, 'utf8').toString('base64');
  // Attempt native PowerPoint export first; release COM objects even if export fails.
  const script = `$ErrorActionPreference='Stop'; $in=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${input64}')); $out=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${output64}')); $pp=$null; $deck=$null; try { $pp=New-Object -ComObject PowerPoint.Application; $pp.DisplayAlerts=0; $deck=$pp.Presentations.Open($in,$true,$false,$false); $deck.SaveAs($out,32); $deck.Close(); $deck=$null; $pp.Quit(); $pp=$null; } finally { if($deck){try{$deck.Close()}catch{}}; if($pp){try{$pp.Quit()}catch{}} };`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { timeout: 120000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
    const stat = await fsp.stat(outputPdf);
    return stat.isFile() && stat.size > 1024;
  } catch (error) {
    console.warn('Microsoft PowerPoint conversion failed; trying LibreOffice:', error.message);
    return false;
  }
}

async function convertWithLibreOffice(inputPath, outputDir, outputPdf) {
  const executable = findLibreOffice();
  const exportDir = path.join(outputDir, 'lo-export');
  await fsp.mkdir(exportDir, { recursive: true });
  const profilePath = path.join(exportDir, 'lo-profile').replace(/\\/g, '/');
  const profileUrl = pathToFileURL(profilePath).toString();
  await execFileAsync(executable, [
    '--headless', `-env:UserInstallation=${profileUrl}`,
    '--convert-to', 'pdf:impress_pdf_Export', '--outdir', exportDir, inputPath
  ], { timeout: 150000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  const generatedPdf = path.join(exportDir, `${path.basename(inputPath, path.extname(inputPath))}.pdf`);
  let stat;
  try { stat = await fsp.stat(generatedPdf); } catch { stat = null; }
  if (!stat?.isFile() || stat.size <= 1024) throw new Error('LibreOffice did not produce a valid PDF. Check that LibreOffice is installed and can open this PowerPoint file.');
  await fsp.copyFile(generatedPdf, outputPdf);
}

function extractPptxNotes(pptxPath) {
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(pptxPath);
    const notes = {};
    const entries = zip.getEntries();
    for (const entry of entries) {
      const match = entry.entryName.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/);
      if (!match) continue;
      const notesNumber = match[1];
      const xml = entry.getData().toString('utf8');
      const relEntry = zip.getEntry(`ppt/notesSlides/_rels/notesSlide${notesNumber}.xml.rels`);
      let slideNumber = Number(notesNumber);
      if (relEntry) {
        const rels = relEntry.getData().toString('utf8');
        const slideRel = rels.match(/Type="[^"]*\/slide"[^>]*Target="\.\.\/slides\/slide(\d+)\.xml"/) || rels.match(/Target="\.\.\/slides\/slide(\d+)\.xml"[^>]*Type="[^"]*\/slide"/);
        if (slideRel) slideNumber = Number(slideRel[1]);
      }
      const paragraphs = [...xml.matchAll(/<a:p[\s\S]*?<\/a:p>/g)].map((paragraph) => {
        return [...paragraph[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
          .map((part) => decodeXml(part[1])).join('');
      }).map((text) => text.trim()).filter((text) => text && !/^\d+$/.test(text));
      if (paragraphs.length) notes[slideNumber - 1] = paragraphs.join('\n');
    }
    return notes;
  } catch (error) {
    console.warn('PowerPoint notes could not be extracted:', error.message);
    return {};
  }
}

function decodeXml(value) {
  return String(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

async function importPresentation() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import a PowerPoint or PDF presentation',
    properties: ['openFile'],
    filters: [
      { name: 'Presentations', extensions: ['pptx', 'pdf'] },
      { name: 'PowerPoint files', extensions: ['pptx'] },
      { name: 'PDF files', extensions: ['pdf'] }
    ]
  });
  if (result.canceled || !result.filePaths.length) return null;

  const sourcePath = result.filePaths[0];
  const extension = path.extname(sourcePath).toLowerCase();
  if (!['.pptx', '.pdf'].includes(extension)) throw new Error('Please choose a .pptx or .pdf file.');

  const id = crypto.randomUUID();
  const targetDir = path.join(importRoot(), id);
  await fsp.mkdir(targetDir, { recursive: true });
  const pdfPath = path.join(targetDir, 'slides.pdf');
  let notes = {};
  let title = path.basename(sourcePath, extension);
  let originalName = path.basename(sourcePath);

  if (extension === '.pdf') {
    await fsp.copyFile(sourcePath, pdfPath);
  } else {
    const savedPptx = path.join(targetDir, 'original.pptx');
    await fsp.copyFile(sourcePath, savedPptx);
    notes = extractPptxNotes(savedPptx);
    const convertedByPowerPoint = await convertWithPowerPoint(savedPptx, pdfPath);
    if (!convertedByPowerPoint) {
      try {
        await convertWithLibreOffice(savedPptx, targetDir, pdfPath);
      } catch (error) {
        await fsp.rm(targetDir, { recursive: true, force: true });
        throw new Error(`ChurchFlow could not convert this PowerPoint. Install Microsoft PowerPoint or LibreOffice, then try again. Details: ${error.message}`);
      }
    }
  }

  return { id, title, originalName, notes, fileSize: (await fsp.stat(pdfPath)).size };
}

function findPowerPointExecutable() {
  if (process.platform !== 'win32') return null;
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    candidates.push(
      path.join(root, 'Microsoft Office', 'root', 'Office16', 'POWERPNT.EXE'),
      path.join(root, 'Microsoft Office', 'Office16', 'POWERPNT.EXE'),
      path.join(root, 'Microsoft Office', 'root', 'Office15', 'POWERPNT.EXE')
    );
  }
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

async function commandExists(command, args = ['--version']) {
  try {
    await execFileAsync(command, args, { timeout: 5000, windowsHide: true, maxBuffer: 256 * 1024 });
    return true;
  } catch {
    return false;
  }
}


const PRO_SESSION_PATH = () => path.join(app.getPath('userData'), 'churchflow-pro-session.bin');
const PRO_DEVICE_PATH = () => path.join(app.getPath('userData'), 'churchflow-pro-device-id');
function getProDeviceId() {
  try {
    const existing = fs.readFileSync(PRO_DEVICE_PATH(), 'utf8').trim();
    if (/^[a-f0-9-]{36}$/i.test(existing)) return existing;
  } catch { /* first run */ }
  const id = crypto.randomUUID();
  fs.mkdirSync(path.dirname(PRO_DEVICE_PATH()), { recursive: true });
  fs.writeFileSync(PRO_DEVICE_PATH(), id, { mode: 0o600 });
  return id;
}
function proConfigured() {
  return Boolean(proConfig.supabaseUrl && proConfig.supabaseAnonKey && /^https:\/\//i.test(proConfig.supabaseUrl));
}
function readProSession() {
  if (!safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(PRO_SESSION_PATH()))); }
  catch { return null; }
}
function writeProSession(session) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.');
  fs.mkdirSync(path.dirname(PRO_SESSION_PATH()), { recursive: true });
  fs.writeFileSync(PRO_SESSION_PATH(), safeStorage.encryptString(JSON.stringify(session)), { mode: 0o600 });
}
function clearProSession() {
  try { fs.rmSync(PRO_SESSION_PATH(), { force: true }); } catch { /* already signed out */ }
}
async function fetchProServiceResponse(url, options, timeoutMs = 18000) {
  const hostname = new URL(url).hostname;
  const transports = [
    ['Windows network settings', () => net.fetch(url, options)],
    ['direct HTTPS connection', () => fetch(url, options)]
  ];
  const failures = [];
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // A transient DNS, proxy or Windows network-stack failure must not turn a
  // valid signed-in account into a misleading "Free licence" state. Retry
  // both supported transports before reporting verification as unavailable.
  for (let round = 0; round < 3; round += 1) {
    for (const [label, request] of transports) {
      let timer;
      try {
        const response = await Promise.race([
          request(),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Connection timed out after ' + timeoutMs + ' ms.')), timeoutMs); })
        ]).finally(() => { if (timer) clearTimeout(timer); });
        return response;
      } catch (error) {
        const detail = String(error?.message || error || 'Unknown network error').slice(0, 180);
        const code = error?.code || error?.cause?.code;
        failures.push(label + (code ? ' (' + code + ')' : '') + ': ' + detail);
      }
    }
    if (round < 2) await delay(500 * (round + 1));
  }
  const networkState = typeof net.isOnline === 'function' && !net.isOnline()
    ? ' Windows reports that this computer is offline.'
    : '';
  throw new Error('ChurchFlow could not verify the licence because it could not reach ' + hostname + '.' + networkState + ' Check internet, DNS, proxy and firewall access. ' + failures.slice(-4).join(' · '));
}
async function proAuthRequest(pathname, body, accessToken) {
  const url = proConfig.supabaseUrl.replace(/\/$/, '') + pathname;
  const options = {
    method: 'POST',
    headers: { apikey: proConfig.supabaseAnonKey, 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) },
    body: JSON.stringify(body)
  };
  let response;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetchProServiceResponse(url, options, 18000);
      break;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  if (!response) throw lastError || new Error('ChurchFlow account service is unavailable. Check your internet connection and try again.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || 'ChurchFlow account request failed (HTTP ' + response.status + ').');
  return data;
}
async function handleProAuthDeepLink(rawUrl) {
  let parsed;
  try { parsed = new URL(String(rawUrl || '')); } catch { return false; }
  if (parsed.protocol !== 'churchflow:' || parsed.hostname !== 'auth') return false;
  const tokenHash = parsed.searchParams.get('token_hash') || '';
  const expiresAt = Number(parsed.searchParams.get('expires_at') || 0);
  if (!/^[A-Za-z0-9_-]{20,256}$/.test(tokenHash) || !Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 11 * 60 * 1000) return false;
  try {
    const session = await proAuthRequest('/auth/v1/verify', { token_hash: tokenHash, type: 'magiclink' });
    if (!session.access_token || !session.refresh_token) throw new Error('No session returned.');
    writeProSession({ ...session, expires_at: Date.now() + Number(session.expires_in || 3600) * 1000 });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:pro-auth-handoff', { signedIn: true, email: session.user?.email || '' });
    return true;
  } catch (error) {
    console.warn('ChurchFlow desktop sign-in handoff failed:', error.message);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:pro-auth-handoff', { signedIn: false, error: 'The secure sign-in link expired or was already used. Return to your ChurchFlow account page and create a new link.' });
    return false;
  }
}
async function getProAccessToken() {
  const session = readProSession();
  if (!session?.access_token || !session?.refresh_token) return null;
  if (Number(session.expires_at || 0) > Date.now() + 60000) return session.access_token;
  const refreshed = await proAuthRequest('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token });
  writeProSession({ ...refreshed, expires_at: Date.now() + Number(refreshed.expires_in || 3600) * 1000 });
  return refreshed.access_token;
}
async function requireVerifiedCloudBackupLogin() {
  if (!proConfigured()) throw new Error('ChurchFlow account sign-in is not configured on this computer.');
  const token = await getProAccessToken();
  if (!token) throw new Error('Sign in to your ChurchFlow account in this app before uploading or restoring files.');
  const session = readProSession();
  const response = await fetchProServiceResponse(proConfig.supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
    headers: { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token }
  }, 15000);
  const user = await response.json().catch(() => ({}));
  if (!response.ok || !user.id || (session?.user?.id && user.id !== session.user.id)) {
    if (response.status === 401 || response.status === 403) clearProSession();
    throw new Error('Your ChurchFlow login could not be verified. Sign in again in the app before uploading or restoring files.');
  }
  if (!user.email_confirmed_at && !user.confirmed_at) {
    throw new Error('Verify your ChurchFlow email address before uploading or restoring files.');
  }
  return { authenticated: true, verified: true, email: user.email || session?.user?.email || '' };
}
async function proFunction(name, body, timeoutMs = 20000) {
  const token = await getProAccessToken();
  if (!token) throw new Error('Sign in to your ChurchFlow account first.');
  const response = await fetchProServiceResponse(proConfig.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + name, {
    method: 'POST', headers: { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, timeoutMs);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || 'ChurchFlow Pro service request failed.');
  return data;
}
async function proEntitlement() {
  const token = await getProAccessToken();
  if (!token) return null;
  const response = await fetchProServiceResponse(proConfig.supabaseUrl.replace(/\/$/, '') + '/rest/v1/pro_entitlements?select=plan_id,status,expires_at', {
    headers: { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token }
  }, 15000);
  if (!response.ok) throw new Error('Could not check your ChurchFlow Pro entitlement.');
  const rows = await response.json();
  const item = Array.isArray(rows) ? rows[0] : null;
  if (!item || item.status !== 'active' || (item.expires_at && new Date(item.expires_at).getTime() <= Date.now())) return null;
  return { active: true, planId: item.plan_id, expiresAt: item.expires_at };
}
async function checkProFeatureAccess(featureKey) {
  const key = String(featureKey || '');
  if (!PRO_FEATURE_KEYS.has(key)) return { allowed: false, reason: 'unknown-feature' };
  if (!proConfigured()) return { allowed: false, reason: 'not-configured' };
  if (!readProSession()?.access_token) return { allowed: false, reason: 'signed-out', message: 'Sign in to your ChurchFlow Pro account first.' };
  try {
    const device = await proFunction('validate-device', { deviceId: getProDeviceId() });
    if (device.active !== true) return { allowed: false, reason: 'device-not-activated', message: device.error || 'This computer is not activated for ChurchFlow Pro. Sign in to the Pro account, then activate this computer in Account settings.' };
    return { allowed: true, feature: key, planId: device.planId, teamId: device.teamId || null, accountId: device.accountId || null };
  } catch (error) {
    // Fail closed: an unavailable licensing service must never unlock a Pro feature.
    return { allowed: false, reason: 'verification-unavailable', message: error.message };
  }
}

const CLOUD_BACKUP_REVISION_PATH = () => path.join(app.getPath('userData'), 'churchflow-cloud-backup-revision.json');
const CLOUD_BACKUP_PASSPHRASE_PATH = () => path.join(app.getPath('userData'), 'churchflow-cloud-backup-passphrase.bin');
const CLOUD_BACKUP_MAX_BYTES = 64 * 1024 * 1024;
const CLOUD_BACKUP_MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
function storedCloudBackupPassphrase(accountId) {
  const file = CLOUD_BACKUP_PASSPHRASE_PATH();
  if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(file)) return null;
  try {
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    if (!accountId || saved.accountId !== accountId) throw new Error('The remembered backup passphrase belongs to a different ChurchFlow account. Enter a new passphrase or disable automatic backup.');
    return typeof saved.passphrase === 'string' ? saved.passphrase : null;
  } catch (error) {
    if (/different ChurchFlow account/i.test(error.message || '')) throw error;
    throw new Error('The saved automatic-backup passphrase could not be unlocked by Windows secure storage. Re-enter it to enable automatic backups again.');
  }
}
function configureCloudBackupPassphrase(passphrase, accountId) {
  const password = String(passphrase || '');
  if (password.length < 6 || password.length > 256) throw new Error('Use a backup passphrase of at least 6 characters.');
  if (!/^[a-f0-9-]{36}$/i.test(String(accountId || ''))) throw new Error('A verified ChurchFlow account is required to enable automatic backup.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable. Automatic backup cannot safely remember your passphrase on this computer.');
  fs.mkdirSync(path.dirname(CLOUD_BACKUP_PASSPHRASE_PATH()), { recursive: true });
  const encrypted = safeStorage.encryptString(JSON.stringify({ accountId, passphrase: password }));
  fs.writeFileSync(CLOUD_BACKUP_PASSPHRASE_PATH(), encrypted, { mode: 0o600 });
}
function clearCloudBackupPassphrase() {
  try { fs.unlinkSync(CLOUD_BACKUP_PASSPHRASE_PATH()); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
}
function cloudBackupRevision(accountId) {
  if (!accountId) return 0;
  try {
    const value = JSON.parse(fs.readFileSync(CLOUD_BACKUP_REVISION_PATH(), 'utf8'));
    return value.accountId === accountId && Number.isSafeInteger(value.revision) && value.revision >= 0 ? value.revision : 0;
  } catch { return 0; }
}
function deriveBackupKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}
async function createCloudBackupArchive(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) throw new Error('The local ChurchFlow library could not be read.');
  const AdmZip = require('adm-zip');
  const zip = new AdmZip();
  const manifest = { formatVersion: 1, createdAt: new Date().toISOString(), data };
  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'));
  let totalSourceBytes = Buffer.byteLength(JSON.stringify(manifest), 'utf8');
  const imports = importRoot();
  for (const item of data.items) {
    if (item?.type !== 'presentation' || !/^[a-f0-9-]{36}$/i.test(String(item.id || ''))) continue;
    const directory = path.join(imports, item.id);
    if (fs.existsSync(directory)) {
      for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
        if (file.isFile()) totalSourceBytes += fs.statSync(path.join(directory, file.name)).size;
      }
      zip.addLocalFolder(directory, path.posix.join('imports', item.id));
    }
  }
  const backgrounds = backgroundRoot();
  if (fs.existsSync(backgrounds)) {
    for (const file of fs.readdirSync(backgrounds, { withFileTypes: true })) {
      if (file.isFile()) totalSourceBytes += fs.statSync(path.join(backgrounds, file.name)).size;
    }
    zip.addLocalFolder(backgrounds, 'backgrounds');
  }
  if (totalSourceBytes > CLOUD_BACKUP_MAX_UNCOMPRESSED_BYTES) throw new Error('The selected library and media exceed the 512 MB backup content limit. Remove unused media and try again.');
  const archive = zip.toBuffer();
  if (archive.length > CLOUD_BACKUP_MAX_BYTES - 128) throw new Error('This backup is larger than the 64 MB cloud storage limit. Remove unused media or imported presentations and try again.');
  return archive;
}
function encryptCloudBackup(archive, passphrase) {
  const password = String(passphrase || '');
  if (password.length < 6 || password.length > 256) throw new Error('Use a backup passphrase of at least 6 characters.');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = deriveBackupKey(password, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(archive), cipher.final()]);
  const envelope = Buffer.concat([Buffer.from([1]), salt, iv, cipher.getAuthTag(), encrypted]);
  // New backups are stored as binary objects, avoiding base64 expansion in the cloud.
  return Buffer.concat([Buffer.from('CFB1.'), envelope]);
}
function decryptCloudBackup(value, passphrase) {
  const password = String(passphrase || '');
  if (password.length < 6 || password.length > 256) throw new Error('Enter the backup passphrase you used when creating the backup.');
  let envelope;
  if (Buffer.isBuffer(value)) {
    if (value.length < 51 || value.subarray(0, 5).toString('ascii') !== 'CFB1.') throw new Error('This backup format is not supported.');
    envelope = value.subarray(5);
  } else {
    if (typeof value !== 'string' || !value.startsWith('CFB1.')) throw new Error('This backup format is not supported.');
    envelope = Buffer.from(value.slice(5), 'base64');
  }
  if (envelope.length < 46 || envelope[0] !== 1 || envelope.length > CLOUD_BACKUP_MAX_BYTES) throw new Error('The encrypted backup is invalid or too large.');
  const salt = envelope.subarray(1, 17), iv = envelope.subarray(17, 29), tag = envelope.subarray(29, 45);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveBackupKey(password, salt), iv);
  decipher.setAuthTag(tag);
  try { return Buffer.concat([decipher.update(envelope.subarray(45)), decipher.final()]); }
  catch { throw new Error('The passphrase is incorrect or the encrypted backup is damaged.'); }
}
async function restoreCloudBackupFiles(archiveBuffer) {
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(archiveBuffer);
  const manifestEntry = zip.getEntry('manifest.json');
  if (!manifestEntry) throw new Error('The backup does not contain a ChurchFlow library.');
  const manifest = JSON.parse(manifestEntry.getData().toString('utf8'));
  if (manifest.formatVersion !== 1 || !manifest.data || !Array.isArray(manifest.data.items)) throw new Error('The backup library format is invalid.');
  const imports = importRoot(), backgrounds = backgroundRoot();
  let extractedBytes = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory || entry.entryName === 'manifest.json') continue;
    const name = entry.entryName.replace(/\\/g, '/');
    if (name.startsWith('/') || name.split('/').some((part) => part === '..') || !/^(imports|backgrounds)\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(name)) throw new Error('The backup contains an unsafe file path.');
    extractedBytes += Number(entry.header?.size || 0);
    if (extractedBytes > CLOUD_BACKUP_MAX_UNCOMPRESSED_BYTES) throw new Error('The backup contains more than 512 MB of uncompressed content.');
    const root = name.startsWith('imports/') ? imports : backgrounds;
    const destination = path.resolve(root, ...name.split('/').slice(1));
    if (!destination.startsWith(path.resolve(root) + path.sep)) throw new Error('The backup contains an unsafe file path.');
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, entry.getData());
  }
  if (manifest.data.background?.url) {
    try {
      const original = new URL(manifest.data.background.url);
      const filename = path.basename(decodeURIComponent(original.pathname));
      const restored = path.join(backgrounds, filename);
      if (fs.existsSync(restored)) manifest.data.background.url = pathToFileURL(restored).toString();
    } catch { manifest.data.background = null; }
  }
  return manifest.data;
}
function cloudBackupStorageOrigin() {
  const configured = new URL(proConfig.supabaseUrl);
  if (configured.protocol !== 'https:' || !configured.hostname.endsWith('.supabase.co')) {
    throw new Error('ChurchFlow Cloud storage is not configured securely.');
  }
  const projectRef = configured.hostname.split('.')[0];
  if (!/^[a-z0-9-]+$/i.test(projectRef)) throw new Error('ChurchFlow Cloud project configuration is invalid.');
  return 'https://' + projectRef + '.storage.supabase.co';
}
async function uploadCloudBackupObject(bytes, objectPath) {
  const token = await getProAccessToken();
  if (!token) throw new Error('Sign in to your ChurchFlow account first.');
  const endpoint = cloudBackupStorageOrigin() + '/storage/v1/upload/resumable';
  const metadata = [
    'bucketName ' + Buffer.from('churchflow-cloud-backups').toString('base64'),
    'objectName ' + Buffer.from(objectPath).toString('base64'),
    'contentType ' + Buffer.from('application/octet-stream').toString('base64')
  ].join(',');
  const authHeaders = { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token, 'Tus-Resumable': '1.0.0' };
  const created = await fetchProServiceResponse(endpoint, {
    method: 'POST',
    headers: { ...authHeaders, 'Upload-Length': String(bytes.length), 'Upload-Metadata': metadata, 'x-upsert': 'false' }
  }, 120000);
  if (created.status !== 201) throw new Error('ChurchFlow Cloud could not start the secure upload (HTTP ' + created.status + ').');
  let uploadUrl = created.headers.get('Location');
  if (!uploadUrl) throw new Error('ChurchFlow Cloud did not return a resumable upload URL.');
  const resolvedUploadUrl = new URL(uploadUrl, endpoint);
  if (resolvedUploadUrl.origin !== new URL(endpoint).origin || !resolvedUploadUrl.pathname.startsWith('/storage/v1/upload/resumable/')) {
    throw new Error('ChurchFlow Cloud returned an untrusted upload destination.');
  }
  uploadUrl = resolvedUploadUrl.toString();
  const chunkSize = 6 * 1024 * 1024;
  let offset = 0;
  while (offset < bytes.length) {
    const head = await fetchProServiceResponse(uploadUrl, { method: 'HEAD', headers: authHeaders }, 60000);
    if (!head.ok) throw new Error('ChurchFlow Cloud could not resume the upload (HTTP ' + head.status + ').');
    const serverOffset = Number(head.headers.get('Upload-Offset'));
    if (!Number.isSafeInteger(serverOffset) || serverOffset < 0 || serverOffset > bytes.length) {
      throw new Error('ChurchFlow Cloud returned an invalid upload position.');
    }
    offset = serverOffset;
    if (offset >= bytes.length) break;
    const end = Math.min(offset + chunkSize, bytes.length);
    const patch = await fetchProServiceResponse(uploadUrl, {
      method: 'PATCH',
      headers: { ...authHeaders, 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
      body: bytes.subarray(offset, end)
    }, 180000);
    if (!patch.ok) {
      // A lost response can mean the server accepted the chunk. Re-read its offset
      // before deciding whether another chunk is required.
      const verify = await fetchProServiceResponse(uploadUrl, { method: 'HEAD', headers: authHeaders }, 60000);
      const verifiedOffset = Number(verify.headers.get('Upload-Offset'));
      if (!verify.ok || !Number.isSafeInteger(verifiedOffset) || verifiedOffset <= offset) {
        throw new Error('ChurchFlow Cloud upload paused at ' + Math.round(offset / bytes.length * 100) + '%. Retry the backup to continue.');
      }
      offset = verifiedOffset;
    } else {
      const nextOffset = Number(patch.headers.get('Upload-Offset'));
      offset = Number.isSafeInteger(nextOffset) && nextOffset > offset ? nextOffset : end;
    }
  }
  return { uploadedBytes: bytes.length };
}
async function downloadCloudBackupObject(objectPath) {
  const token = await getProAccessToken();
  if (!token) throw new Error('Sign in to your ChurchFlow account first.');
  if (typeof objectPath !== 'string' || !/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.cfb$/i.test(objectPath)) {
    throw new Error('The cloud backup reference is invalid.');
  }
  const pathPart = objectPath.split('/').map(encodeURIComponent).join('/');
  const url = proConfig.supabaseUrl.replace(/\/$/, '') + '/storage/v1/object/authenticated/churchflow-cloud-backups/' + pathPart;
  const response = await fetchProServiceResponse(url, {
    headers: { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token }
  }, 180000);
  if (!response.ok) throw new Error('ChurchFlow Cloud could not download the encrypted backup (HTTP ' + response.status + ').');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 51 || bytes.length > CLOUD_BACKUP_MAX_BYTES + 5) throw new Error('The downloaded cloud backup is invalid or too large.');
  return bytes;
}
ipcMain.handle('churchflow:cloud-backup-auth-status', async () => {
  const identity = await requireVerifiedCloudBackupLogin();
  const access = await checkProFeatureAccess('cloud-backup');
  return { ...identity, proAllowed: access.allowed === true, accountId: access.accountId || null,
    message: access.allowed ? 'ChurchFlow account verified.' : (access.message || 'An active Pro licence and activated computer are required.') };
});
ipcMain.handle('churchflow:cloud-backup-save', async (_event, request) => {
  await requireVerifiedCloudBackupLogin();
  const access = await checkProFeatureAccess('cloud-backup');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro licence and activated computer are required.');
  const archive = await createCloudBackupArchive(request?.data);
  const backupPassphrase = typeof request?.passphrase === 'string' && request.passphrase.length ? request.passphrase : storedCloudBackupPassphrase(access.accountId);
  if (!backupPassphrase) throw new Error('Enter your backup passphrase or enable automatic backup on this computer.');
  const ciphertext = encryptCloudBackup(archive, backupPassphrase);
  const expectedRevision = cloudBackupRevision(access.accountId);
  const prepared = await proFunction('cloud-backup', {
    action: 'prepare-upload', deviceId: getProDeviceId(), formatVersion: 1,
    expectedRevision, ciphertextBytes: ciphertext.length
  });
  await uploadCloudBackupObject(ciphertext, prepared.objectPath);
  const result = await proFunction('cloud-backup', {
    action: 'finalize-upload', deviceId: getProDeviceId(), formatVersion: 1,
    expectedRevision, objectPath: prepared.objectPath, ciphertextBytes: ciphertext.length
  });
  fs.mkdirSync(path.dirname(CLOUD_BACKUP_REVISION_PATH()), { recursive: true });
  fs.writeFileSync(CLOUD_BACKUP_REVISION_PATH(), JSON.stringify({ accountId: access.accountId, revision: result.revision, updatedAt: result.updatedAt }), { mode: 0o600 });
  return { saved: true, revision: result.revision, updatedAt: result.updatedAt, accountId: access.accountId || null };
});
ipcMain.handle('churchflow:cloud-backup-restore', async (_event, passphrase) => {
  await requireVerifiedCloudBackupLogin();
  const access = await checkProFeatureAccess('cloud-backup');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro licence and activated computer are required.');
  const remote = await proFunction('cloud-backup', { action: 'restore', deviceId: getProDeviceId() });
  if (!remote.exists) return { exists: false, revision: 0 };
  const backupPassphrase = typeof passphrase === 'string' && passphrase.length ? passphrase : storedCloudBackupPassphrase(access.accountId);
  if (!backupPassphrase) throw new Error('Enter the backup passphrase or enable automatic backup on this computer.');
  const encryptedBackup = remote.objectPath
    ? await downloadCloudBackupObject(remote.objectPath)
    : remote.ciphertext;
  const archive = decryptCloudBackup(encryptedBackup, backupPassphrase);
  const data = await restoreCloudBackupFiles(archive);
  fs.mkdirSync(path.dirname(CLOUD_BACKUP_REVISION_PATH()), { recursive: true });
  fs.writeFileSync(CLOUD_BACKUP_REVISION_PATH(), JSON.stringify({ accountId: access.accountId, revision: remote.revision, updatedAt: remote.updatedAt }), { mode: 0o600 });
  return { exists: true, revision: remote.revision, updatedAt: remote.updatedAt, accountId: access.accountId || null, data };
});


ipcMain.handle('churchflow:cloud-backup-auto-status', async () => {
  const access = await checkProFeatureAccess('cloud-backup');
  const stored = fs.existsSync(CLOUD_BACKUP_PASSPHRASE_PATH());
  let enabled = false;
  let accountMismatch = false;
  let credentialUnavailable = false;
  if (stored && access.allowed) {
    try { storedCloudBackupPassphrase(access.accountId); enabled = true; }
    catch (error) { accountMismatch = /different ChurchFlow account/i.test(error.message || ''); credentialUnavailable = !accountMismatch; }
  }
  return { allowed: access.allowed === true, accountId: access.accountId || null, enabled, stored, accountMismatch, credentialUnavailable, localRevision: cloudBackupRevision(access.accountId), secureStorageAvailable: safeStorage.isEncryptionAvailable() };
});
ipcMain.handle('churchflow:cloud-backup-status', async () => {
  await requireVerifiedCloudBackupLogin();
  const access = await checkProFeatureAccess('cloud-backup');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro licence and activated computer are required.');
  const remote = await proFunction('cloud-backup', { action: 'status', deviceId: getProDeviceId() });
  return { ...remote, accountId: access.accountId || null, localRevision: cloudBackupRevision(access.accountId) };
});
ipcMain.handle('churchflow:cloud-backup-auto-configure', async (_event, passphrase) => {
  await requireVerifiedCloudBackupLogin();
  const access = await checkProFeatureAccess('cloud-backup');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro licence and activated computer are required.');
  configureCloudBackupPassphrase(passphrase, access.accountId);
  return { enabled: true, secureStorageAvailable: true };
});
ipcMain.handle('churchflow:cloud-backup-auto-disable', async () => {
  // Disabling is always allowed, even after a Pro licence expires or is revoked.
  clearCloudBackupPassphrase();
  return { enabled: false };
});

const TEAM_MEDIA_MAX_BYTES = 300 * 1024 * 1024;
const TEAM_MEDIA_ROOT = () => path.join(app.getPath('userData'), 'team-media');
const TEAM_MEDIA_MIME = Object.freeze({
  '.pdf': 'application/pdf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm'
});
function safeTeamMediaName(value) {
  const name = path.basename(String(value || 'shared-media')).replace(/[<>:"/\\|?*\\u0000-\\u001f]/g, '_').trim().slice(0, 160);
  return name || 'shared-media';
}
function teamMediaSignedUrl(value) {
  const raw = String(value || '');
  const project = new URL(proConfig.supabaseUrl);
  const resolved = /^https:\/\//i.test(raw)
    ? new URL(raw)
    : new URL('/storage/v1' + (raw.startsWith('/') ? raw : '/' + raw), project.origin);
  if (resolved.origin !== project.origin || !resolved.pathname.startsWith('/storage/v1/')) {
    throw new Error('The team media service returned an invalid storage link.');
  }
  return resolved.toString();
}
ipcMain.handle('churchflow:team-services-list', async () => {
  const access = await checkProFeatureAccess('cloud-library');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  const result = await proFunction('team-services', { action: 'list', deviceId: getProDeviceId() });
  return result.plans || [];
});
ipcMain.handle('churchflow:team-services-save', async (_event, plan) => {
  const access = await checkProFeatureAccess('cloud-library');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  if (!plan || typeof plan !== 'object') throw new Error('Invalid service plan.');
  return proFunction('team-services', { action: 'save', deviceId: getProDeviceId(), id: plan.id || null, expectedUpdatedAt: plan.expectedUpdatedAt || null, title: plan.title, scheduledFor: plan.scheduledFor || null, scheduleTimezone: plan.scheduleTimezone || 'UTC', notes: plan.notes || '', serviceOrder: plan.serviceOrder });
});
ipcMain.handle('churchflow:team-services-delete', async (_event, id) => {
  const access = await checkProFeatureAccess('cloud-library');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  return proFunction('team-services', { action: 'delete', deviceId: getProDeviceId(), id: String(id || '') });
});
ipcMain.handle('churchflow:team-media-list', async () => {
  const access = await checkProFeatureAccess('media-sharing');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  const result = await proFunction('team-media', { action: 'list', deviceId: getProDeviceId() });
  return result.items || [];
});
ipcMain.handle('churchflow:team-media-share', async () => {
  const access = await checkProFeatureAccess('media-sharing');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'Share media with your ChurchFlow team',
    properties: ['openFile'],
    filters: [{ name: 'ChurchFlow media', extensions: ['pptx','pdf','png','jpg','jpeg','webp','gif','mp4','webm'] }]
  });
  if (picked.canceled || !picked.filePaths.length) return { canceled: true };
  const sourcePath = picked.filePaths[0];
  const stat = await fsp.stat(sourcePath);
  if (!stat.isFile() || stat.size < 1 || stat.size > TEAM_MEDIA_MAX_BYTES) throw new Error('Choose a supported file no larger than 50 MB.');
  const fileName = path.basename(sourcePath);
  const mimeType = TEAM_MEDIA_MIME[path.extname(fileName).toLowerCase()];
  if (!mimeType) throw new Error('This file type is not supported for team sharing.');
  const prepared = await proFunction('team-media', {
    action: 'prepare-upload', deviceId: getProDeviceId(), fileName, mimeType, sizeBytes: stat.size
  });
  const uploadResponse = await fetch(teamMediaSignedUrl(prepared.signedUrl), {
    method: 'PUT', headers: { apikey: proConfig.supabaseAnonKey, 'Content-Type': mimeType, 'x-upsert': 'false' },
    body: await fsp.readFile(sourcePath), signal: AbortSignal.timeout(10 * 60 * 1000)
  });
  if (!uploadResponse.ok) {
    const detail = await uploadResponse.text().catch(() => '');
    throw new Error(detail || 'The media file could not be uploaded.');
  }
  await proFunction('team-media', { action: 'complete-upload', deviceId: getProDeviceId(), id: prepared.id });
  return { uploaded: true, fileName };
});
ipcMain.handle('churchflow:team-media-download', async (_event, id) => {
  const access = await checkProFeatureAccess('media-sharing');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  const result = await proFunction('team-media', { action: 'download', deviceId: getProDeviceId(), id: String(id || '') });
  const response = await fetch(teamMediaSignedUrl(result.downloadUrl), { headers: { apikey: proConfig.supabaseAnonKey }, signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!response.ok) throw new Error('The shared media file could not be downloaded.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > TEAM_MEDIA_MAX_BYTES || bytes.length !== Number(result.sizeBytes)) throw new Error('The downloaded media file failed its size check.');
  const directory = TEAM_MEDIA_ROOT();
  await fsp.mkdir(directory, { recursive: true });
  const target = path.join(directory, crypto.randomUUID() + '-' + safeTeamMediaName(result.fileName));
  await fsp.writeFile(target, bytes, { flag: 'wx' });
  return { downloaded: true, fileName: safeTeamMediaName(result.fileName), path: target, folder: directory };
});
ipcMain.handle('churchflow:team-media-delete', async (_event, id) => {
  const access = await checkProFeatureAccess('media-sharing');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro team subscription is required.');
  return proFunction('team-media', { action: 'delete', deviceId: getProDeviceId(), id: String(id || '') });
});
ipcMain.handle('churchflow:team-media-open-folder', async () => {
  const directory = TEAM_MEDIA_ROOT();
  await fsp.mkdir(directory, { recursive: true });
  const error = await shell.openPath(directory);
  if (error) throw new Error(error);
  return { opened: true };
});

async function requireProAiAccess(feature) {
  const access = await checkProFeatureAccess(feature);
  if (!access.allowed) throw new Error(access.message || "An active ChurchFlow Pro licence and activated device are required.");
  return access;
}

let managedAiSetupPromptActive = false;
async function offerManagedAiRuntimeSetupAfterInstall() {
  if (process.platform !== 'win32' || !app.isPackaged || managedAiSetupPromptActive || !mainWindow || mainWindow.isDestroyed()) return;
  managedAiSetupPromptActive = true;
  try {
    const status = await managedAiRuntime.getManagedRuntimeStatus(app.getPath('userData'));
    if (status.installed) return;
    const access = await checkProFeatureAccess('command-centre');
    if (!access.allowed || !mainWindow || mainWindow.isDestroyed()) return;
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Set up ChurchFlow AI',
      message: 'Install the ChurchFlow AI engine now?',
      detail: 'ChurchFlow can prepare its verified Windows AI engine as part of this installation/update. The engine download is about 1.81 GB and needs at least 8 GB of free disk space. The AI model is separate and will only download after you approve it. You can choose Later and install the engine from the ChurchFlow AI panel.',
      buttons: ['Install now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (choice.response !== 0 || !mainWindow || mainWindow.isDestroyed()) return;
    await managedAiRuntime.installManagedRuntime(app.getPath('userData'), (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:local-ai-progress', progress);
    });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:local-ai-progress', {
      stage: 'complete', status: 'ChurchFlow AI engine installed. Open ChurchFlow AI to approve the separate model download.', completed: 1, total: 1, percent: 100
    });
  } catch (error) {
    const message = error?.message || 'ChurchFlow could not prepare the AI engine. Open ChurchFlow AI to retry.';
    console.warn('ChurchFlow AI post-install setup:', message);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:local-ai-progress', {
      stage: 'error', status: message, completed: 0, total: 0, percent: 0
    });
  } finally {
    managedAiSetupPromptActive = false;
  }
}
ipcMain.handle('churchflow:ai-export-powerpoint', async (_event, request) => {
  const operatorAccess = await checkProFeatureAccess('command-centre');
  if (!operatorAccess.allowed) await requireProAiAccess('ai-slide-designer');
  const title = String(request?.title || '').trim();
  const slides = request?.slides;
  const buffer = createPowerPointBuffer({ title, slides, design: request?.design });
  const safeName = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'ChurchFlow Presentation';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save PowerPoint presentation',
    defaultPath: safeName + '.pptx',
    buttonLabel: 'Save PowerPoint',
    filters: [{ name: 'PowerPoint Presentation', extensions: ['pptx'] }]
  });
  if (result.canceled || !result.filePath) return { saved: false, cancelled: true };
  const target = /\.pptx$/i.test(result.filePath) ? result.filePath : result.filePath + '.pptx';
  await fsp.writeFile(target, buffer);
  return { saved: true, fileName: path.basename(target), slideCount: slides.length + 1 };
});
ipcMain.handle('churchflow:local-ai-status', async () => {
  await requireProAiAccess('command-centre');
  const managed = await managedAiRuntime.getManagedRuntimeStatus(app.getPath('userData'));
  if (!managed.installed) return {
    available: false, runtime: 'ollama', origin: 'http://127.0.0.1:11434', models: [],
    catalog: localAiRuntime.LOCAL_MODEL_CATALOG, message: 'ChurchFlow AI managed runtime needs setup.', managedRuntime: managed
  };
  const started = await managedAiRuntime.startManagedRuntime(app.getPath('userData'));
  const local = started.available ? await localAiRuntime.getLocalAiStatus() : { available: false, models: [], catalog: localAiRuntime.LOCAL_MODEL_CATALOG, message: started.message };
  return { ...local, available: started.available && local.available, models: started.available ? local.models : [], managedRuntime: { ...managed, ...started } };
});

ipcMain.handle('churchflow:pro-ai-run', async (_event, request) => {
  const modelTask = String(request?.modelTask || '');
  if (modelTask === 'cancel-runtime-install') return managedAiRuntime.cancelRuntimeInstall();
  if (modelTask === 'start-runtime') {
    await requireProAiAccess('command-centre');
    const started = await managedAiRuntime.startManagedRuntime(app.getPath('userData'));
    if (!started.available) throw new Error(started.message || 'ChurchFlow AI could not start.');
    return started;
  }
  if (modelTask === 'install-runtime') {
    // Downloading the verified open-source engine does not grant Pro access. Pro checks remain mandatory to start it or use AI.
    return managedAiRuntime.installManagedRuntime(app.getPath('userData'), (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:local-ai-progress', progress);
    });
  }
  if (modelTask === 'cancel') return localAiRuntime.cancelLocalModelPull();
  if (modelTask === 'install') {
    await requireProAiAccess('command-centre');
    await managedAiRuntime.assertModelSpace(app.getPath('userData'), request?.model);
    return localAiRuntime.pullLocalModel(request?.model, (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:local-ai-progress', progress);
    });
  }
  if (modelTask === 'remove') {
    await requireProAiAccess('command-centre');
    return localAiRuntime.deleteLocalModel(request?.model);
  }
  const action = String(request?.action || '');
  const featureByAction = { slides: 'ai-slide-designer', scripture: 'scripture-assistant', song: 'song-assistant', operator: 'command-centre' };
  const feature = featureByAction[action];
  if (!feature) throw new Error('Choose a supported ChurchFlow AI mode.');
  await requireProAiAccess(feature);
  const context = String(request?.context || '').trim();
  if (context.length < 8 || context.length > 12000) throw new Error('Enter between 8 and 12,000 characters of context.');
  const runtime = String(request?.runtime || 'local');
  if (runtime !== 'local') throw new Error('ChurchFlow AI now uses the ChurchFlow-owned local engine. External AI-provider routing is disabled for app assistance.');
  // Local inference stays on loopback and never falls back to cloud providers.
  // Pro entitlement and activated-device checks are still verified before inference or app actions.
  return localAiRuntime.runLocalAssistant({ action, context, model: request?.model });
});

ipcMain.handle('churchflow:scripture-media-status', async () => {
  await requireProAiAccess('scripture-assistant');
  return scriptureMediaRuntime.checkStatus();
});

ipcMain.handle('churchflow:scripture-media-generate', async (_event, request) => {
  const action = String(request?.action || '');
  const directory = mediaRoot();
  if (action === 'builtin-preview') return scriptureMediaRuntime.previewBuiltInBackground(request?.sceneId);
  if (action === 'builtin-save') return scriptureMediaRuntime.saveBuiltInBackground(request?.sceneId, directory);
  await requireProAiAccess('scripture-assistant');
  if (action === 'image') return scriptureMediaRuntime.generateImage(request?.prompt, directory);
  if (action === 'video-save') return scriptureMediaRuntime.saveMotionVideo(request?.bytes, directory);
  throw new Error('Choose local image generation or local motion-background export. No cloud generation provider is configured.');
});

ipcMain.handle('churchflow:pro-ai-transcribe-audio', async (_event, request) => {
  await requireProAiAccess('ai-live-captions');
  const mimeType = String(request?.mimeType || 'audio/webm').split(';')[0].toLowerCase();
  const allowedMimeTypes = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav']);
  if (!allowedMimeTypes.has(mimeType)) throw new Error('The microphone produced an unsupported audio format.');
  let bytes;
  try { bytes = Buffer.from(request?.bytes || []); } catch { throw new Error('The audio chunk could not be read.'); }
  if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error('Audio chunks must be between 1 byte and 4 MB.');
  return proFunction('pro-ai-assistant', {
    action: 'transcribe',
    deviceId: getProDeviceId(),
    mimeType,
    audioBase64: bytes.toString('base64')
  }, 65000);
});

const OBS_CONFIG_PATH = () => path.join(app.getPath('userData'), 'obs-websocket-config.json');
const OBS_PASSWORD_PATH = () => path.join(app.getPath('userData'), 'obs-websocket-password.bin');
let obsClient = null;
let obsStatus = { connected: false, streamActive: false, host: '', port: 4455 };
function readObsConfig() {
  let config;
  try { config = JSON.parse(fs.readFileSync(OBS_CONFIG_PATH(), 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Saved OBS connection settings are invalid. Save the connection settings again.');
  }
  const host = String(config.host || '');
  const port = Number(config.port);
  if (!isPrivateIPv4(host)) throw new Error('Saved OBS host must be localhost or a private IPv4 address.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Saved OBS WebSocket port is invalid.');
  let password = '';
  if (fs.existsSync(OBS_PASSWORD_PATH())) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.');
    try { password = safeStorage.decryptString(fs.readFileSync(OBS_PASSWORD_PATH())); }
    catch { throw new Error('The saved OBS password could not be decrypted. Save the password again.'); }
  }
  return { host, port, password };
}
async function requireObsProAccess() {
  const access = await checkProFeatureAccess('livestream-outputs');
  if (!access.allowed) throw new Error(access.message || 'An active ChurchFlow Pro licence is required for OBS integration.');
}
function saveObsConfig(request) {
  const host = String(request?.host || '').trim();
  const port = Number(request?.port || 4455);
  const password = String(request?.password || '');
  if (!isPrivateIPv4(host)) throw new Error('Use localhost or a private IPv4 address on your church LAN (10.x, 172.16–31.x or 192.168.x).');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a valid OBS WebSocket port.');
  if (password.length > 256) throw new Error('The OBS WebSocket password is too long.');
  if (password && !safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable; the OBS password was not saved.');
  fs.mkdirSync(path.dirname(OBS_CONFIG_PATH()), { recursive: true });
  fs.writeFileSync(OBS_CONFIG_PATH(), JSON.stringify({ host, port, savedAt: new Date().toISOString() }), { mode: 0o600 });
  if (password) fs.writeFileSync(OBS_PASSWORD_PATH(), safeStorage.encryptString(password), { mode: 0o600 });
  else fs.rmSync(OBS_PASSWORD_PATH(), { force: true });
  if (obsClient) { obsClient.disconnect(); obsClient = null; }
  obsStatus = { connected: false, streamActive: false, host, port };
  return { configured: true, host, port };
}
function getObsConfigSummary() {
  const config = readObsConfig();
  return { configured: Boolean(config), host: config?.host || '127.0.0.1', port: config?.port || 4455 };
}
async function connectObs() {
  await requireObsProAccess();
  const config = readObsConfig();
  if (!config) throw new Error('Save your OBS WebSocket connection settings first.');
  if (obsClient) obsClient.disconnect();
  obsClient = new ObsWebSocketClient({
    host: config.host, port: config.port, password: config.password,
    onState: (state) => { obsStatus = { ...obsStatus, ...state, host: config.host, port: config.port }; }
  });
  try {
    await obsClient.connect();
    const stream = await obsClient.getStreamStatus();
    obsStatus = { ...obsStatus, ...stream, connected: true, host: config.host, port: config.port };
    return { ...obsStatus };
  } catch (error) {
    obsClient?.disconnect(); obsClient = null;
    obsStatus = { connected: false, streamActive: false, host: config.host, port: config.port, error: error.message };
    throw error;
  }
}
async function ensureObsConnected() {
  if (!obsClient?.identified) await connectObs();
  if (!obsClient?.identified) throw new Error('OBS WebSocket is not connected.');
}

const RTMP_STUDIO_CONFIG_PATH = () => path.join(app.getPath('userData'), 'rtmp-studio-config.bin');
function readRtmpStudioConfig() {
  if (!fs.existsSync(RTMP_STUDIO_CONFIG_PATH())) return null;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.');
  let value;
  try { value = JSON.parse(safeStorage.decryptString(fs.readFileSync(RTMP_STUDIO_CONFIG_PATH()))); }
  catch { throw new Error('The saved RTMP Studio settings could not be decrypted. Save them again.'); }
  const ffmpegPath = String(value?.ffmpegPath || '');
  const server = validateRtmpServerUrl(value?.server);
  const streamKey = String(value?.streamKey || '');
  const fps = Number(value?.fps);
  const displayId = String(value?.displayId || '');
  const audioDevice = String(value?.audioDevice || '').slice(0, 256);
  if (!ffmpegPath || !fs.existsSync(ffmpegPath) || !/^ffmpeg(?:\.exe)?$/i.test(path.basename(ffmpegPath))) throw new Error('Choose a valid ffmpeg.exe file.');
  if (!server || !streamKey || streamKey.length > 512) throw new Error('The saved RTMP destination is invalid. Save it again.');
  if (![30, 60].includes(fps)) throw new Error('Choose 30 or 60 frames per second.');
  if (!/^\d+$/.test(displayId)) throw new Error('Choose a valid display.');
  return { ffmpegPath, server, streamKey, fps, displayId, audioDevice };
}
function saveRtmpStudioConfig(request) {
  const ffmpegPath = String(request?.ffmpegPath || '').trim();
  const server = validateRtmpServerUrl(request?.server);
  const streamKey = String(request?.streamKey || '').trim();
  const fps = Number(request?.fps || 30);
  const displayId = String(request?.displayId || '');
  const audioDevice = String(request?.audioDevice || '').trim().slice(0, 256);
  if (!ffmpegPath || !fs.existsSync(ffmpegPath) || !/^ffmpeg(?:\.exe)?$/i.test(path.basename(ffmpegPath))) throw new Error('Choose the ffmpeg.exe application file.');
  if (!server) throw new Error('Enter a valid rtmp:// or rtmps:// destination URL.');
  if (!streamKey || streamKey.length > 512) throw new Error('Enter a valid stream key.');
  if (![30, 60].includes(fps)) throw new Error('Choose 30 or 60 frames per second.');
  if (!/^\d+$/.test(displayId) || !screen.getAllDisplays().some((display) => String(display.id) === displayId)) throw new Error('Choose a connected display.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable; the stream key was not saved.');
  fs.mkdirSync(path.dirname(RTMP_STUDIO_CONFIG_PATH()), { recursive: true });
  fs.writeFileSync(RTMP_STUDIO_CONFIG_PATH(), safeStorage.encryptString(JSON.stringify({ ffmpegPath, server, streamKey, fps, displayId, audioDevice })), { mode: 0o600 });
  return { configured: true };
}
function getRtmpStudioDisplays() {
  return screen.getAllDisplays().map((display, index) => ({
    id: String(display.id),
    label: 'Display ' + (index + 1) + ' · ' + display.bounds.width + '×' + display.bounds.height,
    bounds: { x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height }
  }));
}
function getRtmpStudioStatus() {
  return { ...rtmpStudioState, running: Boolean(rtmpStudioProcess && !rtmpStudioProcess.killed) };
}
async function probeRtmpStudioEncoder(ffmpegPath, audioDevice = '') {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath) || !/^ffmpeg(?:\.exe)?$/i.test(path.basename(ffmpegPath))) {
    throw new Error('Choose a valid ffmpeg.exe file before running the encoder check.');
  }
  const inspect = async (args) => {
    const result = await execFileAsync(ffmpegPath, args, {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024
    });
    return String(result.stdout || '') + '\n' + String(result.stderr || '');
  };
  let devices;
  let encoders;
  try {
    [devices, encoders] = await Promise.all([
      inspect(['-hide_banner', '-devices']),
      inspect(['-hide_banner', '-encoders'])
    ]);
  } catch {
    throw new Error('FFmpeg could not complete its capability check. Choose a working Windows FFmpeg build and try again.');
  }
  const checks = {
    windowsDesktopCapture: /\bgdigrab\b/i.test(devices),
    h264Encoder: /\blibx264\b/i.test(encoders),
    aacEncoder: /\baac\b/i.test(encoders),
    directShowAudio: !audioDevice || /\bdshow\b/i.test(devices)
  };
  const missing = [];
  if (!checks.windowsDesktopCapture) missing.push('gdigrab desktop capture');
  if (!checks.h264Encoder) missing.push('libx264 video encoding');
  if (!checks.aacEncoder) missing.push('AAC audio encoding');
  if (!checks.directShowAudio) missing.push('DirectShow audio capture');
  if (missing.length) throw new Error('This FFmpeg build is missing required support: ' + missing.join(', ') + '. Choose a full Windows build and check again.');
  return {
    ok: true,
    checks,
    message: 'FFmpeg passed the capture and encoder checks' + (audioDevice ? ', including DirectShow audio' : '') + '.'
  };
}
async function listRtmpStudioAudioDevices(ffmpegPath) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath) || !/^ffmpeg(?:\\.exe)?$/i.test(path.basename(ffmpegPath))) {
    throw new Error('Choose a valid ffmpeg.exe file before listing Windows audio devices.');
  }
  let output = '';
  try {
    await execFileAsync(ffmpegPath, ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], {
      windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024
    });
  } catch (error) {
    // FFmpeg intentionally exits non-zero because "dummy" is not a real input.
    output = String(error?.stdout || '') + '\\n' + String(error?.stderr || '');
  }
  const devices = [...output.matchAll(/"([^"\\r\\n]+)"\\s+\\(audio\\)/gi)]
    .map((match) => match[1].trim())
    .filter((name, index, all) => name && all.indexOf(name) === index && !name.startsWith('@device_'));
  if (!devices.length) {
    if (!/\\bdshow\\b/i.test(output)) throw new Error('This FFmpeg build cannot list Windows DirectShow audio devices. Choose a full Windows FFmpeg build with dshow support.');
    throw new Error('Windows did not report any DirectShow audio inputs. Connect or enable a microphone/loopback device, then refresh the list.');
  }
  return devices;
}
function describeRtmpStudioFailure(diagnostics, config) {
  const safe = String(diagnostics || '')
    .replaceAll(config.streamKey, '[stream key]')
    .replaceAll(config.server, '[RTMP server]')
    .replace(/rtmps?:\/\/[^\s"'\\]]+/gi, '[RTMP destination]')
    .slice(-6000);
  if (/could not find audio device|audio device.{0,40}(not found|could not be opened)|cannot open audio device|error opening input.*audio/i.test(safe)) {
    return 'The selected Windows audio device could not be opened. Refresh the audio-device list, select an available input, and save the settings.';
  }
  if (/gdigrab|desktop capture|could not capture|error opening input.*desktop/i.test(safe)) {
    return 'Windows desktop capture failed. Check that the selected display is connected and that ChurchFlow has permission to capture it.';
  }
  if (/connection refused|connection timed out|failed to resolve|handshake|server returned/i.test(safe)) {
    return 'The RTMP destination could not be reached. Check the server URL, network connection, and stream key.';
  }
  if (/libx264|unknown encoder|encoder.*not found/i.test(safe)) {
    return 'The selected FFmpeg build cannot start H.264 encoding. Choose a full Windows FFmpeg build with libx264 support.';
  }
  return 'The RTMP encoder stopped unexpectedly. Check the FFmpeg build, selected display/audio input, and RTMP destination.';
}
async function startRtmpStudio() {
  await requireObsProAccess();
  if (process.platform !== 'win32') throw new Error('The standalone RTMP Studio currently supports Windows desktop capture only.');
  if (rtmpStudioProcess) throw new Error('The RTMP Studio is already running.');
  const config = readRtmpStudioConfig();
  if (!config) throw new Error('Save the RTMP Studio settings first.');
  await probeRtmpStudioEncoder(config.ffmpegPath, config.audioDevice);
  const display = screen.getAllDisplays().find((item) => String(item.id) === config.displayId);
  if (!display) throw new Error('The selected display is no longer connected. Choose another display.');
  const bounds = display.bounds;
  const outputUrl = config.server.replace(/\/+$/, '') + '/' + encodeURIComponent(config.streamKey);
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'gdigrab', '-draw_mouse', '1', '-framerate', String(config.fps),
    '-offset_x', String(bounds.x), '-offset_y', String(bounds.y),
    '-video_size', bounds.width + 'x' + bounds.height, '-i', 'desktop'
  ];
  if (config.audioDevice) args.push('-f', 'dshow', '-i', 'audio=' + config.audioDevice);
  args.push('-map', '0:v:0');
  if (config.audioDevice) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000');
  else args.push('-an');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-pix_fmt', 'yuv420p', '-r', String(config.fps), '-g', String(config.fps * 2),
    '-f', 'flv', outputUrl);
  const child = spawn(config.ffmpegPath, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'], shell: false });
  rtmpStudioProcess = child;
  rtmpStudioState = { running: true, message: 'Connecting to the RTMP destination…' };
  let started = false;
  let stderrTail = '';
  child.stderr.on('data', (chunk) => {
    // Keep a bounded diagnostic tail in memory only; never expose the raw RTMP URL/key.
    stderrTail = (stderrTail + String(chunk || '')).slice(-12000);
    if (!started) rtmpStudioState = { running: true, message: 'RTMP encoder is starting and checking the selected capture inputs…' };
  });
  child.once('spawn', () => {
    started = true;
    rtmpStudioState = { running: true, message: 'Standalone RTMP stream is running.' };
  });
  child.once('error', () => {
    rtmpStudioProcess = null;
    rtmpStudioState = { running: false, message: 'FFmpeg could not start. Check the selected ffmpeg.exe path.' };
  });
  child.once('close', (code) => {
    rtmpStudioProcess = null;
    rtmpStudioState = { running: false, message: code === 0 ? 'RTMP stream stopped.' : describeRtmpStudioFailure(stderrTail, config) };
  });
  return getRtmpStudioStatus();
}
async function stopRtmpStudio() {
  await requireObsProAccess();
  const child = rtmpStudioProcess;
  if (!child) return getRtmpStudioStatus();
  try { child.stdin.write('q\n'); } catch { /* process may already have exited */ }
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; clearTimeout(timer); resolve(); } };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* already exited */ } finish(); }, 3500);
    child.once('close', finish);
    child.once('error', finish);
  });
  if (rtmpStudioProcess === child) rtmpStudioProcess = null;
  rtmpStudioState = { running: false, message: 'RTMP stream stopped.' };
  return getRtmpStudioStatus();
}
ipcMain.handle('churchflow:rtmp-studio-displays', async () => { await requireObsProAccess(); return getRtmpStudioDisplays(); });
ipcMain.handle('churchflow:rtmp-studio-audio-devices', async (_event, ffmpegPath) => { await requireObsProAccess(); return listRtmpStudioAudioDevices(String(ffmpegPath || '')); });
ipcMain.handle('churchflow:rtmp-studio-choose-ffmpeg', async () => {
  await requireObsProAccess();
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Choose FFmpeg', properties: ['openFile'], filters: [{ name: 'FFmpeg executable', extensions: ['exe'] }] });
  if (result.canceled || !result.filePaths.length) return null;
  const selected = result.filePaths[0];
  if (!/^ffmpeg\.exe$/i.test(path.basename(selected))) throw new Error('Select ffmpeg.exe, not another executable.');
  return selected;
});
ipcMain.handle('churchflow:rtmp-studio-config-get', async () => {
  await requireObsProAccess();
  try { const value = readRtmpStudioConfig(); return value ? { configured: true, ffmpegPath: value.ffmpegPath, server: value.server, fps: value.fps, displayId: value.displayId, audioDevice: value.audioDevice } : { configured: false }; }
  catch (error) { return { configured: false, message: error.message }; }
});
ipcMain.handle('churchflow:rtmp-studio-config-save', async (_event, request) => { await requireObsProAccess(); return saveRtmpStudioConfig(request); });
ipcMain.handle('churchflow:rtmp-studio-preflight', async () => {
  await requireObsProAccess();
  const config = readRtmpStudioConfig();
  if (!config) throw new Error('Save the RTMP Studio settings first.');
  return probeRtmpStudioEncoder(config.ffmpegPath, config.audioDevice);
});
ipcMain.handle('churchflow:rtmp-studio-start', startRtmpStudio);
ipcMain.handle('churchflow:rtmp-studio-stop', stopRtmpStudio);
ipcMain.handle('churchflow:rtmp-studio-status', async () => { await requireObsProAccess(); return getRtmpStudioStatus(); });

const OBS_RTMP_CONFIG_PATH = () => path.join(app.getPath('userData'), 'obs-rtmp-destination.bin');
function readObsRtmpConfig() {
  if (!fs.existsSync(OBS_RTMP_CONFIG_PATH())) return null;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.');
  let value;
  try { value = JSON.parse(safeStorage.decryptString(fs.readFileSync(OBS_RTMP_CONFIG_PATH()))); }
  catch { throw new Error('The saved RTMP destination could not be decrypted. Save it again.'); }
  const server = validateRtmpServerUrl(value?.server);
  const streamKey = String(value?.streamKey || '');
  if (!server || !streamKey || streamKey.length > 512) throw new Error('The saved RTMP destination is invalid. Save it again.');
  return { server, streamKey };
}
function saveObsRtmpConfig(request) {
  const server = validateRtmpServerUrl(request?.server);
  const streamKey = String(request?.streamKey || '').trim();
  if (!server) throw new Error('Enter a valid rtmp:// or rtmps:// destination URL.');
  if (!streamKey || streamKey.length > 512) throw new Error('Enter a valid stream key.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable; the stream key was not saved.');
  fs.writeFileSync(OBS_RTMP_CONFIG_PATH(), safeStorage.encryptString(JSON.stringify({ server, streamKey })), { mode: 0o600 });
  return { configured: true };
}
function getObsRtmpConfigSummary() {
  return { configured: Boolean(fs.existsSync(OBS_RTMP_CONFIG_PATH())) };
}
async function applyObsRtmpConfig() {
  await requireObsProAccess();
  await ensureObsConnected();
  const config = readObsRtmpConfig();
  if (!config) throw new Error('Save an RTMP destination and stream key first.');
  if (!['127.0.0.1', 'localhost'].includes(obsStatus.host)) {
    throw new Error('For stream-key protection, configure RTMP only through OBS running on this same computer (127.0.0.1 or localhost). A plain LAN WebSocket connection is not encrypted.');
  }
  await obsClient.setStreamServiceSettings(config.server, config.streamKey);
  return { configured: true, message: 'RTMP destination securely applied to the local OBS encoder.' };
}
ipcMain.handle('churchflow:obs-rtmp-config-get', async () => { await requireObsProAccess(); return getObsRtmpConfigSummary(); });
ipcMain.handle('churchflow:obs-rtmp-config-save', async (_event, request) => { await requireObsProAccess(); return saveObsRtmpConfig(request); });
ipcMain.handle('churchflow:obs-rtmp-apply', applyObsRtmpConfig);
ipcMain.handle('churchflow:obs-rtmp-start', async () => {
  await applyObsRtmpConfig();
  const result = await obsClient.startStream();
  obsStatus = { ...obsStatus, ...result };
  return { ...obsStatus };
});
ipcMain.handle('churchflow:obs-rtmp-stop', async () => {
  await requireObsProAccess(); await ensureObsConnected();
  if (!['127.0.0.1', 'localhost'].includes(obsStatus.host)) throw new Error('RTMP stream controls are restricted to OBS on this computer.');
  const result = await obsClient.stopStream();
  obsStatus = { ...obsStatus, ...result };
  return { ...obsStatus };
});
ipcMain.handle('churchflow:obs-config-get', async () => { await requireObsProAccess(); return getObsConfigSummary(); });
ipcMain.handle('churchflow:obs-config-save', async (_event, request) => { await requireObsProAccess(); return saveObsConfig(request); });
ipcMain.handle('churchflow:obs-connect', connectObs);
ipcMain.handle('churchflow:obs-disconnect', async () => {
  if (obsClient) obsClient.disconnect();
  obsClient = null; obsStatus = { ...obsStatus, connected: false, streamActive: false };
  return { ...obsStatus };
});
ipcMain.handle('churchflow:obs-status', async () => { await requireObsProAccess(); return { ...obsStatus, connected: Boolean(obsClient?.identified) }; });
ipcMain.handle('churchflow:obs-scenes', async () => {
  await requireObsProAccess(); await ensureObsConnected();
  return obsClient.getScenes();
});
ipcMain.handle('churchflow:obs-set-scene', async (_event, sceneName) => {
  await requireObsProAccess(); await ensureObsConnected();
  if (typeof sceneName !== 'string' || !sceneName.trim() || sceneName.length > 160) throw new Error('Choose a valid OBS scene.');
  const result = await obsClient.setScene(sceneName);
  return { ...result, ...obsStatus };
});
ipcMain.handle('churchflow:obs-stream-start', async () => {
  await requireObsProAccess(); await ensureObsConnected();
  const result = await obsClient.startStream();
  obsStatus = { ...obsStatus, ...result };
  return { ...obsStatus };
});
ipcMain.handle('churchflow:obs-stream-stop', async () => {
  await requireObsProAccess(); await ensureObsConnected();
  const result = await obsClient.stopStream();
  obsStatus = { ...obsStatus, ...result };
  return { ...obsStatus };
});

ipcMain.handle('churchflow:pro-feature-access', async (_event, featureKey) => checkProFeatureAccess(featureKey));
ipcMain.handle('churchflow:pro-status', async () => {
  if (!proConfigured()) return { configured: false, signedIn: false };
  const session = readProSession();
  if (!session?.access_token) return { configured: true, signedIn: false };
  try {
    const token = await getProAccessToken();
    const userResponse = await fetch(proConfig.supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
      headers: { apikey: proConfig.supabaseAnonKey, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000)
    });
    if (!userResponse.ok) { clearProSession(); return { configured: true, signedIn: false }; }
    const user = await userResponse.json();
    let entitlement = await proEntitlement();
    if (!entitlement) {
      try {
        const teamState = await proFunction('team-accounts', { action: 'list' });
        if (teamState.team?.subscriptionActive) entitlement = {
          active: true, planId: teamState.team.planId, expiresAt: teamState.team.expiresAt,
          teamId: teamState.team.id, teamName: teamState.team.name, role: teamState.team.role
        };
      } catch { /* no team membership; personal licence remains authoritative */ }
    }
    let deviceActive = false;
    let validated = null;
    if (entitlement) {
      try { validated = await proFunction('validate-device', { deviceId: getProDeviceId() }); deviceActive = validated.active === true; }
      catch { deviceActive = false; }
    }
    return { configured: true, signedIn: true, email: user.email || session.user?.email || '',
      entitlement: entitlement ? { ...entitlement, ...(validated?.teamId ? { teamId: validated.teamId } : {}) } : null,
      deviceActive, hasProAccess: entitlement?.active === true && deviceActive === true, deviceId: getProDeviceId() };
  } catch (error) {
    return { configured: true, signedIn: true, email: session.user?.email || '', entitlement: null, deviceActive: false, hasProAccess: false, message: error.message };
  }
});
ipcMain.handle('churchflow:pro-sign-in', async (_event, credentials) => {
  if (!proConfigured()) throw new Error('ChurchFlow Pro account service is not configured yet.');
  const email = String(credentials?.email || '').trim().slice(0, 254);
  const password = String(credentials?.password || '');
  if (!email || !password || password.length > 256) throw new Error('Enter your email address and password.');
  const session = await proAuthRequest('/auth/v1/token?grant_type=password', { email, password });
  if (!session.access_token || !session.refresh_token) throw new Error('Sign-in succeeded but no session was returned. Check whether your email needs verification.');
  writeProSession({ ...session, expires_at: Date.now() + Number(session.expires_in || 3600) * 1000 });
  return { signedIn: true, email: session.user?.email || email };
});
ipcMain.handle('churchflow:pro-sign-out', async () => { clearProSession(); return { signedOut: true }; });
ipcMain.handle('churchflow:pro-activate-device', async () => {
  const result = await proFunction('activate-device', { deviceId: getProDeviceId(), deviceName: os.hostname() || 'ChurchFlow computer' });
  return { ...result, message: 'This computer is activated for ChurchFlow Pro.' };
});
ipcMain.handle('churchflow:pro-validate-device', async () => proFunction('validate-device', { deviceId: getProDeviceId() }));
ipcMain.handle('churchflow:presence-heartbeat', async (_event, state) => {
  const activityState = ['in-use', 'idle', 'offline'].includes(String(state)) ? String(state) : 'idle';
  return proFunction('account-presence', { action: 'heartbeat', clientId: getProDeviceId(), clientType: 'desktop', state: activityState });
});

ipcMain.handle('churchflow:restore-defaults', async () => {
  if (factoryResetInProgress) return { accepted: true, alreadyRunning: true };
  if (!app.isPackaged && process.env.CHURCHFLOW_ALLOW_FACTORY_RESET !== '1') {
    throw new Error('Factory reset is available in the installed ChurchFlow application.');
  }
  factoryResetInProgress = true;
  try {
    const userDataPath = app.getPath('userData');
    const cachePath = app.getPath('cache');
    const sessionDataPath = app.getPath('sessionData');
    const executable = app.getPath('exe');
    const launchArgs = process.argv.slice(1).filter((argument) => !String(argument).startsWith('churchflow://auth'));
    const workingDirectory = process.cwd();
    const helperSource = [
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "const { spawn } = require('node:child_process');",
      "const config = JSON.parse(process.argv[1]);",
      "const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      "async function waitForParentExit() { for (let attempt = 0; attempt < 120; attempt += 1) { try { process.kill(config.parentPid, 0); } catch (error) { if (error && error.code === 'ESRCH') return; } await sleep(250); } throw new Error('ChurchFlow did not exit; local reset cleanup was stopped safely.'); }",
      "function removeDirectory(target, protectedPath) { const resolved = path.resolve(target); const root = path.parse(resolved).root; const protectedResolved = path.resolve(protectedPath); if (!resolved || resolved === root || resolved === protectedResolved || protectedResolved.startsWith(resolved + path.sep) || resolved.startsWith(protectedResolved + path.sep) || path.basename(resolved).toLowerCase() === 'windows') throw new Error('Refusing to remove an unsafe or overlapping application data path.'); fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 }); }",
      "(async () => { await waitForParentExit(); const userData = path.resolve(config.userDataPath); if (userData === path.parse(userData).root || userData === path.resolve(require('node:os').homedir())) throw new Error('Refusing to clear an unsafe user-data path.'); fs.rmSync(userData, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 }); fs.mkdirSync(userData, { recursive: true }); for (const target of [config.cachePath, config.sessionDataPath]) { if (!target) continue; const resolved = path.resolve(target); if (resolved === userData || resolved.startsWith(userData + path.sep)) continue; removeDirectory(resolved, userData); } const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; const child = spawn(config.executable, config.launchArgs, { cwd: config.workingDirectory, detached: true, stdio: 'ignore', windowsHide: true, shell: false, env }); child.once('error', (error) => { try { fs.appendFileSync(path.join(userData, 'factory-reset-restart-error.log'), String(error && error.stack || error)); } catch {} process.exitCode = 1; }); child.unref(); })().catch((error) => { try { fs.mkdirSync(config.userDataPath, { recursive: true }); fs.appendFileSync(path.join(config.userDataPath, 'factory-reset-error.log'), String(error && error.stack || error)); } catch {} const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; try { const child = spawn(config.executable, config.launchArgs, { cwd: config.workingDirectory, detached: true, stdio: 'ignore', windowsHide: true, shell: false, env }); child.unref(); } catch {} process.exitCode = 1; });",
    ].join('\n');
    await Promise.allSettled([
      session.defaultSession.clearStorageData(),
      session.defaultSession.clearCache(),
      session.defaultSession.clearAuthCache()
    ]);
    const currentProSession = readProSession();
    if (currentProSession?.access_token && fs.existsSync(PRO_DEVICE_PATH())) {
      await Promise.race([
        proFunction('deactivate-device', { deviceId: getProDeviceId() }).catch((error) => console.warn('Pro device deactivation could not be confirmed during factory reset:', error.message)),
        new Promise((resolve) => setTimeout(resolve, 2500))
      ]);
    }
    await Promise.race([stopCloudRemoteHost().catch((error) => console.warn('Cloud controller unregister failed during factory reset:', error.message)), new Promise((resolve) => setTimeout(resolve, 2500))]);
    clearProSession();
    stopControllerServer();
    if (obsClient) { try { obsClient.disconnect(); } catch { /* reset continues */ } obsClient = null; }
    if (rtmpStudioProcess) { try { rtmpStudioProcess.kill(); } catch { /* process may already be stopped */ } rtmpStudioProcess = null; }
    if (cloudRemoteTimer) clearInterval(cloudRemoteTimer);
    if (ndiTimer) clearInterval(ndiTimer);
    if (ndiNative) { try { ndiNative.close(); } catch { /* reset continues */ } ndiNative = null; }
    await managedAiRuntime.stopManagedRuntime();
    const resetConfig = { parentPid: process.pid, userDataPath, cachePath, sessionDataPath, executable, launchArgs, workingDirectory };
    const helper = spawn(process.execPath, ['-e', helperSource, JSON.stringify(resetConfig)], { detached: true, stdio: 'ignore', windowsHide: true, shell: false, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    await new Promise((resolve, reject) => { helper.once('spawn', resolve); helper.once('error', reject); });
    helper.unref();
    quitting = true;
    setTimeout(() => app.quit(), 250);
    return { accepted: true };
  } catch (error) {
    factoryResetInProgress = false;
    throw new Error('ChurchFlow could not safely prepare the factory reset. No application data was intentionally removed. ' + error.message);
  }
});
ipcMain.handle('churchflow:app-version', () => app.getVersion());
ipcMain.handle('churchflow:app-edition', () => require('./package.json').churchflowEdition === 'pro' ? 'pro' : 'standard');
ipcMain.handle('churchflow:update-state', () => updateState);
function isProDesktopEdition() {
  return require('./package.json').churchflowEdition === 'pro';
}
function compareVersions(left, right) {
  const parse = (value) => String(value || '').split('.').map((part) => Number(part));
  const a = parse(left), b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}
async function requestProUpdateManifest() {
  const deviceId = getProDeviceId();
  const device = await proFunction('validate-device', { deviceId });
  if (device.active !== true) throw new Error(device.error || 'Sign in and activate this computer for ChurchFlow Pro before checking Pro updates.');
  const manifest = await proFunction('request-download', { deviceId }, 30000);
  const match = /^ChurchFlow-Pro-Setup-(0\.9\.\d+)-x64\.exe$/.exec(String(manifest.fileName || ''));
  if (!match || !Array.isArray(manifest.parts) || !manifest.parts.length || manifest.parts.length > 16 ||
      !Number.isSafeInteger(manifest.totalBytes) || manifest.totalBytes <= 0 || manifest.totalBytes > 536870912) {
    throw new Error('The Pro update service returned an invalid installer manifest.');
  }
  const expectedOrigin = new URL(proConfig.supabaseUrl).origin;
  const total = manifest.parts.reduce((sum, part) => {
    if (!part || typeof part.url !== 'string' || !/^[a-f0-9]{64}$/.test(String(part.sha256 || '')) ||
        !Number.isSafeInteger(part.size) || part.size <= 0 || part.size > 33554432) {
      throw new Error('The Pro update service returned invalid installer part metadata.');
    }
    const partUrl = new URL(part.url);
    if (partUrl.protocol !== 'https:' || partUrl.origin !== expectedOrigin ||
        !partUrl.pathname.startsWith('/storage/v1/object/sign/pro-downloads/')) {
      throw new Error('The Pro update service returned an untrusted download location.');
    }
    return sum + part.size;
  }, 0);
  if (total !== manifest.totalBytes) throw new Error('The Pro update manifest size does not match its parts.');
  return { version: match[1], ...manifest };
}
async function checkForProUpdates() {
  if (process.platform !== 'win32') throw new Error('Pro automatic updates are currently supported on Windows.');
  const manifest = await requestProUpdateManifest();
  proUpdateManifest = manifest;
  if (compareVersions(manifest.version, app.getVersion()) <= 0) {
    proUpdateManifest = null;
    proUpdateInstallerPath = null;
    publishUpdateState('current', { version: app.getVersion(), message: 'ChurchFlow Pro is up to date.' });
  } else {
    proUpdateInstallerPath = null;
    publishUpdateState('available', {
      version: manifest.version,
      portable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
      message: process.env.PORTABLE_EXECUTABLE_FILE
        ? 'A new Pro portable build is available. Open your account downloads to install it.'
        : 'A protected ChurchFlow Pro update is available.'
    });
  }
  return updateState;
}
function checkForProUpdatesWithLock() {
  if (proUpdateCheckPromise) return proUpdateCheckPromise;
  proUpdateCheckPromise = checkForProUpdates().finally(() => { proUpdateCheckPromise = null; });
  return proUpdateCheckPromise;
}
async function fetchProUpdatePart(part, index) {
  let lastError;
  const attempts = 4;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      // Use Electron's Chromium network stack first so Windows proxy, TLS and
      // system certificate settings are honoured. Fall back to Node fetch in
      // fetchLyricsResponse, which also retries transient socket failures.
      // Supabase signed storage URLs can redirect to their object host; follow
      // that redirect and rely on the manifest SHA-256 to authenticate bytes.
      const response = await fetchLyricsResponse(part.url, {
        timeoutMs: 120000,
        headers: { Accept: 'application/octet-stream' },
        redirect: 'follow'
      });
      if (!response.ok) {
        const statusError = new Error('HTTP ' + response.status);
        statusError.code = 'HTTP_' + response.status;
        throw statusError;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== part.size || crypto.createHash('sha256').update(bytes).digest('hex') !== part.sha256) {
        throw new Error('The downloaded data did not match its signed size and SHA-256 checksum.');
      }
      return bytes;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  const detail = String(lastError?.message || lastError || 'Unknown network error').slice(0, 320);
  const code = lastError?.code || lastError?.cause?.code;
  throw new Error('ChurchFlow could not retrieve update file part ' + (index + 1) + ' after ' + attempts + ' attempts' +
    (code ? ' (' + code + ')' : '') + '. ' + detail +
    ' Check that your network, firewall or antivirus allows ChurchFlow to connect to its secure update server. Your installed version has not been changed.');
}
async function downloadProUpdate(manifest = proUpdateManifest) {
  if (process.platform !== 'win32') throw new Error('Pro automatic updates are currently supported on Windows.');
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    throw new Error('The portable Pro edition cannot update itself while running. Download the latest Pro portable build from your ChurchFlow account page.');
  }
  if (!manifest || updateState.status !== 'available' || manifest.version !== updateState.version) {
    throw new Error('ChurchFlow could not confirm an available Pro update. Check for updates again.');
  }
  const updatesDirectory = path.join(app.getPath('userData'), 'updates');
  await fsp.mkdir(updatesDirectory, { recursive: true });
  const directory = await fsp.mkdtemp(path.join(updatesDirectory, 'churchflow-pro-update-'));
  const target = path.join(directory, manifest.fileName);
  let transferred = 0;
  publishUpdateState('downloading', { version: manifest.version, percent: 0, transferred: 0, total: manifest.totalBytes });
  try {
    for (let index = 0; index < manifest.parts.length; index += 1) {
      const part = manifest.parts[index];
      const bytes = await fetchProUpdatePart(part, index);
      await fsp.appendFile(target, bytes, { flag: index === 0 ? 'w' : 'a' });
      transferred += bytes.length;
      publishUpdateState('downloading', {
        version: manifest.version,
        percent: Math.min(99, Math.floor((transferred / manifest.totalBytes) * 100)),
        transferred,
        total: manifest.totalBytes
      });
    }
    const stat = await fsp.stat(target);
    if (stat.size !== manifest.totalBytes) throw new Error('The downloaded Pro installer has an unexpected size.');
    proUpdateInstallerPath = target;
    publishUpdateState('downloaded', { version: manifest.version, percent: 100, transferred, total: manifest.totalBytes });
    return updateState;
  } catch (error) {
    await fsp.rm(directory, { recursive: true, force: true }).catch(() => {});
    proUpdateInstallerPath = null;
    publishUpdateState('download-error', { version: manifest.version, message: error.message });
    throw error;
  }
}
ipcMain.handle('churchflow:check-for-updates', async () => {
  if (!app.isPackaged) return { status: 'development', message: 'Updates are checked in the installed application.' };
  try {
    if (isProDesktopEdition()) return await checkForProUpdatesWithLock();
    await checkForUpdatesWithRetry();
    return updateState;
  } catch (error) { publishUpdateState('error', { message: error.message }); return updateState; }
});
ipcMain.handle('churchflow:download-update', async () => {
  if (!app.isPackaged) throw new Error('Install ChurchFlow to download updates.');
  if (updateDownloadPromise) return updateDownloadPromise;
  if (isProDesktopEdition()) {
    // The renderer can request a download after a stale or missed status event.
    // Refresh the authenticated manifest here instead of failing on stale UI state.
    await checkForProUpdatesWithLock();
    if (updateState.status !== 'available') {
      throw new Error(updateState.message || 'No Pro update is currently available.');
    }
    if (process.env.PORTABLE_EXECUTABLE_FILE) {
      await shell.openExternal('https://fmddars.github.io/CHURCHFLOW/account/');
      return updateState;
    }
    updateDownloadPromise = downloadProUpdate(proUpdateManifest).finally(() => { updateDownloadPromise = null; });
    return updateDownloadPromise;
  }
  const targetVersion = updateState.version;
  if (!targetVersion) throw new Error('Check for updates before downloading.');
  updateDownloadPromise = runDownloadWithRetry({
    downloadUpdate: (cancellationToken) => autoUpdater.downloadUpdate(cancellationToken),
    CancellationToken,
    targetVersion,
    publishState: publishUpdateState,
    onAttemptStart: () => {
      updateDownloadPercent = 0;
      updateDownloadTransferred = 0;
      updateDownloadTotal = 0;
      updateLastProgressAt = Date.now();
    },
    getLastProgressAt: () => updateLastProgressAt,
    now: Date.now,
    stallTimeoutMs: 45000,
    watchdogIntervalMs: 5000
  }).then(() => updateState).finally(() => { updateDownloadPromise = null; });
  return updateDownloadPromise;
});
ipcMain.handle('churchflow:install-update', async () => {
  if (updateState.status !== 'downloaded') throw new Error('The update has not finished downloading.');
  if (isProDesktopEdition()) {
    if (proUpdateInstallPromise) return proUpdateInstallPromise;
    if (!proUpdateInstallerPath || !fs.existsSync(proUpdateInstallerPath)) {
      throw new Error('The verified Pro installer is no longer available. Download the update again.');
    }
    const installer = proUpdateInstallerPath;
    proUpdateInstallPromise = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (error) {
          proUpdateInstallerPath = null;
          publishUpdateState('install-error', {
            message: 'Windows could not start the verified ChurchFlow Pro installer. The current installation was left unchanged. ' + error.message
          });
          reject(error);
          return;
        }
        publishUpdateState('installing', {
          version: updateState.version,
          message: 'ChurchFlow Pro is installing the verified update and will restart automatically.'
        });
        setTimeout(() => app.quit(), 800);
        resolve(true);
      };
      try {
        // Pro is packaged as a per-machine NSIS installer. Launching that
        // installer directly from a non-elevated app produces EACCES on Windows.
        // electron-updater solves this with its packaged elevate.exe helper;
        // use the same supported elevation path for the protected Pro installer.
        // The helper invokes the installer silently and preserves the normal
        // in-place NSIS update/relaunch contract (no first-install wizard).
        const elevationHelper = path.join(process.resourcesPath, 'elevate.exe');
        if (!fs.existsSync(elevationHelper)) {
          throw new Error('The Windows update elevation helper is missing from this ChurchFlow build. The update was not started; please retry after updating ChurchFlow.');
        }
        const child = spawn(elevationHelper, [installer, '--updated', '/S', '--force-run'], {
          cwd: path.dirname(installer),
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
          shell: false
        });
        child.once('error', (error) => {
          finish(new Error('Windows could not start the silent ChurchFlow Pro update. The current installation was left unchanged. ' + error.message));
        });
        child.once('spawn', () => {
          child.unref();
          publishUpdateState('installing', {
            version: updateState.version,
            message: 'ChurchFlow Pro is installing the verified update and will restart automatically.'
          });
          finish();
        });
      } catch (error) {
        finish(new Error('Windows could not start the silent ChurchFlow Pro update. The current installation was left unchanged. ' + error.message));
      }
    }).finally(() => { proUpdateInstallPromise = null; });
    return proUpdateInstallPromise;
  }
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
});
ipcMain.handle('churchflow:diagnostics', async () => {
  const pdfjsAvailable = (() => { try { require.resolve('pdfjs-dist/build/pdf.mjs'); return true; } catch { return false; } })();
  const libreOfficeExplicit = process.platform === 'win32'
    ? [
        path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe')
      ].some((candidate) => fs.existsSync(candidate))
    : ['/usr/bin/soffice', '/usr/local/bin/soffice'].some((candidate) => fs.existsSync(candidate));
  const libreOfficeOnPath = libreOfficeExplicit || await commandExists(process.platform === 'win32' ? 'where.exe' : 'which', ['soffice']);
  const addonPath = path.join(app.isPackaged ? process.resourcesPath : __dirname, ...(app.isPackaged ? ['app.asar.unpacked'] : []), 'native', 'ndi', 'build', 'Release', 'churchflow_ndi.node');
  const ndiModuleAvailable = Boolean(loadNdiAddon());
  const ndiRuntimeDllFound = await hasNdiRuntime();
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron || 'unknown',
    nodeVersion: process.versions.node || 'unknown',
    platform: process.platform,
    architecture: process.arch,
    packaged: app.isPackaged,
    pdfjsAvailable,
    powerpointExecutableFound: Boolean(findPowerPointExecutable()),
    libreOfficeAvailable: Boolean(libreOfficeOnPath),
    ndiModuleFileFound: fs.existsSync(addonPath),
    ndiModuleLoads: ndiModuleAvailable,
    ndiRuntimeDllFound,
    openWindows: BrowserWindow.getAllWindows().length
  };
});
ipcMain.handle('churchflow:search-gospel-hymns', async (_event, query) => {
  const q = String(query || '').trim();
  if (q.length < 2) throw new Error('Enter at least two characters to search.');
  if (q.length > 100) throw new Error('Search text is too long.');
  const payload = await fetchJson(`${GOSPEL_HYMNS_API}/search/${encodeURIComponent(q)}`);
  if (payload?.success !== true || !Array.isArray(payload.data)) throw new Error('The hymn service returned an unexpected response.');
  return payload.data.slice(0, 40).map((item) => ({
    number: String(item.number || ''), id: String(item.number || ''), title: String(item.title || item.titleWithHymnNumber || 'Untitled hymn'),
    category: String(item.category || 'Hymn'), source: 'Gospel Hymns & Songs', provider: 'gospel-hymns',
    sourceUrl: `${GOSPEL_HYMNS_API}/hymn/${encodeURIComponent(String(item.number || ''))}`
  }));
});
ipcMain.handle('churchflow:get-gospel-hymn', async (_event, hymnNumber) => {
  const number = String(hymnNumber || '').trim();
  if (!/^\d{1,4}$/.test(number)) throw new Error('Invalid hymn number.');
  const payload = await fetchJson(`${GOSPEL_HYMNS_API}/hymn/${number}`);
  if (payload?.success !== true || !payload.data) throw new Error('This hymn could not be loaded from the online catalogue.');
  const hymn = payload.data;
  const parts = Array.isArray(hymn.verses) ? hymn.verses.map((v) => String(v || '').trim()).filter(Boolean) : [];
  let body = parts.join('\n---\n');
  if (hymn.chorus && typeof hymn.chorus === 'string') body += `${body ? '\n---\n' : ''}CHORUS\n${hymn.chorus.trim()}`;
  return { id: number, number, title: String(hymn.title || hymn.titleWithHymnNumber || `Hymn ${number}`), category: String(hymn.category || 'Hymn'), body, source: 'Gospel Hymns & Songs', provider: 'gospel-hymns', sourceUrl: `${GOSPEL_HYMNS_API}/hymn/${number}` };
});

ipcMain.handle('churchflow:search-seraphmedia-hymns', async (_event, query) => {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 100) throw new Error('Enter between 2 and 100 characters to search.');
  const url = new URL('https://www.seraphmedia.com.ng/api/v1/search');
  url.search = new URLSearchParams({ q }).toString();
  const response = await fetchLyricsResponse(url.toString(), {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 18000
  });
  if (response.status === 429) throw new Error('Seraphmedia is receiving too many requests. Please wait and try again.');
  if (!response.ok) throw new Error(`Seraphmedia returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (!Array.isArray(payload?.hymns)) throw new Error('Seraphmedia returned an unexpected hymn search response.');
  return payload.hymns.slice(0, 30).map((hymn) => {
    const lang = String(hymn.lang || '').toLowerCase();
    const number = String(hymn.number || '');
    if (!['english', 'yoruba'].includes(lang) || !/^\\d{1,5}$/.test(number)) return null;
    return {
      id: `${lang}:${number}`, number, language: lang,
      title: String(hymn.title || `Hymn ${number}`), artist: lang === 'yoruba' ? 'Yoruba C&S Hymnary' : 'English C&S Hymnary',
      snippet: String(hymn.snippet || ''), source: 'Seraphmedia', provider: 'seraphmedia',
      sourceUrl: typeof hymn.url === 'string' && hymn.url.startsWith('https://www.seraphmedia.com.ng/') ? hymn.url : `https://www.seraphmedia.com.ng/hymns/${lang}/${number}`
    };
  }).filter(Boolean);
});
ipcMain.handle('churchflow:get-seraphmedia-hymn', async (_event, language, hymnNumber) => {
  const lang = String(language || '').toLowerCase();
  const number = String(hymnNumber || '').trim();
  if (!['english', 'yoruba'].includes(lang) || !/^\\d{1,5}$/.test(number)) throw new Error('Invalid Seraphmedia hymn reference.');
  const response = await fetchLyricsResponse(`https://www.seraphmedia.com.ng/api/v1/hymns/${lang}/${number}`, {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 18000
  });
  if (response.status === 404) throw new Error('Seraphmedia does not have this hymn record.');
  if (response.status === 429) throw new Error('Seraphmedia is receiving too many requests. Please wait and try again.');
  if (!response.ok) throw new Error(`Seraphmedia returned HTTP ${response.status}.`);
  const payload = await response.json();
  const hymn = payload?.data;
  if (!hymn || !Array.isArray(hymn.verses)) throw new Error('Seraphmedia returned an unexpected hymn record.');
  const body = hymn.verses.map((verse) => String(verse || '').trim()).filter(Boolean).join('\\n---\\n');
  if (!body) throw new Error('Seraphmedia returned an empty hymn.');
  return {
    id: number, number, language: lang, title: String(hymn.title || `Hymn ${number}`),
    body, source: 'Seraphmedia', provider: 'seraphmedia',
    sourceUrl: typeof hymn.url === 'string' && hymn.url.startsWith('https://www.seraphmedia.com.ng/') ? hymn.url : `https://www.seraphmedia.com.ng/hymns/${lang}/${number}`
  };
});

ipcMain.handle('churchflow:search-lrclib', async (_event, query) => {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 100) throw new Error('Enter between 2 and 100 characters to search.');
  const url = new URL('https://lrclib.net/api/search');
  url.search = new URLSearchParams({ q }).toString();
  const response = await fetchLyricsResponse(url.toString(), {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 18000
  });
  if (response.status === 429) throw new Error('LRCLIB is receiving too many requests. Please wait a moment and try again.');
  if (!response.ok) throw new Error(`LRCLIB returned HTTP ${response.status}.`);
  const records = await response.json();
  if (!Array.isArray(records)) throw new Error('LRCLIB returned an unexpected response.');
  return records.slice(0, 20).map((track) => ({
    id: String(track.id), number: '', title: String(track.trackName || track.name || 'Untitled track'),
    artist: String(track.artistName || 'Unknown artist'), album: String(track.albumName || ''), duration: Number(track.duration || 0), category: 'Community lyrics catalogue',
    source: 'LRCLIB', provider: 'lrclib', sourceUrl: 'https://lrclib.net'
  }));
});
ipcMain.handle('churchflow:get-lrclib-lyrics', async (_event, trackId) => {
  const id = String(trackId || '').trim();
  if (!/^\d{1,12}$/.test(id)) throw new Error('Invalid LRCLIB track reference.');
  const response = await fetchLyricsResponse(`https://lrclib.net/api/get/${id}`, {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 18000
  });
  if (response.status === 404) throw new Error('LRCLIB no longer has this lyrics record.');
  if (response.status === 429) throw new Error('LRCLIB is receiving too many requests. Please wait a moment and try again.');
  if (!response.ok) throw new Error(`LRCLIB returned HTTP ${response.status}.`);
  const track = await response.json();
  const synced = String(track.syncedLyrics || '');
  const plain = String(track.plainLyrics || '');
  const body = plain.trim() || synced.split('\n').map((line) => line.replace(/^\s*\[[0-9:.]+\]\s*/, '')).filter(Boolean).join('\n').trim();
  if (!body) throw new Error('No plain or synced lyrics are available for this track.');
  return {
    id, title: String(track.trackName || track.name || 'Untitled track'),
    body, source: 'LRCLIB', provider: 'lrclib', sourceUrl: 'https://lrclib.net'
  };
});


ipcMain.handle('churchflow:search-lrc-red', async (_event, query) => {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 100) throw new Error('Enter between 2 and 100 characters to search.');
  const url = new URL('https://lrc.red/search.json');
  url.search = new URLSearchParams({ q }).toString();
  const response = await fetchLyricsResponse(url.toString(), {
    headers: {
      'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)`,
      'X-Client-ID': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW/issues)`
    },
    timeoutMs: 18000
  });
  if (response.status === 429) throw new Error('lrc.red is receiving too many requests. Please wait a moment and try again.');
  if (!response.ok) throw new Error(`lrc.red returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (!Array.isArray(payload?.hits)) throw new Error('lrc.red returned an unexpected response.');
  return payload.hits.slice(0, 30).filter((track) => /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/i.test(String(track.isrc || ''))).map((track) => {
    const isrc = String(track.isrc).toUpperCase();
    return {
      id: isrc, isrc, number: '', title: String(track.title || 'Untitled track'),
      artist: String(track.artist || 'Unknown artist'), album: String(track.album || ''), duration: Number(track.duration || 0), category: String(track.album || 'Track'),
      source: 'lrc.red', provider: 'lrc-red', sourceUrl: `https://lrc.red/s/${isrc}`
    };
  });
});

ipcMain.handle('churchflow:get-lrc-red-lyrics', async (_event, trackIsrc) => {
  const isrc = String(trackIsrc || '').trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(isrc)) throw new Error('Invalid lrc.red track reference.');
  const headers = {
    'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)`,
    'X-Client-ID': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW/issues)`
  };
  const metadataResponse = await fetchLyricsResponse(`https://lrc.red/s/${isrc}.json`, { headers, timeoutMs: 18000 });
  if (metadataResponse.status === 404) throw new Error('lrc.red does not have a lyrics record for this track.');
  if (metadataResponse.status === 429) throw new Error('lrc.red is receiving too many requests. Please wait a moment and try again.');
  if (!metadataResponse.ok) throw new Error(`lrc.red returned HTTP ${metadataResponse.status}.`);
  const track = await metadataResponse.json();
  const files = track?.files || {};
  let body = '';

  if (typeof files.lrc === 'string') {
    try {
      const url = new URL(files.lrc);
      if (url.origin === 'https://lrc.red') {
        const response = await fetchLyricsResponse(url, { headers, timeoutMs: 18000 });
        if (response.ok) {
          const lrc = await response.text();
          body = lrc.split(/\r?\n/).map((line) =>
            line.replace(/^(?:\s*\[[0-9:.]+\])+\s*/, '').trim()
          ).filter((line) => line && !/^\[[a-z]{2,}:/i.test(line)).join('\n').trim();
        }
      }
    } catch (error) {
      console.warn('Could not read lrc.red LRC file; trying TTML:', error.message);
    }
  }

  if (!body && typeof files.ttml === 'string') {
    const url = new URL(files.ttml);
    if (url.origin !== 'https://lrc.red') throw new Error('lrc.red returned an unsupported lyrics URL.');
    const response = await fetchLyricsResponse(url, { headers, timeoutMs: 18000 });
    if (response.status === 429) throw new Error('lrc.red is receiving too many requests. Please wait a moment and try again.');
    if (response.ok) {
      const xml = await response.text();
      const decode = (value) => value
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
      const paragraphs = [...xml.matchAll(/<p\b[^>]*>([\s\S]*?)<[/]p>/gi)].map((match) =>
        decode(match[1].replace(/<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).trim()
      ).filter(Boolean);
      body = paragraphs.join('\n');
      if (!body) body = decode(xml.replace(/<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).trim();
    }
  }

  if (!body) throw new Error('No readable lyrics file is available for this lrc.red track.');
  return {
    id: isrc, isrc, title: String(track.title || 'Untitled track'),
    artist: String(track.artist || 'Unknown artist'), body,
    source: 'lrc.red', provider: 'lrc-red', sourceUrl: `https://lrc.red/s/${isrc}`
  };
});


function cleanLyricsXml(value) {
  return String(value || '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:lines|verse|p)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parseOpenLyricsXml(xml, originalName) {
  const source = String(xml || '');
  if (!/<song(?:\s|>)/i.test(source) || !/<lyrics(?:\s|>)/i.test(source)) return null;
  const titlesBlock = source.match(/<titles?\b[^>]*>([\s\S]*?)<\/titles?>/i);
  const titleMatch = titlesBlock?.[1]?.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanLyricsXml(titleMatch?.[1]) || path.basename(originalName, path.extname(originalName));
  const verses = [];
  for (const match of source.matchAll(/<verse\b[^>]*>([\s\S]*?)<\/verse>/gi)) {
    const verseSource = match[1];
    const lineBlocks = [...verseSource.matchAll(/<lines\b[^>]*>([\s\S]*?)<\/lines>/gi)].map((line) => cleanLyricsXml(line[1]));
    const text = (lineBlocks.length ? lineBlocks : [cleanLyricsXml(verseSource)]).filter(Boolean).join('\n');
    if (text) verses.push(text);
  }
  const body = verses.join('\n---\n').trim();
  if (!body) return null;
  const authorsBlock = source.match(/<authors?\b[^>]*>([\s\S]*?)<\/authors?>/i);
  const author = authorsBlock ? cleanLyricsXml(authorsBlock[1].replace(/<\/?author[^>]*>/gi, '')) : '';
  return { title, body, author, originalName };
}

ipcMain.handle('churchflow:import-openlyrics', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import OpenLyrics songs',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'OpenLyrics XML or ZIP collection', extensions: ['xml', 'zip'] }, { name: 'OpenLyrics XML', extensions: ['xml'] }, { name: 'ZIP collections', extensions: ['zip'] }]
  });
  if (result.canceled || !result.filePaths.length) return null;
  const AdmZip = require('adm-zip');
  const songs = [];
  let skipped = 0;
  const maxFiles = 500;
  const maxBytes = 3 * 1024 * 1024;
  const processXml = (buffer, name) => {
    if (buffer.length > maxBytes) { skipped += 1; return; }
    const song = parseOpenLyricsXml(buffer.toString('utf8'), name);
    if (song) songs.push(song); else skipped += 1;
  };
  for (const filePath of result.filePaths) {
    const extension = path.extname(filePath).toLowerCase();
    if (extension === '.xml') {
      processXml(await fsp.readFile(filePath), path.basename(filePath));
    } else if (extension === '.zip') {
      const zip = new AdmZip(filePath);
      for (const entry of zip.getEntries()) {
        if (songs.length + skipped >= maxFiles) break;
        if (entry.isDirectory || !/\\.xml$/i.test(entry.entryName) || entry.header.size > maxBytes) { if (!entry.isDirectory && /\\.xml$/i.test(entry.entryName)) skipped += 1; continue; }
        processXml(entry.getData(), path.basename(entry.entryName));
      }
    }
    if (songs.length + skipped >= maxFiles) break;
  }
  return { songs, skipped };
});

ipcMain.handle('churchflow:search-lyrics-ovh', async (_event, query) => {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 100) throw new Error('Enter between 2 and 100 characters to search.');
  const response = await fetchLyricsResponse(`https://api.lyrics.ovh/suggest/${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 16000
  });
  if (!response.ok) throw new Error(`Lyrics.ovh returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (!Array.isArray(payload?.data)) throw new Error('Lyrics.ovh returned an unexpected search response.');
  return payload.data.slice(0, 20).map((track) => ({
    id: String(track.id || ''), title: String(track.title || 'Untitled track'),
    artist: String(track.artist?.name || 'Unknown artist'), album: String(track.album?.title || ''),
    duration: Number(track.duration || 0), source: 'Lyrics.ovh', provider: 'lyrics-ovh',
    sourceUrl: 'https://lyrics.ovh/'
  }));
});

ipcMain.handle('churchflow:get-lyrics-ovh', async (_event, artist, title) => {
  const safeArtist = String(artist || '').trim().slice(0, 160);
  const safeTitle = String(title || '').trim().slice(0, 160);
  if (!safeArtist || !safeTitle) throw new Error('The song title or artist is missing.');
  const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(safeArtist)}/${encodeURIComponent(safeTitle)}`;
  const response = await fetchLyricsResponse(url, { timeoutMs: 18000 });
  if (response.status === 404) throw new Error('Lyrics.ovh has no lyrics for this track.');
  if (!response.ok) throw new Error(`Lyrics.ovh returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (typeof payload?.lyrics !== 'string' || !payload.lyrics.trim()) throw new Error('Lyrics.ovh returned no lyric text.');
  return { title: safeTitle, artist: safeArtist, body: payload.lyrics.trim(), source: 'Lyrics.ovh', provider: 'lyrics-ovh', sourceUrl: 'https://lyrics.ovh/' };
});

ipcMain.handle('churchflow:search-music-utils-lyrics', async (_event, query) => {
  const q = String(query || '').trim().slice(0, 100);
  if (q.length < 2) throw new Error('Enter at least two characters to search.');
  const headers = { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` };
  const searchUrl = new URL('https://music.gru0.dev/api/lyrics/search');
  searchUrl.search = new URLSearchParams({ track_name: q, limit: '20' }).toString();
  const lineUrl = new URL('https://music.gru0.dev/api/lyrics/find');
  lineUrl.search = new URLSearchParams({ q, limit: '20' }).toString();
  const settled = await Promise.allSettled([
    fetchLyricsResponse(searchUrl.toString(), { headers, timeoutMs: 22000 }).then(async (response) => {
      if (response.status === 429 || response.status === 503) throw new Error(`Music Utils is busy (HTTP ${response.status}).`);
      if (!response.ok) throw new Error(`Music Utils returned HTTP ${response.status}.`);
      const payload = await response.json();
      if (!Array.isArray(payload)) throw new Error('Music Utils returned an unexpected lyrics search response.');
      return payload;
    }),
    fetchLyricsResponse(lineUrl.toString(), { headers, timeoutMs: 18000 }).then(async (response) => {
      if (response.status === 429 || response.status === 503) throw new Error(`Music Utils is busy (HTTP ${response.status}).`);
      if (!response.ok) throw new Error(`Music Utils returned HTTP ${response.status}.`);
      const payload = await response.json();
      if (!Array.isArray(payload)) throw new Error('Music Utils returned an unexpected lyric-line search response.');
      return payload;
    })
  ]);
  const records = [];
  for (const entry of settled) if (entry.status === 'fulfilled') records.push(...entry.value);
  const unique = new Map();
  for (const track of records) {
    const title = String(track.trackName || track.name || '').trim();
    const artist = String(track.artistName || '').trim();
    if (!title) continue;
    const plain = String(track.plainLyrics || '').trim();
    const synced = String(track.syncedLyrics || '').trim();
    const body = plain || synced.split('\\n').map((line) => line.replace(/^\\s*\\[[0-9:.]+\\]\\s*/, '')).filter(Boolean).join('\\n').trim();
    const matchedLyrics = String(track.matchedLyrics || '').trim();
    if (!body && !matchedLyrics) continue;
    const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    const existing = unique.get(key);
    if (existing) {
      if (!existing.body && body) existing.body = body;
      if (!existing.matchedLyrics && matchedLyrics) existing.matchedLyrics = matchedLyrics;
      continue;
    }
    unique.set(key, {
      id: String(track.id || key), title, artist: artist || 'Unknown artist',
      album: String(track.albumName || ''), duration: Number(track.duration || 0),
      body, matchedLyrics, syncedLyrics: synced, source: 'Music Utils multi-source lyrics', provider: 'music-utils',
      sourceUrl: 'https://github.com/sillygru/music-utils/blob/main/API.md'
    });
  }
  return [...unique.values()].slice(0, 30);
});
ipcMain.handle('churchflow:get-music-utils-lyrics', async (_event, track) => {
  const title = String(track?.title || '').trim().slice(0, 160);
  const artist = String(track?.artist || '').trim().slice(0, 160);
  if (!title) throw new Error('The song title is missing.');
  const url = new URL('https://music.gru0.dev/api/lyrics/get');
  url.search = new URLSearchParams({ track_name: title, ...(artist ? { artist_name: artist } : {}) }).toString();
  const response = await fetchLyricsResponse(url.toString(), {
    headers: { 'User-Agent': `ChurchFlow/${app.getVersion()} (https://github.com/FMDdars/CHURCHFLOW)` },
    timeoutMs: 22000
  });
  if (response.status === 404) throw new Error('Music Utils has no lyrics for this recording yet.');
  if (response.status === 429 || response.status === 503) throw new Error('Music Utils is temporarily busy. Please try again shortly.');
  if (!response.ok) throw new Error(`Music Utils returned HTTP ${response.status}.`);
  const payload = await response.json();
  const plain = String(payload?.plainLyrics || '').trim();
  const synced = String(payload?.syncedLyrics || '').trim();
  const body = plain || synced.split('\\n').map((line) => line.replace(/^\\s*\\[[0-9:.]+\\]\\s*/, '')).filter(Boolean).join('\\n').trim();
  if (!body) throw new Error('Music Utils returned no usable lyric text.');
  return {
    id: String(payload.id || ''), title: String(payload.trackName || payload.name || title),
    artist: String(payload.artistName || artist || 'Unknown artist'), album: String(payload.albumName || ''),
    duration: Number(payload.duration || 0), body, syncedLyrics: synced,
    source: 'Music Utils multi-source lyrics', provider: 'music-utils',
    sourceUrl: 'https://github.com/sillygru/music-utils/blob/main/API.md'
  };
});

function ttmlToText(ttml) {
  const xml = String(ttml || '');
  const paragraphs = [...xml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((match) =>
    cleanLyricsXml(match[1].replace(/<span\b[^>]*>/gi, '').replace(/<\/span>/gi, ''))
  ).filter(Boolean);
  return paragraphs.join('\n').trim();
}

async function fetchBetterLyrics(track) {
  const title = String(track?.title || '').trim().slice(0, 160);
  const artist = String(track?.artist || '').trim().slice(0, 160);
  const album = String(track?.album || '').trim().slice(0, 160);
  const duration = Math.max(0, Math.min(86400, Math.round(Number(track?.duration) || 0)));
  if (!title || !artist) return null;
  const url = new URL('https://api.betterlyrics.org/getLyrics');
  url.search = new URLSearchParams({ s: title, a: artist, al: album, d: String(duration) }).toString();
  const response = await fetchLyricsResponse(url, { timeoutMs: 12000 });
  if (!response.ok) return null; // No-key mode is cache-first; uncached tracks may require a key.
  const payload = await response.json();
  const body = ttmlToText(payload.ttml);
  if (!body) return null;
  return { id: `better-${title}-${artist}`, title, artist, album, duration, body, ttml: payload.ttml, score: payload.score, source: 'Better Lyrics', provider: 'better-lyrics', sourceUrl: 'https://betterlyrics.org/' };
}

ipcMain.handle('churchflow:search-better-lyrics', async (_event, tracks) => {
  if (!Array.isArray(tracks)) return [];
  const candidates = tracks.slice(0, 10);
  const settled = await Promise.allSettled(candidates.map(fetchBetterLyrics));
  const results = [];
  for (const item of settled) if (item.status === 'fulfilled' && item.value) results.push(item.value);
  return results;
});

ipcMain.handle('churchflow:get-better-lyrics', async (_event, track) => {
  const result = await fetchBetterLyrics(track);
  if (!result) throw new Error('Better Lyrics has no cached result for this song. Uncached lookups may require an API key, which is not currently available without a key.');
  return result;
});

ipcMain.handle('churchflow:pdfjs-paths', () => ({
  moduleUrl: pathToFileURL(require.resolve('pdfjs-dist/build/pdf.mjs')).toString(),
  workerUrl: pathToFileURL(require.resolve('pdfjs-dist/build/pdf.worker.mjs')).toString()
}));
ipcMain.handle('churchflow:import-presentation', async () => importPresentation());
ipcMain.handle('churchflow:import-background', async () => importBackground());
ipcMain.handle('churchflow:import-media', async () => importMedia());
ipcMain.handle('churchflow:download-scripture-background', async (_event, asset) => downloadScriptureBackground(asset));
ipcMain.handle('churchflow:delete-media', async (_event, mediaUrl) => {
  if (typeof mediaUrl !== 'string' || !mediaUrl.trim()) throw new Error('Invalid media reference.');
  let target;
  try {
    const parsed = new URL(mediaUrl);
    if (parsed.protocol !== 'file:') throw new Error('Only locally imported media can be removed.');
    target = path.resolve(fileURLToPath(parsed));
  } catch (error) {
    throw new Error(error.message || 'Invalid media reference.');
  }
  const root = path.resolve(mediaRoot());
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('The selected file is outside ChurchFlow media storage.');
  }
  // Resolve symlinks before deletion so a crafted library entry cannot remove
  // a file outside the managed media directory.
  let realRoot;
  let realTarget;
  try {
    realRoot = await fsp.realpath(root);
    realTarget = await fsp.realpath(target);
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
  const realRelative = path.relative(realRoot, realTarget);
  if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
    throw new Error('The selected file is outside ChurchFlow media storage.');
  }
  const stat = await fsp.stat(realTarget);
  if (!stat.isFile()) throw new Error('The selected media is not a regular file.');
  await fsp.unlink(realTarget);
  return true;
});
ipcMain.handle('churchflow:get-presentation-pdf', async (_event, presentationId) => {
  const id = safeId(presentationId);
  const pdfPath = path.join(importRoot(), id, 'slides.pdf');
  const contents = await fsp.readFile(pdfPath);
  return { name: path.basename(pdfPath), data: contents.toString('base64') };
});
ipcMain.handle('churchflow:delete-presentation', async (_event, presentationId) => {
  const id = safeId(presentationId);
  await fsp.rm(path.join(importRoot(), id), { recursive: true, force: true });
  return true;
});

function loadNdiAddon() {
  if (ndiNative) return ndiNative;
  const addonRelativePath = path.join('native', 'ndi', 'build', 'Release');
  const addonDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', addonRelativePath)
    : path.join(__dirname, addonRelativePath);
  const addonPath = path.join(addonDirectory, 'churchflow_ndi.node');
  if (!fs.existsSync(addonPath)) return null;
  try {
    // Windows must be able to resolve the NDI runtime DLL. NDI installs it
    // separately from the addon, so include the documented runtime locations.
    if (process.platform === 'win32') {
      const ndiRuntimeDirectories = [
        ...getNdiRuntimeDllCandidates().map((candidate) => path.dirname(candidate)),
        path.join(process.env.NDI_SDK_DIR || '', 'Bin', 'x64'),
        path.join(process.env.NDI_SDK_DIR || '', 'Bin'),
        addonDirectory
      ].filter((directory) => directory && fs.existsSync(directory));
      process.env.PATH = `${ndiRuntimeDirectories.join(path.delimiter)}${path.delimiter}${process.env.PATH || ''}`;
    }
    ndiNative = require(addonPath);
    return ndiNative;
  } catch (error) {
    console.error('NDI native module failed to load:', error);
    return null;
  }
}

function getNdiRuntimeDllCandidates() {
  if (process.platform !== 'win32') return [];
  const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
  const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const dll = 'Processing.NDI.Lib.x64.dll';
  const addonRuntimeDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'native', 'ndi', 'build', 'Release')
    : path.join(__dirname, 'native', 'ndi', 'build', 'Release');
  return [
    path.join(addonRuntimeDirectory, dll),
    process.env.NDI_RUNTIME_DIR_V6 ? path.join(process.env.NDI_RUNTIME_DIR_V6, dll) : '',
    process.env.NDI_RUNTIME_DIR_V5 ? path.join(process.env.NDI_RUNTIME_DIR_V5, dll) : '',
    process.env.NDI_RUNTIME_DIR ? path.join(process.env.NDI_RUNTIME_DIR, dll) : '',
    ...[programFiles, programFilesX86].flatMap((root) => [
      path.join(root, 'NDI', 'NDI 6 Runtime', dll),
      path.join(root, 'NDI', 'NDI 6 Runtime', 'v6', dll),
      path.join(root, 'NDI', 'NDI 5 Runtime', dll),
      path.join(root, 'NDI', 'NDI 5 Runtime', 'v5', dll)
    ]),
    path.join(process.env.WINDIR || 'C:\\Windows', 'System32', dll),
    path.join(process.resourcesPath || '', dll),
    path.join(process.resourcesPath || '', 'NDI', dll),
    path.join(path.dirname(app.getPath('exe')), dll),
    path.join(process.env.NDI_SDK_DIR || '', 'Bin', 'x64', dll),
    path.join(process.env.NDI_SDK_DIR || '', 'Bin', dll)
  ].filter(Boolean);
}

async function hasNdiRuntime() {
  if (getNdiRuntimeDllCandidates().some((candidate) => fs.existsSync(candidate))) return true;
  return process.platform === 'win32'
    ? commandExists('where.exe', ['Processing.NDI.Lib.x64.dll'])
    : false;
}

async function downloadNdiRuntimeInstaller() {
  const bundledInstallerPath = app.isPackaged
    ? path.join(process.resourcesPath, 'NDI 6 Runtime.exe')
    : path.join(__dirname, 'NDI 6 Runtime.exe');
  try {
    const bundledInstaller = await fsp.stat(bundledInstallerPath);
    if (bundledInstaller.size > 1000000) return bundledInstallerPath;
  } catch { /* use the official release download if this build has no bundled copy */ }

  const directory = path.join(app.getPath('userData'), 'installers');
  const installerPath = path.join(directory, 'NDI 6 Runtime.exe');
  await fsp.mkdir(directory, { recursive: true });
  try {
    const existing = await fsp.stat(installerPath);
    if (existing.size > 1000000) return installerPath;
  } catch { /* download a fresh copy */ }

  const temporaryPath = `${installerPath}.download`;
  const response = await fetch(NDI_RUNTIME_DOWNLOAD_URL, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`NDI Runtime download failed (HTTP ${response.status}). Please try again later.`);
  const installer = Buffer.from(await response.arrayBuffer());
  if (installer.length < 1000000 || installer.length > 50000000 || installer[0] !== 0x4d || installer[1] !== 0x5a) {
    throw new Error('The downloaded NDI Runtime installer failed its size check. No installer was launched.');
  }
  await fsp.writeFile(temporaryPath, installer);
  await fsp.rm(installerPath, { force: true });
  await fsp.rename(temporaryPath, installerPath);
  return installerPath;
}

async function installNdiRuntimeSilently(installerPath) {
  if (process.platform !== 'win32') throw new Error('Automatic NDI Runtime installation is supported on Windows only.');
  const escapedPath = installerPath.replace(/'/g, "''");
  const command = `$installer = '${escapedPath}'; $arguments = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-'; $process = Start-Process -FilePath $installer -ArgumentList $arguments -Verb RunAs -Wait -PassThru; exit $process.ExitCode`;
  try {
    await execFileAsync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command
    ], { timeout: 180000, windowsHide: true });
  } catch (error) {
    throw new Error(`ChurchFlow could not install the NDI Runtime automatically: ${error.message}`);
  }
  if (!await hasNdiRuntime()) {
    throw new Error('The NDI Runtime installer finished, but ChurchFlow could not detect the runtime. Restart Windows and try again.');
  }
}

async function ensureNdiRuntimeInstalled() {
  if (await hasNdiRuntime()) return;
  const installerPath = await downloadNdiRuntimeInstaller();
  await installNdiRuntimeSilently(installerPath);
}

function bundledNdiAddonExists() {
  const relative = path.join('native', 'ndi', 'build', 'Release', 'churchflow_ndi.node');
  const addonPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', relative)
    : path.join(__dirname, relative);
  return fs.existsSync(addonPath);
}

ipcMain.handle('churchflow:ndi-start', async (_event, settings) => {
  if (!bundledNdiAddonExists()) {
    throw new Error('The NDI native module is not available in this build. Reinstall or rebuild ChurchFlow with NDI support. Desktop Capture remains available in the meantime.');
  }
  // Install the official runtime automatically when it is missing. The NSIS
  // setup normally handles this; this fallback covers the portable build.
  if (!await hasNdiRuntime()) await ensureNdiRuntimeInstalled();
  const addon = loadNdiAddon();
  if (!addon) {
    throw new Error('The NDI native module could not load even though an NDI Runtime was detected. Check the NDI installation and restart ChurchFlow.');
  }
  const allowedProfiles = ['1080p · 30 fps', '1080p · 60 fps', '720p · 30 fps', '720p · 60 fps'];
  const requestedProfile = String(settings?.profile || '1080p · 60 fps');
  if (!allowedProfiles.includes(requestedProfile)) throw new Error('Choose a supported NDI output profile.');
  ndiSettings = {
    name: String(settings?.name || 'ChurchFlow - Main Output').trim().slice(0, 100) || 'ChurchFlow - Main Output',
    profile: requestedProfile
  };
  if (ndiTimer) clearInterval(ndiTimer);
  ndiTimer = null;
  ndiHasFrame = false;
  const started = addon.initialize(ndiSettings.name);
  if (!started) {
    throw new Error('The NDI SDK could not initialize. The runtime was detected, but the SDK did not start. Check the NDI installation and restart ChurchFlow.');
  }
  const fps = ndiSettings.profile.includes('60 fps') ? 60 : 30;
  ndiSentFrames = 0;
  ndiMeasuredFps = 0;
  ndiFpsSampleAt = Date.now();
  ndiFpsSampleFrames = 0;
  // Use a monotonic deadline and fractional-millisecond scheduling. A rounded
  // 17 ms interval only reaches ~58.8 sends/sec, below the requested 60 fps.
  const framePeriodNs = BigInt(Math.round(1_000_000_000 / fps));
  let nextFrameDeadline = process.hrtime.bigint();
  const sendNdiFrame = () => {
    if (!ndiTimer || !ndiNative) return;
    if (ndiHasFrame) {
      try { if (ndiNative.sendFrame(fps)) ndiSentFrames += 1; }
      catch (error) { console.error('NDI frame send failed:', error); }
    }
    const sampleNow = Date.now();
    if (sampleNow - ndiFpsSampleAt >= 1000) {
      ndiMeasuredFps = Math.round(((ndiSentFrames - ndiFpsSampleFrames) * 1000) / (sampleNow - ndiFpsSampleAt));
      ndiFpsSampleAt = sampleNow;
      ndiFpsSampleFrames = ndiSentFrames;
    }
    const now = process.hrtime.bigint();
    nextFrameDeadline += framePeriodNs;
    // Never burst-send stale frames after a slow native call or a busy main thread.
    if (nextFrameDeadline <= now) nextFrameDeadline = now + framePeriodNs;
    const delayMs = Number(nextFrameDeadline - now) / 1_000_000;
    ndiTimer = setTimeout(sendNdiFrame, Math.max(0, delayMs));
    if (ndiTimer.unref) ndiTimer.unref();
  };
  ndiTimer = setTimeout(sendNdiFrame, 0);
  if (ndiTimer.unref) ndiTimer.unref();
  return { started: true, sourceName: ndiSettings.name, fps };
});
ipcMain.handle('churchflow:ndi-frame', (_event, pixelData, width, height) => {
  if (!ndiTimer || !ndiNative) return false;
  if (!(pixelData instanceof Uint8Array) && !Buffer.isBuffer(pixelData)) throw new Error('Invalid NDI frame buffer.');
  const w = Number(width); const h = Number(height);
  const validDimensions = (w === 1280 && h === 720) || (w === 1920 && h === 1080);
  if (!validDimensions || pixelData.byteLength !== w * h * 4) {
    throw new Error('NDI frame dimensions do not match the selected output profile.');
  }
  const stored = ndiNative.setFrame(Buffer.from(pixelData), w, h);
  ndiHasFrame = stored === true;
  return ndiHasFrame;
});
ipcMain.handle('churchflow:ndi-stop', () => {
  if (ndiTimer) clearInterval(ndiTimer);
  ndiTimer = null;
  ndiHasFrame = false;
  if (ndiNative) { try { ndiNative.close(); } catch (error) { console.error(error); } }
  return true;
});
ipcMain.handle('churchflow:ndi-connections', () => {
  if (!ndiTimer || !ndiNative || typeof ndiNative.getConnections !== 'function') return { active: false, receivers: 0 };
  const receivers = Number(ndiNative.getConnections());
  const targetFps = ndiSettings.profile.includes('60 fps') ? 60 : 30;
  return {
    active: true,
    receivers: Number.isFinite(receivers) ? Math.max(0, Math.floor(receivers)) : 0,
    targetFps,
    submittedFps: ndiMeasuredFps,
    sentFrames: ndiSentFrames
  };
});



// Authenticated local-network Web Controller. The server is opt-in and never
// exposes Electron IPC directly; it accepts a small allowlist of presentation commands.
let controllerServers = [];
let controllerPairCodes = null;
const controllerSessions = new Map();
const CONTROLLER_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
let controllerQrDataUrl = null;
const controllerPairAttempts = new Map();
let controllerState = { connected: false, updatedAt: 0 };
const CONTROLLER_PORT = 47821;
const CONTROLLER_COMMANDS = new Set(['previous', 'next', 'go-live', 'blackout', 'clear']);
const CONTROLLER_ROLES = ['admin', 'operator', 'pastor', 'viewer'];
const CLOUD_REMOTE_SESSION_PATH = () => path.join(app.getPath('userData'), 'churchflow-cloud-remote-session.bin');
let cloudRemoteTimer = null;
let cloudRemoteBusy = false;
let cloudRemoteHost = null;
let cloudRemoteQrDataUrl = null;
const CLOUD_REMOTE_CONTROLLER_URL = 'https://fmddars.github.io/CHURCHFLOW/remote-controller/';
function readCloudRemoteHost() {
  if (!safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(CLOUD_REMOTE_SESSION_PATH()))); } catch { return null; }
}
function writeCloudRemoteHost(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable. Internet control cannot safely store its host token.');
  fs.mkdirSync(path.dirname(CLOUD_REMOTE_SESSION_PATH()), { recursive: true });
  fs.writeFileSync(CLOUD_REMOTE_SESSION_PATH(), safeStorage.encryptString(JSON.stringify(value)), { mode: 0o600 });
}
function clearCloudRemoteHost() {
  try { fs.rmSync(CLOUD_REMOTE_SESSION_PATH(), { force: true }); } catch { /* already removed */ }
}
function cloudRemoteSnapshot() {
  const library = controllerState.items || [];
  const selected = library.find((item) => item.id === controllerState.selectedId);
  const compactItems = [...(selected ? [selected] : []), ...library.filter((item) => item.id !== controllerState.selectedId)].slice(0, 15);
  const songBody = String(controllerState.selectedSongBody || '');
  return {
    liveTitle: controllerState.liveTitle || '',
    liveIndex: controllerState.liveIndex || 0,
    slideCount: controllerState.liveSlideCount || controllerState.slideCount || 0,
    liveBlank: Boolean(controllerState.liveBlank),
    liveCleared: Boolean(controllerState.liveCleared),
    // Compact rendered audience-output preview for the authenticated cloud controller.
    livePreview: (() => { const preview = String(controllerState.livePreview || ''); return preview.length <= 48000 ? preview : ''; })(),
    selectedTitle: controllerState.selectedTitle || '',
    selectedId: controllerState.selectedId || '',
    slideIndex: controllerState.slideIndex || 0,
    items: compactItems,
    service: (controllerState.service || []).slice(0, 40),
    serviceTruncated: (controllerState.service || []).length > 40,
    selectedSlides: (controllerState.selectedSlides || []).slice(0, 8).map((slide) => ({ text: String(slide.text || '').slice(0, 160) })),
    scriptureControls: controllerState.scriptureControls || { available: false },
    selectedSongBody: songBody.slice(0, 4000),
    selectedSongBodyTruncated: songBody.length > 4000,
    selectedSongStyle: controllerState.selectedSongStyle || {},
    onlineResults: (controllerState.onlineResults || []).slice(0, 4),
    onlineStatus: String(controllerState.onlineStatus || '').slice(0, 240),
    onlinePreview: controllerState.onlinePreview ? { title: String(controllerState.onlinePreview.title || '').slice(0, 160), artist: String(controllerState.onlinePreview.artist || '').slice(0, 120), source: String(controllerState.onlinePreview.source || '').slice(0, 80) } : null,
    outputMode: controllerState.outputMode || 'full',
    lines: controllerState.lines || 4,
    ndiActive: Boolean(controllerState.ndiActive),
    updatedAt: controllerState.updatedAt || Date.now()
  };
}
async function cloudRemoteHostRequest(action, body = {}) {
  if (!cloudRemoteHost?.hostToken) throw new Error('Internet controller host is not registered.');
  const response = await fetch(proConfig.supabaseUrl.replace(/\/$/, '') + '/functions/v1/remote-control', {
    method: 'POST',
    headers: { apikey: proConfig.supabaseAnonKey, 'Content-Type': 'application/json', 'x-churchflow-host-token': cloudRemoteHost.hostToken },
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(12000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Internet controller relay request failed.');
    error.status = response.status;
    throw error;
  }
  return data;
}
async function executeCloudRemoteCommand(command) {
  const payload = command?.payload && typeof command.payload === 'object' ? command.payload : {};
  const allowed = new Set(['previous','next','go-live','blackout','clear','select','service-add','service-reorder','settings','select-slide','go-live-slide','open-display','choose-background','start-ndi','stop-ndi','import-powerpoint','online-search','online-select','online-add','song-save','scripture-previous','scripture-next','scripture-open']);
  if (!allowed.has(command?.command)) return { accepted: false, error: 'Unsupported command.' };
  if (!mainWindow || mainWindow.isDestroyed()) return { accepted: false, error: 'ChurchFlow is not ready.' };
  let event;
  switch (command.command) {
    case 'previous': case 'next': case 'go-live': case 'blackout': case 'clear':
      event = command.command; break;
    case 'scripture-previous':
      event = { type: 'scripture-navigation', direction: -1 }; break;
    case 'scripture-next':
      event = { type: 'scripture-navigation', direction: 1 }; break;
    case 'scripture-open':
      event = { type: 'scripture-open' }; break;
    case 'select':
      event = { type: 'select', id: String(payload.id || '').slice(0, 100) }; break;
    case 'service-add':
      event = { type: 'service-add', id: String(payload.id || '').slice(0, 100) }; break;
    case 'service-reorder':
      if (!Array.isArray(payload.ids) || payload.ids.length > 200) return { accepted: false, error: 'Invalid service order.' };
      event = { type: 'service-reorder', ids: payload.ids.map((id) => String(id).slice(0, 100)) }; break;
    case 'settings':
      if (!['full','lower-third'].includes(payload.outputMode) || !Number.isInteger(payload.lines) || payload.lines < 1 || payload.lines > 8) return { accepted: false, error: 'Invalid output settings.' };
      event = { type: 'settings', outputMode: payload.outputMode, lines: payload.lines }; break;
    case 'select-slide': case 'go-live-slide':
      if (!Number.isInteger(payload.index) || payload.index < 0 || payload.index > 199) return { accepted: false, error: 'Invalid slide index.' };
      event = { type: command.command, index: payload.index }; break;
    case 'open-display': case 'choose-background': case 'start-ndi': case 'stop-ndi': case 'import-powerpoint':
      event = { type: 'click', id: ({'open-display':'openDisplay','choose-background':'chooseBackground','start-ndi':'startNdi','stop-ndi':'stopNdi','import-powerpoint':'importPowerPoint'})[command.command] }; break;
    case 'online-search':
      event = { type: 'online-search', query: String(payload.query || '').slice(0, 100) }; break;
    case 'online-select':
      event = { type: 'online-select', id: String(payload.id || '').slice(0, 100), provider: String(payload.provider || '').slice(0, 40) }; break;
    case 'online-add':
      event = { type: 'online-add' }; break;
    case 'song-save':
      event = { type: 'song-save', id: String(payload.id || '').slice(0, 100), title: String(payload.title || '').slice(0, 120), body: String(payload.body || '').slice(0, 100000) }; break;
  }
  mainWindow.webContents.send('churchflow:controller-command', event);
  return { accepted: true };
}
async function pollCloudRemoteHost() {
  if (cloudRemoteBusy || !cloudRemoteHost?.hostToken) return;
  cloudRemoteBusy = true;
  try {
    const result = await cloudRemoteHostRequest('host-poll', { state: cloudRemoteSnapshot() });
    for (const command of result.commands || []) {
      let outcome;
      try { outcome = await executeCloudRemoteCommand(command); }
      catch (error) { outcome = { accepted: false, error: String(error?.message || error).slice(0, 240) }; }
      await cloudRemoteHostRequest('host-ack', { commandId: command.id, result: outcome || { accepted: false } });
    }
    cloudRemoteHost.lastSeenAt = Date.now();
  } catch (error) {
    if ([401, 403].includes(error.status) || /expired or been revoked|Host authentication required|presentation host|Pro entitlement/i.test(error.message || '')) {
      cloudRemoteHost = null; clearCloudRemoteHost();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('churchflow:cloud-controller-status', { running: false, error: 'The cloud host session expired or was revoked. Enable internet control again.' });
    } else console.warn('Cloud Web Controller polling failed:', error.message);
  } finally { cloudRemoteBusy = false; }
}
function startCloudRemotePolling() {
  if (cloudRemoteTimer) clearInterval(cloudRemoteTimer);
  cloudRemoteTimer = setInterval(pollCloudRemoteHost, 2500);
  pollCloudRemoteHost().catch(() => {});
}
async function startCloudRemoteHost() {
  const access = await checkProFeatureAccess('remote-operator-management');
  if (!access.allowed) {
    const reason = access.reason || 'licence-unavailable';
    if (reason === 'device-not-activated') throw new Error('This computer is not activated for ChurchFlow Pro. Sign in with the Pro account, then choose “Activate this computer” in Settings → ChurchFlow account & Pro licence.');
    if (reason === 'verification-unavailable') throw new Error('ChurchFlow could not verify this computer’s Pro licence. Check your internet connection and try again. ' + String(access.message || ''));
    if (reason === 'not-configured') throw new Error('ChurchFlow Pro account services are not configured in this installation. Install the latest official ChurchFlow build or contact support.');
    throw new Error('Internet control is locked until this computer has a verified, active ChurchFlow Pro licence and device activation. Open Settings → ChurchFlow account & Pro licence to check your account.');
  }
  const registration = await proFunction('remote-control', { action: 'host-register', deviceId: getProDeviceId() });
  if (!registration.hostToken || !registration.sessionId || !registration.pairingCode) throw new Error('The cloud relay returned an incomplete host registration.');
  cloudRemoteHost = { hostToken: registration.hostToken, sessionId: registration.sessionId, expiresAt: registration.expiresAt, pairingCode: registration.pairingCode, pairingExpiresAt: registration.pairingExpiresAt };
  const controllerUrl = new URL(CLOUD_REMOTE_CONTROLLER_URL); controllerUrl.searchParams.set('code', registration.pairingCode);
  cloudRemoteQrDataUrl = await QRCode.toDataURL(controllerUrl.toString(), { errorCorrectionLevel: 'M', margin: 1, width: 240 });
  writeCloudRemoteHost(cloudRemoteHost);
  startCloudRemotePolling();
  return cloudRemoteStatus();
}
async function stopCloudRemoteHost() {
  const saved = cloudRemoteHost || readCloudRemoteHost();
  if (saved?.hostToken) {
    cloudRemoteHost = saved;
    try { await cloudRemoteHostRequest('host-unregister'); } catch (error) { console.warn('Cloud host unregister failed:', error.message); }
  }
  if (cloudRemoteTimer) clearInterval(cloudRemoteTimer);
  cloudRemoteTimer = null; cloudRemoteBusy = false; cloudRemoteHost = null; cloudRemoteQrDataUrl = null; clearCloudRemoteHost();
  return cloudRemoteStatus();
}
function cloudRemoteStatus() {
  const saved = cloudRemoteHost || readCloudRemoteHost();
  return { running: Boolean(saved?.hostToken), sessionId: saved?.sessionId || null, pairingCode: saved?.pairingCode || null, pairingExpiresAt: saved?.pairingExpiresAt || null, expiresAt: saved?.expiresAt || null, lastSeenAt: saved?.lastSeenAt || null, qrDataUrl: cloudRemoteQrDataUrl };
}
async function resumeCloudRemoteHost() {
  const saved = readCloudRemoteHost();
  if (!saved?.hostToken || !saved?.sessionId || new Date(saved.expiresAt || 0).getTime() <= Date.now()) { clearCloudRemoteHost(); return; }
  cloudRemoteHost = saved;
  if (saved.pairingCode) { const url = new URL(CLOUD_REMOTE_CONTROLLER_URL); url.searchParams.set('code', saved.pairingCode); cloudRemoteQrDataUrl = await QRCode.toDataURL(url.toString(), { errorCorrectionLevel: 'M', margin: 1, width: 240 }); }
  startCloudRemotePolling();
}

function controllerSessionSummaries() {
  const now = Date.now();
  for (const [token, session] of controllerSessions) if (now - session.lastSeenAt > CONTROLLER_SESSION_TTL_MS) controllerSessions.delete(token);
  return [...controllerSessions.values()].map((session) => ({ id: session.id, role: session.role, name: session.name, connectedAt: session.connectedAt, lastSeenAt: session.lastSeenAt }));
}
function controllerStatusPayload(running = controllerServers.length > 0) {
  const codes = controllerPairCodes ? { ...controllerPairCodes } : null;
  return { running, port: CONTROLLER_PORT, addresses: running ? controllerAddresses() : [], pairingCode: codes?.operator || null, pairingCodes: codes, qrDataUrl: running ? controllerQrDataUrl : null, sessions: running ? controllerSessionSummaries() : [] };
}

function controllerAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const octets = entry.address.split('.').map(Number);
      if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) continue;
      const [a, b] = octets;
      const isPrivateLan = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
      if (isPrivateLan) addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}
function controllerJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(payload));
}
async function readControllerBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 128 * 1024) throw new Error('Request body too large.');
  }
  return body ? JSON.parse(body) : {};
}
async function startControllerServer() {
  if (controllerServers.length) return controllerStatusPayload(true);
  const roleAccess = await checkProFeatureAccess('remote-operator-management').catch(() => ({ allowed: false }));
  const availableRoles = roleAccess.allowed ? CONTROLLER_ROLES : ['operator'];
  controllerPairCodes = Object.fromEntries(availableRoles.map((role) => [role, String(crypto.randomInt(0, 100000000)).padStart(8, '0')]));
  const addresses = controllerAddresses();
  if (!addresses.length) throw new Error('ChurchFlow Web Controller requires an active private IPv4 LAN connection. Connect to the church Wi-Fi or Ethernet network and try again.');
  const qrHost = addresses[0];
  const qrUrl = new URL(`http://${qrHost}:${CONTROLLER_PORT}/controller`);
  qrUrl.searchParams.set('code', controllerPairCodes.operator);
  qrUrl.searchParams.set('role', 'operator');
  qrUrl.searchParams.set('roles', availableRoles.join(','));
  controllerQrDataUrl = await QRCode.toDataURL(qrUrl.toString(), { errorCorrectionLevel: 'M', margin: 1, width: 240 });
  const createControllerServer = () => http.createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (request.method === 'GET' && pathname === '/controller') {
        response.writeHead(302, { Location: `/controller.html${new URL(request.url, 'http://localhost').search}`, 'Cache-Control': 'no-store' });
        response.end(); return;
      }
      if (request.method === 'GET' && ['/controller.html', '/controller.js', '/controller.css'].includes(pathname)) {
        const file = path.join(__dirname, 'src', pathname.slice(1));
        const type = pathname.endsWith('.html') ? 'text/html; charset=utf-8' : pathname.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:" });
        fs.createReadStream(file).pipe(response); return;
      }
      if (request.method === 'POST' && pathname === '/api/pair') {
        const ip = request.socket.remoteAddress || 'unknown';
        const now = Date.now();
        const attempt = controllerPairAttempts.get(ip) || { failures: 0, blockedUntil: 0 };
        if (attempt.blockedUntil > now) return controllerJson(response, 429, { error: 'Too many pairing attempts. Wait five minutes and try again.' });
        const body = await readControllerBody(request);
        const suppliedCode = String(body.code || '');
        const role = String(body.role || 'operator');
        const expectedCode = String(controllerPairCodes?.[role] || '');
        const name = String(body.name || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 48);
        const valid = CONTROLLER_ROLES.includes(role) && name.length > 0 && /^\d{8}$/.test(suppliedCode) && suppliedCode.length === expectedCode.length
          && crypto.timingSafeEqual(Buffer.from(suppliedCode), Buffer.from(expectedCode));
        if (!valid) {
          attempt.failures += 1;
          if (attempt.failures >= 5) { attempt.failures = 0; attempt.blockedUntil = now + 5 * 60 * 1000; }
          controllerPairAttempts.set(ip, attempt);
          return controllerJson(response, 401, { error: 'Pairing code, assigned role or operator name is incorrect.' });
        }
        controllerSessionSummaries();
        if (controllerSessions.size >= 12) return controllerJson(response, 429, { error: 'The controller already has 12 paired devices. Revoke an inactive session first.' });
        controllerPairAttempts.delete(ip);
        const token = crypto.randomBytes(32).toString('base64url');
        const nowConnected = Date.now();
        const session = { id: crypto.randomUUID(), role, name, connectedAt: nowConnected, lastSeenAt: nowConnected };
        controllerSessions.set(token, session);
        return controllerJson(response, 200, { token, role, name, sessionId: session.id });
      }
      if (!['GET', 'POST'].includes(request.method)) return controllerJson(response, 405, { error: 'Method not allowed.' });
      const supplied = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const controllerSession = controllerSessions.get(supplied);
      if (!controllerSession || Date.now() - controllerSession.lastSeenAt > CONTROLLER_SESSION_TTL_MS) {
        if (controllerSession) controllerSessions.delete(supplied);
        return controllerJson(response, 401, { error: 'This controller session has expired or was revoked. Pair this device again.' });
      }
      controllerSession.lastSeenAt = Date.now();
      if (pathname !== '/api/pair' && !controllerAccess.canAccessRoute(controllerSession.role, pathname)) {
        return controllerJson(response, 403, { error: 'Your assigned ' + controllerAccess.ROLE_NAMES[controllerSession.role] + ' role does not have permission for this action.' });
      }
      if (request.method === 'GET' && pathname === '/api/state') {
        const privileged = controllerSession.role === 'admin' || controllerSession.role === 'operator';
        const monitor = controllerSession.role === 'viewer';
        const state = {
          liveTitle: controllerState.liveTitle,
          liveIndex: controllerState.liveIndex,
          slideCount: controllerState.slideCount,
          liveBlank: controllerState.liveBlank,
          livePreview: controllerState.livePreview,
          controllerRole: controllerSession.role,
          controllerName: controllerSession.name,
          ...(monitor ? {} : {
            selectedTitle: controllerState.selectedTitle,
            selectedId: controllerState.selectedId,
            slideIndex: controllerState.slideIndex
          }),
          ...(privileged ? {
            onlineResults: controllerState.onlineResults,
            onlineStatus: controllerState.onlineStatus,
            onlinePreview: controllerState.onlinePreview
          } : {})
        };
        return controllerJson(response, 200, state);
      }
      if (request.method === 'GET' && pathname === '/api/library') {
        const items = controllerSession.role === 'pastor'
          ? (controllerState.items || []).filter((item) => item.id === controllerState.selectedId)
          : (controllerState.items || []);
        const service = controllerSession.role === 'pastor' ? [] : (controllerState.service || []);
        return controllerJson(response, 200, { items, service, selectedId: controllerState.selectedId || null, selectedSlides: controllerState.selectedSlides || [], selectedSongBody: controllerState.selectedSongBody || '', selectedSongStyle: controllerState.selectedSongStyle || {} });
      }
      if (request.method === 'POST' && pathname === '/api/slide/select') {
        const body = await readControllerBody(request);
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || index >= (controllerState.selectedSlides || []).length) return controllerJson(response, 400, { error: 'Invalid song slide.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'select-slide', index });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/slide/live') {
        const body = await readControllerBody(request);
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || index >= (controllerState.selectedSlides || []).length) return controllerJson(response, 400, { error: 'Invalid song slide.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'go-live-slide', index });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/song/save') {
        const body = await readControllerBody(request);
        const id = String(body.id || '');
        const title = String(body.title || '').trim().slice(0, 120);
        const lyrics = String(body.body || '');
        if (!id || !title || lyrics.length > 100000 || !controllerState.items?.some((item) => item.id === id && item.type === 'song')) return controllerJson(response, 400, { error: 'Choose a song and enter a valid title and lyrics.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'song-save', id, title, body: lyrics });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/online/search') {
        const body = await readControllerBody(request);
        const query = String(body.query || '').trim();
        if (query.length < 2 || query.length > 100) return controllerJson(response, 400, { error: 'Enter between 2 and 100 characters to search.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'online-search', query });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/online/select') {
        const body = await readControllerBody(request);
        const candidate = (controllerState.onlineResults || []).find((item) => item.id === body.id && item.provider === body.provider);
        if (!candidate) return controllerJson(response, 404, { error: 'Online search result is no longer available. Search again.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'online-select', id: candidate.id, provider: candidate.provider });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/online/add') {
        if (!controllerState.onlinePreview) return controllerJson(response, 409, { error: 'Preview an online song first.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'online-add' });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/action') {
        const body = await readControllerBody(request);
        const allowed = ['openDisplay', 'chooseBackground', 'startNdi', 'stopNdi', 'importPowerPoint'];
        if (!allowed.includes(body.action)) return controllerJson(response, 400, { error: 'Unsupported action.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'click', id: body.action });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/settings') {
        const body = await readControllerBody(request);
        if (!['full', 'lower-third'].includes(body.outputMode) || !Number.isInteger(body.lines) || body.lines < 1 || body.lines > 8) return controllerJson(response, 400, { error: 'Invalid output settings.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'settings', outputMode: body.outputMode, lines: body.lines });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/select') {
        const body = await readControllerBody(request);
        if (!controllerState.items?.some((item) => item.id === body.id)) return controllerJson(response, 404, { error: 'Library item not found.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'select', id: body.id });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/service/add') {
        const body = await readControllerBody(request);
        if (!controllerState.items?.some((item) => item.id === body.id)) return controllerJson(response, 404, { error: 'Library item not found.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'service-add', id: body.id });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/service/reorder') {
        const body = await readControllerBody(request);
        const current = controllerState.service || [];
        if (!Array.isArray(body.ids) || body.ids.length !== current.length || new Set(body.ids).size !== current.length || body.ids.some((id) => !current.includes(id))) return controllerJson(response, 400, { error: 'Invalid service order.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', { type: 'service-reorder', ids: body.ids });
        return controllerJson(response, 202, { accepted: true });
      }
      if (request.method === 'POST' && pathname === '/api/command') {
        const body = await readControllerBody(request);
        if (!CONTROLLER_COMMANDS.has(body.command)) return controllerJson(response, 400, { error: 'Unsupported controller command.' });
        if (!controllerAccess.canRunCommand(controllerSession.role, body.command)) return controllerJson(response, 403, { error: 'Your assigned role cannot run this command.' });
        if (!mainWindow || mainWindow.isDestroyed()) return controllerJson(response, 503, { error: 'ChurchFlow is not ready.' });
        mainWindow.webContents.send('churchflow:controller-command', body.command);
        return controllerJson(response, 202, { accepted: true });
      }
      return controllerJson(response, 404, { error: 'Not found.' });
    } catch (error) {
      controllerJson(response, 400, { error: error.message || 'Invalid request.' });
    }
  });
  // Bind only to detected private LAN addresses. Skip adapters that Windows
  // cannot bind (for example, stale VPN or disconnected interface addresses),
  // while keeping the controller off public and unrelated network interfaces.
  const listeners = [];
  const bindFailures = [];
  for (const address of addresses) {
    const server = createControllerServer();
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(CONTROLLER_PORT, address, resolve);
      });
      listeners.push(server);
    } catch (error) {
      try { server.close(); } catch { /* listener did not start */ }
      bindFailures.push(`${address}: ${error.message}`);
    }
  }
  if (!listeners.length) {
    controllerPairCodes = null;
    throw new Error(`Could not open the Web Controller on port ${CONTROLLER_PORT} on any detected private LAN address. ${bindFailures.join(' · ')}`);
  }
  controllerServers = listeners.map((server) => server);
  return controllerStatusPayload(true);
}
function stopControllerServer() {
  for (const server of controllerServers) { try { server.close(); } catch { /* already stopped */ } }
  controllerServers = []; controllerPairCodes = null; controllerSessions.clear(); controllerQrDataUrl = null; controllerPairAttempts.clear();
  return { running: false };
}

ipcMain.handle('churchflow:controller-start', startControllerServer);
ipcMain.handle('churchflow:cloud-controller-start', startCloudRemoteHost);
ipcMain.handle('churchflow:cloud-controller-stop', stopCloudRemoteHost);
ipcMain.handle('churchflow:cloud-controller-status', () => cloudRemoteStatus());
ipcMain.handle('churchflow:controller-stop', stopControllerServer);
ipcMain.handle('churchflow:controller-status', () => controllerStatusPayload(controllerServers.length > 0));
ipcMain.handle('churchflow:controller-revoke-session', (_event, sessionId) => {
  const entry = [...controllerSessions.entries()].find(([, session]) => session.id === String(sessionId || ''));
  if (!entry) return { revoked: false, sessions: controllerSessionSummaries() };
  controllerSessions.delete(entry[0]);
  return { revoked: true, sessions: controllerSessionSummaries() };
});
ipcMain.handle('churchflow:controller-state', (_event, state) => {
  if (!state || typeof state !== 'object') return false;
  controllerState = {
    selectedTitle: String(state.selectedTitle || '').slice(0, 160),
    selectedId: String(state.selectedId || '').slice(0, 100),
    slideIndex: Math.max(0, Number(state.slideIndex) || 0),
    slideCount: Math.max(0, Number(state.slideCount) || 0),
    selectedSlides: Array.isArray(state.selectedSlides) ? state.selectedSlides.slice(0, 200).map((slide, index) => ({ index, text: String(slide?.text || '').slice(0, 1600) })) : [],
    selectedSongBody: String(state.selectedSongBody || '').slice(0, 100000),
    selectedSongStyle: state.selectedSongStyle && typeof state.selectedSongStyle === 'object' ? state.selectedSongStyle : {},
    onlineResults: Array.isArray(state.onlineResults) ? state.onlineResults.slice(0, 40).map((item) => ({ id: String(item.id || '').slice(0, 100), title: String(item.title || '').slice(0, 160), artist: String(item.artist || '').slice(0, 160), provider: String(item.provider || '').slice(0, 40), source: String(item.source || '').slice(0, 80), number: String(item.number || '').slice(0, 20), category: String(item.category || '').slice(0, 80) })) : [],
    onlineStatus: String(state.onlineStatus || '').slice(0, 500),
    onlinePreview: state.onlinePreview && typeof state.onlinePreview === 'object' ? { title: String(state.onlinePreview.title || '').slice(0, 160), artist: String(state.onlinePreview.artist || '').slice(0, 160), body: String(state.onlinePreview.body || '').slice(0, 100000), source: String(state.onlinePreview.source || '').slice(0, 80) } : null,
    scriptureControls: state.scriptureControls && typeof state.scriptureControls === 'object' ? { available:Boolean(state.scriptureControls.available), id:String(state.scriptureControls.id||'').slice(0,100), reference:String(state.scriptureControls.reference||'').slice(0,120), title:String(state.scriptureControls.title||'Scripture passage').slice(0,160), translation:String(state.scriptureControls.translation||'').slice(0,100), versionIds:Array.isArray(state.scriptureControls.versionIds)?state.scriptureControls.versionIds.slice(0,3).map((id)=>String(id).slice(0,32)):[], isLive:Boolean(state.scriptureControls.isLive) } : {available:false},
    liveTitle: String(state.liveTitle || '').slice(0, 160),
    liveIndex: Math.max(0, Number(state.liveIndex) || 0),
    liveBlank: Boolean(state.liveBlank),
    livePreview: typeof state.livePreview === 'string' ? state.livePreview.slice(0, 900000) : '',
    items: Array.isArray(state.items) ? state.items.slice(0, 500).map((item) => ({ id: String(item.id).slice(0, 100), title: String(item.title || '').slice(0, 160), type: String(item.type || 'song').slice(0, 30), slideCount: Math.max(0, Number(item.slideCount) || 0) })) : [],
    service: Array.isArray(state.service) ? state.service.slice(0, 200).map((id) => String(id).slice(0, 100)) : [],
    outputMode: state.outputMode === 'lower-third' ? 'lower-third' : 'full',
    lines: Math.max(1, Math.min(8, Number(state.lines) || 4)),
    ndiActive: Boolean(state.ndiActive),
    updatedAt: Date.now()
  };
  return true;
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const handoffUrl = (commandLine || []).find((argument) => String(argument).startsWith('churchflow://auth'));
    if (handoffUrl) handleProAuthDeepLink(handoffUrl);
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  if (updaterE2EConfig) autoUpdater.setFeedURL({ provider: 'generic', url: updaterE2EConfig.feedUrl });
  if (app.isPackaged) app.setAsDefaultProtocolClient('churchflow');
  const initialHandoffUrl = process.argv.find((argument) => String(argument).startsWith('churchflow://auth'));
  if (initialHandoffUrl) handleProAuthDeepLink(initialHandoffUrl);
  app.on('open-url', (event, url) => { event.preventDefault(); handleProAuthDeepLink(url); });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const trustedAppWindow = Boolean(mainWindow && !mainWindow.isDestroyed() && webContents === mainWindow.webContents);
    const mediaRequest = permission === 'media' && Array.isArray(details?.mediaTypes);
    const cameraOnly = mediaRequest && details.mediaTypes.includes('video') && !details.mediaTypes.includes('audio');
    const microphoneOnly = mediaRequest && details.mediaTypes.includes('audio') && !details.mediaTypes.includes('video');
    callback(trustedAppWindow && (cameraOnly || microphoneOnly));
  });
  if (!hasSingleInstanceLock) return;
  setApplicationMenu();
  createWindow();
  if (mainWindow) mainWindow.webContents.once('did-finish-load', () => {
    resumeCloudRemoteHost().catch((error) => console.warn('Could not resume cloud controller host:', error.message));
    if (updaterE2EConfig) setTimeout(() => runUpdaterE2EHarness().catch((error) => console.error('ChurchFlow updater E2E harness failed:', error)), 1200);
    if (factoryResetE2EConfig) setTimeout(() => runFactoryResetE2EHarness().catch((error) => console.error('ChurchFlow factory reset E2E harness failed:', error)), 1200);
    // Offer the verified runtime immediately after a clean install or update for activated Pro devices.
    setTimeout(() => offerManagedAiRuntimeSetupAfterInstall().catch((error) => console.warn('ChurchFlow AI setup offer failed:', error.message)), 3500);
  });
  if (app.isPackaged && !updaterE2EConfig) {
    setTimeout(() => (isProDesktopEdition() ? checkForProUpdatesWithLock() : checkForUpdatesWithRetry()).catch((error) => publishUpdateState('error', { message: error.message })), 5000);
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => {
  quitting = true;
  obsClient?.disconnect();
  obsClient = null;
  if (rtmpStudioProcess) { try { rtmpStudioProcess.kill(); } catch { /* exiting */ } rtmpStudioProcess = null; }
  managedAiRuntime.stopManagedRuntime();
  stopControllerServer();
  if (cloudRemoteTimer) clearInterval(cloudRemoteTimer);
  if (ndiTimer) clearInterval(ndiTimer);
  if (ndiNative) { try { ndiNative.close(); } catch { /* exiting */ } }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
