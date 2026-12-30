'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('website/index.html', 'utf8');
const required = [
  'song-library','service-order','powerpoint-pdf','presenter-view','audience-displays',
  'media-backgrounds','lyrics-formatting','online-lyrics','live-controls',
  'keyboard-shortcuts','local-controller','offline-first','clean-capture','ndi-output'
];
const missing = required.filter((key) => !html.includes('data-standard-feature="' + key + '"'));
if (!html.includes('data-edition="standard"')) missing.push('Standard edition marker');
if (!html.includes('ChurchFlow Pro extends Standard.')) missing.push('Pro/Standard boundary statement');
if (!/independent screen layouts are a pro capability/i.test(html)) missing.push('Independent screen layout tier disclosure');
if (/releases\/download\/v0\.9\.112/.test(html)) missing.push('Stale v0.9.112 download URL');
if (html.includes('data-standard-feature="ndi-output"') && !/NDI network video output/i.test(html)) missing.push('Standard NDI feature must be clearly described');
if (!html.includes('releases/latest')) missing.push('Latest-release fallback URL');
if (missing.length) { for (const item of missing) console.error('FAIL:', item); process.exitCode = 1; }
else console.log('ChurchFlow Standard website feature coverage checks passed (' + required.length + ' feature groups).');
