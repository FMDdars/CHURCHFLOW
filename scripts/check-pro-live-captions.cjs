'use strict';

const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pro-live-captions.js'), 'utf8');
const assistant = fs.readFileSync(path.join(__dirname, '..', 'src', 'pro-ai-assistant.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/pro-ai-assistant/index.ts'), 'utf8');

const checks = [
  ['microphone capture requires explicit consent', /!consent\.checked/],
  ['consent is disabled while a recording session is active', /consent\.disabled = Boolean\(recorder\)/],
  ['a stopped recording clears consent for the next session', /consent\.checked = false/],
  ['microphone capture requests audio only', /audio:\s*\{/],
  ['video capture is explicitly disabled', /video:\s*false/],
  ['audio is sent in bounded five-second recorder chunks', /recorder\.start\(5000\)/],
  ['caption capture is stopped when the window closes', /beforeunload[\s\S]*?stop\(\)/],
  ['caption session duration control is present', /id="captionSessionLimit"/],
  ['caption duration is restricted to supported limits', /\[5, 10, 15, 30\]/],
  ['caption capture auto-stops at the selected session limit', /sessionChunks >= maxSessionChunks[\s\S]*?stop\('The selected '/],
  ['live captions have dedicated OpenAI and Groq credentials with compatibility fallback', /CHURCHFLOW_CAPTIONS_OPENAI_API_KEY[\s\S]*?CHURCHFLOW_CAPTIONS_GROQ_API_KEY[\s\S]*?shared-fallback/],
  ['live captions have independent provider model overrides', /CHURCHFLOW_CAPTIONS_OPENAI_MODEL[\s\S]*?CHURCHFLOW_CAPTIONS_GROQ_MODEL/],
  ['caption provider errors distinguish authentication, quota, model and network failures', /provider authentication or model access was rejected[\s\S]*?provider rate limit or usage quota was reached[\s\S]*?configured transcription model or endpoint was not found[\s\S]*?provider connection timed out/],
  ['caption session limit uses a wall-clock auto-stop', /window\.setTimeout\(\(\) => stop\('The selected '[\s\S]*?safeMinutes \* 60 \* 1000/],
  ['manual stop clears the caption session timer', /window\.clearTimeout\(sessionStopTimer\)/],
  ['caption duration selector is locked during capture and permission prompt', /sessionLimit\.disabled = Boolean\(recorder\) \|\| busy/],
  ['stopping invalidates the session and discards queued audio', /sessionId \+= 1;[\s\S]*?queue\.length = 0;/],
  ['late microphone permission cannot start capture after the session was cancelled', /const acquiredStream = await navigator\.mediaDevices\.getUserMedia[\s\S]*?if \(activeSession !== sessionId\)[\s\S]*?acquiredStream\.getTracks\(\)\.forEach/],
  ['audio chunks are tagged with their originating session', /queue\.push\(\{ blob, sessionId: ownerSession \}\)/],
  ['late transcription responses from stopped sessions are ignored', /await desktop\.proAiTranscribeAudio[\s\S]*?if \(entry\.sessionId !== sessionId\) continue;/],
  ['stale transcription errors do not overwrite the current session status', /if \(entry\.sessionId === sessionId\) \{[\s\S]*?stop\('Microphone capture stopped because transcription failed\.'\)/],
  ['transcription failures are cleaned of the Electron IPC wrapper', /rawMessage\.replace\(\/\^Error invoking remote method/],
  ['AI assistant requires consent for text requests and latches it for an active voice session', /if \(!dataConsent\?\.checked && !voiceSessionConsent\)[\s\S]*?Allow AI data processing before sending a request[\s\S]*?return;/],
  ['AI voice session requires both one-time permissions before activation', /if \(!voiceConsent\?\.checked\)[\s\S]*?if \(!dataConsent\?\.checked\)[\s\S]*?voiceSessionConsent = true;/],
  ['AI voice consent remains latched until the operator ends the session', /voiceSessionConsent = true;[\s\S]*?voiceSessionConsent = false;/],
  ['cancelled permission resolution releases the busy UI lock', /if \(activeSession !== sessionId\)[\s\S]*?busy = false;[\s\S]*?controls\(\);[\s\S]*?return;/],
  ['cancelled permission rejection releases the busy UI lock', /busy = false;[\s\S]*?if \(activeSession === sessionId\)[\s\S]*?else \{[\s\S]*?Microphone permission request cancelled/],
  ['cancelling pending permission clears one-session consent', /if \(!recorder\) consent\.checked = false;/]
];

const failures = checks.filter(([label, pattern]) => {
  const target = label.includes('AI assistant') || label.includes('AI voice') || label.includes('cost confirmation') ? assistant : label.includes('dedicated OpenAI') || label.includes('provider model') || label.includes('caption provider errors') ? edge : label.includes('duration control') ? html : source;
  return !pattern.test(target);
});
if (failures.length) {
  for (const [label] of failures) console.error('FAIL:', label);
  process.exitCode = 1;
} else {
  console.log('ChurchFlow AI per-request permission and live-caption session-limit checks passed.');
}
