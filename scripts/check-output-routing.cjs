'use strict';
const assert = require('node:assert/strict');
const { clampSlideIndex, resolveDisplayRoute, resolveLyricsVerticalPosition } = require('../src/output-routing');
const live = { id: 'live', type: 'song' };
const assigned = { id: 'assigned', type: 'presentation' };
assert.equal(clampSlideIndex(-4, 5), 0);
assert.equal(clampSlideIndex(99, 5), 4);
assert.equal(clampSlideIndex(3, 0), 0);
assert.equal(resolveLyricsVerticalPosition(50, 'lower-third'), 79);
assert.equal(resolveLyricsVerticalPosition(10, 'lower-third'), 68);
assert.equal(resolveLyricsVerticalPosition(90, 'lower-third'), 90);
assert.equal(resolveLyricsVerticalPosition(50, 'full'), 50);
assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'app.js'), 'utf8'), /resolveLyricsVerticalPosition\(style\.verticalPosition,outputMode\)/);
const follow = resolveDisplayRoute({}, [live, assigned], live, 2, false, 'full', () => 5);
assert.equal(follow.item.id, 'live');
assert.equal(follow.index, 2);
assert.equal(follow.independent, false);
const independent = resolveDisplayRoute({ __churchflowRoutedItemId: 'assigned', __churchflowRoutedIndex: 8, __churchflowOutputMode: 'lower-third' }, [live, assigned], live, 1, false, 'full', () => 3);
assert.equal(independent.item.id, 'assigned');
assert.equal(independent.index, 2);
assert.equal(independent.mode, 'lower-third');
assert.equal(independent.independent, true);
const missing = resolveDisplayRoute({ __churchflowRoutedItemId: 'deleted' }, [live], live, 1, true, 'full', () => 3);
assert.equal(missing.item.id, 'live');
assert.equal(missing.blank, true);
assert.equal(resolveDisplayRoute({ __churchflowOutputRole: 'confidence' }, [], live, 0, false, 'full').role, 'confidence');
console.log('Independent display routing checks passed.');

// Slide navigation and black-screen behaviour share this output path.
require('./check-live-navigation.cjs');

assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8'), /id="displayCount"/);
assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8'), /id="addDisplay"/);
assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8'), /id="closeDisplay"/);
assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'app.js'), 'utf8'), /function closeDisplay\(\)/);
assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'app.js'), 'utf8'), /count \+ \(count === 1 \? ' display open' : ' displays open'\)/);
console.log('Main-interface display management controls are present.');
