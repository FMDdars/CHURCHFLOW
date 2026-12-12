# ChurchFlow Pro account, payment and licence backend

This folder contains the ChurchFlow Pro account and service backend:

- Supabase Auth for registration, email verification, sign-in and password recovery.
- Server-side Flutterwave checkout, transaction verification, refund verification and entitlement updates.
- Device activation, validation, deactivation and active-Pro entitlement checks.
- Private, short-lived signed downloads from the `pro-downloads` Storage bucket.
- Encrypted cloud backup/restore, team accounts, shared media and shared service plans.
- Team membership and role checks enforced in Edge Functions and database policies.

The public website is hosted on GitHub Pages. It is static hosting; passwords, payment verification, licence issuance and private downloads are handled by Supabase.

## Production readiness

**ChurchFlow Pro is not ready for public paid sales until the production acceptance steps below are completed.** Passing source checks and building an installer do not prove that the production Supabase project, merchant account, payment webhooks, private download flow or customer installation has been accepted.

The payment processor account, business verification and payout accounts must be owned and managed by an eligible adult or authorised business owner. Start with Flutterwave test mode. Do not enable live keys until the business owner has completed the provider's approval process.

A Nigerian business's ability to accept and settle NGN and USD depends on merchant eligibility and current Flutterwave terms. Confirm USD availability before advertising USD checkout.

## 1. Supabase project and migrations

1. Use the Supabase project owned by the authorised project/business owner.
2. In Supabase Auth settings, allow these redirect URLs: `https://fmddars.github.io/CHURCHFLOW/account.html` and `https://fmddars.github.io/CHURCHFLOW/remote-controller.html`. The account and Internet Controller signup flows return verified users to the page where signup began.
3. Apply every file in `migrations/` in timestamp order. The current migration series is:

   - `20261208000100_churchflow_pro.sql`
   - `20261208000200_flutterwave_device_licensing.sql`
   - `20261208000300_private_pro_download_bucket.sql`
   - `20261208000400_flutterwave_only.sql`
   - `20261208000500_flutterwave_refund_tracking.sql`
   - `20261208000600_pro_cloud_backups.sql`
   - `20261208000700_pro_team_accounts.sql`
   - `20261208000800_pro_team_media.sql`
   - `20261208000900_pro_download_bucket_size.sql`
   - `20261208001000_pro_remote_control.sql`
   - `20261208001100_pro_pastor_role.sql`
   - `20261208001200_pro_team_services.sql`
   - `20261209000100_team_service_schedule_timezone.sql`
   - `20261209000200_atomic_pro_device_activation.sql`
   - `20261209000300_secure_remote_control_relay.sql`
   - `20261209000400_cloud_remote_controller_clients.sql`
   - `20261211000100_churchflow_support_tickets.sql`
   - `20261211000200_gmail_oauth_mailer.sql`
   - `20261211000300_account_presence.sql`

4. The private-download migrations create and configure the private `pro-downloads` Storage bucket. Do not make it public.
5. The separate ChurchFlow Pro installer is built by GitHub Actions and uploaded in private chunks when the authorised storage secret is configured. The current private manifest contract includes per-chunk SHA-256 and byte-size metadata. The account page verifies each chunk before assembling the installer. After merging download-integrity changes, build and upload a fresh Pro installer so the stored manifest matches that contract.
6. Deploy all nineteen Edge Functions:

   - `get-pro-prices`
   - `create-flutterwave-checkout`
   - `flutterwave-webhook`
   - `flutterwave-refund-webhook`
   - `activate-device`
   - `validate-device`
   - `deactivate-device`
   - `request-download`
   - `cloud-backup`
   - `team-accounts`
   - `team-media`
   - `team-services`
   - `churchflow-admin` (protected administration API, account controls, audit access and Support Centre inbox management)
   - `support-intake` (public Support Centre submission endpoint; server-side validation and private ticket insertion)
   - `remote-control` (cloud controller relay)
   - `account-presence` (authenticated desktop and website account heartbeat, visible only to server-side admin aggregation)
   - `gmail-oauth-start` (verified mailbox-owner authorization start)
   - `gmail-oauth-callback` (Google OAuth callback and encrypted refresh-token storage)
   - `gmail-send` (private server-to-server Gmail API delivery)

### Controlled production deployment

The repository includes `.github/workflows/deploy-supabase.yml`. It applies pending migrations and deploys all nineteen functions from `main`. It requires the authorised administrator's GitHub repository secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`, and the explicit workflow input `DEPLOY`.

