'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
let electronNet = null;
try { electronNet = require('electron').net; } catch { /* Node-based validation runs outside Electron. */ }

const PIN = Object.freeze({
  version: '0.40.25',
  url: 'https://github.com/ollama/ollama/releases/download/v0.40.25/ollama-windows-amd64.zip',
  size: 1808745969,
  sha256: '200af8fb0c11526e1f35fff6302edd18908e571da77d30a228eeed49a73b0ec1'
});
const ORIGIN = 'http://127.0.0.1:11434';
const MIN_FREE_BYTES = 8 * 1024 * 1024 * 1024;
let child = null;
let installController = null;
let installBusy = false;

function paths(userData) {
  const root = path.join(userData, 'ChurchFlowAI');
  return {
    root,
    runtime: path.join(root, 'runtime', PIN.version),
    executable: path.join(root, 'runtime', PIN.version, 'ollama.exe'),
    models: path.join(root, 'models'),
    archive: path.join(root, 'ollama-windows-amd64.zip'),
    staging: path.join(root, 'runtime', PIN.version + '.installing')
  };
}

async function freeSpace(directory) {
  await fsp.mkdir(directory, { recursive: true });
  const stat = await fsp.statfs(directory);
  return Number(stat.bavail) * Number(stat.bsize);
}

function safeZipEntry(entry) {
  const name = String(entry.entryName || '').replace(/\\/g, '/');
  if (!name || name.startsWith('/') || /^[a-zA-Z]:/.test(name) ||
      name.split('/').some((part) => part === '..' || part === '.')) return false;
  const mode = (Number(entry.header?.attr || 0) >>> 16) & 0o170000;
  if (mode === 0o120000) return false;
  return true;
}

async function downloadArchive(target, onProgress, signal) {
  let url = PIN.url;
  let response;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    response = null;
    {
      const requestOptions = { redirect: 'manual', signal, headers: { 'User-Agent': 'ChurchFlow-Desktop' } };
      const transports = [electronNet?.fetch ? (target) => electronNet.fetch(target, requestOptions) : null, (target) => fetch(target, requestOptions)].filter(Boolean);
      let transportError;
      for (const transport of transports) {
        try { response = await transport(url); transportError = null; break; }
        catch (error) { transportError = error; }
      }
      if (!response) {
        const detail = String(transportError?.message || transportError || 'network request failed').slice(0, 180);
        throw new Error('ChurchFlow could not download its verified AI engine. Check your internet connection, Windows proxy/firewall and access to github.com, then retry. Details: ' + detail);
      }
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const next = response.headers.get('location');
    if (!next) throw new Error('The official runtime download returned an invalid redirect.');
    const parsed = new URL(next, url);
    if (parsed.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(parsed.hostname)) {
      throw new Error('The runtime download redirected to an untrusted host. Installation was stopped.');
    }
    url = parsed.toString();
  }
  if (!response || !response.ok || !response.body) throw new Error('The official ChurchFlow AI runtime download failed.');
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared && declared !== PIN.size) throw new Error('The runtime archive size does not match the pinned official release.');
  const handle = await fsp.open(target, 'w');
  const hash = crypto.createHash('sha256');
  let received = 0;
  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > PIN.size) throw new Error('The runtime archive exceeded its verified size limit.');
      hash.update(value);
      await handle.write(Buffer.from(value));
      onProgress({ stage: 'download', status: 'Downloading verified ChurchFlow AI runtime', completed: received, total: PIN.size, percent: Math.floor(received / PIN.size * 100) });
    }
    await handle.sync();
  } finally {
    await handle.close();
  }
  const digest = hash.digest('hex');
  if (received !== PIN.size || digest !== PIN.sha256) {
    await fsp.rm(target, { force: true });
    throw new Error('The official runtime archive failed its size or SHA-256 verification. Nothing was installed.');
  }
}

