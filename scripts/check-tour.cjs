'use strict';
// The tour promises that practice never reaches the audience or changes saved work.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('src/app.js'), tour = read('src/tour.js'), html = read('index.html');

for (const signature of [
  'function save() {', 'async function openDisplay() {', 'async function sendDisplays() {', 'async function startNdi() {',
  'function publishWebControllerState() {', 'async function refreshControllerPreview(){', 'const handleControllerCommand = async (command) => {'
]) {
  const start = app.indexOf(signature);
  assert(start >= 0, `Expected ${signature} in app.js`);
  assert.match(app.slice(start + signature.length), /^\s*if ?\(practiceMode\) ?return;/, `${signature} must stop first during practice`);
}
assert.match(app, /event\.key === 'churchflow-data' && !practiceMode/, 'Another window must not replace practice data.');
assert.match(read('src/service-automation.js'), /function enhanceAll\(\) \{[^}]*practiceMode\) return;/, 'Practice must not reach the service timer or history.');
assert(html.indexOf('src/app.js') < html.indexOf('src/tour.js'), 'The tour must load after app.js.');
assert(html.includes('src/tour.css'), 'The tour styles must be loaded.');

// Every control the tour points at must still exist.
const targets = [...tour.matchAll(/targets: \[([^\]]+)\](?!=)/g)].map((match) => match[1]).join();
for (const [, kind, name] of targets.matchAll(/'([#.])([\w-]+)/g)) {
  const attribute = kind === '#' ? `id="${name}"` : name;
  assert(html.includes(attribute) || app.includes(name), `Tour target ${kind}${name} no longer exists.`);
}
for (const label of ['Go live', 'Black screen', 'Clear interface', 'Open display', 'New service', 'Online lyrics']) {
  assert(html.includes(label), `The tour mentions "${label}", which is no longer on screen.`);
}
console.log('Tour checks passed.');
