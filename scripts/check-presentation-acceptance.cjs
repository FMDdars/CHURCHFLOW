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
