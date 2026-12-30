'use strict';

const fs = require('node:fs');
const path = require('node:path');
const account = fs.readFileSync(path.join(__dirname, '..', 'website', 'account.js'), 'utf8').replace(/\r\n/g, '\n');

const accountHtml = fs.readFileSync(path.join(__dirname, '..', 'website', 'account.html'), 'utf8');
const marker = 'document.getElementById("downloadPro").addEventListener("click"';
const start = account.indexOf(marker);
const end = account.indexOf("\n});", start);
if (start < 0 || end <= start) {
  console.error('FAIL: could not locate the complete Pro download click handler');
  process.exit(1);
}
const handler = account.slice(start, end);
const verified = handler.indexOf('const verifiedParts = []');
const writer = handler.indexOf('fileHandle.createWritable()');
const checks = [
  ['Account page clearly discloses that the current Windows installer is unsigned', /current Windows installer is not digitally signed yet/.test(accountHtml)],
  ['Account page does not present integrity checks as a malware scan or publisher signature', /does not replace a publisher signature or a malware scan/.test(accountHtml)],
  ['Native save picker opens directly from the download click', /window\.showSaveFilePicker\(/.test(handler)],
  ['All installer parts are fetched and verified before writing begins', verified >= 0 && writer > verified && handler.indexOf('fetchVerifiedDownloadPart(part') < writer],
  ['Total installer size is checked before opening the file', handler.indexOf('verifiedSize !== data.totalBytes') > verified && handler.indexOf('verifiedSize !== data.totalBytes') < writer],
  ['Verified chunks are written to disk', /await writable\.write\(part\)/.test(handler)],
  ['Browsers without save picker retain the Blob fallback', /new Blob\(verifiedParts/.test(handler) && /link\.click\(\)/.test(handler)],
  ['Failed writes abort partial output', /await writable\.abort\(\)/.test(handler) && /Download cancelled/.test(handler)]
];
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
else console.log('ChurchFlow Pro download integrity checks passed.');
