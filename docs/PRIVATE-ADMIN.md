# ChurchFlow private administration

The administration portal is published at:

`https://fmddars.github.io/CHURCHFLOW/admin.html`

The page is intentionally not linked from the public navigation and carries `noindex,nofollow,noarchive` metadata. The GitHub Pages host serves static files publicly, so the HTML itself is not a private file; **all account data and every administrative operation are protected by the server-side allowlist in the `churchflow-admin` Edge Function**. A guessed URL or a normal ChurchFlow customer account does not grant access.

## Access levels

- `PRO_CONTROLLER`: full account overview, contact/device details, and assignment of `CONTROLLER` or `OPERATOR` roles.
- `CONTROLLER`: account and licence overview with contact and active-device details; cannot grant administrative access.
- `OPERATOR`: read-only account metrics and directory with email addresses masked; no device details or role management.

A `PRO_CONTROLLER` cannot promote another account to `PRO_CONTROLLER` from the browser. That highest privilege must be appointed by the trusted project owner through the Supabase SQL Editor.

## First-time production setup

1. Merge the feature PR to `main`.
2. Run the **Deploy ChurchFlow Pro backend** GitHub Actions workflow on `main`, entering the required confirmation value `DEPLOY`. This applies the new migration and deploys the `churchflow-admin` Edge Function together with the existing functions.
3. In Supabase Authentication, ensure the intended first administrator account exists and has a verified email address.
4. In Supabase SQL Editor, run the following statement after replacing the email placeholder with that verified account's email:

```sql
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
