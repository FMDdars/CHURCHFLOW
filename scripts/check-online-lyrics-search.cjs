'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'src/app.js'), 'utf8');
const searchStart = app.indexOf('async function searchOnline(');
const searchEnd = app.indexOf('\nasync function importOpenLyrics()', searchStart);
assert.ok(searchStart >= 0 && searchEnd > searchStart, 'Online lyrics search function must exist');
const search = app.slice(searchStart, searchEnd);
assert.match(search, /providerResults\.filter\(\(item\) => onlineMetadataMatchesQuery\(item, query\)\)/,
  'Online search must only show title/artist matches');
assert.doesNotMatch(search, /lyricFragmentSearch|lyric-fragment suggestions|providerResults\.slice\(0, 8\)/,
  'Unrelated suggestion results must not be presented as matching songs');
assert.match(app, /Lyric-line searches are available in the Songs tab/,
  'The empty online-search state must direct lyric-line searches to the Songs tab');

assert.match(app, /library\.classList\.toggle\('search-history-popover', !online\)/,
  'Online catalogue results must use the normal in-flow Library list, not the search popup');
assert.match(app, /library\.hidden = online \? false : !searchOpen/,
  'Online catalogue results must remain visible in the Library while searching');
console.log('Online lyrics search relevance and inline-results checks passed.');
