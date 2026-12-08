-- Allow the private ChurchFlow Pro installer (approximately 150 MB) to be stored.
-- Supabase project-level storage limits still apply; this bucket setting cannot exceed the project's plan limit.
update storage.buckets
set file_size_limit = 209715200
where id = 'pro-downloads';
