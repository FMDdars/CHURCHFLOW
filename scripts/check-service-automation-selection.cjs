'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const app = fs.readFileSync('src/app.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const automation = fs.readFileSync('src/service-automation.js', 'utf8');
const css = fs.readFileSync('src/styles.css', 'utf8');

assert.match(html, /id="closeDisplay"[^>]*\bhidden\b/, 'Close display starts hidden before any audience display is open');
assert.match(app, /closeButton\.hidden\s*=\s*count\s*===\s*0/, 'Close display is hidden when the open-display count is zero');
assert.match(app, /closeButton\.disabled\s*=\s*displayOpenPending\s*\|\|\s*count\s*===\s*0/, 'Close display remains disabled while a display operation is pending or no display is open');
assert.match(automation, /controls\.hidden\s*=\s*serviceItem\s*!==\s*item/, 'Per-song timer, cue notes and timed cues are visible only on the selected service item');
assert.match(automation, /panel\.hidden\s*=\s*!allowed\s*\|\|\s*!item/, 'The service timer panel is hidden until a service item is selected');
assert.match(css, /service-item>\.service-automation-item\[hidden\]\{display:none!important\}/, 'Hidden per-song controls are not overridden by the grid layout');
console.log('PASS Close display is hidden until at least one audience display is open');
console.log('PASS Service automation controls appear only on the selected service item');
