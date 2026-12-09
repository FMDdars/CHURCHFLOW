'use strict';

const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');

async function main() {
  const archive = new AdmZip();
  archive.addFile('ppt/notesSlides/notesSlide1.xml', Buffer.from('<note>ChurchFlow</note>', 'utf8'));
  const reopened = new AdmZip(archive.toBuffer());
  assert.equal(reopened.readAsText('ppt/notesSlides/notesSlide1.xml'), '<note>ChurchFlow</note>');

  const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
  assert.equal(typeof pdfjs.getDocument, 'function', 'PDF.js must expose getDocument from the packaged ESM entry point');

  console.log('ChurchFlow runtime dependency smoke tests passed (adm-zip and PDF.js).');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
