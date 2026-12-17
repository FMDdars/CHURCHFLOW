'use strict';

const fs = require('node:fs');
const path = require('node:path');
const account = fs.readFileSync(path.join(__dirname, '..', 'website', 'account.js'), 'utf8').replace(/\\r\\n/g, '\\n');

const marker = 'document.getElementById("downloadPro").addEventListener("click"';
const start = account.indexOf(marker);
const end = account.indexOf('\n\nasync function start()', start);
if (start < 0 || end <= start) {
  console.error('FAIL: could not locate the complete Pro download click handler');
  process.exit(1);
}
const handler = account.slice(start, end);
const checks = [
  ['Native save picker opens directly from the download click', /window\.showSaveFilePicker\(/.test(handler) && handler.indexOf('showSaveFilePicker(') < handler.indexOf('await supabase.functions.invoke')],
  ['Installer parts are SHA-256 verified before writing', /fetchVerifiedDownloadPart\(part/.test(handler) && /await writable\.write\(bytes\)/.test(handler)],
  ['Large installers stream to disk when supported', /fileHandle\.createWritable\(\)/.test(handler) && /await writable\.write\(bytes\)/.test(handler)],
  ['Browsers without save picker retain the Blob fallback', /new Blob\(chunks/.test(handler) && /link\.click\(\)/.test(handler)],
  ['Edge Function errors are translated safely', /getFunctionErrorMessage\(error, data, "Your download could not be prepared\."/i.test(handler)],
  ['Cancelled or failed writes abort partial output', /await writable\.abort\(\)/.test(handler) && /Download cancelled/.test(handler)]
];
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
else console.log('ChurchFlow Pro account download checks passed.');