**Do not run this workflow without the authorised administrator's explicit approval.** This workflow changes the production database and Edge Functions. It does not configure Flutterwave secrets, approve prices, enable live payments or build/upload the Pro installer.

The local helper `scripts/deploy-supabase.ps1` deploys the same nineteen functions and applies migrations. Run it only from the repository root while authenticated as an authorised Supabase administrator.

## 2. Supabase secrets

Configure secrets in the Supabase project, never in website JavaScript or Git:

- `FLUTTERWAVE_SECRET_KEY`: use the Flutterwave test secret key initially.
- `FLUTTERWAVE_WEBHOOK_SECRET_HASH`: the webhook secret hash configured in Flutterwave.
- `CHURCHFLOW_PRO_MAX_DEVICES`: optional device limit (default 2; allowed range 1–10).
- `CHURCHFLOW_SITE_ORIGIN`: `https://fmddars.github.io`
- `CHURCHFLOW_SITE_URL`: `https://fmddars.github.io/CHURCHFLOW`
- `CHURCHFLOW_PRO_DOWNLOAD_BUCKET`: `pro-downloads`
- `CHURCHFLOW_PRO_DOWNLOAD_OBJECT`: `ChurchFlow-Pro-Setup-x64.exe` (or the exact configured object name).
- `CHURCHFLOW_PRO_PRICE_CATALOG`: the business-approved price catalogue.

Supabase service/secret keys and Flutterwave secrets must remain server-side. The browser's `website/config.js` contains only the Supabase project URL and publishable key. Never put a service-role key, payment secret or webhook signing secret in it.

### ChurchFlow email and support contact

The ChurchFlow automated sender and public support/reply address is `support.churchflow@gmail.com`. Support tickets are stored in Supabase. The Support Centre and Admin Dashboard use one central AI email writer to compose customer-ready messages from the administrator's reason, confirmed details and timeframe, then send through the shared Gmail → Resend → Mailjet delivery route. The connected Gmail mailbox is primary, Resend is secondary, and Mailjet is the final backup. The public support form also generates an AI-written internal notification for the support inbox.

Configure these Supabase Edge Function secrets (an authorised administrator must manage them):
- `CHURCHFLOW_OPENAI_API_KEY` (or `OPENAI_API_KEY`): central server-side AI provider key. Never expose it to website JavaScript or customers.
- `CHURCHFLOW_EMAIL_BACKUP_GEMINI_API_KEY`: optional server-side Google Gemini backup key. OpenAI remains the primary provider; Gemini is called automatically only if the primary request fails or returns an unusable draft. Never expose this key to website JavaScript or customers.
- `CHURCHFLOW_EMAIL_BACKUP_GEMINI_MODEL`: optional Gemini backup model override; defaults to `gemini-2.5-flash`.
- `CHURCHFLOW_EMAIL_MODEL`: optional model override; defaults to `gpt-4o-mini`.
- `RESEND_API_KEY`: Resend API key with permission to send from the verified ChurchFlow sender.
- `CHURCHFLOW_RESEND_FROM_EMAIL` (preferred) or `CHURCHFLOW_ADMIN_FROM_EMAIL`: sender address on a domain verified in Resend. Do not use the public Gmail support address as the Resend From address; it belongs in Reply-To only.\n- `MAILJET_API_KEY` and `MAILJET_API_SECRET`: optional Mailjet API credentials for the tertiary delivery route.\n- `CHURCHFLOW_MAILJET_FROM_EMAIL`: sender address verified in Mailjet.\n- `CHURCHFLOW_MAILJET_FROM_NAME`: optional sender display name; defaults to `ChurchFlow Support`.\n\nSee [MAILJET_SETUP.md](MAILJET_SETUP.md) for Mailjet account setup and verification. Mailjet credentials must remain Supabase Edge Function secrets.

A Resend HTTP 403 usually means the sender/domain is not verified for the selected account/API key or the key lacks the required sending permission. Check the Resend Domains page and email logs. The exact provider response is recorded in Supabase Edge Function logs; do not place API keys in Git or browser code.

Supabase Auth confirmation and password-reset messages remain security-managed Supabase Auth templates and use the Auth SMTP configuration. Keep their secure action links in the Auth templates; do not ask the AI writer to invent or rewrite security tokens. Team invitations and admin-issued account invitations use generated Supabase action links, appended server-side to AI-composed messages.

### Price catalogue

Prices use the smallest currency unit: kobo for NGN and cents for USD. An authorised business owner must approve every amount and verify merchant currency support before enabling it. Zero amounts and disabled plans are placeholders, not sale prices.

The approved ChurchFlow Pro price schedule is:

