const endpoint = "https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/scripture-service";

async function request(payload) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((result.error || "Scripture service request failed") + " (HTTP " + response.status + ")");
  return result;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const catalogue = await request({ action: "list-bibles" });
const translations = Array.isArray(catalogue.data) ? catalogue.data : [];
assert(translations.length >= 2, "Expected at least two openly licensed translations; received " + translations.length + ".");
console.log("PASS: translation catalogue returned " + translations.length + " openly licensed translations.");

const selected = translations.find((item) => /english/i.test(String(item.language?.nameLocal || item.language?.name || ""))) || translations[0];
assert(selected?.id, "No usable translation identifier was returned.");
console.log("Testing translation: " + selected.name + " (" + selected.id + ").");

const reference = await request({ action: "passage", bibleId: selected.id, passageId: "John 3:16" });
const referenceText = String(reference.data?.content || "").trim();
assert(referenceText.length > 0, "Direct reference lookup for John 3:16 returned no passage text.");
assert(String(reference.data?.copyright || "").trim().length > 0, "Direct reference lookup did not return source/licence attribution.");
console.log("PASS: direct reference lookup returned passage text and attribution.");

const search = await request({ action: "search", bibleId: selected.id, query: "love" });
const matches = Array.isArray(search.data?.passages) ? search.data.passages : (Array.isArray(search.data?.verses) ? search.data.verses : []);
assert(matches.length > 0, "Keyword search for 'love' returned no matches.");
console.log("PASS: keyword search returned " + matches.length + " result(s).");

const first = matches[0];
assert(first.id, "The first search result did not include a passage identifier.");
const selectedPassage = await request({ action: "passage", bibleId: selected.id, passageId: first.id });
assert(String(selectedPassage.data?.content || "").trim().length > 0, "Selecting a search result returned no passage text.");
console.log("PASS: search result can be opened as a full passage.");
console.log("SCRIPTURE PROVIDER LIVE SMOKE TEST PASSED.");
