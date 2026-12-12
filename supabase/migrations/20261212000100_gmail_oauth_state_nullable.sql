-- Gmail OAuth start is intentionally public and uses a one-time signed state.
-- It does not require a ChurchFlow user session; the callback independently
-- verifies the configured Google mailbox before storing the encrypted token.
alter table public.gmail_oauth_states
  alter column user_id drop not null;
