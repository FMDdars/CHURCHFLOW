# ChurchFlow Pro account, payment and licence backend

This folder contains the first implementation of the ChurchFlow Pro customer system:

- Supabase Auth for account registration, email verification, sign-in and password reset.
- A private Postgres schema for pending/paid orders and Pro entitlements.
- Paystack and Flutterwave checkout initialization with server-side transaction verification.
- Signed, short-lived download links from a private Supabase Storage bucket.
- Paystack webhook signature validation, including timestamped and legacy formats; Flutterwave webhook hash validation and transaction verification.
- Account-bound device activation, validation and deactivation endpoints with a configurable device limit.

The public website remains on GitHub Pages. GitHub Pages is static hosting; it does not store passwords, verify payments or activate licences. Those operations run in Supabase Edge Functions.

## Before enabling real payments

The payment processor account, business verification and any payout accounts must be owned and managed by an eligible adult or authorised business owner. Do not bypass provider identity checks. Start with Paystack test mode; do not add live keys until the business owner has completed the provider's approval process.

A Nigerian business may be able to accept NGN and USD, but USD acceptance must be enabled for the merchant account. USD settlement has additional bank-account requirements. Check the current eligibility and settlement terms with Paystack before advertising USD checkout.

## 1. Create and configure Supabase

1. Create a Supabase project owned by the authorised project/business owner.
2. In Supabase Auth settings, add the ChurchFlow Pages URL to the allowed redirect URLs:
   - `https://fmddars.github.io/CHURCHFLOW/account.html`
3. Apply all migrations in `migrations/` using the Supabase SQL editor or Supabase CLI, in timestamp order. This includes the Pro schema, device licensing and private download bucket.
4. The third migration (`20261208000300_private_pro_download_bucket.sql`) creates the **private** Storage bucket named `pro-downloads` automatically.
5. Upload the separately built ChurchFlow Pro installer to that private bucket. Do not upload the ordinary Free installer and label it Pro.
6. Deploy the Edge Functions:
   - `get-pro-prices`
   - `create-checkout`
   - `create-flutterwave-checkout`
   - `paystack-webhook`
   - `flutterwave-webhook`
   - `activate-device`
   - `validate-device`
   - `deactivate-device`
   - `request-download`

Example CLI commands from the repository root:

```sh
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy get-pro-prices
supabase functions deploy create-checkout
supabase functions deploy create-flutterwave-checkout
supabase functions deploy paystack-webhook
supabase functions deploy flutterwave-webhook
supabase functions deploy activate-device
supabase functions deploy validate-device
supabase functions deploy deactivate-device
supabase functions deploy request-download
```


### Windows one-command deployment

From a PowerShell terminal opened at the ChurchFlow repository root, run:

```powershell
npx supabase login
powershell -ExecutionPolicy Bypass -File .\\scripts\\deploy-supabase.ps1
```

The helper links project `owbmfwnkkcrkeaxetktc`, applies every pending migration with `supabase db push`, and deploys all nine functions listed above. It requires an authorised Supabase project administrator to sign in and provide the database password if the CLI requests it. Review the migrations before running them. The script does not set payment secrets, choose prices, or enable live payments.

## 2. Configure Supabase secrets

Set these secrets in the Supabase project (never in website JavaScript or GitHub source):

- `PAYSTACK_SECRET_KEY`: Paystack **test** secret key while testing.
- `PAYSTACK_WEBHOOK_SECRET`: Paystack test webhook signing secret beginning with `whsec_`.
- `FLUTTERWAVE_SECRET_KEY`: Flutterwave test secret key.
- `FLUTTERWAVE_WEBHOOK_SECRET_HASH`: secret hash configured in the Flutterwave dashboard; it is checked against the `verif-hash` webhook header.
- `CHURCHFLOW_PRO_MAX_DEVICES`: optional device activation limit (defaults to 2; allowed range 1–10).
- `CHURCHFLOW_SITE_ORIGIN`: `https://fmddars.github.io`
- `CHURCHFLOW_SITE_URL`: `https://fmddars.github.io/CHURCHFLOW`
- `CHURCHFLOW_PRO_DOWNLOAD_BUCKET`: `pro-downloads`
- `CHURCHFLOW_PRO_DOWNLOAD_OBJECT`: exact object path of the Pro installer in that bucket.
- `CHURCHFLOW_PRO_PRICE_CATALOG`: JSON catalogue described below.

Supabase provides project URL and API keys to Edge Functions. The functions support the legacy `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` names and the newer publishable/secret key names. The secret/service key must remain server-side.

### Price catalogue format

Prices are stored in the smallest currency unit: kobo for NGN and cents for USD. The website does not invent or convert prices. The business owner must choose and approve the real prices before populating this catalogue.

