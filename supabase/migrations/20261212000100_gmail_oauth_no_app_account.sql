-- Gmail OAuth is restricted by the Google mailbox identity verified in the callback,
-- not by a ChurchFlow application account. Keep user_id optional for compatibility
-- with the existing state table while allowing the mailbox owner to connect directly.
alter table public.gmail_oauth_states alter column user_id drop not null;
