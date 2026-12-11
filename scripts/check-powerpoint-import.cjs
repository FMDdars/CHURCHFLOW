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
  ['PowerPoint conversion uses the Impress PDF export filter and validates output', main.includes("'pdf:impress_pdf_Export'") && main.includes('stat.size <= 1024')]
];
let failed = false;
for (const [label, ok] of checks) { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) failed = true; }
if (failed) process.exit(1);
