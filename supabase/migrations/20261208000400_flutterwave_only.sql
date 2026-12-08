-- ChurchFlow Pro now uses Flutterwave for all new payments.
-- Preserve historical provider values, but default all future orders to Flutterwave.
alter table public.pro_orders alter column provider set default 'flutterwave';
