const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405);

  const raw = Deno.env.get("CHURCHFLOW_PRO_PRICE_CATALOG");
  if (!raw) return reply({ configured: false, plans: {} });

  try {
    const catalog = JSON.parse(raw);
    const plans: Record<string, Record<string, { amountMinor: number; displayPrice?: string; recurringEnabled?: boolean; flutterwaveEnabled?: boolean }>> = {};
    for (const currency of ["NGN", "USD"]) {
      plans[currency] = {};
      for (const planId of ["monthly", "annual", "lifetime"]) {
        const entry = catalog?.[currency]?.[planId];
        if (entry && Number.isSafeInteger(Number(entry.amountMinor)) && Number(entry.amountMinor) > 0) {
          plans[currency][planId] = {
            amountMinor: Number(entry.amountMinor),
            recurringEnabled: Boolean(entry.planCode),
            flutterwaveEnabled: entry.flutterwaveEnabled === true && Boolean(Deno.env.get("FLUTTERWAVE_SECRET_KEY")),
            ...(typeof entry.displayPrice === "string" ? { displayPrice: entry.displayPrice } : {}),
          };
        }
      }
    }
    return reply({ configured: true, plans, providers: { paystack: Boolean(Deno.env.get("PAYSTACK_SECRET_KEY")), flutterwave: Boolean(Deno.env.get("FLUTTERWAVE_SECRET_KEY")) } });
  } catch {
    return reply({ configured: false, error: "The Pro price catalogue is not valid JSON.", plans: {} }, 500);
  }
});
