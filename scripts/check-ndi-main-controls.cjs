'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');

assert.match(html, /<span id="ndiMainIndicator"[^>]*>NDI off<\/span>/,
  'The main interface must show a nearby NDI state indicator.');
assert.match(html, /id="startNdi"[^>]*>Start NDI<\/button>/,
  'The main interface must provide a Start NDI control while stopped.');
assert.match(html, /id="stopNdi"[^>]*hidden[^>]*>Stop NDI<\/button>/,
  'Stop NDI must be hidden until output is active.');
assert.match(app, /function syncNdiMainControls\(\)[\s\S]*?startButton\.hidden = ndiActive[\s\S]*?stopButton\.hidden = !ndiActive[\s\S]*?indicator\.classList\.toggle\('is-active', ndiActive\)/,
  'Main controls and indicator must follow the actual NDI active state.');
assert.match(app, /async function startNdi\(\) \{[\s\S]*?if \(practiceMode\) return;[\s\S]*?if \(ndiActive\) return;/,
  'Practice mode must block NDI startup and repeated start requests must not create duplicate sessions.');
assert.match(app, /ndiActive = true;\s*syncNdiMainControls\(\)/,
  'Successful NDI start must reveal Stop NDI and enable the indicator.');
assert.match(app, /ndiActive = false;\s*syncNdiMainControls\(\)/,
  'NDI start failure must restore Start NDI and disable the indicator.');
assert.match(css, /\.ndi-main-indicator\.is-active::before/,
  'The active indicator must have a distinct enabled visual state.');

console.log('NDI main controls and active-state indicator checks passed.');
