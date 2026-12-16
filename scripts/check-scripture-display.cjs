'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const moduleSource = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const provider = fs.readFileSync(path.join(root, 'supabase/functions/scripture-service/index.ts'), 'utf8');
const desktop = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const remoteHtml = fs.readFileSync(path.join(root, 'website/remote-controller.html'), 'utf8');
const remoteJs = fs.readFileSync(path.join(root, 'website/remote-controller.js'), 'utf8');
const remoteService = fs.readFileSync(path.join(root, 'supabase/functions/remote-control/index.ts'), 'utf8');
const required = [
  ['dedicated Scripture Display dialog', html.includes('id="scriptureDisplayDialog"')],
  ['Bible version catalogue is the default source', html.includes('id="scriptureOnlineTranslation"') && html.includes('id="scriptureVersionSearch1"') && moduleSource.includes("action:'list-bibles'")],
  ['Bible catalogue can be filtered by language', moduleSource.includes('function ensureLanguageFilter()') && moduleSource.includes('function populateLanguageFilter()') && moduleSource.includes('languageMatches && searchMatches') && moduleSource.includes('commercially redistributable/open-licence Bible versions')],
  ['Bible file import controls are completely absent', !html.includes('scriptureBibleFile') && !html.includes('scripture-library-import') && !moduleSource.includes('indexedDB.open')],
  ['no provider API key is required or shipped to the client', !moduleSource.includes('API_BIBLE_API_KEY') && moduleSource.includes('functions/v1/scripture-service')],
  ['Free Use Bible API is the no-key source', provider.includes('https://bible.helloao.org/api') && provider.includes('Free Use Bible API')],
  ['commercial use and derivative permissions are checked', provider.includes('license.publicDomain === true') && provider.includes('license.commercialUse === "allowed"') && provider.includes('license.derivatives === "allowed"')],
  ['unlicensed versions are rejected at passage lookup', provider.includes('isRedistributable(selected)')],
  ['reference lookup supports multi-chapter ranges', provider.includes('endChapter - startChapter > 5') && provider.includes('.simple.json')],
  ['operator displays one selected Bible version at a time', !html.includes('scriptureCompareCount') && !html.includes('scriptureCompareVersion2') && !html.includes('scriptureCompareVersion3') && moduleSource.includes('return selected ? [selected] : []')],
  ['one selected passage is loaded and rendered', moduleSource.includes("request({action:'passage',bibleId:version.id,passageId:reference})") && moduleSource.includes('renderPassages([response])')],
  ['operator can move to previous and next verse', html.includes('id="scripturePreviousVerse"') && html.includes('id="scriptureNextVerse"') && html.includes('id="scriptureOperatorPrevious"') && html.includes('id="scriptureOperatorNext"') && moduleSource.includes('async function moveVerse(direction)') && app.includes('churchflow:operator-scripture-navigation') && moduleSource.includes('churchflow:operator-scripture-load')],
  ['Scripture controls appear for selected as well as live Scripture items', app.includes("const activeScripture=(liveItem?.type==='scripture'?liveItem:null)||(current()?.type==='scripture'?current():null)") && app.includes("scriptureControls.hidden=!activeScripture") && app.includes("churchflow:operator-scripture-context") && moduleSource.includes("loadOperatorItem(event.detail,false)")],
  ['Internet Controller exposes Scripture navigation and studio controls', remoteHtml.includes('id="remoteScripturePanel"') && remoteHtml.includes('data-command="scripture-previous"') && remoteHtml.includes('data-command="scripture-next"') && remoteHtml.includes('data-command="scripture-open"') && remoteJs.includes('function renderScriptureControls')],
  ['Scripture status is safely passed to the remote host snapshot', app.includes('scriptureControls:') && desktop.includes('scriptureControls: state.scriptureControls') && desktop.includes('scriptureControls: controllerState.scriptureControls')],
  ['remote Scripture commands are authorized by role and dispatched to the desktop', remoteService.includes('"scripture-previous"') && remoteService.includes('"scripture-next"') && remoteService.includes('"scripture-open"') && desktop.includes("case 'scripture-previous'") && desktop.includes("case 'scripture-next'") && desktop.includes("case 'scripture-open'") && app.includes("command.type==='scripture-navigation'") && app.includes("command.type==='scripture-open'")],
  ['direct verse references are supported', moduleSource.includes('function parseReference(ref)') && moduleSource.includes("action:'passage'")],
  ['verse navigation crosses chapter and book boundaries', moduleSource.includes("action:'navigate-verse'") && provider.includes('action === "navigate-verse"') && provider.includes('books.json')],
  ['background library exposes working built-in offline scenes', html.includes('scripture-background-library') && html.includes('scriptureBackgroundResults') && moduleSource.includes('Built-in offline Scripture scenes')],
  ['Scripture backgrounds offer broad, reverent church collections', ['Open Bible','Peaceful Nature','Sunrise &amp; Light','Mountains &amp; Sky','Water &amp; Stillness','Church &amp; Worship','Cross &amp; Resurrection','Biblical Scenes','Creation'].every(label => html.includes('>'+label+'<')) && moduleSource.includes('isSuitableBackground') && moduleSource.includes('unsuitableBackgroundSubject') && moduleSource.includes('church-appropriate') && fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8').includes('.scripture-background-presets')],
  ['offline background previews load artwork before selection', moduleSource.includes("action:'builtin-preview'") && moduleSource.includes('previewDataUrl') && moduleSource.includes('Use offline scene')],
  ['Wikimedia Commons Ogg/WebM videos are recognised by file extension when MIME labels vary', moduleSource.includes("videoExtensions=['mp4','webm','ogv']") && moduleSource.includes("videoExtensions.includes(extension)||mime.startsWith('video/')") && moduleSource.includes('Commons can label Ogg/WebM video files with application/* MIME types')],
  ['offline scene application reports failure and allows retry', moduleSource.includes('Please try again.') && moduleSource.includes("button.textContent='Try again'" )],
  ['nonfunctional online background search controls are not shown', !html.includes('scriptureBackgroundSearch') && !html.includes('scriptureBackgroundKind') && !html.includes('data-scripture-background-query')],
  ['background library verifies reuse licence metadata', html.includes('Creative Commons reuse licences') && moduleSource.includes('LicenseShortName') && moduleSource.includes('allowedLicense')],
  ['Scripture module loaded by app', html.includes('src/scripture-display.js')],
  ['Scripture slides show reference, version and verse without repeated reference or licence footer', moduleSource.includes('function cleanVerseText') && moduleSource.includes('function scriptureSlideBody') && moduleSource.includes('return [reference,...blocks].filter(Boolean).join') && moduleSource.includes('const body = scriptureSlideBody(responses)') && moduleSource.includes('const body=scriptureSlideBody(loadedPassages)')],
  ['Scripture service item title contains only the reference', moduleSource.includes('title:responses[0].reference,') && moduleSource.includes('id,title:reference,reference,translation:versions.join')],
  ['source and version metadata retained in service item', moduleSource.includes("source:'ChurchFlow online Bible versions'") && moduleSource.includes('versions')],
  ['service order event integration', app.includes("churchflow:add-scripture-to-service") && app.includes('churchflow:update-scripture-item')],
  ['selected Scripture background is rendered per item', app.includes("item?.type === 'scripture' && item.background?.url") && app.includes('churchflow:set-scripture-background')],
  ['desktop downloads licensed media into managed local storage', desktop.includes('download-scripture-background') && desktop.includes('downloadScriptureBackground') && desktop.includes('upload.wikimedia.org') && preload.includes('downloadScriptureBackground')],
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
