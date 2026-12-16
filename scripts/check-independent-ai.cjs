'use strict';
const assert = require('node:assert/strict');
const runtime = require('../src/ai/local-runtime.js');

assert.equal(runtime.LOCAL_OLLAMA_ORIGIN, 'http://127.0.0.1:11434');
assert.equal(typeof runtime.getLocalAiStatus, 'function');
assert.equal(typeof runtime.runLocalAssistant, 'function');
assert.equal(typeof runtime.validatePlan, 'function');

const good = {
  message: 'Created a new presentation.',
  actions: [{
    tool: 'create_slides',
    title: 'Sunday Worship Service',
    slides: [{ title: 'Welcome', body: 'Welcome to worship.' }]
  }]
};
assert.equal(runtime.validatePlan('operator', good), good);
assert.throws(() => runtime.validatePlan('operator', {
  message: 'Unsafe action',
  actions: [{ tool: 'run_shell', command: 'whoami' }]
}), /unsupported or malformed/);
assert.throws(() => runtime.validatePlan('slides', {
  message: 'Not allowed',
  actions: [{ tool: 'remove_from_service', query: 'old item' }]
}), /unsupported or malformed/);
assert.throws(() => runtime.validatePlan('operator', {
  message: 'Invalid slide',
  actions: [{ tool: 'create_slides', title: 'Deck', slides: [{ title: '', body: 'Content' }] }]
}), /unsupported or malformed/);
assert.throws(() => runtime.validatePlan('operator', {
  message: 'Too many',
  actions: Array.from({ length: 9 }, () => ({ tool: 'select_item', query: 'Welcome' }))
}), /unsupported or malformed/);

console.log('ChurchFlow independent local AI runtime checks passed.');
