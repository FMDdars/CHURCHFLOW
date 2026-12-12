'use strict';

const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/_shared/email-delivery.ts'), 'utf8');
const checks = [
  ['Mailjet v3.1 endpoint', source.includes('https://api.mailjet.com/v3.1/send')],
  ['Mailjet API key and secret remain environment-only', source.includes('Deno.env.get("MAILJET_API_KEY")') && source.includes('Deno.env.get("MAILJET_API_SECRET")')],
  ['Mailjet sender is configured server-side', source.includes('Deno.env.get("CHURCHFLOW_MAILJET_FROM_EMAIL")')],
  ['Mailjet uses HTTP Basic authentication', source.includes('"Basic " + btoa(mailjetKey + ":" + mailjetSecret)')],
  ['Mailjet requires provider success confirmation', source.includes('message?.Status === "success"')],
  ['Gmail remains ahead of Resend and Mailjet', source.indexOf('/functions/v1/gmail-send') < source.indexOf('api.resend.com/emails') && source.indexOf('api.resend.com/emails') < source.indexOf('api.mailjet.com/v3.1/send')],
  ['Network failures do not trigger provider failover', (source.match(/outcome is ambiguous/g) || []).length >= 3],
  ['Mailjet is reported as the final provider', source.includes('provider: "mailjet"')],
  ['Auth SMTP remains outside application mail routing', fs.existsSync(path.join(__dirname, '..', 'supabase/MAILJET_SETUP.md')) && fs.readFileSync(path.join(__dirname, '..', 'supabase/MAILJET_SETUP.md'), 'utf8').includes('Supabase Auth verification and password-reset messages')],
];
const failed = checks.filter(([, passed]) => !passed);
for (const [name, passed] of checks) process.stdout.write((passed ? 'PASS ' : 'FAIL ') + name + '\n');
if (failed.length) process.exitCode = 1;
