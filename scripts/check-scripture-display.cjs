'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const moduleSource = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const required = [
  ['dedicated Scripture Display dialog', html.includes('id="scriptureDisplayDialog"')],
  ['online multi-version translation selector is the default', html.includes('id="scriptureOnlineTranslation"') && html.includes('id="scriptureOnlineSearch"')],
  ['online reference and keyword search', moduleSource.includes("action: 'search'") && moduleSource.includes('function searchOnlineScripture()')],
  ['direct online reference lookup bypasses full-text search', moduleSource.includes('const referenceQuery = query.match') && moduleSource.includes('passageId: query')],
  ['online passage retrieval and copyright attribution', moduleSource.includes("action: 'passage'") && moduleSource.includes('copyright,') && moduleSource.includes('passage.copyright')],
  ['no provider API key is required or shipped to the client', !moduleSource.includes('API_BIBLE_API_KEY') && moduleSource.includes('functions/v1/scripture-service')],
  ['no-key GetBible provider is used server-side', fs.readFileSync(path.join(root, 'supabase/functions/scripture-service/index.ts'), 'utf8').includes('api.getbible.net/v3') && !fs.readFileSync(path.join(root, 'supabase/functions/scripture-service/index.ts'), 'utf8').includes('API_BIBLE_API_KEY')],
  ['translation catalogue filters for open distribution terms', fs.readFileSync(path.join(root, 'supabase/functions/scripture-service/index.ts'), 'utf8').includes('isRedistributable')],
  ['optional local import remains available', html.includes('<details class="scripture-library-import">') && html.includes('id="scriptureBibleFile"')],
  ['Bible JSON import control', html.includes('id="scriptureBibleFile"')],
  ['book/chapter/verse selectors', ['scriptureBook','scriptureChapter','scriptureStartVerse','scriptureEndVerse'].every((id) => html.includes('id="' + id + '"'))],
  ['direct reference lookup', html.includes('id="scriptureReferenceInput"') && moduleSource.includes('function findPassage()')],
  ['Scripture module loaded by app', html.includes('src/scripture-display.js')],
  ['offline local Bible persistence', moduleSource.includes('indexedDB.open(DB_NAME, 1)')],
  ['Bible schema validation', moduleSource.includes('function validBible(value)')],
  ['source and translation metadata', app.includes('translation: String(passage.translation') && app.includes('source: String(passage.source')],
  ['service order event integration', app.includes("churchflow:add-scripture-to-service")],
  ['Scripture slide output support', app.includes("item?.type==='scripture'?8")],
  ['no default Bible text bundled', !moduleSource.includes('In the beginning God created')]
];
const failed = required.filter(([, ok]) => !ok);
if (failed.length) {
  for (const [name] of failed) console.error('FAIL:', name);
  process.exitCode = 1;
} else {
  console.log('Scripture Display checks passed (' + required.length + ' checks).');
}
