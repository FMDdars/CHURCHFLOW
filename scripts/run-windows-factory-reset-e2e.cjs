'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const executable = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(executable)) {
  throw new Error('Pass the path to the installed ChurchFlow.exe.');
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'churchflow-factory-reset-e2e-'));
const resultPath = path.join(root, 'result.json');
const userDataPath = path.join(root, 'user-data');
const cachePath = path.join(root, 'cache');
const env = {
  ...process.env,
  GITHUB_ACTIONS: 'true',
  CHURCHFLOW_FACTORY_RESET_E2E: '1',
  CHURCHFLOW_FACTORY_RESET_E2E_RESULT: resultPath,
  CHURCHFLOW_FACTORY_RESET_E2E_DATA_DIR: userDataPath,
  CHURCHFLOW_FACTORY_RESET_E2E_CACHE_DIR: cachePath
};
let appProcess;
let relaunchedProcessId = null;

function terminate(pid) {
  if (!Number.isInteger(Number(pid)) || Number(pid) <= 0) return;
  try { process.kill(Number(pid), 'SIGTERM'); } catch { /* already exited */ }
}

async function waitForResult(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(resultPath)) {
      try { return JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch { /* wait for complete JSON write */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('Timed out waiting for the packaged ChurchFlow factory reset to clear local data and relaunch.');
}

(async () => {
  try {
    appProcess = spawn(executable, ['--disable-gpu', '--no-sandbox'], {
      cwd: path.dirname(executable),
      env,
      detached: false,
      stdio: 'ignore',
      windowsHide: true,
      shell: false
    });
    await new Promise((resolve, reject) => {
      appProcess.once('spawn', resolve);
      appProcess.once('error', reject);
    });
    const result = await waitForResult();
    relaunchedProcessId = Number(result.processId) || null;
    if (result.status !== 'passed') {
      throw new Error('Factory reset verification failed: ' + JSON.stringify(result.checks || result));
    }
    for (const [name, passed] of Object.entries(result.checks || {})) {
      console.log((passed ? 'PASS ' : 'FAIL ') + name);
    }
    console.log('ChurchFlow packaged factory reset and automatic relaunch passed.');
  } finally {
    terminate(relaunchedProcessId);
    if (appProcess && appProcess.pid) terminate(appProcess.pid);
    await new Promise((resolve) => setTimeout(resolve, 700));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
})().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
