'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

async function main() {
  const { verifyDownloadPart, fetchVerifiedDownloadPart } = await import('../website/download-integrity.mjs');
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
  let calls = 0;
  const part = { url: 'https://storage.example.test/signed-part', size: bytes.byteLength, sha256 };
  const fetched = await fetchVerifiedDownloadPart(part, {
    retries: 2,
    sleep: async () => {},
    fetchImpl: async () => {
      calls += 1;
      if (calls < 3) return { ok: false, status: 503 };
      return { ok: true, arrayBuffer: async () => buffer };
    },
  });
  assert.equal(calls, 3, 'A transient server failure should be retried.');
  assert.deepEqual(new Uint8Array(fetched), bytes);

  let corruptCalls = 0;
  await assert.rejects(
    () => fetchVerifiedDownloadPart({ ...part, sha256: '0'.repeat(64) }, {
      retries: 2,
      sleep: async () => {},
      fetchImpl: async () => {
        corruptCalls += 1;
        return { ok: true, arrayBuffer: async () => buffer };
      },
    }),
    /failed after 3 attempts.*SHA-256 integrity check/
  );
  assert.equal(corruptCalls, 3, 'Integrity failures should be retried, then rejected.');

  await assert.rejects(
    () => fetchVerifiedDownloadPart({ ...part, url: 'http://insecure.example.test/part' }, {
      fetchImpl: async () => ({ ok: true, arrayBuffer: async () => buffer }),
    }),
    /URL is invalid/
  );
  console.log('Private Pro installer chunk integrity and retry tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
