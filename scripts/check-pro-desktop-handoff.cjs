'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const account = fs.readFileSync(path.join(root, 'website/account.js'), 'utf8');
const proAccount = fs.readFileSync(path.join(root, 'src/pro-account.js'), 'utf8');
const fn = fs.readFileSync(path.join(root, 'supabase/functions/create-desktop-handoff/index.ts'), 'utf8');
const deploy = fs.readFileSync(path.join(root, '.github/workflows/deploy-supabase.yml'), 'utf8');
const checks = [
  ['Desktop registers the ChurchFlow sign-in URI scheme', main.includes("app.setAsDefaultProtocolClient('churchflow')")],
  ['Desktop accepts sign-in links on initial launch and second instance', main.includes("app.setAsDefaultProtocolClient('churchflow')") && main.includes('commandLine || []') && main.includes('process.argv.find')],
  ['Desktop exchanges only a validated one-time magic-link token', main.includes("parsed.hostname !== 'auth'") && main.includes("type: 'magiclink'") && main.includes('writeProSession')],
  ['Session is stored using Electron secure storage', main.includes('safeStorage.encryptString(JSON.stringify(session))')],
  ['Preload exposes a narrow sign-in completion event', preload.includes('onProAuthHandoff') && preload.includes("ipcRenderer.on('churchflow:pro-auth-handoff'")],
  ['Account page offers the handoff after installer download', account.includes('createDesktopSignInHandoff()') && account.includes('churchflow://auth?token_hash=')],
  ['Desktop account panel refreshes after automatic sign-in', proAccount.includes('desktop.onProAuthHandoff') && proAccount.includes('refresh();')],
  ['Handoff endpoint verifies the caller and active Pro entitlement', fn.includes('userClient.auth.getUser()') && fn.includes('pro_entitlements') && fn.includes('status === "active"')],
  ['Handoff uses a single-use Supabase magic link without sending email', fn.includes('admin.auth.admin.generateLink({ type: "magiclink", email })')],
  ['Handoff CORS explicitly allows the live ChurchFlow website', fn.includes('"https://fmddars.github.io"') && fn.includes('allowedOrigins.has(requestOrigin)')],
  ['Handoff CORS varies by request origin and supports configured site origin', fn.includes('"Vary": "Origin"') && fn.includes('CHURCHFLOW_SITE_ORIGIN')],
  ['Production deployment workflow includes the handoff function', deploy.includes('create-desktop-handoff')]
];
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
else console.log('ChurchFlow Pro automatic sign-in handoff checks passed.');
