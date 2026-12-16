'use strict';

const fs = require('node:fs');
const path = require('node:path');
const account = fs.readFileSync(path.join(__dirname, '..', 'website', 'account.js'), 'utf8');

const start = account.indexOf('document.getElementById("downloadPro").addEventListener("click"');
const end = account.indexOf('\n\nasync function start()', start);
const handler = start >= 0 && end > start ? account.slice(start, end) : '';

const checks = [
  ['Native save picker is opened directly from the download click', /window\.showSaveFilePicker\(/.test(handler) && handler.indexOf('showSaveFilePicker(') < handler.indexOf('await supabase.functions.invoke')],
  ['Installer parts are SHA-256 verified before being written', /fetchVerifiedDownloadPart\(part/.test(handler) && /await writable\.write\(bytes\)/.test(handler)],
  ['Large installers are streamed to disk when supported', /fileHandle\.createWritable\(\)/.test(handler) && /await writable\.write\(bytes\)/.test(handler)],
  ['Browsers without the save picker retain the Blob fallback', /new Blob\(chunks/.test(handler) && /link\.click\(\)/.test(handler)],
  ['Edge Function errors are translated into useful messages', /getFunctionErrorMessage\(error, data, "Your download could not be prepared\."\)/.test(handler)],
  ['Cancelled or failed writes abort partial installer output', /await writable\.abort\(\)/.test(handler) && /Download cancelled/.test(handler)]
];

const failures = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failures.length) process.exitCode = 1;
else console.log('ChurchFlow Pro account download checks passed.');
