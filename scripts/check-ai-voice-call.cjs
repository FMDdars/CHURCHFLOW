'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('src/pro-ai-assistant.js', 'utf8');
const css = fs.readFileSync('src/styles.css', 'utf8');
for (const id of ['proAiCallStage','proAiCallLabel','proAiCallHint','proAiVoiceCallStart','proAiVoiceCallEnd','proAiVoiceConsent','proAiVoiceStart','proAiVoiceStop','proAiDataConsent']) {
  assert.match(html, new RegExp('id="' + id + '"'), 'Missing voice-call UI element: ' + id);
}
for (const state of ['idle','ready','listening','transcribing','thinking','speaking','ended','error']) {
  assert.ok(js.includes("setVoiceStage('" + state + "'"), 'Missing voice state: ' + state);
}
assert.match(js, /voiceCallActive/);
assert.match(js, /voiceCancelled/);
assert.match(js, /voiceConsent\?\.checked/);
assert.match(js, /dataConsent\?\.checked/);
assert.match(js, /voiceRecorder\.stop\(\)/);
assert.match(js, /track\.stop\(\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(css, /cf-avatar-ring/);
assert.match(html, /not yet continuous, full-duplex calling/);
console.log('ChurchFlow AI voice-call UI, state transitions, consent gates, cancellation and reduced-motion checks passed.');
