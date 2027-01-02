'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const display = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const desktop = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const required = [
  ['Openverse search uses the official public API', display.includes('https://api.openverse.org/v1/images/') && display.includes('page_size: \'20\'')],
  ['Openverse is queried without requiring credentials', !/OPENVERSE_(?:API_)?(?:KEY|SECRET)/i.test(display)],
  ['only public-domain and attribution-compatible licences are requested', display.includes('license: \'cc0,pdm,by,by-sa\'')],
  ['Openverse search is restricted to the Flickr source and non-mature media', display.includes('source: \'flickr\'') && display.includes('mature: \'false\'')],
  ['Openverse image URLs are restricted to HTTPS Flickr static media', display.includes("parsedUrl.hostname !== 'live.staticflickr.com'") && display.includes("parsedUrl.protocol !== 'https:'")],
  ['Openverse records require an identifier, reusable licence, supported image format and Flickr landing page', display.includes("/^[0-9a-f-]{36}$/i.test(id)") && display.includes("['cc0','pdm','by','by-sa']") && display.includes("['jpg','jpeg','png','webp']") && display.includes('flickr\\.com')],
  ['unsuitable background subjects remain filtered', display.includes('isSuitableBackground(title, item.description || \'\', creator)')],
  ['Openverse results are re-verified by the desktop process before download', desktop.includes("https://api.openverse.org/v1/images/' + encodeURIComponent(asset.openverseId) + '/") && desktop.includes("verifiedUrl === source.toString()") && desktop.includes("verifiedLanding === String(asset.sourcePage || '')")],
  ['desktop download accepts only the verified Flickr media host', desktop.includes("source.hostname !== 'live.staticflickr.com'") && desktop.includes('isVerifiedOpenverseFlickr')],
  ['Wikimedia image and video catalogue remains available as a separate source', display.includes('fetchBackgroundAssets(term, \'image\')') && display.includes('fetchBackgroundAssets(term, \'video\')')],
  ['partial provider outages do not hide successful search results', display.includes('Promise.allSettled(searches)') && display.includes("settled.filter(result => result.status === 'fulfilled')")],
  ['background search is reachable by button and Enter key', display.includes("backgroundSearchButton?.addEventListener('click', searchBackgrounds)") && display.includes("backgroundQuery?.addEventListener('keydown'")],
  ['responsive search controls are styled', styles.includes('.scripture-background-search{') && styles.includes('@media(max-width:760px){.scripture-background-search')],
  ['search controls are present in the Scripture background studio', html.includes('id="scriptureBackgroundQuery"') && html.includes('id="scriptureBackgroundKind"') && html.includes('id="scriptureBackgroundSearch"')]
];
const failed = required.filter(([, ok]) => !ok);
for (const [name] of failed) console.error('FAIL:', name);
if (failed.length) process.exitCode = 1;
else console.log('Openverse Scripture background integration checks passed (' + required.length + ' checks).');