async function extractRuntimeArchive(archivePath, destination, onProgress = () => {}, signal) {
  const unzipper = require('unzipper');
  const { pipeline, finished } = require('node:stream/promises');
  const { createWriteStream } = require('node:fs');
  const { Transform } = require('node:stream');
  const archiveStream = fs.createReadStream(archivePath);
  const parser = archiveStream.pipe(unzipper.Parse({ forceStream: true }));
  const seen = new Set();
  let uncompressed = 0;
  let extracted = 0;
  let hasExecutable = false;
  try {
    for await (const entry of parser) {
      if (signal?.aborted) throw new Error('ChurchFlow AI runtime installation was cancelled.');
      const rawName = String(entry.path || '').replace(/\\/g, '/');
      const normalizedName = entry.type === 'Directory' ? rawName.replace(/\/+$/, '') : rawName;
      const parts = normalizedName.split('/');
      const unixMode = (Number(entry.vars?.externalFileAttributes || 0) >>> 16) & 0o170000;
      if (!normalizedName || rawName.startsWith('/') || /^[a-zA-Z]:/.test(normalizedName) ||
          parts.some((part) => !part || part === '.' || part === '..' || part.includes(':') || /[. ]$/.test(part))) {
        entry.autodrain();
        throw new Error('The runtime archive contains an unsafe file path. Installation was stopped.');
      }
      if (entry.type === 'SymbolicLink' || unixMode === 0o120000 || !['File', 'Directory'].includes(entry.type)) {
        entry.autodrain();
        throw new Error('The runtime archive contains an unsupported link or entry type. Installation was stopped.');
      }
      const key = normalizedName.toLocaleLowerCase('en-US');
      if (seen.has(key)) {
        entry.autodrain();
        throw new Error('The runtime archive contains duplicate paths. Installation was stopped.');
      }
      seen.add(key);
      const size = Number(entry.vars?.uncompressedSize || 0);
      uncompressed += size;
      if (!Number.isSafeInteger(size) || size < 0 || uncompressed > 12 * 1024 * 1024 * 1024) {
        entry.autodrain();
        throw new Error('The runtime archive exceeds ChurchFlow’s extraction safety limit.');
      }
      const target = path.resolve(destination, ...parts);
      const relative = path.relative(destination, target);
      if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
        entry.autodrain();
        throw new Error('The runtime archive contains an unsafe destination path.');
      }
      if (entry.type === 'Directory') {
        await fsp.mkdir(target, { recursive: true });
        entry.autodrain();
        await finished(entry);
      } else {
        await fsp.mkdir(path.dirname(target), { recursive: true });
        const byteLimiter = new Transform({
          transform(chunk, _encoding, callback) {
            extracted += chunk.length;
            if (extracted > 12 * 1024 * 1024 * 1024) {
              callback(new Error('The runtime archive exceeds ChurchFlow’s extraction safety limit.'));
              return;
            }
            onProgress({ stage: 'extract', status: 'Installing verified runtime files', completed: extracted, total: Math.max(uncompressed, extracted), percent: 0 });
            callback(null, chunk);
          }
        });
        await pipeline(entry, byteLimiter, createWriteStream(target, { flags: 'wx' }), { signal });
        if (normalizedName === 'ollama.exe') hasExecutable = true;
      }
    }
  } catch (error) {
    parser.destroy();
    archiveStream.destroy();
    await finished(archiveStream).catch(() => {});
    throw error;
  }
  return { hasExecutable, extractedBytes: extracted, entryCount: seen.size };
}

