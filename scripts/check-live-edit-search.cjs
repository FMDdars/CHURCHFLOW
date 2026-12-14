'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const start = source.indexOf('function normalize(');
const end = source.indexOf('\\nfunction renderLibrary()', start);
assert.ok(start >= 0 && end > start, 'Search helpers must exist');
const api = new Function(source.slice(start, end) + '\\nreturn { normalize, editDistance, searchWordMatches, searchScore };')();
const song = { title: 'Great Is Thy Faithfulness', body: 'There is no shadow of turning with Thee\\nThou changest not, Thy compassions, they fail not' };
for (const query of ['great faithfulness', 'faithfulness great', 'faithfullness', 'shdow', 'no shadow turning']) {
  assert.ok(api.searchScore(song, query) >= 75, 'Expected a strong search match for: ' + query);
}
assert.ok(api.searchWordMatches('faithfullness', 'faithfulness'));
assert.ok(api.searchWordMatches('shdow', 'shadow'));
const handlers = [
  { start: "$('#saveInlineSongEdit').onclick", end: "window.addEventListener('churchflow:add-scripture-to-service'" },
  { start: "$('#saveItem').onclick", end: "$('#prevSlide').onclick" },
  { start: "command.type==='song-save'", end: "}else if(command.type==='online-search')" }
];
for (const handler of handlers) {
  const from = source.indexOf(handler.start);
  assert.ok(from >= 0, 'Expected save path: ' + handler.start);
  const to = source.indexOf(handler.end, from + handler.start.length);
  assert.ok(to > from, 'Expected end boundary for save path: ' + handler.start);
  const body = source.slice(from, to);
  assert.doesNotMatch(body, /liveItem\\s*=\\s*JSON\\.parse\\(JSON\\.stringify\\(item\\)\\)/,
    'Saving a library edit must not overwrite the live snapshot: ' + handler.start);
  assert.doesNotMatch(body, /await\\s+sendDisplays\\s*\\(/,
    'Saving a library edit must not publish to audience displays: ' + handler.start);
}
console.log('Passed fuzzy song/lyric search and live-edit isolation checks.');
