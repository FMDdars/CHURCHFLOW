'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const moduleSource = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const provider = fs.readFileSync(path.join(root, 'supabase/functions/scripture-service/index.ts'), 'utf8');
const required = [
  ['dedicated Scripture Display dialog', html.includes('id="scriptureDisplayDialog"')],
  ['online Bible version selector is the default', html.includes('Bible version<select id="scriptureOnlineTranslation"') && html.includes('id="scriptureOnlineSearch"')],
  ['Bible version catalogue can be retried after a network/provider failure', html.includes('id="scriptureOnlineRetry"') && moduleSource.includes("onlineTranslation.dataset.loaded !== 'true'") && moduleSource.includes('onlineRetry?.addEventListener')],
  ['online reference and optional keyword search', moduleSource.includes("action: 'search'") && moduleSource.includes('function searchOnlineScripture()')],
  ['direct online reference lookup bypasses full-text search', moduleSource.includes('const referenceQuery = query.match') && moduleSource.includes('passageId: query')],
  ['online passage retrieval and copyright attribution', moduleSource.includes("action: 'passage'") && moduleSource.includes('copyright,') && moduleSource.includes('passage.copyright')],
  ['no provider API key is required or shipped to the client', !moduleSource.includes('API_BIBLE_API_KEY') && moduleSource.includes('functions/v1/scripture-service')],
  ['Free Use Bible API is the no-key source', provider.includes('https://bible.helloao.org/api') && provider.includes('Free Use Bible API')],
  ['commercial use and derivative permissions are checked', provider.includes('license.publicDomain === true') && provider.includes('license.commercialUse === "allowed"') && provider.includes('license.derivatives === "allowed"')],
  ['unlicensed versions are rejected at passage lookup', provider.includes('isRedistributable(selected)')],
  ['reference lookup supports multi-chapter ranges', provider.includes('endChapter - startChapter > 5') && provider.includes('.simple.json')],
  ['switching versions preserves the selected reference', moduleSource.includes('previousReference') && moduleSource.includes('loadOnlinePassage(previousReference, previousReference)')],
  ['cross-chapter reference input is recognized', moduleSource.includes('queryLooksLikeReference') && moduleSource.includes('\\d+(?::\\d+)?')],

  ['optional local import remains available', html.includes('<details class="scripture-library-import">') && html.includes('id="scriptureBibleFile"')],
  ['Bible JSON import control', html.includes('id="scriptureBibleFile"')],
  ['book/chapter/verse selectors for offline library', ['scriptureBook','scriptureChapter','scriptureStartVerse','scriptureEndVerse'].every((id) => html.includes('id="' + id + '"'))],
  ['direct reference lookup in local library', html.includes('id="scriptureReferenceInput"') && moduleSource.includes('function findPassage()')],
  ['Scripture module loaded by app', html.includes('src/scripture-display.js')],
  ['offline local Bible persistence', moduleSource.includes('indexedDB.open(DB_NAME, 1)')],
  ['Bible schema validation', moduleSource.includes('function validBible(value)')],
  ['source and version metadata', app.includes('translation: String(passage.translation') && app.includes('source: String(passage.source')],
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
