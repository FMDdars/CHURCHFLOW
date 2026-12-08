-- Ensure ChurchFlow Pro's installer bucket exists and is private.
-- The Edge Function uses the service-role key to create short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('pro-downloads', 'pro-downloads', false)
on conflict (id) do update set public = false;
