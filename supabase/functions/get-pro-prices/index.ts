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

// Public display defaults only. Checkout still requires an explicit server-side
// catalogue entry with flutterwaveEnabled=true and a configured provider secret.
const defaultCatalog = {
  NGN: {
    monthly: { amountMinor: 450000, displayPrice: "₦4,500" },
    annual: { amountMinor: 4500000, displayPrice: "₦45,000" },
    lifetime: { amountMinor: 12500000, displayPrice: "₦125,000" },
  },
  USD: {
    monthly: { amountMinor: 699, displayPrice: "$6.99" },
    annual: { amountMinor: 6999, displayPrice: "$69.99" },
    lifetime: { amountMinor: 17900, displayPrice: "$179.00" },
  },
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405);

  const raw = Deno.env.get("CHURCHFLOW_PRO_PRICE_CATALOG");
  let configuredCatalog: Record<string, Record<string, { amountMinor?: number; displayPrice?: string; flutterwaveEnabled?: boolean }>> = {};
  if (raw) {
    try {
      configuredCatalog = JSON.parse(raw);
    } catch {
      return reply({ configured: false, error: "The Pro price catalogue is not valid JSON.", plans: {} }, 500);
    }
  }

  const providerReady = Boolean(Deno.env.get("FLUTTERWAVE_SECRET_KEY"));
  const plans: Record<string, Record<string, { amountMinor: number; displayPrice: string; flutterwaveEnabled: boolean }>> = {};
  for (const currency of ["NGN", "USD"] as const) {
    plans[currency] = {};
    for (const planId of ["monthly", "annual", "lifetime"] as const) {
      const fallback = defaultCatalog[currency][planId];
      const entry = configuredCatalog?.[currency]?.[planId];
      const configuredAmount = Number(entry?.amountMinor);
      const amountMinor = Number.isSafeInteger(configuredAmount) && configuredAmount > 0
        ? configuredAmount
        : fallback.amountMinor;
      plans[currency][planId] = {
        amountMinor,
        displayPrice: typeof entry?.displayPrice === "string" ? entry.displayPrice : fallback.displayPrice,
        // A displayed default price is never sufficient to enable a live charge.
        flutterwaveEnabled: entry?.flutterwaveEnabled === true && providerReady,
      };
    }
  }

  return reply({
    configured: Boolean(raw),
    plans,
    providers: { flutterwave: providerReady },
  });
});
