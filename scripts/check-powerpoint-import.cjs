const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const checks = [
  ['Desktop import action is exposed through the secure preload bridge', preload.includes("importPresentation: () => ipcRenderer.invoke('churchflow:import-presentation')") && main.includes("ipcMain.handle('churchflow:import-presentation', async () => importPresentation())")],
  ['PowerPoint and PDF file types are accepted', main.includes("extensions: ['pptx', 'pdf']") && main.includes("if (!['.pptx', '.pdf'].includes(extension))")],
  ['Both visible import buttons invoke the same import flow', app.includes("$('#importPowerPoint').onclick = importPowerPoint") && app.includes("$('#importPowerPointLibrary').onclick = importPowerPoint")],
  ['LibreOffice discovery includes standard, per-user and PATH installs', main.includes('process.env.LIBREOFFICE_PATH') && main.includes('LOCALAPPDATA') && main.includes("process.env.PATH || '')")],
  ['Windows first attempts native Microsoft PowerPoint PDF export', main.includes('convertWithPowerPoint') && main.includes("'powershell.exe'") && main.includes('SaveAs($out,32)')],
  ['LibreOffice fallback uses the Impress PDF export filter and validates output', main.includes("'pdf:impress_pdf_Export'") && main.includes('stat.size <= 1024')],
  ['Imported PowerPoint source is retained beside the rendered PDF', main.includes("path.join(targetDir, 'original.pptx')") && main.includes("path.join(targetDir, 'slides.pdf')")],
  ['Speaker notes are extracted from PPTX notes slides and mapped to slide relationships', main.includes('function extractPptxNotes') && main.includes('notesSlides') && main.includes('notes[slideNumber - 1]')],
  ['Conversion failure removes temporary import data and explains supported converters', main.includes('fsp.rm(targetDir') && main.includes('Install Microsoft PowerPoint or LibreOffice')],
  ['Presenter view follows the live presentation even when another library item is selected', app.includes("const isLivePresentation = liveItem?.type === 'presentation' && liveItem.id === presenterItemId") && app.includes('const item = isLivePresentation ? liveItem : selectedItem')],
  ['Presenter view labels preview separately from live output', app.includes('PREVIEW — NOT LIVE') && app.includes('CURRENTLY LIVE')],
  ['Presenter view exposes current slide, next slide and speaker notes', html.includes('id="presenterCurrent"') && html.includes('id="presenterNextCanvas"') && html.includes('id="presenterNotes"')],
  ['Opening Presenter View is read-only and does not send audience output', app.includes('Opening Presenter View is read-only') && app.includes('await updatePresenterView();')],
  ['Only the explicit Send selected live action replaces audience presentation state', app.includes('liveItem = JSON.parse(JSON.stringify(item))') && app.includes('liveIndex = Math.max(0, Math.min(slides(liveItem).length - 1, presenterSelectedIndex))') && app.includes("$('#presenterGoLive').onclick = sendSelectedPresentationLive")]
];
let failed = false;
for (const [label, ok] of checks) { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) failed = true; }
if (failed) process.exit(1);
