'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('website/admin.html', 'utf8');
const css = fs.readFileSync('website/admin.css', 'utf8');
const js = fs.readFileSync('website/admin.js', 'utf8');
const server = fs.readFileSync('supabase/functions/churchflow-admin/index.ts', 'utf8');

for (const id of ['adminAiStage', 'adminAiAvatar', 'adminAiPresence', 'adminAiVoiceHint', 'adminAiMessages', 'adminAiVoice', 'adminAiStopVoice', 'adminAiForm', 'adminAiPrompt', 'adminAiSubmit']) {
  assert.ok(html.includes('id="' + id + '"'), 'Admin AI voice UI is missing ' + id);
}
assert.ok(html.includes('browser') && html.includes('speech service'), 'Voice privacy disclosure must be visible.');
for (const selector of ['.admin-ai-stage', '.admin-ai-avatar', '.admin-ai-presence', '.admin-ai-controls']) {
  assert.ok(css.includes(selector), 'Admin AI voice styling is missing ' + selector);
}
for (const feature of ['window.SpeechRecognition', 'window.webkitSpeechRecognition', 'window.isSecureContext', 'adminAiRecognition.start()', 'adminAiRecognition.stop()', 'window.speechSynthesis.cancel()', 'new SpeechSynthesisUtterance', 'Speech playback is unavailable in this browser', 'window.addEventListener("pagehide", stopAdminAiVoice)', 'adminAiConversation.length > 12', 'history.slice(-4000)', 'action: "admin-ai"']) {
  assert.ok(js.includes(feature), 'Admin AI voice workflow is missing ' + feature);
}
assert.ok(js.includes('document.getElementById("adminAiVoice").addEventListener("click"'), 'Microphone must require explicit user activation.');
assert.ok(js.includes('if (!window.isSecureContext)'), 'Voice input must require a secure context.');
assert.ok(js.includes('adminAiVoiceActive = true'), 'Voice mode must only activate from the explicit control.');
assert.ok(js.includes('.join("\\n")'), 'Admin AI conversation turns must be separated by real newlines.');
assert.ok(js.includes('"\\n\\nChurchFlow AI provider: "'), 'Provider attribution must be separated from the answer by real newlines.');
assert.ok(!js.includes('.join("\\\\n")'), 'Admin AI must not send literal backslash-n separators to the model.');
const aiStart = js.indexOf('function setAdminAiState');
const aiEnd = js.indexOf('async function loadDashboard()', aiStart);
assert.ok(aiStart >= 0 && aiEnd > aiStart, 'Admin AI workflow boundaries must be identifiable.');
const aiWorkflow = js.slice(aiStart, aiEnd);
assert.ok(!/delete-account|temporary-ban|permanent-ban|grant-complimentary-pro/.test(aiWorkflow), 'Voice workspace must not introduce account-changing AI actions.');
assert.ok(server.includes('if (item.type === "refresh_dashboard")') && server.includes('return item.type === "navigate_view"'), 'Admin AI server must retain its safe typed-action allowlist.');
assert.ok(server.includes('else return reply({ error: "This Admin AI action is not supported." }, 400)'), 'Admin AI confirmation endpoint must reject every unsupported action.');
assert.equal((js.match(/adminAiRecognition\.start\(\)/g) || []).length, 1, 'Microphone start must be encapsulated in the explicit listening helper.');
const voiceClick = js.indexOf('document.getElementById("adminAiVoice").addEventListener("click"');
const voiceClickEnd = js.indexOf('});', voiceClick);
assert.ok(voiceClick >= 0 && voiceClickEnd > voiceClick && js.slice(voiceClick, voiceClickEnd).includes('startAdminAiListening()'), 'Microphone capture must be initiated by the explicit voice button.');
console.log('ChurchFlow Admin AI voice workspace checks passed.');