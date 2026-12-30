'use strict';
// Runs the real slide-navigation code from src/app.js against a minimal stand-in for the page.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8').replace(/\r\n/g, '\n');
const display = fs.readFileSync(path.join(root, 'display.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function between(start, end) {
  const from = app.indexOf(start);
  const to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'Could not find ' + start);
  return app.slice(from, to);
}

const source = [
  "let selected = 'song', slideIndex = 0, liveIndex = 0, liveItem = null, liveBlank = false, liveCleared = false, beforeBlack = null, sends = 0;",
  "const items = { song: { id: 'song', type: 'song', count: 4 }, notice: { id: 'notice', type: 'slide', count: 3 }, clip: { id: 'clip', type: 'media', mediaType: 'video', count: 1 } };",
  "const data = { lyricsLinesPerSlide: 3 }; const nodes = {}; let editingId = null;",
  between('function scrollSlideCardIntoView(list, card)', 'function renderSongSlideStrip(item)'),
  "const $ = (id) => nodes[id] || (nodes[id] = { dataset: {}, showModal() {} });",
  "const current = () => items[selected] || null; const slides = (item) => Array(item.count).fill('x');",
  "const render = () => {}, publishWebControllerState = () => {}, startBackgroundRefreshLoop = () => {}; const sendDisplays = async () => { sends += 1; };",
  'let programMediaVideo = { currentTime: 0, pause() {} };',
  between("$('#prevSlide').onclick", "$('#mediaPlayPause')"),
  between('function syncPreviewToLive()', 'const handleControllerCommand'),
  between('function displayBackdrop', 'async function syncDisplayWindow'),
  "let displayWindows = [], restoringLiveSession = false, nextDisplayNumber = 2, stored = '', opened = '', synced = 0; const practiceMode = false, ndiActive = false;",
  "const sessionStorage = { setItem: (key, value) => { stored = value; } }, window = { open: (url, name) => { opened = name; return url === '' ? stillOpenWindow : null; } }; let stillOpenWindow = null;",
  "const syncDisplayWindow = async () => { synced += 1; }, refreshDisplayRoutingControls = async () => {};",
  between('function trackDisplay', 'async function openDisplay()'),
  between('function setEditorHint', 'function lyricsProviderInfo'),
  "globalThis.t = { click: (id) => $(id).onclick(), playTo: (seconds) => { programMediaVideo.currentTime = seconds; }, video: () => ({ paused: Boolean(liveItem.paused), startAt: liveItem.startAt }), move: moveLiveSlide, scrollCard: scrollSlideCardIntoView, addItem, hint: () => $('#itemBody').placeholder, blank: blankDisplayPayload,",
  "  showOn: (display) => { stillOpenWindow = display; trackDisplay(display); }, remember: rememberLiveSession, kept: () => JSON.parse(stored), forgetDisplays: () => { displayWindows = []; }, restore: restoreLiveSession, opened: () => opened, synced: () => synced,",
  "  select: (id) => { selected = id; slideIndex = 0; }, state: () => ({ slideIndex, liveIndex, live: liveItem && liveItem.id, liveBlank, liveCleared, sends }) };"
].join('\n');
const context = vm.createContext({});
vm.runInContext(source, context);
const { t } = context;

