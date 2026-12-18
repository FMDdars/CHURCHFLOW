'use strict';
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');
const { createPowerPointBuffer } = require('../src/powerpoint-export.js');
const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const main = read('main.js');
const preload = read('preload.js');
const app = read('src/app.js');
const localRuntime = read('src/ai/local-runtime.js');
const server = read('supabase/functions/pro-ai-assistant/index.ts');

const buffer = createPowerPointBuffer({
  title: 'Sunday Worship & Thanksgiving',
  slides: [
    { title: 'Welcome', body: 'Welcome to worship.\nWe are glad you are here.' },
    { title: 'A Life of Gratitude', body: 'Remember the goodness of God.\nRespond with thanksgiving.' }
  ]
});
assert.ok(Buffer.isBuffer(buffer) && buffer.length > 1000, 'PowerPoint export must return a real ZIP-based PPTX buffer');
const zip = new AdmZip(buffer);
const entries = zip.getEntries().map((entry) => entry.entryName);
assert.ok(entries.includes('[Content_Types].xml'));
assert.ok(entries.includes('ppt/presentation.xml'));
assert.ok(entries.includes('ppt/slides/slide1.xml'));
assert.ok(entries.includes('ppt/slides/slide2.xml'));
assert.ok(entries.includes('ppt/slides/slide3.xml'));
const presentation = zip.readAsText('ppt/presentation.xml');
assert.equal((presentation.match(/<p:sldId /g) || []).length, 3, 'PowerPoint must include a cover slide plus all requested content slides');
const firstContent = zip.readAsText('ppt/slides/slide2.xml');
assert.ok(firstContent.includes('Welcome'));
assert.ok(firstContent.includes('Welcome to worship.'));
const cover = zip.readAsText('ppt/slides/slide1.xml');
assert.ok(cover.includes('Sunday Worship &amp; Thanksgiving'), 'XML text must be safely escaped');
assert.match(cover, /<p:transition spd="med" advClick="1"><p:fade\/>/);
for (const slideNumber of [2, 3]) {
  const xml = zip.readAsText(`ppt/slides/slide${slideNumber}.xml`);
  assert.match(xml, /<p:transition spd="med" advClick="1"><p:(fade|push|wipe|cover)/, 'Every slide must include a native PowerPoint transition');
}
assert.ok(zip.readAsText('ppt/slides/slide2.xml').includes('<p:push dir="l"/>'));
assert.ok(zip.readAsText('ppt/slides/slide3.xml').includes('<p:wipe dir="r"/>'));
assert.throws(() => createPowerPointBuffer({ title: '', slides: [{ title: 'A', body: 'B' }] }), /title/);
assert.throws(() => createPowerPointBuffer({ title: 'Too many', slides: Array.from({ length: 13 }, (_, i) => ({ title: 'Slide ' + i, body: 'Text' })) }), /1–12/);
assert.throws(() => createPowerPointBuffer({ title: 'Missing body', slides: [{ title: 'A', body: '' }] }), /Each PowerPoint slide/);
assert.ok(main.includes("checkProFeatureAccess('command-centre')") && main.includes("requireProAiAccess('ai-slide-designer')") && main.includes("createPowerPointBuffer({ title, slides })"), 'PowerPoint generation must be protected by either supported Pro AI entitlement and use the native generator');
assert.ok(main.includes("churchflow:ai-export-powerpoint"));
assert.ok(preload.includes("exportPowerPoint: (request) => ipcRenderer.invoke('churchflow:ai-export-powerpoint', request)"));
assert.ok(app.includes("tool: 'export_powerpoint', category: 'presentation'"));
assert.ok(app.includes("window.churchflowDesktop.exportPowerPoint({ title, slides })"));
assert.ok(app.includes('PowerPoint file export must be the only action'));
assert.ok(localRuntime.includes("item.tool === 'export_powerpoint'"));
assert.ok(server.includes('item.tool === "export_powerpoint"'));
assert.ok(server.includes('hasPowerPointExport && plan.actions.length !== 1'));
console.log('ChurchFlow AI PowerPoint export and integration tests passed.');
