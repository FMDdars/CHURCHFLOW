'use strict';

const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pro-live-captions.js'), 'utf8');

const checks = [
  ['microphone capture requires explicit consent', /!consent\.checked/],
  ['consent is disabled while a recording session is active', /consent\.disabled = Boolean\(recorder\)/],
  ['a stopped recording clears consent for the next session', /consent\.checked = false/],
  ['microphone capture requests audio only', /audio:\s*\{/],
  ['video capture is explicitly disabled', /video:\s*false/],
  ['audio is sent in bounded five-second recorder chunks', /recorder\.start\(5000\)/],
  ['caption capture is stopped when the window closes', /beforeunload[\s\S]*?stop\(\)/]
];

const failures = checks.filter(([, pattern]) => !pattern.test(source));
if (failures.length) {
  for (const [label] of failures) console.error('FAIL:', label);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow live-caption consent and microphone checks passed.');
}
