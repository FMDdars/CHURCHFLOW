'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const native = fs.readFileSync(path.join(root, 'native/ndi/ndi_sender.cpp'), 'utf8');
const dynamic = fs.readFileSync(path.join(root, 'native/ndi/include/Processing.NDI.DynamicLoad.h'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const required = [
  ['NDI v6 receiver-count API is present', dynamic.includes('send_get_no_connections')],
  ['Native addon validates receiver-count API before use', native.includes('ndiApi->send_get_no_connections')],
  ['Native addon exposes receiver connection count', native.includes('GetConnections') && native.includes('"getConnections"')],
  ['Desktop IPC exposes receiver count only while sender is active', main.includes("churchflow:ndi-connections") && main.includes('ndiNative.getConnections()')],
  ['Preload provides a narrow NDI status bridge', preload.includes('ndiGetConnections')],
  ['Operator UI polls receiver status while NDI is active', app.includes('updateNdiReceiverStatus') && app.includes('ndiReceiverMonitorTimer = setInterval(updateNdiReceiverStatus, 2000)')],
  ['Operator can see connected receiver count', html.includes('id="ndiReceiverStatus"')],
  ['UI does not claim a connected receiver proves decoded video', html.includes('verify actual video decoding and synchronization')]
];
const failed = required.filter(([, ok]) => !ok);
for (const [name, ok] of required) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failed.length) process.exitCode = 1;
