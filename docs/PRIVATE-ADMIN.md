# ChurchFlow private administration

The administration portal is published at:

`https://fmddars.github.io/CHURCHFLOW/admin.html`

The page is intentionally not linked from the public navigation and carries `noindex,nofollow,noarchive` metadata. Sign-in requires the administrator email, matching username stored in Auth user metadata, and the Auth password. The GitHub Pages host serves static files publicly, so the HTML itself is not a private file; **all account data and every administrative operation are protected by the server-side allowlist in the `churchflow-admin` Edge Function**. A guessed URL or a normal ChurchFlow customer account does not grant access.

## Access levels

- `PRO_CONTROLLER`: full account overview, contact/device details, and assignment of `CONTROLLER` or `OPERATOR` roles.
- `CONTROLLER`: account and licence overview with contact and active-device details; cannot grant administrative access.
- `OPERATOR`: read-only account metrics and directory with email addresses masked; no device details or role management.

A `PRO_CONTROLLER` cannot promote another account to `PRO_CONTROLLER` from the browser. That highest privilege must be appointed by the trusted project owner through the Supabase SQL Editor.

## First-time production setup

1. Merge the feature PR to `main`.
2. Run the **Deploy ChurchFlow Pro backend** GitHub Actions workflow on `main`, entering the required confirmation value `DEPLOY`. This applies the new migration and deploys the `churchflow-admin` Edge Function together with the existing functions.
3. In Supabase Authentication, ensure the intended first administrator account exists and has a verified email address.
4. Set the owner username on that verified account in Supabase SQL Editor, then assign the PRO_CONTROLLER role. Use the exact username that will be entered at sign-in. Do not set or store a password in SQL; the account owner sets it through Supabase Auth privately:

```sql
update auth.users
set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', 'OWNER_USERNAME_HERE')
where lower(email) = lower('OWNER_EMAIL_HERE')
  and email_confirmed_at is not null;

insert into public.churchflow_admin_roles (user_id, role)
select id, 'PRO_CONTROLLER'
from auth.users
where lower(email) = lower('OWNER_EMAIL_HERE')
  and email_confirmed_at is not null
on conflict (user_id) do update
set role = excluded.role, updated_at = now();
```

5. Open the portal URL above and sign in with that account. The role allowlist is checked by the Edge Function on every request.

Do not put service-role keys, Flutterwave secrets, passwords, or admin credentials in website files or GitHub source. Do not enable public access to the role table. Removing a row from `churchflow_admin_roles` revokes that administrator's access.

## Data scope

The dashboard reads account creation/sign-in metadata from Supabase Auth, Pro licence state from `pro_entitlements`, and active device summaries from `pro_device_activations`. It does not expose payment history, transaction references, card details, webhook secrets, or service-role credentials.

## PRO CONTROLLER account management

The PRO CONTROLLER account-management panel supports:
- Creating accounts through Supabase Auth email invitations; administrators never choose or store customer passwords.
- Temporary account bans (1 hour to 365 days), permanent account bans, account suspension, restoring account access, and permanent deletion of customer accounts.\n- Account deletion is PRO_CONTROLLER-only, requires a reason and typing `DELETE`, rejects the signed-in administrator and every account with an administrator role, and records the target Auth user ID in the append-only audit trail. The audit row survives account deletion; database-linked customer records follow their configured foreign-key deletion rules. Confirmation email is attempted after deletion and may fail independently.
- A mandatory reason for every action. Ban/suspension notices are sent to the affected account's registered email before the Auth restriction is applied. If the email provider rejects the notice, the restriction is not applied.
- Append-only audit entries recording the administrator, affected account, action, reason, duration, status and email provider delivery ID. Account and financial records are retained.

### Required account-notice email configuration

Configure these Supabase Edge Function secrets before enabling account restrictions:
- `RESEND_API_KEY`: Resend API key for the verified sender domain.
- `CHURCHFLOW_ADMIN_FROM_EMAIL`: verified sender, e.g. `ChurchFlow Support <support@your-verified-domain.example>`.

The sender domain must be verified with Resend. Do not put either value in website JavaScript, repository files, or chat. Deploy the new migration and redeploy `churchflow-admin` after merging. The invitation action uses Supabase Auth's configured email provider; configure its SMTP/email templates separately.

A permanent ban is represented in ChurchFlow as an indefinite administrative status and is enforced at Supabase Auth with a long-duration ban. A PRO CONTROLLER must explicitly restore the account to reverse it. Temporary bans use a bounded duration and Auth expiry. The audit table has no application update/delete grants.

## Administrator team management

A signed-in PRO CONTROLLER can manage the day-to-day administration team from the **Administrator management** panel:

- Invite a new CONTROLLER or OPERATOR by email. The invited person sets their own password through the Supabase Auth invitation flow.
- Change an administrator between CONTROLLER and OPERATOR.
- Set individual read permissions for the account directory, customer email/contact details, and active device details.
- Revoke an administrator's access immediately. Re-adding them requires a new invitation or a new role assignment by a PRO CONTROLLER.
- Every invitation, role change, permission change and revocation requires a reason and is written to the append-only administrator audit log.