(async () => {
  // With nothing live, Back does nothing and Next starts at the chosen slide instead of skipping it.
  await t.click('#prevSlide');
  assert.deepEqual([t.state().live, t.state().sends], [null, 0]);
  await t.click('#nextSlide');
  assert.deepEqual([t.state().live, t.state().liveIndex], ['song', 0]);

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

  // Preparing another item must not change the audience output, and arrows keep moving the live item, never the prepared one.
  const sends = t.state().sends;
  t.select('notice');
  assert.equal(t.state().sends, sends);
  await t.click('#prevSlide');
  assert.deepEqual([t.state().live, t.state().liveIndex, t.state().slideIndex], ['song', 2, 0]);
  await t.click('#nextSlide');
  assert.deepEqual([t.state().live, t.state().liveIndex, t.state().slideIndex], ['song', 3, 0]);

  // Black screen is a switch: it returns to the same live slide even while another item is selected.
  await t.click('#blackout'); await t.click('#blackout');
  assert.deepEqual([t.state().live, t.state().liveIndex, t.state().liveBlank], ['song', 3, false]);
  // It never reveals a slide the operator had already cleared.
  await t.click('#clearInterface'); await t.click('#blackout'); await t.click('#blackout');
  assert.deepEqual([t.state().liveBlank, t.state().liveCleared], [false, true]);
  // A video pauses during the black screen, then carries on from the same moment.
  t.select('clip'); await t.click('#goLive'); t.playTo(42);
  await t.click('#blackout');
  assert.equal(t.video().paused, true);
  await t.click('#blackout');
  assert.deepEqual({ ...t.video() }, { paused: false, startAt: 42 });
  assert.match(app, /shortcuts\?\.blackout\)\) \{\s+event\.preventDefault\(\); await setBlackScreen\(!liveBlank\);/, 'The keyboard shortcut must do the same as the Black screen button.');
  assert.match(app, /if\(command==='blackout'\)\{await setBlackScreen\(true\);return;\}/, 'A repeated tap on a phone must not turn the black screen off.');

  // Keep the active thumbnail visible without moving the outer workspace.
  const list = { scrollTop: 0, clientHeight: 100, getBoundingClientRect: () => ({ top: 10 }) };
  const card = { getBoundingClientRect: () => ({ top: 160, height: 40 }) };
  t.scrollCard(list, card);
  assert.equal(list.scrollTop, 90);
  const cardAbove = { getBoundingClientRect: () => ({ top: 100, height: 30 }) };
  list.scrollTop = 120;
  t.scrollCard(list, cardAbove);
  assert.equal(list.scrollTop, 90);
  assert.match(app, /const activeSlideIndex = liveItem\?\.id === item\.id \? liveIndex : slideIndex;/);
  assert.match(app, /scrollSlideCardIntoView\(list, activeCard\);/);
  // The operator can still see and prepare slides after clearing the audience screen.
  assert.match(app, /strip\.hidden = !item;/);
  // The confidence monitor needs the finished payload; a pending one cannot be sent and leaves the old slide up.
  assert.doesNotMatch(app, /postMessage\(confidenceDisplayPayload\(\)/);
  // Ctrl+R goes through reloadChurchFlow, which also works on a frozen page. The built-in Reload does not, and
  // Close (Ctrl+W) is too easy to press by mistake.
  assert.match(main, /setApplicationMenu\(\);\s+createWindow\(\);/);
  assert.doesNotMatch(main, /role: '(?:reload|forceReload|viewMenu|windowMenu|close)'/);
  assert.match(main, /accelerator: 'CmdOrCtrl\+R', click: reloadChurchFlow/);
  assert.match(main, /reloadOnShortcut\(mainWindow\.webContents\)/);
  assert.match(main, /reloadOnShortcut\(window\.webContents\)/);

  // A reload puts back exactly what was live and reconnects the audience window that is still open.
  await t.click('#goLive');
  const audience = { closed: false, __churchflowDisplayNumber: 1, addEventListener() {}, document: { querySelector: () => null } };
  t.showOn(audience);
  t.remember();
  const kept = t.kept();
  assert.deepEqual([kept.liveItem.id, kept.liveIndex, kept.liveBlank, kept.displays.length], [t.state().live, t.state().liveIndex, false, 1]);
  t.forgetDisplays();
  await t.restore(kept);
  assert.deepEqual([t.opened(), t.synced()], ['churchflow-display-1', 1]);
  assert.match(app, /sessionStorage\.removeItem\('churchflow-live-session'\)/, 'A slide that freezes the page must not come back on every reload.');

  // Lyrics have no background of their own, so NDI stays transparent; every frame tells the display what to put behind it.
  assert.match(app, /if \(!isSong && !backgroundDrawn\)/);
  assert.equal(app.match(/blank: false, backdrop: displayBackdrop\(route\.mode\)/g).length, 2);

  // Full-screen output hides behind black; lower thirds stay transparent for overlays.
  assert.equal(t.blank('full').backdrop, 'black');
  assert.equal(t.blank('lower-third').backdrop, 'transparent');
  assert.ok(!/route\.blank \? \{ type: 'renderImage', blank: true \}/.test(app), 'Every blank display update must choose a backdrop.');
  assert.match(display, /html\.blank-black\{background:#000!important\}/);
  assert.match(display, /setBlackBackdrop\(data\.backdrop === 'black'\)/);
  const reveals = display.match(/style\.visibility = 'visible'/g).length;
  assert.equal(display.match(/setBlackBackdrop\((?:false|data\.backdrop === 'black')\);\s+document\.body\.style\.visibility = 'visible'/g).length, reveals, 'Every reveal must choose its backdrop.');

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
