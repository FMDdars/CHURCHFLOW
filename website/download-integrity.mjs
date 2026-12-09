export async function verifyDownloadPart(bytes, expected) {
  if (!(bytes instanceof ArrayBuffer) || !expected ||
      !Number.isSafeInteger(expected.size) || expected.size <= 0 ||
      typeof expected.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(expected.sha256)) {
    throw new Error("The installer download integrity metadata is invalid.");
  }
  if (bytes.byteLength !== expected.size) {
    throw new Error("The installer download part has an unexpected size.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser cannot verify secure installer downloads.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const actualHash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
  if (actualHash !== expected.sha256.toLowerCase()) {
    throw new Error("The installer download part failed its SHA-256 integrity check.");
  }
  return true;
}
export async function fetchVerifiedDownloadPart(part, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retries = Number.isSafeInteger(options.retries) ? Math.max(0, Math.min(options.retries, 5)) : 2;
  if (!part || typeof part.url !== "string" || !/^https:\/\//i.test(part.url)) {
    throw new Error("The installer download URL is invalid.");
  }

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(part.url);
      if (!response || !response.ok) throw new Error(`Download request failed (HTTP ${response?.status || "unknown"}).`);
      const bytes = await response.arrayBuffer();
      await verifyDownloadPart(bytes, { size: part.size, sha256: part.sha256 });
      return bytes;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("The installer download failed.");
      if (attempt >= retries) break;
      if (typeof options.onRetry === "function") options.onRetry(attempt + 2);
      await sleep(Math.min(250 * (2 ** attempt), 2000));
    }
  }
  throw new Error(`Installer part failed after ${retries + 1} attempts: ${lastError?.message || "download error"}`);
}
