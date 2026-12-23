'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('website/index.html', 'utf8');
const required = [
  'song-library','service-order','powerpoint-pdf','presenter-view','audience-displays',
  'media-backgrounds','lyrics-formatting','online-lyrics','live-controls',
  'keyboard-shortcuts','local-controller','offline-first','clean-capture'
];
const missing = required.filter((key) => !html.includes('data-standard-feature="' + key + '"'));
if (!html.includes('data-edition="standard"')) missing.push('Standard edition marker');
if (!html.includes('ChurchFlow Pro extends Standard.')) missing.push('Pro/Standard boundary statement');
if (!html.includes('independent screen layouts are a Pro capability')) missing.push('Independent screen layout tier disclosure');
if (/releases\/download\/v0\.9\.112/.test(html)) missing.push('Stale v0.9.112 download URL');
if (html.includes('data-standard-feature="ndi-output"')) missing.push('NDI must remain outside the Standard feature list');
if (!html.includes('releases/latest')) missing.push('Latest-release fallback URL');
const brandedRoutes = ['website/index.html', 'website/pro.html', 'website/admin.html', 'website/account.html', 'website/remote-controller.html', 'website/support.html', 'website/privacy.html', 'website/terms.html'];
for (const route of brandedRoutes) {
  const page = fs.readFileSync(route, 'utf8');
  for (const asset of ['assets/CHURCHFLOW%20MONOGRAM.svg', 'assets/churchflow.ico', 'assets/churchflow.png']) {
    if (!page.includes(asset)) missing.push(route + ' favicon reference: ' + asset);
  }
}
const deployWorkflow = fs.readFileSync('.github/workflows/deploy-website.yml', 'utf8');
for (const asset of ['assets/CHURCHFLOW MONOGRAM.svg', 'assets/churchflow.ico', 'assets/churchflow.png']) {
  if (!deployWorkflow.includes('cp "' + asset + '"')) missing.push('Pages deployment must publish ' + asset);
}
if (deployWorkflow.includes('cp "cf BLACK.png"') || deployWorkflow.includes('cp "assets/cf BLUE.svg"')) missing.push('Pages deployment must not copy legacy logo artwork');
if (missing.length) { for (const item of missing) console.error('FAIL:', item); process.exitCode = 1; }
else console.log('ChurchFlow Standard website feature coverage checks passed (' + required.length + ' feature groups).');