| Plan | NGN | USD |
|---|---:|---:|
| Monthly | ₦4,500 | $6.99 |
| Annual | ₦45,000 | $69.99 |
| Lifetime | ₦125,000 | $179.00 |

Use this exact JSON as the value of the Supabase Edge Function secret `CHURCHFLOW_PRO_PRICE_CATALOG`. Amounts are stored in kobo/cents:

```json
{
  "NGN": {
    "monthly": { "amountMinor": 450000, "displayPrice": "₦4,500", "flutterwaveEnabled": false },
    "annual": { "amountMinor": 4500000, "displayPrice": "₦45,000", "flutterwaveEnabled": false },
    "lifetime": { "amountMinor": 12500000, "displayPrice": "₦125,000", "flutterwaveEnabled": false }
  },
  "USD": {
    "monthly": { "amountMinor": 699, "displayPrice": "$6.99", "flutterwaveEnabled": false },
    "annual": { "amountMinor": 6999, "displayPrice": "$69.99", "flutterwaveEnabled": false },
    "lifetime": { "amountMinor": 17900, "displayPrice": "$179.00", "flutterwaveEnabled": false }
  }
}
```

Keep `flutterwaveEnabled` false until the authorised merchant administrator has confirmed that the Flutterwave account can accept and settle the corresponding currency and completed test-mode checkout and webhook verification. Enable each plan/currency pair only after those checks. The displayed prices are approved, but this does not itself activate live payments.

ChurchFlow Pro currently uses one-time Flutterwave payments. Monthly and annual access periods are 30 and 365 days; customers renew manually. Do not describe these as automatically recurring subscriptions.

## 3. Website and Flutterwave test setup

The public account page is `website/account.html`. The public browser config is `website/config.js` and may contain only the Supabase URL and publishable/anon key.

Before accepting payments:

1. The authorised business owner configures the Flutterwave merchant account and confirms NGN/USD acceptance and settlement.
2. Add the Flutterwave test secret and webhook secret hash to Supabase.
3. Configure the payment webhook URL as `https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/flutterwave-webhook`.
4. Configure the refund webhook URL as `https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/flutterwave-refund-webhook` and enable V3 refund notifications.
5. Configure only approved test catalogue entries supported by the merchant account.
6. Test successful and failed purchases, webhook signature rejection, webhook retries/duplicate events, amount/currency mismatches, user/order matching, entitlement activation, expiry, device limits, signed-download expiry, partial refunds and full refunds.
7. Confirm the website can retrieve the active entitlement, request a signed private download and verify every downloaded chunk.

The server independently verifies transactions and refunds with Flutterwave. A browser success redirect must never grant a licence. Never fake a successful payment test or enable live checkout using unapproved prices.

## 4. Current ChurchFlow Pro implementation and acceptance boundaries

The repository now contains more than the original entitlement registry. Current implementation foundations include:

- Pro-gated AI slide design, scripture assistance using operator-supplied passage text, song assistance and consent-based live sermon captions. Each AI assistant request asks for confirmation that the selected action/model will be sent to OpenAI and may incur API charges. Live captions require fresh microphone consent and automatically stop after a selectable 5/10/15/30-minute session limit (10 minutes by default). This is a per-session guardrail, not a provider-wide spending cap; configure OpenAI account budgets and monitor usage. Provider, microphone and audience-output runtime acceptance is still required.
- Multi-operator LAN Web Controller sessions with Administrator, Operator, Pastor and Monitor roles, server-side route/command permissions, expiry and revocation. The controller is restricted to private LAN interfaces and devices on the same trusted router. Internet-based remote control is intentionally disabled and is not part of this release.
- Independent per-display content routing, confidence monitor, slide transitions, service automation/scheduling, service history and recovery.
- Standalone RTMP Studio using a separately supplied FFmpeg executable, Windows audio-device discovery, device refresh and diagnostics. OBS WebSocket control is a separate optional integration. Validate real capture/audio and playback against a test RTMP destination; do not treat a mock test as a live stream test.
- NDI sender/receiver diagnostics and camera compositing. A receiver connection count is diagnostic only; real NDI video decode/synchronisation and multi-monitor acceptance are still required.
- Team accounts, membership/invitations/roles, shared media and shared service plans with timezone-aware scheduling.
- Command Centre monitoring for service progress, displays, NDI/controller state, connected operators and screen assignments.
- Encrypted cloud backup/restore with revision conflict handling.

