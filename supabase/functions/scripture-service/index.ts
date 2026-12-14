const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200, cache = "no-store") => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": cache },
});
const validVersionId = (value: string) => /^[a-z0-9_-]{2,32}$/i.test(value);
const BIBLE_API_ROOT = "https://bible.helloao.org/api";
const GETBIBLE_SEARCH_ROOT = "https://search.getbible.net/v3";

function isRedistributable(item: Record<string, any>) {
  const license = item.license && typeof item.license === "object" ? item.license : {};
  return license.publicDomain === true
    || (license.commercialUse === "allowed" && license.derivatives === "allowed");
}
function versionName(item: Record<string, any>, id: string) {
  return String(item.englishName || item.name || item.shortName || item.nameLocal || id);
}
function versionAttribution(item: Record<string, any>) {
  const license = item.license && typeof item.license === "object" ? item.license : {};
  const notice = String(item.licenseNotice || item.copyright || "").trim();
  const licenseUrl = String(item.licenseUrl || "").trim();
  const status = license.publicDomain === true ? "Public domain"
    : license.copyleft ? "Creative Commons share-alike"
      : "Open licence";
  return [notice, notice ? "" : status, licenseUrl ? "Licence: " + licenseUrl : "", "Source: Free Use Bible API (AO Lab)"]
    .filter(Boolean).join(" · ");
}
let cachedCatalogue: { value: Record<string, any>; expiresAt: number } | null = null;
async function getCatalogue() {
  if (cachedCatalogue && cachedCatalogue.expiresAt > Date.now()) return cachedCatalogue.value;
  const value = await getJson(BIBLE_API_ROOT + "/available_translations.json");
  cachedCatalogue = { value, expiresAt: Date.now() + 60 * 60 * 1000 };
  return value;
}
async function getJson(url: string) {
  const response = await fetch(url, {
    headers: { "Accept": "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload?.detail === "string" ? payload.detail
      : typeof payload?.message === "string" ? payload.message : "";
    const error = new Error(detail || "The public Scripture source returned HTTP " + response.status);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return payload;
}

const BOOKS: Record<string, { code: string; name: string }> = {};
function addBook(code: string, name: string, aliases: string[] = []) {
  for (const value of [name, code, ...aliases]) {
    const key = value.toLowerCase().replace(/[.']/g, "").replace(/\s+/g, " ").trim();
    BOOKS[key] = { code, name };
  }
}
[
  ["GEN","Genesis"],["EXO","Exodus"],["LEV","Leviticus"],["NUM","Numbers"],["DEU","Deuteronomy"],
  ["JOS","Joshua"],["JDG","Judges"],["RUT","Ruth"],["1SA","1 Samuel"],["2SA","2 Samuel"],
  ["1KI","1 Kings"],["2KI","2 Kings"],["1CH","1 Chronicles"],["2CH","2 Chronicles"],["EZR","Ezra"],
  ["NEH","Nehemiah"],["EST","Esther"],["JOB","Job"],["PSA","Psalms",["Psalm"]],["PRO","Proverbs"],
  ["ECC","Ecclesiastes"],["SNG","Song of Solomon",["Song of Songs","Song"]],
  ["ISA","Isaiah"],["JER","Jeremiah"],["LAM","Lamentations"],["EZK","Ezekiel"],["DAN","Daniel"],
  ["HOS","Hosea"],["JOL","Joel"],["AMO","Amos"],["OBA","Obadiah"],["JON","Jonah"],["MIC","Micah"],
  ["NAM","Nahum"],["HAB","Habakkuk"],["ZEP","Zephaniah"],["HAG","Haggai"],["ZEC","Zechariah"],["MAL","Malachi"],
  ["MAT","Matthew"],["MRK","Mark"],["LUK","Luke"],["JHN","John"],["ACT","Acts"],["ROM","Romans"],
  ["1CO","1 Corinthians"],["2CO","2 Corinthians"],["GAL","Galatians"],["EPH","Ephesians"],["PHP","Philippians"],
  ["COL","Colossians"],["1TH","1 Thessalonians"],["2TH","2 Thessalonians"],["1TI","1 Timothy"],["2TI","2 Timothy"],
  ["TIT","Titus"],["PHM","Philemon"],["HEB","Hebrews"],["JAS","James"],["1PE","1 Peter"],["2PE","2 Peter"],
  ["1JN","1 John"],["2JN","2 John"],["3JN","3 John"],["JUD","Jude"],["REV","Revelation",["Revelations","Apocalypse"]],
].forEach(([code, name, aliases]: any[]) => addBook(code, name, aliases || []));

function parseReference(value: string) {
  const match = value.trim().match(/^((?:[1-3]\s*)?[A-Za-z][A-Za-z .'-]*?)\s+(\d+):(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?$/);
  if (!match) return null;
  const key = String(match[1]).toLowerCase().replace(/[.']/g, "").replace(/\s+/g, " ").trim();
  const book = BOOKS[key];
  if (!book) return null;
  const startChapter = Number(match[2]), startVerse = Number(match[3]);
  const endChapter = Number(match[4] || match[2]), endVerse = Number(match[5] || match[3]);
  if (!Number.isInteger(startChapter) || !Number.isInteger(endChapter) || !Number.isInteger(startVerse) || !Number.isInteger(endVerse)
    || startChapter < 1 || endChapter < startChapter || endChapter - startChapter > 5 || startVerse < 1 || endVerse < 1) return null;
  return { book, startChapter, startVerse, endChapter, endVerse };
}
function verseText(value: any): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((part) => verseText(part?.text ?? part?.content ?? "")).join("");
  return "";
}
function extractSimpleVerses(payload: Record<string, any>) {
  const content = payload?.chapter?.content || payload?.content || [];
  if (Array.isArray(content)) {
    const verses = content.filter((item: any) => item && (item.type === "verse" || (item.number !== undefined && (item.text !== undefined || item.content !== undefined))));
    if (verses.length) return verses.map((item: any) => ({ number: Number(item.number || item.verse), text: verseText(item.text ?? item.content) }));
  }
  if (Array.isArray(payload?.verses)) return payload.verses.map((item: any) => ({ number: Number(item.number || item.verse), text: verseText(item.text ?? item.content) }));
  return [];
}
async function fetchPassage(versionId: string, passageId: string, attribution: string) {
  const parsed = parseReference(passageId);
  if (!parsed) throw new Error("Enter a supported Bible reference, for example John 3:16 or John 3:16-18.");
  const lines: string[] = [];
  for (let chapterNumber = parsed.startChapter; chapterNumber <= parsed.endChapter; chapterNumber += 1) {
    const url = BIBLE_API_ROOT + "/" + encodeURIComponent(versionId) + "/" + parsed.book.code + "/" + chapterNumber + ".simple.json";
    const payload = await getJson(url);
    const verses = extractSimpleVerses(payload);
    if (!verses.length) throw new Error("This Bible version does not contain the requested chapter.");
    const from = chapterNumber === parsed.startChapter ? parsed.startVerse : 1;
    const to = chapterNumber === parsed.endChapter ? parsed.endVerse : Number.MAX_SAFE_INTEGER;
    const selected = verses.filter((verse: any) => verse.number >= from && verse.number <= to && verse.text.trim());
    if (!selected.length || selected[0].number !== from) throw new Error("The requested verse range is not available in this Bible version.");
    for (const verse of selected) lines.push(parsed.book.name + " " + chapterNumber + ":" + verse.number + " " + verse.text);
  }
  return { reference: passageId.trim(), content: lines.join("\n"), copyright: attribution };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return reply({ error: "Invalid Scripture request." }, 400); }

  const action = String(body.action || "");
  const bibleId = String(body.bibleId || "").trim();
  const query = String(body.query || "").trim();
  const passageId = String(body.passageId || "").trim();

  try {
    if (action === "list-bibles") {
      const catalogue = await getCatalogue();
      const entries = Array.isArray(catalogue?.translations) ? catalogue.translations : [];
      const versions = entries
        .filter((item: Record<string, any>) => item && typeof item === "object" && isRedistributable(item))
        .map((item: Record<string, any>) => {
          const id = String(item.id || item.shortName || "").trim();
          const name = versionName(item, id);
          const language = String(item.languageName || item.languageEnglishName || item.language || "Unknown language");
          const abbreviation = String(item.shortName || id);
          return {
            id, name, nameLocal: String(item.name || name), abbreviation, abbreviationLocal: abbreviation,
            language: { name: language, nameLocal: language },
            copyright: versionAttribution(item),
            numberOfBooks: Number(item.numberOfBooks || 0),
            totalNumberOfVerses: Number(item.totalNumberOfVerses || 0),
            licenseUrl: String(item.licenseUrl || ""),
          };
        })
        .filter((item: Record<string, any>) => validVersionId(item.id))
        .sort((a: Record<string, any>, b: Record<string, any>) => a.name.localeCompare(b.name));
      return reply({ data: versions, provider: "Free Use Bible API", totalPublished: entries.length }, 200, "public, max-age=0, s-maxage=3600");
    }

    if (action === "search") {
      if (!validVersionId(bibleId) || query.length < 2 || query.length > 120) {
        return reply({ error: "Choose a Bible version and enter a reference or search term." }, 400);
      }
      // The reference-first reader uses Free Use Bible API for every listed version.
      // GetBible's public word-search index remains an optional path for versions it indexes.
      const url = GETBIBLE_SEARCH_ROOT + "/" + encodeURIComponent(bibleId.toLowerCase()) + "?" + new URLSearchParams({
        q: query, limit: "20", sort: "relevance",
      }).toString();
      let payload: Record<string, any>;
      try {
        payload = await getJson(url);
      } catch (error) {
        if ((error as Error & { status?: number }).status === 404) {
          return reply({ data: { passages: [], total: 0, keywordSearchAvailable: false, notice: "Keyword search is not indexed for this Bible version. Enter a direct reference such as John 3:16." } });
        }
        throw error;
      }
      const matches = Array.isArray(payload.matches) ? payload.matches : [];
      const chapters = payload.results || {};
      const passages = matches.map((match: Record<string, any>) => {
        const key = bibleId.toLowerCase() + "_" + match.book_nr + "_" + match.chapter;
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

    if (action === "navigate-verse") {
      const direction = Number(body.direction);
      if (!validVersionId(bibleId) || ![-1, 1].includes(direction)) {
        return reply({ error: "Choose a Bible version and a valid verse direction." }, 400);
      }
      const parsed = parseReference(passageId);
      if (!parsed || !/^\d+:\d+$/.test(parsed.startChapter + ":" + parsed.startVerse)) {
        return reply({ error: "Select a single verse before navigating." }, 400);
      }
      const booksPayload = await getJson(BIBLE_API_ROOT + "/" + encodeURIComponent(bibleId) + "/books.json");
      const books = Array.isArray(booksPayload?.books) ? booksPayload.books : [];
      const bookIndex = books.findIndex((item: Record<string, any>) => String(item.id || "").toUpperCase() === parsed.book.code);
      if (bookIndex < 0) return reply({ error: "This book is not available in the selected Bible version." }, 404);
      const currentChapterPayload = await getJson(BIBLE_API_ROOT + "/" + encodeURIComponent(bibleId) + "/" + parsed.book.code + "/" + parsed.startChapter + ".simple.json");
      const currentVerses = extractSimpleVerses(currentChapterPayload).filter((item: any) => item.text.trim());
      const verseIndex = currentVerses.findIndex((item: any) => item.number === parsed.startVerse);
      if (verseIndex < 0) return reply({ error: "The selected verse is not available in this Bible version." }, 404);
      let targetBook = books[bookIndex];
      let targetChapter = parsed.startChapter;
      let targetVerse = parsed.startVerse;
      if (direction > 0 && verseIndex < currentVerses.length - 1) {
        targetVerse = currentVerses[verseIndex + 1].number;
      } else if (direction < 0 && verseIndex > 0) {
        targetVerse = currentVerses[verseIndex - 1].number;
      } else {
        targetChapter += direction;
        const chapterCount = Number(targetBook.numberOfChapters || targetBook.lastChapterNumber || 0);
        if (targetChapter < 1 || targetChapter > chapterCount) {
          const nextBookIndex = bookIndex + direction;
          if (nextBookIndex < 0 || nextBookIndex >= books.length) {
            return reply({ data: { reference: passageId, boundary: true, direction } });
          }
          targetBook = books[nextBookIndex];
          targetChapter = direction > 0
            ? Number(targetBook.firstChapterNumber || 1)
            : Number(targetBook.lastChapterNumber || targetBook.numberOfChapters || 1);
        }
        const targetPayload = await getJson(BIBLE_API_ROOT + "/" + encodeURIComponent(bibleId) + "/" + encodeURIComponent(String(targetBook.id)) + "/" + targetChapter + ".simple.json");
        const targetVerses = extractSimpleVerses(targetPayload).filter((item: any) => item.text.trim());
        if (!targetVerses.length) return reply({ error: "The adjacent chapter is unavailable in this Bible version." }, 404);
        targetVerse = direction > 0 ? targetVerses[0].number : targetVerses[targetVerses.length - 1].number;
      }
      return reply({ data: { reference: String(targetBook.name || targetBook.commonName || parsed.book.name) + " " + targetChapter + ":" + targetVerse } }, 200, "public, max-age=0, s-maxage=300");
    }

    if (action === "passage") {
      if (!validVersionId(bibleId) || !passageId || passageId.length > 160 || /[<>]/.test(passageId)) {
        return reply({ error: "The selected Bible version or passage reference is invalid." }, 400);
      }
      const catalogue = await getJson(BIBLE_API_ROOT + "/available_translations.json");
      const entries = Array.isArray(catalogue?.translations) ? catalogue.translations : [];
      const selected = entries.find((item: Record<string, any>) => String(item.id || item.shortName || "") === bibleId);
      if (!selected || !isRedistributable(selected)) return reply({ error: "This Bible version is not available for ChurchFlow's commercial distribution." }, 403);
      const parsedReference = parseReference(passageId);
      if (!parsedReference) return reply({ error: "Enter a supported Bible reference, for example John 3:16 or John 3:16-18." }, 400);
      const attribution = versionAttribution(selected);
      const passage = await fetchPassage(bibleId, passageId, attribution);
      return reply({ data: passage, provider: "Free Use Bible API" }, 200, "public, max-age=0, s-maxage=300");
    }

    return reply({ error: "Unsupported Scripture action." }, 400);
  } catch (error) {
    const statusCode = (error as Error & { status?: number }).status || 503;
    const status = statusCode === 404 ? 404 : statusCode === 429 ? 429 : statusCode === 400 ? 400 : 503;
    const message = status === 429
      ? "The public Scripture source is busy. Please wait briefly and try again."
      : status === 404
        ? "That reference or Bible version is not available from the public Scripture source."
        : status === 400
          ? (error instanceof Error ? error.message : "The Scripture request is invalid.")
          : "The online Scripture source is temporarily unavailable. Check the connection and try again.";
    console.error("Free Use Bible API request failed:", error instanceof Error ? error.message.slice(0, 180) : "UnknownError");
    return reply({ error: message, code: "SCRIPTURE_" + statusCode }, status);
  }
});
