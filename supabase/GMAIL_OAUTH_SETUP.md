# ChurchFlow Gmail API setup

This integration connects the ChurchFlow automated sender mailbox support.churchflow@gmail.com to Gmail API. It is the primary sender for application-generated transactional email; Mailjet is the only fallback. Resend is not used. It does not configure Supabase Auth confirmation or password-reset email delivery; those still use Supabase Auth SMTP or a supported Auth Send Email Hook.

## OAuth callback URL

Create a Google OAuth client of type **Web application** and register this exact authorized redirect URI:

`https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/gmail-oauth-callback`

The OAuth client must be in the Google Cloud project **ChurchFlow Mailer**. Keep the consent screen External / Testing while testing, and keep `support.churchflow@gmail.com` in the test users list.

## Required Supabase Edge Function secrets

Set these only in Supabase Edge Function secrets (never in website/config.js or Git):

- `GMAIL_OAUTH_CLIENT_ID`: OAuth client ID from Google Cloud.
- `GMAIL_OAUTH_CLIENT_SECRET`: OAuth client secret from Google Cloud.
- `GMAIL_OAUTH_OWNER_EMAIL`: `support.churchflow@gmail.com`.
- `GMAIL_OAUTH_REDIRECT_URI`: the exact callback URL above.
- `GMAIL_OAUTH_STATE_SECRET`: a newly generated random secret of at least 32 bytes, represented as a long random text string.
- `GMAIL_TOKEN_ENCRYPTION_KEY`: a newly generated 32-byte key encoded as standard Base64. It must decode to exactly 32 bytes.
- `GMAIL_INTERNAL_API_KEY`: a separate newly generated random secret used only for internal Edge Function-to-Edge Function mail calls.

Do not reuse the Google client secret as either encryption or internal API key. Never paste secrets into chat, GitHub issues, website files, or screenshots.

## Connection flow

1. Deploy the pending migration and the three Gmail Edge Functions.
2. Set the secrets above in Supabase.
3. Create the Google OAuth client and add the callback URL exactly as shown.
4. Ensure the mailbox owner has a verified ChurchFlow account whose sign-in email is `support.churchflow@gmail.com`.
5. Sign in to that account at `https://fmddars.github.io/CHURCHFLOW/account.html`.
6. Open `https://fmddars.github.io/CHURCHFLOW/gmail-connect.html` and choose **Connect automated sender**.
7. On Google's page, choose `support.churchflow@gmail.com` and approve the Gmail send permission.
8. The callback verifies the signed, one-use state, checks the returned Gmail account, encrypts the refresh token with AES-256-GCM and stores it in a table inaccessible to anon/authenticated roles.

All application-generated transactional messages try the connected support.churchflow@gmail.com Gmail mailbox first. After a definitive Gmail rejection, the shared dispatcher tries the configured Mailjet sender. Resend is not configured or used. Supabase Auth verification and password-reset messages remain separately controlled by Auth SMTP.

## Security and operational notes

- The Gmail send endpoint has JWT verification disabled only because it is called server-to-server; it rejects requests without the private `x-churchflow-internal-key` secret.
- The OAuth start endpoint requires a valid Supabase JWT and only permits the verified configured owner account.
- The callback uses signed state, a one-use nonce with a ten-minute expiry, Google account identity checking, and encrypted refresh-token storage.
- Rotate the OAuth client secret, state secret, encryption key and internal API key if any are exposed. Changing the encryption key requires reconnecting Gmail because existing ciphertext will no longer decrypt.
- Google OAuth apps in Testing can have refresh-token lifetime restrictions. Testing is for initial verification only, not a guarantee of continuous production mail delivery. Check current Google OAuth publishing and verification requirements before moving to production.
- This Gmail API connection is for ChurchFlow's custom support notifications. Supabase Auth signup confirmations, invitations and password resets are separate and are not switched by this integration.
