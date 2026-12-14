'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const actions = ['previous','next','blackout','clear','save','search','goLive','focus','first','last'];
for (const action of actions) assert.ok(app.includes(`shortcut${action[0].toUpperCase()}${action.slice(1)}`), `Missing shortcut control for ${action}`);
for (const id of ['shortcutPrevious','shortcutNext','shortcutBlackout','shortcutClear','shortcutSave','shortcutSearch','shortcutGoLive','shortcutFocus','shortcutFirst','shortcutLast']) {
  assert.ok(html.includes(`id="${id}"`), `Missing settings control ${id}`);
}
for (const key of ['ArrowRight','ArrowLeft','Escape','Ctrl+S','Ctrl+F','F5','F6','Home','End']) assert.ok(app.includes(`'${key}'`), `Missing default shortcut ${key}`);
assert.match(app, /event\.code === 'Space'/, 'Space must advance to the next slide');
assert.match(app, /editorOpen && event\.altKey/, 'Alt+Arrow navigation must work while editing');
assert.match(app, /shortcutMatches\(event, data\.shortcuts\?\.clear\)/, 'Clear Interface must have a configurable shortcut');
assert.match(app, /liveCleared = true; liveBlank = false/, 'Clear Interface must remain distinct from Black Screen');
assert.ok(app.includes("querySelectorAll('dialog[open]')"), 'Shortcuts must not intercept keys intended for open modal dialogs');
console.log('Passed configurable keyboard shortcut checks.');
