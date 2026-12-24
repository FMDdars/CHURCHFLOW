'use strict';
const assert = require('node:assert/strict');
const unzipper = require('unzipper');
const { Readable } = require('node:stream');
const { createPowerPointBuffer } = require('../src/powerpoint-export.js');
const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const mainJs = read('main.js');
const preload = read('preload.js');
const app = read('src/app.js');
const localRuntimeSource = read('src/ai/local-runtime.js');
const localRuntime = require('../src/ai/local-runtime.js');
const server = read('supabase/functions/pro-ai-assistant/index.ts');

async function inspectZip(buffer) {
  const parser = Readable.from([buffer]).pipe(unzipper.Parse({ forceStream: true }));
  const files = new Map();
  for await (const entry of parser) {
    if (entry.type === 'Directory') {
      entry.autodrain();
      continue;
    }
    const chunks = [];
    for await (const chunk of entry) chunks.push(chunk);
    files.set(entry.path, Buffer.concat(chunks).toString('utf8'));
  }
  return files;
}

async function main() {
const buffer = createPowerPointBuffer({
  title: 'Sunday Worship & Thanksgiving',
  slides: [
    { title: 'Welcome', body: 'Welcome to worship.\nWe are glad you are here.' },
    { title: 'A Life of Gratitude', body: 'Remember the goodness of God.\nRespond with thanksgiving.' }
  ]
});
assert.ok(Buffer.isBuffer(buffer) && buffer.length > 1000, 'PowerPoint export must return a real ZIP-based PPTX buffer');
const zip = await inspectZip(buffer);
const entries = Array.from(zip.keys());
assert.ok(entries.includes('[Content_Types].xml'));
assert.ok(entries.includes('ppt/presentation.xml'));
assert.ok(entries.includes('ppt/slides/slide1.xml'));
assert.ok(entries.includes('ppt/slides/slide2.xml'));
assert.ok(entries.includes('ppt/slides/slide3.xml'));
const presentation = zip.get('ppt/presentation.xml');
assert.equal((presentation.match(/<p:sldId /g) || []).length, 3, 'PowerPoint must include a cover slide plus all requested content slides');
const firstContent = zip.get('ppt/slides/slide2.xml');
assert.ok(firstContent.includes('Welcome'));
assert.ok(firstContent.includes('Welcome to worship.'));
const cover = zip.get('ppt/slides/slide1.xml');
assert.ok(cover.includes('Sunday Worship &amp; Thanksgiving'), 'XML text must be safely escaped');
assert.match(cover, /<p:transition spd="med" advClick="1"><p:fade\/>/);
for (const slideNumber of [2, 3]) {
  const xml = zip.get(`ppt/slides/slide${slideNumber}.xml`);
  assert.match(xml, /<p:transition spd="med" advClick="1"><p:(fade|push|wipe|cover)/, 'Every slide must include a native PowerPoint transition');
}
assert.ok(zip.get('ppt/slides/slide2.xml').includes('<p:push dir="l"/>'));
assert.ok(zip.get('ppt/slides/slide3.xml').includes('<p:wipe dir="r"/>'));
const themedBuffer = createPowerPointBuffer({
  title: 'Community & Hope',
  design: { theme: 'forest' },
  slides: [{ title: 'Together', body: 'A community shaped by hope.' }]
});
const themedZip = await inspectZip(themedBuffer);
const themedCover = themedZip.get('ppt/slides/slide1.xml');
const themedContent = themedZip.get('ppt/slides/slide2.xml');
const themedTheme = themedZip.get('ppt/theme/theme1.xml');
assert.match(themedCover, /val="10251F"/, 'the selected theme must style the editable cover background');
assert.match(themedContent, /val="65D6A6"/, 'the selected theme must style editable slide accents');
assert.match(themedContent, /val="D6EEE3"/, 'the selected theme must style slide body text');
assert.match(themedTheme, /<a:accent1><a:srgbClr val="65D6A6"\/>/);
assert.throws(() => createPowerPointBuffer({ title: 'Unsafe theme', design: { theme: 'untrusted' }, slides: [{ title: 'A', body: 'B' }] }), /supported ChurchFlow PowerPoint theme/);
assert.equal(localRuntime.validatePlan('operator', {
  message: 'Create a forest-themed PowerPoint.',
  actions: [{ tool: 'export_powerpoint', title: 'Community & Hope', slides: [{ title: 'Together', body: 'A community shaped by hope.' }], design: { theme: 'forest' } }]
}).actions[0].design.theme, 'forest');
assert.throws(() => localRuntime.validatePlan('operator', {
  message: 'Unsupported theme',
  actions: [{ tool: 'export_powerpoint', title: 'Deck', slides: [{ title: 'A', body: 'B' }], design: { theme: 'untrusted' } }]
}), /unsupported or malformed/);
assert.throws(() => createPowerPointBuffer({ title: '', slides: [{ title: 'A', body: 'B' }] }), /title/);
assert.throws(() => createPowerPointBuffer({ title: 'Too many', slides: Array.from({ length: 13 }, (_, i) => ({ title: 'Slide ' + i, body: 'Text' })) }), /1–12/);
assert.throws(() => createPowerPointBuffer({ title: 'Missing body', slides: [{ title: 'A', body: '' }] }), /Each PowerPoint slide/);
assert.ok(mainJs.includes("checkProFeatureAccess('command-centre')") && mainJs.includes("requireProAiAccess('ai-slide-designer')") && mainJs.includes("createPowerPointBuffer({ title, slides, design: request?.design })"), 'PowerPoint generation must be protected by either supported Pro AI entitlement and use the native generator');
assert.ok(mainJs.includes("churchflow:ai-export-powerpoint"));
assert.ok(preload.includes("exportPowerPoint: (request) => ipcRenderer.invoke('churchflow:ai-export-powerpoint', request)"));
assert.ok(app.includes("tool: 'export_powerpoint', category: 'presentation'"));
assert.ok(app.includes("window.churchflowDesktop.exportPowerPoint({ title, slides, design: action.design })"));
assert.ok(app.includes('PowerPoint file export must be the only action'));
assert.ok(localRuntimeSource.includes("item.tool === 'export_powerpoint'"));
assert.ok(server.includes('item.tool === "export_powerpoint"'));
assert.ok(server.includes('hasPowerPointExport && plan.actions.length !== 1'));
assert.ok(server.includes('validDesign(item.design)'));
assert.ok(mainJs.includes('design: request?.design'));
console.log('ChurchFlow AI PowerPoint export and integration tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
