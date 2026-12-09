'use strict';

const fs = require('node:fs');
const path = require('node:path');
const website = fs.readFileSync(path.join(__dirname, '..', 'website', 'app.js'), 'utf8');

const config = fs.readFileSync(path.join(__dirname, '..', 'website', 'config.js'), 'utf8');

const checks = [
  ['Installer fallback opens the official latest-release page', /FALLBACK_INSTALLER\s*=\s*'https:\/\/github\.com\/FMDdars\/CHURCHFLOW\/releases\/latest'/.test(website)],
  ['Portable fallback opens the official latest-release page', /FALLBACK_PORTABLE\s*=\s*'https:\/\/github\.com\/FMDdars\/CHURCHFLOW\/releases\/latest'/.test(website)],
  ['No obsolete version-pinned installer fallback remains', !/releases\/download\/v0\.9\.\d+\/ChurchFlow-(?:Setup|Portable)-0\.9\.\d+-x64\.exe/.test(website)],
  ['Latest-release API lookup remains enabled', website.includes("https://api.github.com/repos/FMDdars/CHURCHFLOW/releases/latest")],
  ['Only actual x64 installer assets are selected', website.includes('/^ChurchFlow-Setup-.*-x64\\.exe$/i') && website.includes('/^ChurchFlow-Portable-.*-x64\\.exe$/i')],
  ['API failure clearly directs visitors to official releases', website.includes('Open the official ChurchFlow releases page to choose the latest verified installer.')],
  ['Fallback remains on the official repository', website.includes('https://github.com/FMDdars/CHURCHFLOW/releases/latest')],
  ['Public browser config warns against exposing Flutterwave and Supabase service secrets', config.includes('NEVER put Flutterwave secret keys or Supabase service keys here') && !config.includes('Paystack')]
];

const failures = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failures.length) process.exitCode = 1;
else console.log('ChurchFlow website download fallback checks passed.');
