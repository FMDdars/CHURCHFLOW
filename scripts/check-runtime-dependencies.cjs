'use strict';

const assert = require('node:assert/strict');
const unzipper = require('unzipper');

async function main() {
  assert.equal(typeof unzipper.Parse, 'function', 'the packaged streaming ZIP parser must expose Parse');
  assert.equal(typeof unzipper.Open?.file, 'function', 'the packaged ZIP parser must expose its file reader');

  const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
  assert.equal(typeof pdfjs.getDocument, 'function', 'PDF.js must expose getDocument from the packaged ESM entry point');

  console.log('ChurchFlow runtime dependency smoke tests passed (streaming ZIP parser and PDF.js).');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
