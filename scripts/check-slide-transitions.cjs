'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const display = fs.readFileSync(path.join(root, 'display.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

const required = [
  ['fade transition styling', /transition-fade/.test(display)],
  ['left and right slide transitions', /transition-slide-left/.test(display) && /transition-slide-right/.test(display)],
  ['zoom transition styling', /transition-zoom/.test(display)],
  ['reduced-motion support', /prefers-reduced-motion:\s*reduce/.test(display) && /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/.test(display)],
  ['transition allowlist', /\['fade', 'slide-left', 'slide-right', 'zoom'\]\.includes\(data\.transition\)/.test(display)],
  ['display synchronization transition', /transition:\s*'fade'/.test(app)],
  ['blank output clears prior frames', /data\.blank[\s\S]{0,220}querySelectorAll\('body > img'\)/.test(display)]
];
const failures = required.filter(([, passed]) => !passed).map(([name]) => name);
if (failures.length) {
  console.error('Slide transition checks failed:', failures.join(', '));
  process.exitCode = 1;
} else {
  console.log('Slide transition checks passed.');
}
