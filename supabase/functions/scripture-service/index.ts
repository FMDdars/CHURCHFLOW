const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200, cache = "no-store") => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": cache },
});
const validBibleId = (value: string) => /^[a-f0-9]{16}-[0-9]{2}$/i.test(value);
const API_ROOT = "https://rest.api.bible/v1";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const apiKey = Deno.env.get("API_BIBLE_API_KEY") || "";
  if (!apiKey) return reply({
    error: "The ChurchFlow Scripture service is not configured yet. The administrator must connect an API.Bible commercial plan and add its server-side API key.",
    code: "SCRIPTURE_PROVIDER_NOT_CONFIGURED",
  }, 503);

  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return reply({ error: "Invalid Scripture request." }, 400); }

  const action = String(body.action || "");
  const bibleId = String(body.bibleId || "");
  const query = String(body.query || "").trim();
  const passageId = String(body.passageId || "");

  let target = "";
  let cache = "private, max-age=0, no-store";
  if (action === "list-bibles") {
    target = "/bibles?include-full-details=true";
    cache = "public, max-age=0, s-maxage=300";
  } else if (action === "search") {
    if (!validBibleId(bibleId) || query.length < 2 || query.length > 120) {
      return reply({ error: "Choose a translation and enter a reference or search term." }, 400);
    }
    target = "/bibles/" + encodeURIComponent(bibleId) + "/search?" + new URLSearchParams({
      query, limit: "20", sort: "relevance", fuzziness: "AUTO",
    }).toString();
  } else if (action === "passage") {
    if (!validBibleId(bibleId) || !/^[A-Za-z0-9.]+-[A-Za-z0-9.]+$/.test(passageId)) {
      return reply({ error: "The selected Scripture passage is invalid." }, 400);
    }
    target = "/bibles/" + encodeURIComponent(bibleId) + "/passages/" + encodeURIComponent(passageId)
      + "?content-type=text&include-verse-numbers=true&include-titles=false";
  } else {
    return reply({ error: "Unsupported Scripture action." }, 400);
  }

  try {
    const upstream = await fetch(API_ROOT + target, {
      method: "GET",
      headers: { "api-key": apiKey, "Accept": "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const status = upstream.status === 403 ? 403 : upstream.status === 404 ? 404 : upstream.status === 429 ? 429 : 502;
      const message = upstream.status === 403
        ? "This translation is not included in the ChurchFlow Scripture provider licence."
        : upstream.status === 404
          ? "The requested Bible passage could not be found."
          : upstream.status === 429
            ? "The Scripture provider is temporarily rate-limiting requests. Please wait and try again."
            : "The Scripture provider could not complete the request.";
      return reply({ error: message, code: "SCRIPTURE_PROVIDER_" + upstream.status }, status);
    }
    return reply(payload, 200, cache);
  } catch (error) {
    console.error("Scripture provider request failed:", error instanceof Error ? error.name : "UnknownError");
    return reply({ error: "The online Scripture service is temporarily unavailable. Check the connection and try again.", code: "SCRIPTURE_PROVIDER_UNAVAILABLE" }, 503);
  }
});
