const endpoint = "https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/scripture-service";

async function request(payload) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((result.error || "Scripture service request failed") + " (HTTP " + response.status + ")");
  return result;
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const catalogue = await request({ action: "list-bibles" });
const versions = Array.isArray(catalogue.data) ? catalogue.data : [];
assert(versions.length >= 2, "Expected at least two eligible Bible versions; received " + versions.length + ".");
assert(catalogue.provider === "Free Use Bible API", "Expected the Free Use Bible API provider.");
const englishVersions = versions.filter((item) => /english/i.test(String(item.language?.nameLocal || item.language?.name || "")));
assert(englishVersions.length >= 2, "Expected multiple eligible English Bible versions.");
console.log("PASS: Bible version catalogue returned " + versions.length + " eligible versions (" + englishVersions.length + " English).");

const selected = versions.find((item) => item.id === "BSB") || englishVersions[0] || versions[0];
assert(selected?.id, "No usable Bible version identifier was returned.");
console.log("Testing Bible version: " + selected.name + " (" + selected.id + ").");

const reference = await request({ action: "passage", bibleId: selected.id, passageId: "John 3:16-18" });
const referenceText = String(reference.data?.content || "").trim();
assert(referenceText.includes("John 3:16") && referenceText.includes("John 3:18"), "Reference lookup did not return the requested verse range.");
assert(String(reference.data?.copyright || "").trim().length > 0, "Reference lookup did not return source/licence attribution.");
console.log("PASS: John 3:16-18 returned passage text and licence attribution.");

const comparisonVersions = englishVersions.slice(0, 2);
const comparisonPassages = await Promise.all(comparisonVersions.map(async (version) => {
  const result = await request({ action: "passage", bibleId: version.id, passageId: "John 3:16" });
  const content = String(result.data?.content || "").trim();
  assert(content.includes("John 3:16"), "Comparison edition " + version.id + " did not return John 3:16.");
  assert(String(result.data?.copyright || "").trim().length > 0, "Comparison edition " + version.id + " omitted attribution.");
  return { id: version.id, content };
}));
assert(comparisonPassages[0].id !== comparisonPassages[1].id, "Comparison test did not select two distinct editions.");
console.log("PASS: two distinct English Bible editions returned John 3:16 with attribution (parallel comparison requests).");

if (englishVersions.length >= 3) {
  const third = englishVersions[2];
  const result = await request({ action: "passage", bibleId: third.id, passageId: "John 3:16" });
  assert(String(result.data?.content || "").includes("John 3:16"), "Third comparison edition " + third.id + " did not return John 3:16.");
  assert(String(result.data?.copyright || "").trim().length > 0, "Third comparison edition " + third.id + " omitted attribution.");
  console.log("PASS: a third distinct English edition returned John 3:16 with attribution.");
} else {
  throw new Error("Three-version display cannot be live-verified: fewer than three eligible English editions are currently available.");
}

const forward = await request({ action: "navigate-verse", bibleId: selected.id, passageId: "John 3:16", direction: 1 });
assert(forward.data?.reference === "John 3:17", "Next-verse navigation expected John 3:17; received " + String(forward.data?.reference || "no reference") + ".");
const backward = await request({ action: "navigate-verse", bibleId: selected.id, passageId: forward.data.reference, direction: -1 });
assert(backward.data?.reference === "John 3:16", "Previous-verse navigation expected John 3:16; received " + String(backward.data?.reference || "no reference") + ".");
console.log("PASS: next/previous verse navigation returned John 3:17 and John 3:16.");

const chapterForward = await request({ action: "navigate-verse", bibleId: selected.id, passageId: "John 3:36", direction: 1 });
assert(chapterForward.data?.reference === "John 4:1", "Chapter-boundary navigation expected John 4:1; received " + String(chapterForward.data?.reference || "no reference") + ".");
const chapterBackward = await request({ action: "navigate-verse", bibleId: selected.id, passageId: "John 4:1", direction: -1 });
assert(chapterBackward.data?.reference === "John 3:36", "Reverse chapter-boundary navigation expected John 3:36; received " + String(chapterBackward.data?.reference || "no reference") + ".");
console.log("PASS: verse navigation crossed the John 3/4 chapter boundary in both directions.");

const searchable = versions.find((item) => item.id === "ASV");
if (searchable) {
  const search = await request({ action: "search", bibleId: searchable.id, query: "love" });
  const matches = Array.isArray(search.data?.passages) ? search.data.passages : [];
  if (search.data?.keywordSearchAvailable === false) {
    console.log("INFO: ASV keyword search is not indexed by the optional search source; direct Bible reference lookup remains supported.");
  } else {
    assert(Array.isArray(search.data?.passages), "Keyword search response did not include a passages array.");
    console.log("PASS: optional ASV keyword search endpoint responded with " + matches.length + " result(s).");
  }
} else {
  console.log("INFO: ASV is not in the currently eligible catalogue; reference lookup remains available across the listed versions.");
}

console.log("SCRIPTURE VERSION PROVIDER LIVE SMOKE TEST PASSED.");
