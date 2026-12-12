-- Gmail OAuth no longer requires a signed-in ChurchFlow user.
-- The OAuth start endpoint creates an anonymous, one-time state row and the
-- callback independently verifies the configured Google mailbox identity.
alter table public.gmail_oauth_states
  alter column user_id drop not null;
