'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const start = source.indexOf('function normalize(');
const end = source.indexOf('\nfunction renderLibrary()', start);
assert.ok(start >= 0 && end > start, 'Song search functions must remain available in app.js');

const searchApi = new Function(`${source.slice(start, end)}\nreturn { normalize, editDistance, searchScore };`)();
const song = {
  title: 'Great Is Thy Faithfulness',
  body: 'There is no shadow of turning with Thee\\nThou changest not, Thy compassions, they fail not'
};

const cases = [
  ['partial phrase', 'great faithfulness'],
  ['omitted title words', 'great faithfulness'],
  ['reordered title words', 'faithfulness great'],
  ['title spelling variation', 'faithfullness'],
  ['capitalization and punctuation', 'GREAT, IS—THY faithfulness!'],
  ['fuzzy lyric word', 'shdow'],
  ['partial lyric phrase', 'no shadow turning']
];

for (const [label, query] of cases) {
  assert.ok(searchApi.searchScore(song, query) > 0, `Expected a match for ${label}: ${query}`);
}

assert.equal(searchApi.normalize('  GREAT—Is   Thy! '), 'great is thy');
assert.ok(searchApi.editDistance('faithfullness', 'faithfulness') <= 1);
console.log(`Passed ${cases.length} song-search acceptance cases.`);
assert.ok(cases.every(([label, query]) => searchApi.searchScore(song, query) >= 75),
  'Every supported title/lyric variation should rank as a strong match');

// Guard the core multitasking contract against regressions in each save path.
const inlineSaveStart = source.indexOf("$('#saveInlineSongEdit').onclick");
const inlineSaveEnd = source.indexOf("$('#addSlide').onclick", inlineSaveStart);
assert.ok(inlineSaveStart >= 0 && inlineSaveEnd > inlineSaveStart, 'Inline song save handler must exist');
const inlineSave = source.slice(inlineSaveStart, inlineSaveEnd);
assert.doesNotMatch(inlineSave, /liveItem\s*=|sendDisplays\s*\(/,
  'Saving inline edits must not replace or transmit the live snapshot');

const dialogSaveStart = source.indexOf("$('#saveItem').onclick");
const dialogSaveEnd = source.indexOf("$('#prevSlide').onclick", dialogSaveStart);
assert.ok(dialogSaveStart >= 0 && dialogSaveEnd > dialogSaveStart, 'Dialog save handler must exist');
const dialogSave = source.slice(dialogSaveStart, dialogSaveEnd);
assert.doesNotMatch(dialogSave, /liveItem\s*=|sendDisplays\s*\(/,
  'Saving dialog edits must not replace or transmit the live snapshot');
const remoteSaveStart = source.indexOf("command.type==='song-save'");
const remoteSaveEnd = source.indexOf("command.type==='online-search'", remoteSaveStart);
assert.ok(remoteSaveStart >= 0 && remoteSaveEnd > remoteSaveStart, 'Remote song-save handler must exist');
const remoteSave = source.slice(remoteSaveStart, remoteSaveEnd);
assert.doesNotMatch(remoteSave, /liveItem\s*=|sendDisplays\s*\(/,
  'Saving remote edits must not replace or transmit the live snapshot');

assert.match(source, /shortcuts:\s*\{[^}]*next:\s*'ArrowRight'[^}]*previous:\s*'ArrowLeft'[^}]*blackout:\s*'b'[^}]*clear:\s*'Escape'[^}]*save:\s*'Ctrl\+S'[^}]*search:\s*'Ctrl\+F'[^}]*goLive:\s*'F5'[^}]*focus:\s*'F6'[^}]*first:\s*'Home'[^}]*last:\s*'End'/,
  'All requested default keyboard shortcuts must be configured');
assert.match(source, /event\.code === 'Space'/, 'Space must remain a next-slide shortcut');
assert.match(source, /editorOpen && event\.altKey/, 'Alt+Arrow navigation must remain available while editing');
console.log('Passed live-edit isolation and keyboard shortcut acceptance checks.');



// Pro Studio must be licence-gated and each feature must have its own dialog.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const proHub = fs.readFileSync(path.join(__dirname, '..', 'src', 'pro-hub.js'), 'utf8');
assert.match(html, /id="openProHub"[^>]*hidden/, 'Pro Studio button must start hidden until licence verification');
const styles = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
assert.match(styles, /\.pro-hub-button\[hidden\]\s*\{\s*display:\s*none\s*!important/, 'CSS must not override the hidden state of the Pro Studio button');
assert.match(proHub, /state\?\.entitlement\?\.active === true/, 'Pro Studio requires an active Pro entitlement');
assert.match(proHub, /state\?\.deviceActive === true/, 'Pro Studio requires this device to be activated');
assert.match(proHub, /createElement\('dialog'\)/, 'Each Pro Studio feature must open in a dedicated dialog');
assert.match(proHub, /content\.hidden = false/, 'Moved Pro panels must be revealed inside their dedicated dialogs');
assert.match(proHub, /details\.settings-section.*querySelector\('\.settings-section-content'\)/, 'Pro settings groups must move their contents, not leave a collapsed Settings accordion inside the feature dialog');
assert.match(proHub, /hub\.querySelectorAll\('\[data-pro-target\]'\)\.forEach\(action => createFeatureDialog\(action\)\)/,
  'Pro feature panels must be moved out of Settings at startup');
assert.doesNotMatch(proHub, /settingsDialog|showModal\(\).*settings/i,
  'Pro Studio feature clicks must not route users to Settings');
console.log('Passed Pro Studio licence-gating and dedicated-dialog acceptance checks.');