async function installManagedRuntime(userData, onProgress = () => {}) {
  if (process.platform !== 'win32') throw new Error('The managed ChurchFlow AI runtime is currently supported on Windows only.');
  if (installBusy) throw new Error('ChurchFlow AI runtime setup is already running.');
  installBusy = true;
  installController = new AbortController();
  const p = paths(userData);
  try {
    await fsp.mkdir(p.root, { recursive: true });
    const available = await freeSpace(p.root);
    if (available < MIN_FREE_BYTES) throw new Error('At least 8 GB of free disk space is required before installing ChurchFlow AI.');
    if (fs.existsSync(p.executable)) return { installed: true, version: PIN.version };
    onProgress({ stage: 'preparing', status: 'Preparing the official ChurchFlow AI runtime download', completed: 0, total: PIN.size, percent: 0 });
    await downloadArchive(p.archive, onProgress, installController.signal);
    onProgress({ stage: 'verify', status: 'Runtime archive verified. Checking its contents…', completed: PIN.size, total: PIN.size, percent: 100 });
    await fsp.rm(p.staging, { recursive: true, force: true });
    await fsp.mkdir(p.staging, { recursive: true });
    onProgress({ stage: 'extract', status: 'Installing verified runtime files safely', completed: 0, total: 0, percent: 0 });
    const extracted = await extractRuntimeArchive(p.archive, p.staging, onProgress, installController.signal);
    if (!extracted.hasExecutable || !fs.existsSync(path.join(p.staging, 'ollama.exe'))) {
      throw new Error('The verified archive does not contain the expected runtime executable.');
    }
    await fsp.mkdir(path.dirname(p.runtime), { recursive: true });
    await fsp.rm(p.runtime, { recursive: true, force: true });
    await fsp.rename(p.staging, p.runtime);
    await fsp.mkdir(p.models, { recursive: true });
    await fsp.rm(p.archive, { force: true });
    onProgress({ stage: 'complete', status: 'ChurchFlow AI runtime installed and verified', completed: extracted.extractedBytes, total: extracted.extractedBytes, percent: 100 });
    return { installed: true, version: PIN.version };
  } catch (error) {
    await fsp.rm(p.staging, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(p.archive, { force: true }).catch(() => {});
    if (error?.name === 'AbortError' || installController?.signal.aborted) throw new Error('ChurchFlow AI runtime setup was cancelled. You can safely retry.');
    throw error;
  } finally {
    installBusy = false;
    installController = null;
  }
}

function cancelRuntimeInstall() {
  if (!installController) return { cancelled: false };
  installController.abort();
  return { cancelled: true };
}

async function startManagedRuntime(userData) {
  if (process.platform !== 'win32') return { available: false, message: 'Managed ChurchFlow AI runtime is currently supported on Windows only.' };
  const p = paths(userData);
  if (!fs.existsSync(p.executable)) return { available: false, installed: false, message: 'ChurchFlow AI runtime needs a one-time setup on this computer.' };
  if (child && child.exitCode === null && !child.killed) {
    const ready = await waitForHealth(8000);
    return ready ? { available: true, managed: true, version: PIN.version } : { available: false, installed: true, message: 'ChurchFlow AI runtime is starting. Try checking again shortly.' };
  }
  const env = { ...process.env, OLLAMA_HOST: '127.0.0.1:11434', OLLAMA_MODELS: p.models, OLLAMA_KEEP_ALIVE: '5m' };
  child = spawn(p.executable, ['serve'], { cwd: p.runtime, env, windowsHide: true, stdio: 'ignore' });
  child.once('error', () => { child = null; });
  child.once('exit', () => { child = null; });
  const ready = await waitForHealth(30000);
  if (ready) return { available: true, managed: true, version: PIN.version };
  if (child && child.exitCode === null) {
    try { child.kill(); } catch {}
  }
  child = null;
  return { available: false, installed: true, message: 'ChurchFlow AI runtime could not start. Retry the check or restart the app.' };
}

async function waitForHealth(timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!child || child.exitCode !== null) return false;
    try {
      const response = await fetch(ORIGIN + '/api/tags', { signal: AbortSignal.timeout(1500) });
      if (response.ok) return true;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

async function stopManagedRuntime() {
  const processToStop = child;
  child = null;
  if (!processToStop || processToStop.exitCode !== null) return;
  await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(() => {
      try { processToStop.kill(); } catch {}
      finish();
    }, 5000);
    processToStop.once('exit', finish);
    try { processToStop.kill(); } catch { finish(); }
  });
}

async function assertModelSpace(userData, modelId) {
  const model = require('./local-runtime.js').LOCAL_MODEL_CATALOG.find((item) => item.id === String(modelId || ''));
  if (!model) throw new Error('Choose the ChurchFlow-recommended AI model.');
  const p = paths(userData);
  const available = await freeSpace(p.models);
  const required = Math.ceil(model.sizeBytes * 1.2) + 1024 * 1024 * 1024;
  if (available < required) throw new Error('There is not enough free disk space for this AI model. Free up at least ' + (required / 1073741824).toFixed(1) + ' GB and retry.');
  return { availableBytes: available, requiredBytes: required };
}

async function getManagedRuntimeStatus(userData) {
  const p = paths(userData);
  const installed = fs.existsSync(p.executable);
  const running = Boolean(child && child.exitCode === null && !child.killed);
  return { supported: process.platform === 'win32', installed, running, version: installed ? PIN.version : null, downloadBytes: PIN.size, message: installed ? 'Managed runtime installed.' : 'ChurchFlow AI runtime needs setup.' };
}

module.exports = Object.freeze({ installManagedRuntime, cancelRuntimeInstall, startManagedRuntime, stopManagedRuntime, getManagedRuntimeStatus, assertModelSpace, safeZipEntry, extractRuntimeArchive, PIN });
