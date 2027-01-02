#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? '' : process.argv[i + 1]; };
const summary = (value) => { if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, value + '\n', 'utf8'); };
async function main() {
  if (process.platform !== 'win32') throw new Error('This genuine NSIS updater test must run on Windows.');
  const previousInstaller = path.resolve(arg('--previous-installer'));
  const candidateInstaller = path.resolve(arg('--candidate-installer'));
  const installDirectory = path.resolve(arg('--install-directory'));
  if (!fs.existsSync(previousInstaller) || !fs.existsSync(candidateInstaller) || !arg('--install-directory')) throw new Error('Missing installer or installation directory arguments.');
  const match = path.basename(candidateInstaller).match(/^ChurchFlow-Setup-(\d+\.\d+\.\d+)-x64\.exe$/i);
  if (!match) throw new Error('Candidate installer filename does not contain a valid version.');
  const candidateVersion = match[1];
  const resultDirectory = path.join(os.tmpdir(), 'churchflow-updater-e2e-' + process.pid);
  const resultPath = path.join(resultDirectory, 'result.json');
  const diagnosticPath = resultPath + '.log';
  await fsp.mkdir(resultDirectory, { recursive: true });
  await fsp.rm(installDirectory, { recursive: true, force: true });
  await fsp.mkdir(installDirectory, { recursive: true });
  const installed = spawnSync(previousInstaller, ['/S', '/D=' + installDirectory], { windowsHide: true, encoding: 'utf8', timeout: 180000 });
  if (installed.error) throw installed.error;
  if (installed.status !== 0) throw new Error('Previous NSIS install failed: ' + (installed.stderr || installed.stdout || installed.status));
  const executable = path.join(installDirectory, 'ChurchFlow.exe');
  if (!fs.existsSync(executable)) throw new Error('Previous release did not install at expected path.');
  const digest = crypto.createHash('sha512').update(await fsp.readFile(candidateInstaller)).digest('base64');
  const size = fs.statSync(candidateInstaller).size;
  const name = path.basename(candidateInstaller);
  const metadata = ['version: ' + candidateVersion, 'files:', '  - url: ' + name, '    sha512: ' + digest, '    size: ' + size, 'path: ' + name, 'sha512: ' + digest, "releaseDate: '" + new Date().toISOString() + "'", ''].join('\n');
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/latest.yml') { response.writeHead(200, { 'content-type': 'text/yaml', 'cache-control': 'no-store' }); response.end(metadata); return; }
    if (pathname === '/' + name) { response.writeHead(200, { 'content-type': 'application/x-msdownload', 'content-length': size }); fs.createReadStream(candidateInstaller).pipe(response); return; }
    response.writeHead(404); response.end('Not found');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const child = spawn(executable, ['--disable-gpu', '--no-sandbox'], {
    cwd: installDirectory, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, GITHUB_ACTIONS: 'true', CHURCHFLOW_UPDATER_E2E: '1', CHURCHFLOW_UPDATER_E2E_FEED_URL: 'http://127.0.0.1:' + server.address().port + '/', CHURCHFLOW_UPDATER_E2E_RESULT: resultPath }
  });
  child.on('exit', (code, signal) => console.log('Original ChurchFlow process exited:', { code, signal }));
  try {
    const started = Date.now();
    let result;
    while (Date.now() - started < 480000) {
      if (fs.existsSync(resultPath)) { result = JSON.parse(await fsp.readFile(resultPath, 'utf8')); break; }
      if (child.exitCode !== null && child.exitCode !== 0) throw new Error('Old ChurchFlow process exited with code ' + child.exitCode + ' before the updater reported a result.');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    if (!result) {
      const diagnostics = fs.existsSync(diagnosticPath) ? await fsp.readFile(diagnosticPath, 'utf8') : 'No updater diagnostic log was created.';
      throw new Error('Timed out waiting for the updated app to relaunch and report success. Updater diagnostics:\n' + diagnostics);
    }
    if (result.status !== 'passed' || result.updatedVersion !== candidateVersion || !result.sameInstallDirectory || !result.userDataPreserved) throw new Error('Updater validation failed: ' + JSON.stringify(result));
    const message = 'Genuine in-app updater E2E passed: ' + result.previousVersion + ' -> ' + result.updatedVersion + '; electron-updater downloaded and verified the candidate, installed silently, relaunched from the same directory, and preserved user data.';
    console.log(message); console.log(JSON.stringify(result, null, 2)); summary(message);
    if (Number.isInteger(result.updatedProcessId) && result.updatedProcessId > 0) spawnSync('taskkill', ['/PID', String(result.updatedProcessId), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); summary('\n```json\n' + JSON.stringify(result, null, 2) + '\n```\n');
  } finally { server.close(); child.kill(); }
}
main().catch(error => { const message = 'ChurchFlow genuine in-app updater E2E failed: ' + (error.stack || error.message || error); console.error(message); summary(message); process.exitCode = 1; });