The permissions that can be customised are read-only scopes. They cannot grant PRO CONTROLLER, manage-administrator privileges, account bans, subscription controls, or any other privileged mutation. Those remain exclusive to PRO CONTROLLER. A PRO CONTROLLER cannot edit or revoke their own access, and browser-based actions cannot appoint another PRO CONTROLLER. The trusted project owner remains responsible for initial and additional PRO CONTROLLER appointments through the secure database process.

The migration `20261210000300_admin_fine_grained_permissions.sql` adds the per-administrator permission overrides. Apply all admin migrations in timestamp order before deploying the updated Edge Function and website.

A PRO CONTROLLER may also grant CONTROLLER or OPERATOR access to an existing verified customer account from the **Grant access to an existing account** form. This does not send a duplicate invitation; it attaches an administrator role to the selected existing account. It requires a reason and creates an audit entry. Existing administrators are excluded from that picker and are managed through the edit/revoke form.

Set `CHURCHFLOW_SITE_URL` to the full GitHub Pages project URL (`https://fmddars.github.io/CHURCHFLOW`) so Supabase Auth invitation links return to the correct `/admin.html` or `/account.html` route. `CHURCHFLOW_SITE_ORIGIN` remains the origin-only CORS allowlist value (`https://fmddars.github.io`). The corresponding redirect URLs must also be allowed in Supabase Authentication URL configuration.


## Complimentary Pro access grants

A PRO CONTROLLER can grant complimentary Pro access to any existing customer account with a verified email address. The grant form accepts a reason and a duration in whole days (1–3,650), or `0` for access with no scheduled expiry. The beneficiary receives an email describing the grant, duration and reason. If the email service rejects the message, the entitlement change is rolled back. Every successful grant is recorded in the append-only administrator audit log with the actor, beneficiary, reason, duration and email delivery ID.

The action is server-side restricted to `PRO_CONTROLLER`. It preserves an existing longer active entitlement, does not create a fake order, and does not alter payment, refund, or Flutterwave records. Configure `RESEND_API_KEY` and `CHURCHFLOW_ADMIN_FROM_EMAIL` using a verified sender before using this feature.

## Role-aware Email Studio

The Admin Dashboard Email Studio selects recipients only from the verified registered ChurchFlow account directory returned by the authenticated dashboard. The browser submits a Supabase Auth user ID, never an arbitrary email address. The `churchflow-admin` Edge Function resolves that ID to the current verified account email before composing or sending and records the affected account ID and email action in the administrator audit log.

Email Studio exposes dashboard operations as well as AI-assisted customer email:
- `PRO_CONTROLLER`: compose/send customer email (account welcome, account status, Pro licence/renewal, support follow-up, product announcement or maintenance); apply account access actions (temporary/permanent ban, suspend or restore); and grant complimentary Pro access.
- `CONTROLLER`: compose/send customer email (account status, Pro licence/renewal or support follow-up). Account restrictions and complimentary Pro grants remain PRO_CONTROLLER-only.
- `OPERATOR`: no Email Studio access.

All actions require `viewContactDetails` and are independently checked by the Edge Function. Account restrictions and complimentary Pro grants call the same server-side actions as the Account Controls dashboard and retain their reason, duration, notification and audit behavior. Customer email actions require draft review and send to one selected verified account. Changing the recipient, action or reason invalidates the current draft and requires regeneration. Hiding a control in the dashboard is not treated as an access-control boundary.


## Pro subscription oversight

The PRO CONTROLLER dashboard includes a Pro subscriptions workspace with each Pro entitlement's plan, current status, expiry date and calculated days remaining. The overview also counts active subscriptions expiring within 30 days and suspended Pro entitlements. Lifetime/no-expiry entitlements are labelled separately from dated subscriptions.

A PRO CONTROLLER may suspend or restore Pro feature access without disabling the customer's ChurchFlow account sign-in. The action preserves the entitlement row, plan, expiry date and payment/provider references; it changes only the entitlement status. A suspension/restoration requires a reason, sends a notice to the verified account email before applying the change, and writes an append-only audit entry. A suspended entitlement that has passed its expiry date cannot be restored as active; the customer must renew or receive an explicitly authorised complimentary grant. These actions do not alter Flutterwave charges, refunds or subscription records.

The subscription workspace is restricted server-side to PRO_CONTROLLER. CONTROLLER and OPERATOR roles cannot invoke the mutation even if they manually call the Edge Function.


## Universal email delivery backup

Admin Dashboard customer emails and account-action notices use ChurchFlow's shared transactional email route. Resend remains the primary sender; if it rejects a send or cannot be reached, the same message is attempted through the connected Gmail support mailbox. This includes suspension/restoration, administrator invitations, complimentary Pro grants, Pro entitlement notices and Email Studio messages. The action is applied only after the notice is confirmed as sent by one of the configured providers.

Keep the Resend sender configuration and the Gmail OAuth backup connection active. The Gmail backup requires the server-side secrets and OAuth connection described in `supabase/GMAIL_OAUTH_SETUP.md`; never paste credentials into the dashboard, GitHub source, or chat. Supabase Auth security messages (signup verification, password reset and Auth-managed invitations) remain on the separate Supabase Auth SMTP configuration.
