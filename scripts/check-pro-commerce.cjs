'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const account = read('website/account.js');
const accountHtml = read('website/account.html');
const config = read('website/config.js');
const checkout = read('supabase/functions/create-flutterwave-checkout/index.ts');
const prices = read('supabase/functions/get-pro-prices/index.ts');
const webhook = read('supabase/functions/flutterwave-webhook/index.ts');
const refund = read('supabase/functions/flutterwave-refund-webhook/index.ts');
const supabaseConfig = read('supabase/config.toml');
const download = read('supabase/functions/request-download/index.ts');

const checks = [
  ['Account registration, sign-in, recovery and session restore are wired', ['supabase.auth.signUp', 'supabase.auth.signInWithPassword', 'supabase.auth.resetPasswordForEmail', 'supabase.auth.getSession', 'supabase.auth.onAuthStateChange'].every((value) => account.includes(value))],
  ['Account UI and public prices are NGN-only', accountHtml.includes('All ChurchFlow Pro plans are priced and paid in Nigerian Naira (NGN).') && !accountHtml.includes('value="USD"') && !account.includes('currencySelect') && prices.includes('plans.NGN') && !prices.includes('USD')],
  ['Monthly, annual and lifetime Pro plans are presented', ['monthly', 'annual', 'lifetime'].every((value) => account.includes('id: "' + value + '"'))],
  ['Checkout is initiated through the server and redirects only to returned authorisation URL', account.includes('functions.invoke("create-flutterwave-checkout"') && account.includes('data?.authorizationUrl') && account.includes('window.location.assign(data.authorizationUrl)')],
  ['Browser configuration contains no payment or service-role secrets', !/FLUTTERWAVE_SECRET_KEY|FLUTTERWAVE_WEBHOOK_SECRET_HASH|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY/.test(config)],
  ['Price catalogue is server-side and controls provider availability', prices.includes('CHURCHFLOW_PRO_PRICE_CATALOG') && prices.includes('FLUTTERWAVE_SECRET_KEY') && prices.includes('flutterwaveEnabled')],
  ['All NGN plan prices have safe public display defaults', ['450000', '4500000', '12500000'].every((amount) => prices.includes(amount)) && prices.includes('defaultCatalog') && !prices.includes('USD')],
  ['Default plan prices never enable live checkout without an explicit server-side flag', prices.includes('entry?.flutterwaveEnabled === true && providerReady') && prices.includes('A displayed default price is never sufficient to enable a live charge')],
  ['Checkout requires an authenticated user and server-side secret configuration', checkout.includes('req.headers.get("Authorization")') && checkout.includes('FLUTTERWAVE_SECRET_KEY') && checkout.includes('SUPABASE_SERVICE_ROLE_KEY')],
  ['Checkout validates plan/currency and derives amount from the server catalogue', checkout.includes('["monthly", "annual", "lifetime"]') && checkout.includes('currency !== "NGN"') && checkout.includes('ChurchFlow Pro checkout is available in Nigerian Naira (NGN) only.') && checkout.includes('price?.amountMinor') && checkout.includes('amount: amountMinor / 100') && !/body\.amount/.test(checkout)],
  ['Checkout creates a pending Flutterwave order with a unique reference', checkout.includes('crypto.randomUUID()') && checkout.includes('provider: "flutterwave"') && checkout.includes('status: "pending"') && checkout.includes('https://api.flutterwave.com/v3/payments')],
  ['Checkout marks pending orders failed when Flutterwave returns invalid or unsuccessful responses', checkout.includes('response.json()') && checkout.includes('Flutterwave returned an invalid response') && checkout.includes('Flutterwave rejected the checkout: ') && checkout.includes('Flutterwave checkout rejected') && checkout.includes('No provider message returned') && checkout.includes('.eq("status", "pending")')],
  ['Checkout validates the returned authorisation URL and handles order-save failures safely', checkout.includes('typeof result?.data?.link !== "string"') && checkout.includes('/^https:\\/\\//i.test(result.data.link)') && checkout.includes('checkoutUrlError')],
  ['Payment webhook verifies the signature using constant-time comparison', webhook.includes('verif-hash') && webhook.includes('safeEqual(expectedHash, receivedHash)')],
  ['Payment webhook verifies transaction with Flutterwave before entitlement changes', webhook.includes('/v3/transactions/') && webhook.includes('transaction.status !== "successful"') && webhook.includes('paidMinor !== Number(order.amount_minor)') && webhook.includes('transaction.currency !== order.currency')],
  ['Payment webhook handles duplicate and in-flight events idempotently', webhook.includes('claimWebhookEvent') && webhook.includes('Already processed') && webhook.includes('Webhook event is already processing')],
  ['Refund webhook is publicly reachable for Flutterwave and verifies its own signature', /\[functions\.flutterwave-refund-webhook\]\s+# Flutterwave authenticates this public webhook with the verif-hash header\.\s+verify_jwt = false/.test(supabaseConfig) && refund.includes('verif-hash') && refund.includes('safeEqual(expectedHash, receivedHash)')],
  ['Refund webhook verifies signature and refund details before updating licence state', refund.includes('verif-hash') && refund.includes('safeEqual(expectedHash, receivedHash)') && refund.includes('/v3/refunds/') && refund.includes('verifiedId !== refundId')],
  ['Refund webhook keeps plain completed pending until disbursement and recognises completed-* final statuses', refund.includes('status.startsWith("completed-")') && refund.includes('status === "completed" || status === "initiated" || status === "pending"') && refund.includes('isCompletedRefundStatus(status)')],
  ['Refund webhook deduplicates each verified status transition and requires a successful provider verification response', refund.includes('"flutterwave:refund:" + refundId + ":" + status') && refund.includes('verification?.status !== "success"') && refund.includes('claimWebhookEvent(admin, eventKey')],
  ['Full refunds revoke only the entitlement issued by the refunded order', refund.includes('source_order_id", order.id') && refund.includes('status: "inactive"')],
  ['Private Pro downloads require an authenticated active entitlement', download.includes('authHeader') && download.includes('auth.getUser()') && download.includes('An active ChurchFlow Pro or team subscription is required')],
  ['Private download links are short-lived and chunk manifests are validated', download.includes('createSignedUrl(part.path!, 600)') && download.includes('sha256') && download.includes('manifestBytes !== manifest.totalBytes') && download.includes('expiresIn: 600')]
];

const failures = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failures.length) process.exitCode = 1;
else console.log('ChurchFlow Pro account, checkout, webhook, refund and download security checks passed.');
