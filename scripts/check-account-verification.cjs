'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'website/account.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'website/account.js'), 'utf8');
const required = [
  ['verification form on account page', html.includes('id="verificationForm"')],
  ['manual code-entry link is always available', html.includes('id="openVerificationForm"') && js.includes('openVerificationForm?.addEventListener("click"')],
  ['eight digit numeric code input', html.includes('pattern="[0-9]{8}"') && html.includes('autocomplete="one-time-code"')],
  ['Supabase signup OTP verification', js.includes('verifyOtp({ email, token, type: "signup" })')],
  ['resend signup confirmation', js.includes('resend({ type: "signup"')],
  ['unconfirmed login recovery', js.includes('email not confirmed') && js.includes('verificationForm.hidden = false')],
  ['email confirmation link remains enabled', js.includes('emailRedirectTo: window.location.href.split("?")[0]')]
];
const failed = required.filter(([, ok]) => !ok);
if (failed.length) {
  for (const [name] of failed) console.error('FAIL:', name);
  process.exitCode = 1;
} else {
  console.log('Account email verification checks passed (' + required.length + ' checks).');
}
