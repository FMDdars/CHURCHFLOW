'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8');
const main = read('main.js');
const app = read('src/app.js');
const ui = read('src/pro-ai-assistant.js');
const html = read('index.html');
const server = read('supabase/functions/pro-ai-assistant/index.ts');
const localRuntime = read('src/ai/local-runtime.js');
assert.match(main, /operator:\s*'command-centre'/);
assert.match(server, /operator:\s*"command-centre"/);
assert.ok(server.includes('action === "slides" ? new Set(["create_slides", "edit_slides", "export_powerpoint"])'));
assert.match(server, /new Set\(\["create_slides", "edit_slides", "export_powerpoint", "create_song", "edit_song", "delete_library_item", "navigate_library", "search_online_lyrics", "check_for_updates", "get_app_status", "get_capability_report", "select_item", "add_to_service", "remove_from_service", "reorder_service", "open_scripture", "navigate_scripture", "set_presentation_preferences", "go_live", "blackout", "clear_interface", "next_slide", "previous_slide", "media_playback", "inspect_controls", "activate_control", "set_control_value", "end_presentation", "obs_start_stream", "obs_stop_stream", "obs_set_scene"\]\)/);
assert.match(app, /window\.churchflowAiOperator\s*=\s*Object\.freeze/);
assert.match(app, /availableActions: capabilities/);
assert.match(app, /async execute\(actions\)/);
assert.match(app, /action\.tool === 'check_for_updates'/);
assert.match(app, /action\.tool === 'get_app_status'/);
assert.match(app, /action\.tool === 'get_capability_report'/);
assert.match(app, /get_capability_report.*category: 'diagnostics'/);
assert.match(server, /item\.tool === "get_capability_report"/);
assert.match(localRuntime, /get_capability_report/);
for (const tool of ['go_live', 'blackout', 'clear_interface', 'next_slide', 'previous_slide', 'media_playback', 'inspect_controls', 'activate_control', 'set_control_value', 'end_presentation', 'obs_start_stream', 'obs_stop_stream', 'obs_set_scene']) {
  assert.ok(app.includes("tool: '" + tool + "'"), tool + ' must be exposed in the app capability registry');
  assert.ok(server.includes('"' + tool + '"'), tool + ' must be allowlisted and validated by the server');
  assert.ok(localRuntime.includes("'" + tool + "'"), tool + ' must be included in the local schema');
}
assert.match(app, /window\.confirm\('Put "/);
assert.match(app, /window\.confirm\('Black out the live audience output now/);
assert.match(app, /window\.confirm\('Clear the live audience output now/);
assert.match(app, /window\.confirm\('End the current presentation/);
assert.match(app, /window\.confirm\('Start the configured OBS stream now/);
assert.match(app, /window\.confirm\('Stop the active OBS stream now/);
assert.match(app, /window\.churchflowDesktop\?\.obsStreamStart/);
assert.match(app, /window\.churchflowDesktop\?\.obsStreamStop/);
assert.match(app, /control\.click\(\)/);
assert.match(app, /field\.dispatchEvent\(new Event\('input'/);
assert.match(app, /Set the ChurchFlow field/);
assert.match(app, /Field change cancelled/);
assert.match(app, /No form was submitted/);
const setValueActionIndex = app.indexOf("action.tool === 'set_control_value'");
const setValueConfirmationIndex = app.indexOf("if (!window.confirm('Set the ChurchFlow field", setValueActionIndex);
const setValueMutationIndex = app.indexOf("field.value = proposedValue", setValueActionIndex);
assert.ok(setValueActionIndex >= 0 && setValueConfirmationIndex > setValueActionIndex && setValueMutationIndex > setValueConfirmationIndex, 'AI Operator must confirm field changes before mutating app state');
assert.match(app, /availableControls:/);
assert.match(app, /availableFields:/);
assert.match(app, /const isSensitiveOperatorField =/);
assert.match(app, /!isSensitiveOperatorField\(element\)/);
assert.match(app, /isSensitiveOperatorField\(field\)/);
assert.ok(app.includes('bank|card|cvv|security.?code|recovery|private.?key|authorization|auth.?code|otp'));
assert.ok(app.includes('Array.from(element?.labels || [])'), 'sensitive-field filter must inspect associated labels');
assert.match(server, /hasLiveAction && plan\.actions\.length !== 1/);
assert.match(app, /await searchOnline\(query\)/);
assert.match(app, /lyricFragmentSearch/);
assert.match(app, /lyric-fragment suggestions/);
assert.match(server, /check_for_updates and get_app_status are approved read-only maintenance capabilities/);
assert.match(localRuntime, /'check_for_updates', 'get_app_status'/);
assert.match(localRuntime, /item\.tool === 'get_capability_report'.*Object\.keys\(item\)\.every\(\(key\) => key === 'tool'\)/, 'local capability report must be accepted only without extra parameters');
assert.match(localRuntime, /check_for_updates and get_app_status and get_capability_report require no parameters/);
assert.match(app, /currentScreen: String\(tab/);
assert.match(app, /outputMode: String\(data\.outputMode/);
assert.match(app, /confirmation: true/);
assert.match(app, /window\.confirm\('Permanently delete/);
assert.ok(app.includes('Edit slides'), 'AI-created slide items must be editable in the library');
for (const tool of ['create_slides', 'edit_slides', 'export_powerpoint', 'create_song', 'edit_song', 'delete_library_item', 'navigate_library', 'search_online_lyrics', 'select_item', 'add_to_service', 'remove_from_service', 'reorder_service', 'open_scripture', 'navigate_scripture', 'set_presentation_preferences']) assert.ok(app.includes(tool));
assert.match(app, /undo\(\)\s*\{[\s\S]*?previous\.data/);
assert.doesNotMatch(ui, /Execute these proposed ChurchFlow changes/);
assert.match(ui, /await window\.churchflowAiOperator\.execute\(plan\.actions\)/);
assert.match(ui, /window\.churchflowAiOperator\?\.undo\(\)/);
assert.match(html, /value="operator"/);
assert.match(html, /id="proAiUndo"/);

assert.match(app, /applyingOperatorChanges\s*=\s*false/);
assert.match(app, /serviceOrderCount: data\.service\.length/);
assert.match(app, /serviceOrderComplete: data\.service\.length <= 60/);
assert.match(server, /serviceOrderComplete=true in app context/);
assert.match(server, /item.tool === "open_scripture"/);
assert.match(server, /item.tool === "navigate_scripture"/);
assert.match(server, /item.tool === "set_presentation_preferences"/);
assert.match(app, /churchflow:operator-scripture-load/);
assert.match(app, /churchflow:operator-scripture-navigation/);
assert.match(app, /scriptureDisplay:/);
assert.match(server, /open_scripture/);
assert.match(server, /navigate_scripture/);
assert.match(app, /window\.addEventListener\('churchflow:data-saved'/);
assert.match(app, /if \(selected && !data\.items\.some/);
assert.match(app, /const rollback = \{ data: JSON\.parse\(JSON\.stringify\(data\)\), selected, slideIndex, liveItem:/);
assert.match(app, /data = rollback\.data; selected = rollback\.selected; slideIndex = rollback\.slideIndex/);
assert.match(ui, /window\.addEventListener\('churchflow:ai-undo-invalidated'/);

assert.match(server, /gemini-3\.5-flash-lite/);
assert.match(server, /configuredModel === "gemini-3\.5-flash-lite"/);
assert.match(server, /not configured/);
assert.match(server, /error\?\.type/);

assert.match(app, /Known feature areas without dedicated typed AI actions/);
for (const pending of ['independent output routing', 'camera capture configuration', 'NDI sender/receiver configuration', 'RTMP Studio encoder configuration', 'remote-controller pairing', 'service scheduling', 'team membership', 'payment and licence administration']) {
  assert.ok(app.includes(pending), 'Capability report must disclose pending area: ' + pending);
}
console.log('ChurchFlow AI Operator static checks passed.');

assert.match(server, /validSlides\s*=\s*\(slides: any\)/);
assert.match(server, /validText\(item\.title, 100\) && validSlides\(item\.slides\)/);
assert.match(ui, /Execute and validate before showing any success-oriented proposal text/);
assert.match(ui, /No success is being reported/);

assert.match(server, /claude-haiku-5-5/);
assert.ok(server.includes('body: JSON.stringify({ model, max_tokens: 1400, system,'), 'Claude Haiku 5.5 requests must omit removed sampling parameters');
assert.match(server, /safeProviderCategory/);
assert.match(server, /safeTransportCategory/);
assert.match(server, /spend_limit/);
assert.match(server, /network_error/);

assert.match(app, /action\.tool === 'set_presentation_preferences'/);
assert.match(app, /else if \(action\.tool === 'media_playback'\)/, 'live media playback must have its own executable action branch');
assert.match(app, /Apply live video playback control/, 'live media playback must require explicit confirmation');
assert.match(app, /const liveTools = new Set\(\[[^\]]*media_playback/, 'renderer must isolate live media playback as a single-action proposal');
assert.match(server, /const liveTools = new Set\(\[[^\]]*media_playback/, 'server must isolate live media playback as a single-action proposal');
assert.match(localRuntime, /const liveTools = new Set\(\[[^\]]*media_playback/, 'local runtime must enforce the same live-action boundary');
assert.match(server, /media_playback, must be the only action in a proposal/, 'hosted AI instructions must keep playback isolated');
assert.match(localRuntime, /media_playback, must be the only action in a proposal/, 'local AI instructions must keep playback isolated');
assert.match(app, /\{ tool: 'media_playback', category: 'live-media',[^}]*confirmation: true \}/, 'live media capability must be marked confirmation-required');
assert.match(localRuntime, /set_presentation_preferences/);
assert.ok(server.includes('const wordCount = context ? context.split(/\\s+/).filter(Boolean).length : 0;'), 'server enforces the same two-word minimum as the composer');
assert.match(app, /sendDisplays\(\)\.catch\(console\.warn\)/);

assert.match(html, /CHURCHFLOW AI/);
assert.match(html, /What would you like ChurchFlow AI to do\\?/);
assert.doesNotMatch(html, /CHURCHFLOW PRO · INTELLIGENCE STUDIO|data-ai-action=|CHOOSE YOUR ASSISTANT/);
assert.match(html, /id="proAiAction"[^>]*hidden/);
assert.doesNotMatch(html, /Choose an assistant|Your next great idea starts here/, 'single-assistant empty state must not reference the removed assistant chooser');
assert.match(html, /Your ChurchFlow AI assistant is ready/, 'single-assistant empty state must guide the operator to enter a request');
assert.match(ui, /actionSelect\.value = 'operator'/);
assert.match(ui, /label\.textContent = 'Send to ChurchFlow AI'/);
console.log('Unified ChurchFlow AI display checks passed.');


assert.match(html, /id="proAiDataConsent"/, 'AI provider processing has clear inline opt-in');
assert.equal((ui.match(/split\(\/\\s\+\/\)\.filter\(Boolean\)\.length < 2/g) || []).length >= 2, true, 'AI button and enabled state both require at least two words');
assert.doesNotMatch(ui, /window\.confirm\(localRuntime/, 'AI sending does not use a blocking confirmation dialog');
assert.match(ui, /utterance\.pitch = 1\.12/, 'Grace signature voice uses its tuned feminine presentation');
assert.match(ui, /utterance\.rate = 0\.96/, 'Grace signature voice uses a measured speaking pace');
assert.match(ui, /ChurchFlow Voice · Grace/, 'voice call exposes the branded signature voice');
assert.match(ui, /chooseGraceVoice/, 'voice playback selects a suitable installed English voice');
assert.match(ui, /churchflow-ai-signature-voice-v1/, 'voice preference is persisted locally');
assert.match(html, /id="proAiSignatureVoice"/, 'voice selector is available in the voice call settings');
assert.match(html, /id="proAiVoicePreview"/, 'voice preview control is available');
assert.match(ui, /dataConsent\?\.checked/, 'AI provider calls require inline permission');

assert.match(app, /action\.tool === 'search_online_lyrics'/, 'AI song lookup must invoke the supported Online lyrics catalogue search');
assert.match(server, /item\.tool === \"search_online_lyrics\"/, 'server must validate AI-triggered online lyrics search actions');
assert.match(localRuntime, /search_online_lyrics/, 'local operator schema must describe the same search action');

assert.match(server, /function detectMaintenanceIntent\(context: string\)/, 'app-version and update requests must be classified before calling an LLM');
assert.match(server, /return "get_app_status"/, 'version requests must use the real local version diagnostic');
assert.match(server, /if \(asksForUpdates\) return "check_for_updates"/, 'update requests must use the official update checker');
assert.match(server, /ChurchFlow built-in app router/, 'maintenance actions must not depend on a provider guessing a tool call');
assert.match(server, /same language as the operator/, 'the operator response must preserve the request language');

assert.match(server, /"clear_interface" \| null/, 'explicit clear-interface requests must be routed locally');
assert.match(server, /asksToClearInterface/, 'clear-interface routing must require an explicit imperative');
assert.match(server, /if \(action === "operator" && detectMaintenanceIntent\(context\)\)/, 'explicit local controls must bypass the model request quota');
assert.match(server, /normal confirmation prompt/, 'clear-interface routing must retain the desktop confirmation safeguard');

assert.match(ui, /dockToggle\.hidden = true/, 'AI dock button must start hidden until Pro entitlement is verified');
assert.match(ui, /dockToggle\.hidden = !allowed/, 'AI dock button must only show for an active Pro subscriber');
assert.match(ui, /studio\.hidden = !allowed/, 'AI workspace must be hidden without active Pro entitlement');
assert.match(ui, /if \(open && !allowed\) return/, 'AI dock must fail closed without Pro access');


assert.match(app, /let nextDisplayNumber = 1/, 'display windows must have a sequential numbering counter');
assert.match(app, /display\.__churchflowDisplayNumber = nextDisplayNumber\+\+/, 'each successfully opened display must receive its own sequential number');
assert.match(app, /const label = nextDisplayNumber <= 1 \? 'Open display' : 'Open display ' \+ nextDisplayNumber/, 'the open display action must advance to Open display 2, 3 and onward');
assert.match(app, /refreshOpenDisplayButton\(\)/, 'the open display action must update after a window opens');
assert.match(app, /function getLyricsStyle\(_item\)[\s\S]*?const style=data\.lyricsStyle/, 'all song lyrics must render from one global lyrics style');
assert.match(app, /data\.lyricsStyle=readLyricsDisplayStyle\(\)/, 'lyrics style changes must save to the global preference');
assert.match(app, /legacyLyricsStyle/, 'existing saved per-song typography must migrate into the global preference');
assert.doesNotMatch(app, /editingLyricsStyle|readInlineLyricsStyle|updateInlineLyricsStyle|item\.lyricsStyle\s*=(?!=)/, 'song editing must not retain separate per-song typography controls or saves');
const lyricsSettingsStart = html.indexOf('<summary><h3>Lyrics display</h3>');
const lyricsSettingsEnd = html.indexOf('</details>', lyricsSettingsStart);
const songEditorStart = html.indexOf('id="inlineSongEditor"');
const songEditorEnd = html.indexOf('</section>', songEditorStart);
const lyricsFontControl = html.indexOf('id="lyricsFontFamily"');
assert.ok(lyricsSettingsStart >= 0 && lyricsFontControl > lyricsSettingsStart && lyricsFontControl < lyricsSettingsEnd, 'lyrics font controls must be under Settings → Lyrics display');
assert.ok(!(lyricsFontControl > songEditorStart && lyricsFontControl < songEditorEnd), 'lyrics font controls must not remain in Edit selected song');


assert.match(ui, /const DEFAULT_LOCAL_MODEL_ID = 'qwen3:4b'/, 'ChurchFlow AI uses one recommended local model');
assert.match(ui, /const localRuntime = true/, 'app assistance remains on ChurchFlow-owned local inference');
assert.match(ui, /Install ChurchFlow AI/, 'operators get a single recommended model setup action rather than a selector');
assert.match(ui, /localAiReady/, 'AI requests stay disabled until the local runtime and a model are ready');
assert.doesNotMatch(ui, /runtimeSelect|modelSelect|modelChoice/, 'the operator cannot choose a runtime or model');
assert.match(localRuntime, /status\.models\.find\(\(item\) => item\.name === 'qwen3:4b'\)/, 'ChurchFlow automatically prefers the recommended installed model');
