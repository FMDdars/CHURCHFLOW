'use strict';

const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
globalThis.crypto = webcrypto;

async function main() {
  const { verifyDownloadPart } = await import('../website/download-integrity.mjs');
  const bytes = new TextEncoder().encode('ChurchFlow Pro installer chunk integrity test');
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  assert.equal(await verifyDownloadPart(buffer, { size: bytes.byteLength, sha256 }), true);
  await assert.rejects(
    () => verifyDownloadPart(buffer, { size: bytes.byteLength + 1, sha256 }),
    /unexpected size/
  );
  await assert.rejects(
    () => verifyDownloadPart(buffer, { size: bytes.byteLength, sha256: '0'.repeat(64) }),
    /SHA-256 integrity check/
  );
  await assert.rejects(
    () => verifyDownloadPart(buffer, { size: bytes.byteLength, sha256: 'invalid' }),
    /metadata is invalid/
  );
  console.log('Private Pro installer chunk integrity tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
