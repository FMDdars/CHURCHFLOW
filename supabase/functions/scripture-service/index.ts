const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200, cache = "no-store") => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": cache },
});
const validTranslationId = (value: string) => /^[a-z0-9_-]{2,24}$/i.test(value);
const BIBLE_ROOT = "https://api.getbible.net/v3";
const QUERY_ROOT = "https://query.getbible.net/v3";
const SEARCH_ROOT = "https://search.getbible.net/v3";

function isRedistributable(item: Record<string, unknown>) {
  const license = [
    item.distribution_license, item.distribution_license_name,
    item.distribution_license_url, item.license, item.license_url,
  ].filter(Boolean).join(" ").toLowerCase();
  if (!license || /non.?commercial|\bnc\b|no.?derivatives|\bnd\b/.test(license)) return false;
  return /public.?domain|cc0|creativecommons\.org\/(?:publicdomain|licenses\/(?:by|by-sa))|creative commons attribution|\bcc.?by(?:-sa)?\b/.test(license);
}
function translationName(item: Record<string, unknown>, id: string) {
  return String(item.name || item.translation || item.name_local || item.abbreviation || id);
}
function licenceAttribution(item: Record<string, unknown>) {
  const licence = String(item.distribution_license || item.distribution_license_name || "Open distribution licence");
  const url = String(item.distribution_license_url || item.license_url || "");
  return "Source: GetBible. Distribution licence: " + licence + (url ? " (" + url + ")" : "");
}
async function getJson(url: string) {
  const response = await fetch(url, {
    headers: { "Accept": "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload?.detail === "string" ? payload.detail : "";
    const error = new Error(detail || "The public Scripture source returned HTTP " + response.status);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return payload;
}
function flattenChapters(payload: Record<string, any>) {
  return Object.values(payload).flatMap((chapter: any) => {
    if (!chapter || !Array.isArray(chapter.verses)) return [];
    return chapter.verses.map((verse: any) => ({
      reference: String(verse.name || (chapter.book_name + " " + chapter.chapter + ":" + verse.verse)),
      content: String(verse.text || ""),
    }));
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return reply({ error: "Invalid Scripture request." }, 400); }

  const action = String(body.action || "");
  const bibleId = String(body.bibleId || "").toLowerCase();
  const query = String(body.query || "").trim();
  const passageId = String(body.passageId || "").trim();

  try {
    if (action === "list-bibles") {
      const catalogue = await getJson(BIBLE_ROOT + "/translations.json");
      const entries = Array.isArray(catalogue) ? catalogue : Object.values(catalogue || {});
      const translations = (entries as Record<string, unknown>[])
        .filter((item) => item && typeof item === "object" && isRedistributable(item))
        .map((item) => {
          const id = String(item.abbreviation || item.id || "").toLowerCase();
          const rawLanguage = item.language;\n          const language = typeof rawLanguage === "string" ? rawLanguage : String((rawLanguage as Record<string, unknown> | undefined)?.nameLocal || (rawLanguage as Record<string, unknown> | undefined)?.name || item.lang || item.language_name || "Unknown language");
          const name = translationName(item, id);
          return {
            id, name, nameLocal: name, abbreviation: id, abbreviationLocal: id,
            language: { name, nameLocal: language },
            copyright: licenceAttribution(item),
          };
        })
        .filter((item) => validTranslationId(item.id))
        .sort((a, b) => a.name.localeCompare(b.name));
      return reply({ data: translations }, 200, "public, max-age=0, s-maxage=3600");
    }

    if (action === "search") {
      if (!validTranslationId(bibleId) || query.length < 2 || query.length > 120) {
        return reply({ error: "Choose a translation and enter a reference or search term." }, 400);
      }
      const url = SEARCH_ROOT + "/" + encodeURIComponent(bibleId) + "?" + new URLSearchParams({
        q: query, limit: "20", sort: "relevance",
      }).toString();
      const payload = await getJson(url);
      const matches = Array.isArray(payload.matches) ? payload.matches : [];
      const chapters = payload.results || {};
      const passages = matches.map((match: Record<string, any>) => {
        const key = bibleId + "_" + match.book_nr + "_" + match.chapter;
        const chapter = chapters[key];
        const verse = chapter?.verses?.find((item: Record<string, any>) => Number(item.verse) === Number(match.verse));
        return {
          id: String(match.reference || ""),
          reference: String(match.reference || "Scripture result"),
          content: String(verse?.text || ""),
        };
      }).filter((item: { id: string; content: string }) => item.id && item.content);
      return reply({ data: { passages, total: payload.query?.total ?? passages.length } }, 200, "public, max-age=0, s-maxage=60");
    }

    if (action === "passage") {
      if (!validTranslationId(bibleId) || !passageId || passageId.length > 160 || /[<>]/.test(passageId)) {
        return reply({ error: "The selected Scripture passage is invalid." }, 400);
      }
      const payload = await getJson(QUERY_ROOT + "/" + encodeURIComponent(bibleId) + "/" + encodeURIComponent(passageId));
      const chapters = Object.values(payload || {}) as Record<string, any>[];
      const verses = chapters.flatMap((chapter) => Array.isArray(chapter.verses) ? chapter.verses : []);
      const text = verses.map((verse) => String(verse.name || "") + " " + String(verse.text || "")).join("\n");
      const first = chapters[0] || {};
      const reference = chapters.map((chapter) => String(chapter.book_name || "") + " " + String(chapter.chapter || "")).join("; ");
      if (!text.trim()) return reply({ error: "The selected Scripture passage could not be found." }, 404);
      return reply({
        data: {
          reference: passageId || reference,
          content: text,
          copyright: "Source: GetBible (" + String(first.translation || bibleId) + "). Check the translation catalogue for distribution terms.",
        },
      }, 200, "public, max-age=0, s-maxage=300");
    }

    return reply({ error: "Unsupported Scripture action." }, 400);
  } catch (error) {
    const statusCode = (error as Error & { status?: number }).status || 503;
    const status = statusCode === 404 ? 404 : statusCode === 429 ? 429 : statusCode === 400 ? 400 : 503;
    const message = status === 429
      ? "The public Scripture source is busy. Please wait briefly and try again."
      : status === 404
        ? "That reference or translation is not available from the public Scripture source."
        : status === 400
          ? (error instanceof Error ? error.message : "The Scripture request is invalid.")
          : "The online Scripture source is temporarily unavailable. Check the connection and try again.";
    console.error("GetBible request failed:", error instanceof Error ? error.message.slice(0, 180) : "UnknownError");
    return reply({ error: message, code: "GETBIBLE_" + statusCode }, status);
  }
});
