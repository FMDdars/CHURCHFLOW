'use strict';
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');
const { createPowerPointBuffer } = require('../src/powerpoint-export.js');

const buffer = createPowerPointBuffer({
  title: 'Sunday Worship & Thanksgiving',
  slides: [
    { title: 'Welcome', body: 'Welcome to worship.\nWe are glad you are here.' },
    { title: 'A Life of Gratitude', body: 'Remember the goodness of God.\nRespond with thanksgiving.' }
  ]
});
assert.ok(Buffer.isBuffer(buffer) && buffer.length > 1000, 'PowerPoint export must return a real ZIP-based PPTX buffer');
const zip = new AdmZip(buffer);
const entries = zip.getEntries().map((entry) => entry.entryName);
assert.ok(entries.includes('[Content_Types].xml'));
assert.ok(entries.includes('ppt/presentation.xml'));
assert.ok(entries.includes('ppt/slides/slide1.xml'));
assert.ok(entries.includes('ppt/slides/slide2.xml'));
assert.ok(entries.includes('ppt/slides/slide3.xml'));
const presentation = zip.readAsText('ppt/presentation.xml');
assert.equal((presentation.match(/<p:sldId /g) || []).length, 3, 'PowerPoint must include a cover slide plus all requested content slides');
const firstContent = zip.readAsText('ppt/slides/slide2.xml');
assert.ok(firstContent.includes('Welcome'));
assert.ok(firstContent.includes('Welcome to worship.'));
const cover = zip.readAsText('ppt/slides/slide1.xml');
assert.ok(cover.includes('Sunday Worship &amp; Thanksgiving'), 'XML text must be safely escaped');
assert.throws(() => createPowerPointBuffer({ title: '', slides: [{ title: 'A', body: 'B' }] }), /title/);
assert.throws(() => createPowerPointBuffer({ title: 'Too many', slides: Array.from({ length: 13 }, (_, i) => ({ title: 'Slide ' + i, body: 'Text' })) }), /1–12/);
assert.throws(() => createPowerPointBuffer({ title: 'Missing body', slides: [{ title: 'A', body: '' }] }), /Each PowerPoint slide/);
console.log('ChurchFlow AI PowerPoint export tests passed.');