These are source/automated-validation claims, not a statement that every production service or physical device has passed acceptance. The separate Pro installer has passed packaging/private-upload runs, but must be refreshed from the latest merged `main` and tested on a clean Windows machine, including upgrade and updater recovery. Device activation limits are enforced by a service-role-only Postgres function using transaction-scoped advisory locks. This prevents simultaneous activation requests from exceeding personal or team device limits. The Edge Function still verifies the authenticated user and active entitlement before calling the database function.

The repository now commits `package-lock.json`; Windows and Pro workflows use `npm ci` and fail on high/critical npm advisories. The current dependency audit has zero production advisories and zero high/critical findings overall; eleven moderate advisories remain in the Electron build-tool dependency tree and should be revisited when a stable upstream fix is available.

Desktop Pro features must continue to require an active server entitlement and activated device in the main process/backend. Free's normal local presentation workflow must remain useful offline.

## 5. Desktop cloud backup

The desktop settings panel provides manual encrypted backup and restore for the local ChurchFlow library. The archive includes saved `churchflow-data` library data, imported PowerPoint/PDF source files and generated PDFs, and imported background media.

The desktop encrypts the archive locally with AES-256-GCM and a passphrase-derived key before sending it to the authenticated `cloud-backup` Edge Function. The passphrase is not stored or sent to the server. Users must keep it safe to restore on another computer.

Cloud backup is limited to an 8 MB encrypted payload. Saves use revision checks; conflicts are reported rather than silently replacing newer cloud data. Restore requires explicit confirmation before replacing the current local library.

**The cloud-backup migration and Edge Function must be deployed to Supabase before these controls can work against production.** Repository Windows CI validation is not a substitute for a real cross-device backup/restore test.


## 6. Web Controller scope

ChurchFlow's supported Web Controller for this release is LAN-only. The desktop binds only to detected private IPv4 addresses; phones and tablets must connect to the same trusted church router. The internet relay is intentionally disabled in the desktop UI and IPC bridge, its Supabase Edge Function is excluded from production deployment, and any previously saved host session is revoked on startup. Historical remote-control database migrations remain in the migration history but are not used by the LAN controller.


## 7. Gmail API support-mail integration

ChurchFlow includes a server-side Gmail OAuth integration for support notifications. See [GMAIL_OAUTH_SETUP.md](GMAIL_OAUTH_SETUP.md) for the exact callback URL, required Supabase secrets and connection steps. The static connection page is `website/gmail-connect.html`.

The Gmail OAuth migration creates private token and one-use state tables. The refresh token is encrypted with AES-256-GCM before storage. The Gmail send function is server-to-server only and requires a separate internal API secret. All application-generated transactional email uses the connected Gmail mailbox first, then Resend, then Mailjet through the shared delivery helper.

This does **not** replace Supabase Auth SMTP. Signup verification, password reset and Auth invitation messages remain on the separate Supabase Auth email configuration until an approved custom Auth email integration is implemented and tested.


## 8. Universal transactional email delivery failover

All application-generated transactional email uses `supabase/functions/_shared/email-delivery.ts`:

1. The connected `support.churchflow@gmail.com` Gmail mailbox is attempted first through the private `gmail-send` Edge Function.
2. If Gmail rejects the request or cannot be reached, the same recipient, subject, reply-to and message are submitted through the configured Resend sender using `RESEND_API_KEY` and the verified `CHURCHFLOW_RESEND_FROM_EMAIL` (or legacy `CHURCHFLOW_ADMIN_FROM_EMAIL`).
3. The caller receives the successful provider and delivery ID. If neither provider confirms delivery, the operation reports failure rather than claiming the email was sent.

This shared route covers Admin Dashboard customer messages and account-action notices, administrator invitations, Pro access/subscription notices, team invitations, and public Support Centre notifications. Keep `gmail-send` deployed with the other Edge Functions.

Required server-side configuration:
- Keep the existing Resend API key and verified sender configuration as the secondary delivery route.\n- Optionally configure the Mailjet API key pair and verified sender as the tertiary route; see `MAILJET_SETUP.md`.
- Complete the one-time Gmail OAuth connection using `GMAIL_OAUTH_SETUP.md`.
- Configure the Gmail OAuth client, token encryption and internal-call secrets documented in that guide, including `GMAIL_INTERNAL_API_KEY`.
- Do not put provider credentials in Git, website JavaScript, or chat.

**Important boundary:** Supabase Auth's own signup verification, password-reset and Auth-generated invitation emails are still controlled by Supabase Auth SMTP/templates. This application-level failover does not silently intercept those security emails; configure and monitor the Auth mail transport separately. A provider timeout can also be ambiguous if the provider accepted a message but its response was lost, so operational logs should be checked before manually resending a time-sensitive notice.
