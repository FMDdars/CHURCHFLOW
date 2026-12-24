'use strict';

const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');
const unzipper = require('unzipper');

async function main() {
  const sample = new AdmZip();
  sample.addFile('churchflow-runtime-check.txt', Buffer.from('ChurchFlow'));
  assert.equal(new AdmZip(sample.toBuffer()).readAsText('churchflow-runtime-check.txt'), 'ChurchFlow', 'the application ZIP utility must remain available');
  assert.equal(typeof unzipper.Parse, 'function', 'the packaged streaming ZIP parser must expose Parse');
  assert.equal(typeof unzipper.Open?.file, 'function', 'the packaged ZIP parser must expose its file reader');

  const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
  assert.equal(typeof pdfjs.getDocument, 'function', 'PDF.js must expose getDocument from the packaged ESM entry point');

  console.log('ChurchFlow runtime dependency smoke tests passed (adm-zip, streaming ZIP parser and PDF.js).');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
