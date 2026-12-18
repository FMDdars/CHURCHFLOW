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
assert.match(js, /voiceSessionConsent/);
assert.match(js, /voiceConsent\) voiceConsent\.disabled = voiceCallActive/);
assert.match(html, /Hands-free voice conversation: one consent and one session start/);
assert.match(html, /pro-ai-call-turn-actions" hidden/);
assert.match(js, /dataConsent\?\.checked/);
assert.match(js, /(!dataConsent\?\.checked && !voiceSessionConsent)/);
assert.match(js, /function scheduleVoiceResume\(delay = 900\)[\s\S]*?if \(voiceCallActive && voiceSessionConsent && !busy/);
assert.match(js, /startVoiceRequest\(\);/, 'Voice session should start listening automatically');
assert.match(js, /rms > 0\.022/, 'Voice activity detection should detect speech locally');
assert.match(js, /now - lastVoiceAt > 1150/, 'Voice activity detection should stop after natural silence');
assert.match(js, /Listening automatically/, 'Voice UI should explain automatic turn detection');
assert.match(js, /utterance\.onend = \(\) => \{[\s\S]*?scheduleVoiceResume\(250\)/, 'Voice should automatically listen again after speaking');
assert.match(js, /chooseGraceVoice\(availableVoices\)/, 'Speech should choose Grace profile from installed platform voices');
assert.match(css, /cf-avatar-speaking-glow/, 'Avatar should animate while speaking');
assert.match(css, /input\[type="checkbox"\][\s\S]*?width:16px!important/, 'AI consent checkboxes must remain compact instead of inheriting full-width text input styles');
assert.match(css, /height:auto;[\s\S]*?min-height:0;[\s\S]*?max-height:88vh/, 'AI dock should size to content and scroll within the viewport');
assert.match(css, /@media\(max-width:760px\)[\s\S]*?pro-ai-composer-actions\{grid-template-columns:minmax\(0,1fr\)\}/, 'AI composer should stack cleanly on tablet and phone widths');

assert.match(js, /voiceRecorder\.stop\(\)/);
assert.match(js, /track\.stop\(\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(css, /cf-avatar-ring/);
assert.match(html, /offline speech recognition/);
assert.match(js, /speechResponseText/);
assert.match(js, /function speakResponse\(textOverride = ''\)/);
assert.match(js, /String\(textOverride \|\| speechResponseText\)/);
assert.doesNotMatch(js, /textOverride \|\| speechResponseText \|\| resultNode\.textContent/);
assert.match(js, /selectedVoice\?\.lang/);
assert.match(js, /contextInput\.value = ''/);
console.log('ChurchFlow AI voice-call UI, hands-free consent, speech filtering, prompt isolation and reduced-motion checks passed.');

assert.match(js, /selectedVoiceName/ , 'Voice preview greeting identifies the selected installed voice');
assert.match(js, /Previewing \$\{selectedVoiceName\} for ChurchFlow/, 'Preview status identifies the selected installed voice');
assert.doesNotMatch(js, /Hello\. I’m Grace, the voice of ChurchFlow/, 'Voice preview must not call every installed voice Grace');
