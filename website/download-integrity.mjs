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
