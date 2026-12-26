'use strict';
// Practice must never reach the audience or change saved work, and both tours must match what is on screen.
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
  assert(html.includes(attribute) || app.includes(name) || tour.includes(`.id = '${name}'`), `Tour target ${kind}${name} no longer exists.`);
}
for (const [, control] of tour.matchAll(/settingsStep\('#([\w-]+)'\)/g)) assert(html.includes(`id="${control}"`), `Setup step control #${control} no longer exists.`);
for (const [, panel] of tour.matchAll(/proTool\('([\w-]+)'\)/g)) assert(html.includes(`data-pro-target="#${panel}"`), `Pro Studio no longer opens #${panel}.`);
for (const label of [
  'Go live', 'Black screen', 'Clear interface', 'Open display', 'New service', 'Online lyrics', 'Upload default background', 'Import PowerPoint / PDF',
  'Web Controller', 'Enable Wi-Fi controller', 'Disable controller', 'Paired devices and operator sessions', 'Activate this computer', 'Pro Studio', 'Operator roles', 'Church branding', 'Back up now'
]) {
  assert(html.includes(label), `The tour mentions "${label}", which is no longer on screen.`);
}

// The setup tour sends people to the website's church team section, where every role must be offered.
const accountPage = read('website/account.html'), accountScript = read('website/account.js');
for (const label of ['Church team', 'Create church team', 'Create invitation link']) assert(accountPage.includes(label), `The account page no longer shows "${label}".`);
const roleMenu = accountScript.match(/role\.innerHTML = '([^']+)'/)?.[1] || '';
for (const role of ['operator', 'pastor', 'admin']) {
  assert(accountPage.includes(`<option value="${role}">`), `Invitations must offer the ${role} role.`);
  assert(roleMenu.includes(`value="${role}"`), `The member role menu must offer ${role}.`);
}
assert(accountScript.includes('manage.hidden = !["owner", "admin"].includes(team.role);'), 'Only owners and administrators may see team management.');
console.log('Tour checks passed.');
