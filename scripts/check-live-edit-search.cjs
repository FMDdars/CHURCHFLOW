'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const start = source.indexOf('function normalize(');
const end = source.indexOf('\nfunction renderLibrary()', start);
assert.ok(start >= 0 && end > start, 'Search helpers must exist');
const api = new Function(source.slice(start, end) + '\nreturn { normalize, editDistance, searchWordMatches, searchScore };')();
const song = { title: 'Great Is Thy Faithfulness', body: 'There is no shadow of turning with Thee\\nThou changest not, Thy compassions, they fail not' };
for (const query of ['great faithfulness', 'faithfulness great', 'faithfullness', 'shdow', 'no shadow turning']) {
  assert.ok(api.searchScore(song, query) >= 75, 'Expected a strong search match for: ' + query);
}
assert.ok(api.searchWordMatches('faithfullness', 'faithfulness'));
assert.ok(api.searchWordMatches('shdow', 'shadow'));
for (const marker of ["$('#saveInlineSongEdit').onclick", "$('#saveItem').onclick", "command.type==='song-save'"]) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, 'Expected save path: ' + marker);
  const snippet = source.slice(at, at + 2400);
  assert.doesNotMatch(snippet, /liveItem\s*=\s*JSON\.parse\(JSON\.stringify\(item\)\)/,
    'Saving a library edit must not overwrite the live snapshot: ' + marker);
}
console.log('Passed fuzzy song/lyric search and live-edit isolation checks.');