```json
{
  "NGN": {
    "monthly": { "amountMinor": 0, "displayPrice": "Set approved NGN monthly price", "flutterwaveEnabled": false },
    "annual": { "amountMinor": 0, "displayPrice": "Set approved NGN annual price", "flutterwaveEnabled": false },
    "lifetime": { "amountMinor": 0, "displayPrice": "Set approved NGN lifetime price", "flutterwaveEnabled": false }
  },
  "USD": {
    "monthly": { "amountMinor": 0, "displayPrice": "Set approved USD monthly price", "flutterwaveEnabled": false },
    "annual": { "amountMinor": 0, "displayPrice": "Set approved USD annual price", "flutterwaveEnabled": false },
    "lifetime": { "amountMinor": 0, "displayPrice": "Set approved USD lifetime price", "flutterwaveEnabled": false }
  }
}
```

Replace every zero and display label with approved values before checkout is enabled. To enable Paystack-managed recurring billing for a monthly or annual plan, add its `planCode` to that plan entry after creating and testing a matching Paystack plan in the same currency. If no planCode is supplied, that plan is a fixed access period that customers renew manually. Do not advertise automatic renewal for a plan without a verified provider plan code.

Paystack's subscription channel support and available currencies depend on the merchant market and provider approval. In particular, confirm USD recurring plan availability in the merchant dashboard before enabling it. The code supports a plan code when configured; it does not assume that every currency/interval combination is eligible.

## 3. Connect the public website

Edit `website/config.js` and set only:

- `supabaseUrl`: the Supabase project URL.
- `supabaseAnonKey`: the Supabase publishable/anon key.

These are browser-visible values. Row Level Security is enabled on customer tables. **Never put** a Paystack secret key, Supabase service-role/secret key, or webhook signing secret in `website/config.js`.

The account page is `website/account.html`. It is deployed with the existing GitHub Pages website workflow.

## 4. Configure Paystack and Flutterwave test mode

1. The authorised business owner creates/configures the Paystack merchant account and enables the required currencies.
2. Use the test secret key and test webhook signing secret in Supabase.
3. Set the webhook URL in the Paystack test dashboard to:
   `https://YOUR_PROJECT_REF.supabase.co/functions/v1/paystack-webhook`
4. Subscribe to at least `charge.success`, `invoice.update` and `refund.processed`.
5. In the Flutterwave test dashboard, set the webhook URL to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/flutterwave-webhook` and configure the exact secret hash in `FLUTTERWAVE_WEBHOOK_SECRET_HASH`.
6. Set `flutterwaveEnabled: true` only for currency/plan combinations that the verified merchant account can accept. Provider approval and supported settlement currencies must be checked before enabling them.
7. Make test purchases for every enabled provider/plan/currency combination and confirm:
   - the transaction is verified by the server;
   - the order amount and currency match the server-side catalogue;
   - only the matching account receives the entitlement;
   - a repeated webhook does not create duplicate access;
   - expired or refunded access cannot request the private download;
   - the signed download URL expires.

Paystack recommends webhook confirmation because a browser callback can fail if a customer's connection drops. The webhook handler verifies the raw request body and timestamped signature before processing the event.

## 5. Device licensing and important current boundaries

- This is the account/payment foundation, not the finished commercial launch.
- The desktop app now has a ChurchFlow account sign-in panel, encrypted session storage using Electron safeStorage, entitlement lookup, and device activation/validation calls. The desktop build must be configured with `CHURCHFLOW_SUPABASE_URL` and `CHURCHFLOW_SUPABASE_ANON_KEY` at build/launch time or the public values must be entered in `src/pro-config.js` before packaging.
- The desktop account panel does not yet lock individual premium product features. Keep existing offline presentation features available; add explicit feature gates only when the exact Pro-only features and their UI entry points are finalized. The server-side device validation endpoint is the authority for those gates.
- A separate Pro installer with the premium feature set must be built and uploaded to the private bucket before downloads can be enabled.
- The account page remains in setup mode until Supabase is configured.
- Monthly and annual access periods are 30 and 365 days. Automatic renewal is only used when a matching Paystack plan code is configured and confirmed to work for that currency. Flutterwave checkout currently creates one-time payments; do not describe it as recurring until subscription billing is implemented and tested.
- Device activation endpoints require a valid signed-in user session and an active, unexpired entitlement. The default device cap is two and can be changed with `CHURCHFLOW_PRO_MAX_DEVICES`.
- The webhook updates a customer's entitlement after a successful first payment and handles configured recurring invoice events. Refund and subscription lifecycle handling should be fully exercised in test mode before live launch.
- Do not use a public GitHub Release URL for a paid installer if download access is meant to be restricted. The private bucket and short-lived signed URL are used for that reason.
