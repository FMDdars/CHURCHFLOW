'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'service-history.js'), 'utf8');
const restoreStart = source.indexOf('  async function restore(id) {');
const restoreEnd = source.indexOf('\n  function render()', restoreStart);
assert.notEqual(restoreStart, -1, 'service restore must be asynchronous');
assert.notEqual(restoreEnd, -1, 'service restore function must be present');
const restore = source.slice(restoreStart, restoreEnd);
const archiveAt = restore.indexOf("await archive('Before restoring an earlier service')");
const replaceAt = restore.indexOf('data.service = available.map((entry) => entry.id)');
assert.notEqual(archiveAt, -1, 'restore must archive the current service');
assert.notEqual(replaceAt, -1, 'restore must apply the selected service');
assert.ok(archiveAt < replaceAt, 'the current service snapshot must finish archiving before the service order is replaced');
console.log('ChurchFlow service-history restore snapshot checks passed.');
