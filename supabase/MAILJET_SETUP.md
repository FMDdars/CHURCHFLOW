# ChurchFlow Mailjet backup delivery setup

ChurchFlow transactional email uses this provider order:

1. Connected ChurchFlow Gmail (primary).
2. Resend (secondary).
3. Mailjet (tertiary).

Mailjet is optional. It is attempted only when Gmail is known to be unavailable before submission, or Resend explicitly rejects the message before acceptance. Network failures and ambiguous/server-error responses stop automatic failover to avoid duplicate messages.

## Server-side Supabase secrets

An authorised project administrator should add these under Supabase Edge Function secrets:

- `MAILJET_API_KEY`: Mailjet API key.
- `MAILJET_API_SECRET`: matching Mailjet secret key.
- `CHURCHFLOW_MAILJET_FROM_EMAIL`: sender address verified in the Mailjet account.
- `CHURCHFLOW_MAILJET_FROM_NAME`: optional display name; defaults to `ChurchFlow Support`.

Keep all values out of Git, website JavaScript, desktop application files, issue comments and chat. Never use the public Gmail support address as the Mailjet From address unless that address/domain has been verified by Mailjet. The Reply-To address remains `support.churchflow@gmail.com`.

## Mailjet account checks

Before enabling Mailjet for live messages, the authorised account owner should:

1. Complete Mailjet account and sender/domain verification.
2. Create an API key pair with permission to send email.
3. Add the four secrets above in Supabase.
4. Deploy the updated shared email-delivery Edge Function code through the authorised production deployment workflow.
5. Send a controlled test to an inbox the owner controls and inspect the Mailjet activity log and Supabase Edge Function logs.

Adding the code does not create a Mailjet account, provision secrets, verify a sender, or deploy production functions. Do not enable live customer messaging until the owner confirms the test.

## Scope

This route covers application-generated transactional mail that calls `sendChurchFlowTransactionalEmail`, including support notifications, admin messages and team/account notices. Supabase Auth verification and password-reset messages remain controlled by Supabase Auth SMTP settings and are not automatically routed through this Mailjet integration.
