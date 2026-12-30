'use strict';

const fs = require('node:fs');
const path = require('node:path');
const website = fs.readFileSync(path.join(__dirname, '..', 'website', 'app.js'), 'utf8');
const config = fs.readFileSync(path.join(__dirname, '..', 'website', 'config.js'), 'utf8');

const checks = [
  ['Installer fallback downloads the latest EXE directly', website.includes('/releases/latest/download/ChurchFlow-Setup-latest-x64.exe')],
  ['Portable fallback downloads the latest EXE directly', website.includes('/releases/latest/download/ChurchFlow-Portable-latest-x64.exe')],
  ['Fallbacks do not point to the GitHub Releases HTML page', !website.includes("FALLBACK_INSTALLER = 'https://github.com/FMDdars/CHURCHFLOW/releases/latest';") && !website.includes("FALLBACK_PORTABLE = 'https://github.com/FMDdars/CHURCHFLOW/releases/latest';")],
  ['Latest-release API lookup remains enabled', website.includes("https://api.github.com/repos/FMDdars/CHURCHFLOW/releases/latest")],
  ['Only actual x64 installer assets are selected', website.includes('/^ChurchFlow-Setup-.*-x64\\.exe$/i') && website.includes('/^ChurchFlow-Portable-.*-x64\\.exe$/i')],
  ['API failure retains direct installer links', website.includes('The direct ChurchFlow download link is still available.')],
  ['Public browser config warns against exposing Flutterwave and Supabase service secrets', config.includes('NEVER put Flutterwave secret keys or Supabase service keys here') && !config.includes('Paystack')]
];
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
else console.log('ChurchFlow website direct-download checks passed.');
