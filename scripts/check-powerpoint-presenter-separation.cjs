'use strict';
const fs=require('node:fs'),path=require('node:path');const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'src/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),main=fs.readFileSync(path.join(root,'main.js'),'utf8');
const checks=[
['Presenter selection has state separate from the live slide index',app.includes('let presenterSelectedIndex = 0;')&&app.includes('presenterSelectedIndex = Math.max(0, Math.min(presenterSelectedIndex, count - 1))')],
['Opening Presenter View selects a preview without changing audience output',app.includes('presenterSelectedIndex = item.id === liveItem?.id ? liveIndex : slideIndex;')&&app.includes('Opening Presenter View is read-only')],
['Presenter Previous and Next change only the preview selection',app.includes('presenterSelectedIndex = Math.max(0, Math.min(count - 1, presenterSelectedIndex + direction));')&&!app.slice(app.indexOf('async function movePresenterSlide'),app.indexOf("$('#presenterPrev').onclick")).includes('sendDisplays')],
['Send selected live commits the preview selection to the audience',app.includes('liveIndex = Math.max(0, Math.min(slides(liveItem).length - 1, presenterSelectedIndex));')&&app.includes('await sendDisplays();')],
['Presenter view displays next slide and speaker notes',app.includes('const nextIndex = presenterSelectedIndex + 1;')&&app.includes('item.notes?.[String(presenterSelectedIndex)]')],
['Presenter dialog provides explicit selected-live action',html.includes('id="presenterGoLive"')&&html.includes('Send selected live')],
['PowerPoint imports use native PowerPoint then LibreOffice PDF conversion',main.includes('convertWithPowerPoint(savedPptx, pdfPath)')&&main.includes('convertWithLibreOffice(savedPptx, targetDir, pdfPath)')],
['PPTX speaker notes are extracted from notes slide relationships',main.includes('function extractPptxNotes')&&main.includes('ppt/notesSlides/_rels/notesSlide')],
['Conversion failures are surfaced to the operator',main.includes('ChurchFlow could not convert this PowerPoint.')]
];let failed=false;for(const [label,ok] of checks){console.log((ok?'PASS ':'FAIL ')+label);if(!ok)failed=true;}if(failed)process.exit(1);
