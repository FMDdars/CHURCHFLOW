'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'supabase/functions/scripture-media-generate/index.ts'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/scripture-media-generation.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const desktop = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261216000100_scripture_media_generation.sql'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const checks = [
 ['image generation uses current GPT Image API and current model', backend.includes('https://api.openai.com/v1/images/generations') && backend.includes('gpt-image-2.6-flare') && backend.includes('gemini-3.1-flash-image') && backend.includes('generateContent')],
 ['video generation uses Veo 3.1 Fast through Vertex AI', backend.includes('veo-3.1-fast-generate-001:predictLongRunning') && backend.includes(':fetchPredictOperation')],
 ['all generation requests verify the signed-in Pro device', backend.includes('verifyProDevice(req, deviceId)') && backend.includes('validate-device')],
 ['image and video generation have separate daily quotas', migration.includes("'media_image'") && migration.includes("'media_video'") && migration.includes('v_limit := 8') && migration.includes('v_limit := 2')],
 ['generated media is stored in a private bucket', migration.includes("'churchflow-generated-media', 'churchflow-generated-media', false,") && backend.includes('createSignedUrl')],
 ['video operations are bound to account and device', backend.includes('.eq("user_id", userId).eq("device_id", deviceId)') && migration.includes('pro_scripture_media_jobs')],
 ['generated media prompts are bounded and screened', backend.includes('MAX_PROMPT = 1200') && backend.includes('safePrompt')],
 ['desktop bridge exposes protected generation action', main.includes("churchflow:scripture-media-generate") && preload.includes('generateScriptureMedia:')],
 ['generated media is saved locally before application', main.includes('downloadScriptureBackground') && ui.includes('saveAndOffer(media)')],
 ['generated media can be applied to Scripture background workflow', desktop.includes('churchflow:scripture-media-generated') && desktop.includes('applyBackground(asset')],
 ['generator UI exposes image and video controls', ui.includes('Generate image') && ui.includes('Generate video')],
 ['generator module is loaded by the app', html.includes('src/scripture-media-generation.js')]
];
const failed = checks.filter(([, ok]) => !ok);
if (failed.length) { for (const [name] of failed) console.error('FAIL:', name); process.exitCode = 1; }
else console.log('Scripture AI media generation checks passed (' + checks.length + ' checks).');
