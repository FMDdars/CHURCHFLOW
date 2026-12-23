'use strict';
// Runs the real slide-navigation code from src/app.js against a minimal stand-in for the page.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8').replace(/\r\n/g, '\n');
const display = fs.readFileSync(path.join(root, 'display.html'), 'utf8');

function between(start, end) {
  const from = app.indexOf(start);
  const to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'Could not find ' + start);
  return app.slice(from, to);
}

const source = [
  "let selected = 'song', slideIndex = 0, liveIndex = 0, liveItem = null, liveBlank = false, liveCleared = false, sends = 0;",
  "const items = { song: { id: 'song', type: 'song', count: 4 }, notice: { id: 'notice', type: 'slide', count: 3 } };",
  "const data = { lyricsLinesPerSlide: 3 }; const nodes = {}; let editingId = null;",
  "const $ = (id) => nodes[id] || (nodes[id] = { dataset: {}, showModal() {} });",
  "const current = () => items[selected] || null; const slides = (item) => Array(item.count).fill('x');",
  "const render = () => {}, publishWebControllerState = () => {}, startBackgroundRefreshLoop = () => {}; const sendDisplays = async () => { sends += 1; };",
  'let programMediaVideo = null;',
  between("$('#prevSlide').onclick", "$('#clearInterface').onclick"),
  between("$('#blackout').onclick", "$('#mediaPlayPause')"),
  between('function syncPreviewToLive()', 'const handleControllerCommand'),
  between('function blankDisplayPayload', 'async function syncDisplayWindow'),
  between('function setEditorHint', 'function lyricsProviderInfo'),
  "globalThis.t = { click: (id) => $(id).onclick(), move: moveLiveSlide, addItem, hint: () => $('#itemBody').placeholder, blank: blankDisplayPayload,",
  "  select: (id) => { selected = id; slideIndex = 0; }, state: () => ({ slideIndex, liveIndex, live: liveItem && liveItem.id, liveBlank, sends }) };"
].join('\n');
const context = vm.createContext({});
vm.runInContext(source, context);
const { t } = context;

(async () => {
  // Both on-screen arrows move the live lyric slide.
  await t.click('#nextSlide'); await t.click('#nextSlide');
  assert.equal(t.state().liveIndex, 2);
  await t.click('#prevSlide');
  assert.equal(t.state().liveIndex, 1);

  // Keyboard/controller movement keeps the preview in step, so Go live restores the same slide.
  await t.move(1); await t.move(1);
  assert.equal(t.state().slideIndex, 3);
  await t.click('#blackout');
  assert.equal(t.state().liveBlank, true);
  await t.click('#goLive');
  assert.equal(t.state().liveIndex, 3);
  assert.equal(t.state().liveBlank, false);

  // Preparing another item must not change the audience output, and arrows leave its preview alone.
  t.select('notice');
  const sends = t.state().sends;
  await t.click('#nextSlide'); await t.click('#prevSlide'); await t.click('#nextSlide');
  assert.equal(t.state().sends, sends);
  await t.move(-1);
  assert.deepEqual([t.state().live, t.state().liveIndex, t.state().slideIndex], ['song', 2, 1]);

  // The first slide of a song that is not live stays private when the previous arrow is pressed.
  t.select('song');
  const before = t.state().sends;
  await t.click('#prevSlide');
  assert.equal(t.state().sends, before);

  // Full-screen output hides behind black; lower thirds stay transparent for overlays.
  assert.equal(t.blank('full').backdrop, 'black');
  assert.equal(t.blank('lower-third').backdrop, 'transparent');
  assert.ok(!/route\.blank \? \{ type: 'renderImage', blank: true \}/.test(app), 'Every blank display update must choose a backdrop.');
  assert.match(display, /html\.blank-black\{background:#000!important\}/);
  assert.match(display, /setBlackBackdrop\(data\.backdrop === 'black'\)/);
  const reveals = display.match(/style\.visibility = 'visible'/g).length;
  assert.equal(display.match(/setBlackBackdrop\(false\);\s+document\.body\.style\.visibility = 'visible'/g).length, reveals, 'Every reveal must remove the black backdrop.');

  t.addItem('song');
  assert.match(t.hint(), /up to 3 lines/); assert.doesNotMatch(t.hint(), /---/);
  t.addItem('slide');
  assert.match(t.hint(), /---/);

  // Anything listed in the library can be put back into the service order.
  assert.match(app, /\['song', 'slide', 'presentation', 'media'\]\.includes\(item\.type\)/);
  console.log('Live navigation, black screen and library checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });

// The tour practises these same controls.
require('./check-tour.cjs');
