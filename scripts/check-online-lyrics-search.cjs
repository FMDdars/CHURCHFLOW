'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'src/app.js'), 'utf8');
const searchStart = app.indexOf('async function searchOnline(');
const searchEnd = app.indexOf('\nasync function importOpenLyrics()', searchStart);
assert.ok(searchStart >= 0 && searchEnd > searchStart, 'Online lyrics search function must exist');
const search = app.slice(searchStart, searchEnd);
assert.match(search, /providerResults\.filter\(\(item\) => onlineProviderMatchesQuery\(item, query\)\)/,
  'Online search must only show title/artist matches');
assert.doesNotMatch(search, /lyricFragmentSearch|lyric-fragment suggestions|providerResults\.slice\(0, 8\)/,
  'Unrelated suggestion results must not be presented as matching songs');
assert.match(app, /Lyric-line searches are available in the Songs tab/,
  'The empty online-search state must direct lyric-line searches to the Songs tab');

assert.match(app, /library\.classList\.toggle\('search-history-popover', !online\)/,
  'Online catalogue results must use the normal in-flow Library list, not the search popup');
assert.match(app, /library\.hidden = online \? false : !searchOpen/,
  'Online catalogue results must remain visible in the Library while searching');
assert.match(app, /String\(summary\.artist \|\| ''\)\.trim\(\)\.slice\(0, 100\)/,
  'A sparse title search must also retry using the artist name to discover alternate credited recordings');
assert.match(app, /Lyrics have not been published by the connected catalogues for this recording yet/,
  'Missing lyrics must be presented as a calm availability notice rather than a raw error');
console.log('Online lyrics search relevance and inline-results checks passed.');

assert.match(app, /serviceOrder\.hidden = online/,
  'The service order must be hidden while online lyrics results are being browsed so results have the full Library panel');
assert.match(app, /function deduplicateOnlineResults\(items\)/,
  'Duplicate provider hits for the same title and lead artist must be grouped into one visible result');
assert.match(app, /existing\.alternates\.push\(item\)/,
  'Grouped results must retain alternate provider records for lyrics fallback');
assert.match(app, /Preview lyrics →/,
  'Every online result must expose a clear preview action');
assert.match(app, /rate limited.*temporarily unavailable/,
  'Provider rate-limit failures must be summarised without dumping raw remote errors into the UI');

assert.match(app, /function onlineTitleGroupKey\(value\)/,
  'Featuring credits embedded in a title must not create duplicate catalogue results');
assert.match(app, /onlineTitleMatchesCandidate\(candidate, targetTitle\)/,
  'Lyrics fallback must include records whose title differs by featuring credits, punctuation or minor spelling variations');
assert.match(app, /split\(\/\\b\(\?:feat/,
  'Lead-artist grouping must split feature credits using a real word boundary');

assert.match(app, /errors\.push\(\`\$\{lyricsProviderInfo\(candidate\)\.label\}: \$\{summary\}\`\)/,
  'Lyrics preview failures must be summarised instead of exposing raw provider errors');
assert.match(app, /'rate limited'[\s\S]*'lyrics not found'[\s\S]*'temporarily unavailable'/,
  'Lyrics preview errors must distinguish rate limits, missing lyrics and temporary provider outages');

const outsideClickHandler = app.slice(
  app.indexOf("document.addEventListener('pointerdown'"),
  app.indexOf("\n$('#search').addEventListener('input'", app.indexOf("document.addEventListener('pointerdown'"))
);
assert.ok(outsideClickHandler.length > 0, 'Outside-click handler must exist');
assert.match(outsideClickHandler, /if \(tab === 'online'\) return/,
  'Online catalogue results must not be dismissed when the operator clicks outside the search box');

assert.match(app, /searchMusicUtilsLyrics\(query\)/,
  'Online search must include the documented keyless multi-provider lyrics aggregator and lyric-line index');
assert.match(app, /getMusicUtilsLyrics\(candidate\)/,
  'Music Utils results without inline lyrics must retrieve the selected recording from its lyrics endpoint');
assert.match(app, /searchSeraphmediaHymns\(query\)/,
  'Online search must include the documented Seraphmedia English/Yoruba hymnary');
assert.match(app, /getSeraphmediaHymn\(candidate\.language, candidate\.number\)/,
  'Seraphmedia hymn search results must load their full hymn record through the provider API');
assert.match(app, /onlineProviderMatchesQuery\(item, query\)/,
  'Provider search results must support source-specific matching, including lyric snippets from Seraphmedia');
assert.match(app, /const exactQuery = \[summary\.title, summary\.artist\]/,
  'A metadata-only first result must trigger a second cross-provider search using the exact song title and artist');
assert.match(app, /searchBetterLyrics\(\[\{/,
  'The selected track must also be checked against the Better Lyrics cache during exact-title fallback');
assert.doesNotMatch(app, /This search result contains song information, but no lyrics were returned/,
  'The obsolete metadata-only error message must never be shown after an incomplete first-provider lookup');

assert.match(app, /function onlineTitleMatchesCandidate\(candidate, targetTitle\)/,
  'Lyrics fallback must tolerate accents, punctuation, featuring credits and minor title spelling variations');
assert.match(app, /const titleQuery = String\(summary\.title \|\| ''\)/,
  'Lyrics fallback must retry using the song title alone before adding artist metadata');
assert.match(app, /const fallbackQueries = \[\.\.\.new Set\(\[/,
  'Lyrics fallback must build a deduplicated sequence of title, title-plus-artist and artist-only queries');
assert.match(app, /titleQuery,\s*exactQuery,\s*String\(summary\.artist \|\| ''\)/,
  'Lyrics fallback must search by title first, then full title and artist, then artist alone');
assert.match(app, /for \(const query of fallbackQueries\)[\s\S]*searchFallback\(query\)/,
  'Every fallback query must be sent across the connected lyrics catalogues');
assert.match(app, /fallbackQueries[\s\S]*exactQuery/,
  'Sparse title-only results must include a second artist-qualified catalogue search');
assert.match(app, /onlineTitleMatchesCandidate\(candidate, targetTitle\)/,
  'Fallback candidates must be checked with tolerant title matching rather than exact string equality');
assert.match(app, /const failureSummary = \[\.\.\.new Set\(errors\)\]/,
  'A failed preview must report whether matching records were missing lyrics, rate limited or unavailable');
