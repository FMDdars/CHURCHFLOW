const origin = Deno.env.get("CHURCHFLOW_SITE_ORIGIN") || "https://fmddars.github.io";
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return reply({ error: "Internet remote control has been retired. Use the LAN Web Controller on the same trusted local network." }, 410);
});
