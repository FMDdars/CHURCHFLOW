# ChurchFlow Pro account, payment and licence backend

This folder contains the ChurchFlow Pro account and service backend:

- Supabase Auth for account registration, email verification, sign-in and password reset.
- Private Postgres records for orders, entitlements, devices, refunds and encrypted cloud backups.
- Flutterwave-only checkout with server-side transaction verification.
- Signed, short-lived downloads from a private Supabase Storage bucket.
- Payment and refund webhook verification with idempotent refund accounting.
- Account-bound device activation, validation and deactivation.
- Encrypted cloud-backup storage with active-Pro/device checks, an 8 MB payload limit and revision conflict detection.

The public website remains on GitHub Pages. GitHub Pages is static hosting; it does not store passwords, verify payments or activate licences. Those operations run in Supabase Edge Functions.

## Production readiness

**The Pro system is not ready for public paid sales yet.** Code and CI validation do not mean that production services, merchant settings, prices, installers or end-to-end payment flows are ready.

The payment processor account, business verification and payout accounts must be owned and managed by an eligible adult or authorised business owner. Start with Flutterwave test mode. Do not add live keys until the business owner has completed the provider's approval process.

A Nigerian business may be able to accept NGN and USD, but USD acceptance and settlement depend on merchant eligibility. Confirm current terms with Flutterwave before advertising USD checkout.

## 1. Supabase project and migrations

1. Use a Supabase project owned by the authorised project/business owner.
2. In Supabase Auth settings, allow the redirect URL `https://fmddars.github.io/CHURCHFLOW/account.html`.
3. Apply all files in `migrations/` in timestamp order. The current migration series is:

   - `20261208000100_churchflow_pro.sql`
   - `20261208000200_flutterwave_device_licensing.sql`
   - `20261208000300_private_pro_download_bucket.sql`
   - `20261208000400_flutterwave_only.sql`
   - `20261208000500_flutterwave_refund_tracking.sql`
   - `20261208000600_pro_cloud_backups.sql`

4. The private-download migration creates the private Storage bucket `pro-downloads`.
5. Build the separate Pro installer and upload that installer to the private bucket before enabling paid downloads. Never label the ordinary Free installer as Pro.
6. Deploy all nine Edge Functions:

   - `get-pro-prices`
   - `create-flutterwave-checkout`
   - `flutterwave-webhook`
   - `flutterwave-refund-webhook`
   - `activate-device`
   - `validate-device`
   - `deactivate-device`
   - `request-download`
   - `cloud-backup`

### Windows deployment workflow

The repository includes a manually triggered GitHub Actions workflow, `.github/workflows/deploy-supabase.yml`. It applies pending migrations and deploys all nine functions from `main`. It requires the authorised project administrator's GitHub repository secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`, and the explicit confirmation input `DEPLOY`.

The workflow does not configure Flutterwave secrets, choose prices, enable live payments, build the Pro installer, or upload it. Only an authorised project administrator should trigger production deployment after reviewing the changes.

The equivalent local helper is `scripts/deploy-supabase.ps1`; it requires the Supabase CLI login and database password of an authorised administrator.

## 2. Supabase secrets

Set secrets in the Supabase project, never in website JavaScript or GitHub source:

- `FLUTTERWAVE_SECRET_KEY`: Flutterwave test secret key initially.
- `FLUTTERWAVE_WEBHOOK_SECRET_HASH`: secret hash configured in the Flutterwave dashboard.
- `CHURCHFLOW_PRO_MAX_DEVICES`: optional device limit (default 2; allowed range 1–10).
- `CHURCHFLOW_SITE_ORIGIN`: `https://fmddars.github.io`
- `CHURCHFLOW_SITE_URL`: `https://fmddars.github.io/CHURCHFLOW`
- `CHURCHFLOW_PRO_DOWNLOAD_BUCKET`: `pro-downloads`
- `CHURCHFLOW_PRO_DOWNLOAD_OBJECT`: exact object path of the Pro installer in the private bucket.
- `CHURCHFLOW_PRO_PRICE_CATALOG`: approved price catalogue.

Supabase service/secret keys remain server-side. Never put a service-role key, payment secret or webhook signing secret in `website/config.js`.

### Price catalogue

Prices use the smallest currency unit: kobo for NGN and cents for USD. An authorised business owner must approve every price before configuring it. Zero amounts and disabled plans are deliberate placeholders, not sale prices.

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

ChurchFlow Pro currently uses one-time Flutterwave payments. Monthly and annual access periods are 30 and 365 days, respectively; customers renew manually. Do not describe this as recurring subscription billing.

## 3. Website and Flutterwave test setup

The public account page is `website/account.html`. The browser config in `website/config.js` may contain only the Supabase project URL and publishable/anon key.

Before testing checkout:

1. The authorised business owner configures the Flutterwave merchant account and verifies which currencies it can accept.
2. Add the Flutterwave test secret and webhook secret hash to Supabase.
3. Configure the payment webhook URL as `https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/flutterwave-webhook`.
4. Configure the refund webhook URL as `https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/flutterwave-refund-webhook` and enable V3 refund notifications in Flutterwave.
5. Enable only approved test catalogue entries that the merchant account supports.
6. Test purchases, webhook retries, account entitlement matching, device limits, expired access, signed-download expiry, partial refunds and full refunds.

The server independently verifies transactions and refunds with Flutterwave. A browser success callback alone must never grant an entitlement.

## 4. Desktop licensing and current feature boundaries

- The desktop account panel supports sign-in, encrypted session storage using Electron `safeStorage`, entitlement lookup, and device activation/validation.
- The main process exposes a feature-access check that requires an active entitlement and an activated device. The cloud-backup save and restore IPC handlers use this check.
- The feature-key registry also reserves identifiers for team accounts, advanced screen layouts, service automation, media sharing and Command Centre. Those additional Pro product features are **not yet implemented or gated at their user-facing entry points**.
- The separate Pro installer and its complete premium feature set have **not yet been built or uploaded** to the private bucket.
- The website remains in setup mode until the production configuration and approved price catalogue are ready.
- Device activation requires a valid signed-in user session and an active, unexpired entitlement. The default device cap is two.
- The payment webhook records the verified Flutterwave transaction ID. Refund processing re-fetches the refund from Flutterwave, tracks partial refunds and deactivates only the entitlement sourced from a fully refunded order.
- Do not use a public GitHub Release URL for a paid installer. Use the private bucket and short-lived signed download URL.

## 5. ChurchFlow Pro desktop cloud backup

The desktop settings panel now provides manual encrypted backup and restore for the local ChurchFlow library. The archive includes saved `churchflow-data` library data, imported PowerPoint/PDF source files and generated PDFs, and imported background media.

The desktop encrypts the archive locally with AES-256-GCM and a passphrase-derived key before sending it to the authenticated `cloud-backup` Edge Function. The passphrase is not stored or sent to the server. Users must keep it safe to restore on another computer.

Cloud backup is limited to an 8 MB encrypted payload. Saves use revision checks; a conflict is reported rather than silently replacing a newer cloud backup. Restore requires explicit confirmation before replacing the current local library.

**The cloud-backup migration and Edge Function must be deployed to Supabase before the desktop controls can work against production.** The feature has passed repository Windows CI validation, but a real cross-device Supabase backup/restore test has not yet been completed.
