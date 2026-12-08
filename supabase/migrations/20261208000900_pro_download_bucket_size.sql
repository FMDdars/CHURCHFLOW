-- Each installer part is 32 MiB so it fits within common per-object storage limits.
-- The authenticated download endpoint reconstructs the full installer from private parts.
update storage.buckets
set file_size_limit = 33554432
where id = 'pro-downloads';
