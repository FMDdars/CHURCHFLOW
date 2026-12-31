'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = (path) => fs.readFileSync(path, 'utf8');

const html = read('index.html');
const app = read('src/app.js');
const controllerHtml = read('src/controller.html');
const controllerJs = read('src/controller.js');
const main = read('main.js');
const standard = read('website/index.html');
const pro = read('website/pro.html');

// Display management keeps a single Open button, a Close button, a live count and a plus button.
assert.match(app, /function syncDisplayOpenLabels\(\)/);
assert.match(app, /function closeDisplay\(\)/);
assert.match(app, /count \+ \(count === 1 \? ' display open' : ' displays open'\)/);
assert.match(html, /id="displayCount"/);
assert.match(html, /id="closeDisplay"/);
assert.match(html, /id="addDisplay"/);
assert.match(app, /let nextDisplayNumber = 1/);
assert.match(app, /const displayNumber = nextDisplayNumber/);
assert.match(app, /nextDisplayNumber = displayNumber \+ 1/);
assert.match(app, /display\.__churchflowDisplayNumber = displayNumber/);
assert.match(app, /display\.addEventListener\('pagehide'/);
assert.match(app, /display\.__churchflowDisplayNumber \|\| index \+ 1/);

// Standard NDI access and visible slide-preview controls must not be hidden in Pro Studio or Settings.
assert.match(html, /id="startNdi"/);
assert.match(html, /id="stopNdi"/);
assert.doesNotMatch(html, /data-pro-target="#ndiCard"/);
assert.match(html, /id="slideZoomRange"[\s\S]*?type="range"/);
assert.match(app, /\$\('#slideZoomRange'\)\?\.addEventListener\('input'/);
assert.match(app, /function setSlidePreviewZoom\(nextValue\)/);
assert.match(app, /churchflow-slide-preview-zoom/);
assert.match(app, /--slide-card-min-width/);
assert.match(standard, /data-standard-feature="ndi-output"/);
const ndiStartHandler = main.slice(main.indexOf("ipcMain.handle('churchflow:ndi-start'"), main.indexOf("ipcMain.handle('churchflow:ndi-frame'"));
assert.ok(ndiStartHandler && !/requirePro|checkProFeatureAccess/.test(ndiStartHandler), 'NDI sender must remain available to Standard users.');

// Global lyric styling lives in Settings > Lyrics display, never in Edit Selected Song.
const editor = html.match(/<section id="inlineSongEditor"[\s\S]*?<\/section>/)?.[0] || '';
const lyricsSettings = html.match(/<summary><h3>Lyrics display<\/h3>[\s\S]*?<\/details>/)?.[0] || '';
assert.ok(editor && lyricsSettings, 'Song editor and Lyrics display settings must both exist.');
const styleIds = ['lyricsFontFamily', 'lyricsFontSize', 'lyricsFontColor', 'lyricsOutlineColor', 'lyricsOutlineWidth', 'lyricsTextAlign', 'lyricsVerticalPosition', 'lyricsHorizontalPosition', 'lyricsBold', 'lyricsItalic'];
for (const id of styleIds) {
  assert.ok(lyricsSettings.includes('id="' + id + '"'), id + ' must be in Lyrics display settings.');
  assert.ok(!editor.includes('id="' + id + '"'), id + ' must not appear in Edit Selected Song.');
}
assert.match(lyricsSettings, /Default style for all lyrics/);
assert.match(lyricsSettings, /settings apply to every song, including songs already in your library/i);
assert.match(app, /lyricsStyle: \{ fontFamily: 'Arial', fontSize: 62/);
assert.match(app, /stored\.items\.find\(\(item\) => item\?\.type === 'song' && item\.lyricsStyle/);
assert.match(app, /outlineColor:[^,]+,outlineWidth:/);
assert.match(app, /strokeText\(line/);
assert.match(app, /function getLyricsStyle\(\)\s*\{\s*const style=data\.lyricsStyle/);
assert.doesNotMatch(app, /function getLyricsStyle\(item\)/);
assert.match(app, /getLyricsStyle\(item\)/, 'All song rendering must use the single shared lyrics style.');
assert.match(app, /function readLyricsDisplayStyleSettings\(\)/);
assert.match(app, /async function saveLyricsDisplayStyleSettings\(\)/);
assert.match(app, /data\.lyricsStyle = readLyricsDisplayStyleSettings\(\)/);
assert.ok(app.includes("$('#lyricsStyleSave')?.addEventListener('click', saveLyricsDisplayStyleSettings)"), 'The Save changes button must call the explicit save handler.');
assert.match(app, /Saved\. The new style has been applied to audience displays\./);
assert.match(app, /Could not update audience lyrics styling:/);
assert.doesNotMatch(app, /editingLyricsStyle|readInlineLyricsStyle|updateInlineLyricsStyle/);

// The LAN Web Controller edits song text only; it points to the shared desktop style.
assert.match(controllerHtml, /Lyrics appearance is managed on the ChurchFlow computer under Settings/);
for (const legacyId of ['remoteFontFamily', 'remoteFontSize', 'remoteFontColor', 'remoteTextAlign', 'remoteVerticalPosition', 'remoteHorizontalPosition', 'remoteBold', 'remoteItalic']) {
  assert.ok(!controllerHtml.includes('id="' + legacyId + '"'), legacyId + ' must not remain as a per-song setting.');
  assert.ok(!controllerJs.includes(legacyId), legacyId + ' must not be read by the Web Controller.');
}
assert.doesNotMatch(controllerJs, /selectedSongStyle|updateStyleLabels/);
assert.match(controllerJs, /JSON\.stringify\(\{id:selectedSongId,title:\$\('#remoteSongTitle'\)\.value,body:\$\('#remoteSongBody'\)\.value\}\)/);
assert.match(main, /type: 'song-save', id, title, body: lyrics \}/);
assert.doesNotMatch(main, /lyricsStyle: payload\.lyricsStyle/);

// Keep marketing descriptions compact enough to scan quickly.
const standardCards = [...standard.matchAll(/data-standard-feature="[^"]+"[\s\S]*?<p>([\s\S]*?)<\/p>/g)];
assert.equal(standardCards.length, 14, 'All Standard feature cards must remain present.');
for (const match of standardCards) {
  const description = match[1].replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
  assert.ok(description.length <= 125, 'Standard feature description is too long: ' + description);
}
const proCards = [...pro.matchAll(/<article class="pro-category-card"[\s\S]*?<p>([\s\S]*?)<\/p>([\s\S]*?)<\/article>/g)];
assert.equal(proCards.length, 25, 'All 25 individually listed Pro features must remain present.');
for (const match of proCards) {
  const description = match[1].replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
  assert.ok(description.length <= 150, 'Pro feature description is too long: ' + description);
  assert.ok(!/<ul|capability-note/.test(match[2]), 'Pro feature cards should not contain long secondary detail lists.');
}
assert.doesNotMatch(pro, /Ollama must be installed separately|explicit model selection and download controls/i);
console.log('Display numbering, global lyrics styling and concise website feature checks passed.');
