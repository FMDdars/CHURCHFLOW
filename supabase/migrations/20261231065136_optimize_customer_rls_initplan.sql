-- Evaluate auth.uid() once per statement rather than once per row.
ALTER POLICY "Customers can read their own Pro device activations"
  ON public.pro_device_activations
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Customers can read their own Pro entitlement"
  ON public.pro_entitlements
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Customers can read their own Pro orders"
  ON public.pro_orders
  USING ((SELECT auth.uid()) = user_id);
