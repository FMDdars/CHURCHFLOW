'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const runtime = fs.readFileSync(path.join(root, 'src/ai/scripture-media-runtime.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/scripture-media-generation.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const desktop = fs.readFileSync(path.join(root, 'src/scripture-display.js'), 'utf8');
const docs = fs.readFileSync(path.join(root, 'docs/SCRIPTURE_AI_MEDIA_GENERATION.md'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const checks = [
 ['Commons search uses supported plain search terms instead of invalid filetype operators', desktop.includes(".join(' OR ')") && !desktop.includes("term + ' filetype:bitmap'") && !desktop.includes("term + ' filetype:video'")],
 ['empty Commons searches offer built-in offline Scripture backgrounds', desktop.includes('renderBuiltInBackgroundOptions') && desktop.includes("action:'builtin-save',sceneId") && ['creation','still-waters','cross','prayer'].every(scene => desktop.includes("['"+scene+"'"))],
 ['Commons results are classified by verified upload extension and licence', desktop.includes("videoExtensions=['mp4','webm','ogv']") && desktop.includes("imageExtensions=['jpg','jpeg','png','webp']") && desktop.includes('allowedLicense(license)')],
 ['incomplete mixed media search still exposes available verified results', desktop.includes('You can use any result shown below') && desktop.includes('verified reusable image(s)')],
 ['image engine uses fixed loopback ComfyUI endpoint', runtime.includes("const BASE = 'http://127.0.0.1:8188'") && runtime.includes('/object_info/CheckpointLoaderSimple') && runtime.includes("'/prompt'")],
 ['local workflow generates an SDXL image with bounded dimensions', runtime.includes('CheckpointLoaderSimple') && runtime.includes('EmptyLatentImage') && runtime.includes('width: 1344, height: 768') && runtime.includes('MAX_IMAGE_BYTES') && runtime.includes('previewDataUrl')],
 ['generated image bytes are validated as PNG before saving', runtime.includes('0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a') && runtime.includes('not a valid PNG image')],
 ['no paid cloud providers or billing dependencies remain in runtime', !/aiplatform\.googleapis|api\.openai\.com|veo-|service.account|CHURCHFLOW_VEO/i.test(runtime)],
 ['obsolete paid cloud Scripture generator and quota migration are removed', !fs.existsSync(path.join(root, 'supabase/functions/scripture-media/index.ts')) && !fs.existsSync(path.join(root, 'supabase/migrations/20261216000100_scripture_ai_media.sql'))],
 ['local engine cannot be redirected to a remote host', runtime.includes("if (url.origin !== BASE)") && runtime.includes("redirect: 'error'")],
 ['prompts are bounded and screened', runtime.includes('prompt.length < 8 || prompt.length > 1200') && runtime.includes('safePrompt')],
 ['Pro Scripture entitlement remains enforced', main.includes("await requireProAiAccess('scripture-assistant')") && main.includes('scriptureMediaRuntime.generateImage')],
 ['local generated media is confined to ChurchFlow managed media folder', main.includes("source.protocol === 'file:'") && main.includes('fileURLToPath(source)') && main.includes('fsp.realpath(mediaRoot())') && main.includes('path.relative(directory, target)')],
 ['motion clips are written locally as WebM', runtime.includes("scripture-motion-") && runtime.includes(".webm") && runtime.includes('saveMotionVideo') && main.includes("action === 'video-save'")],
 ['preload exposes local runtime status', preload.includes('scriptureMediaStatus:') && preload.includes('generateScriptureMedia:')],
 ['generated media is previewed before applying', ui.includes('Use generated background') && ui.includes('churchflow:scripture-media-generated')],
 ['video is accurately described as local image animation', ui.includes('not a cloud video model') && ui.includes('not a generated Veo clip')],
 ['existing Scripture background workflow receives the approved asset', desktop.includes('churchflow:scripture-media-generated') && desktop.includes('applyBackground(asset')],
 ['no-cost setup documentation and official ComfyUI links exist', docs.includes('no paid AI services') && docs.includes('https://docs.comfy.org/get_started/introduction')],
 ['generator module is loaded by the app', html.includes('src/scripture-media-generation.js')],
 ['curated Scripture scene prompts cover core themes', ui.includes('data-scene=') && ['creation','still-waters','mountains','cross','prayer','good-shepherd','promises','worship'].every(scene => ui.includes(`${scene}:`) || ui.includes(`'${scene}':`))],
 ['built-in Scripture artwork works offline without ComfyUI', ['creation','still-waters','cross','prayer'].every(scene => runtime.includes(`${scene}: \u0060<svg`) || runtime.includes(`'${scene}': \u0060<svg`)) && runtime.includes('saveBuiltInBackground') && main.includes("action === 'builtin-save'")],
 ['built-in artwork is saved as local SVG in managed media folder', runtime.includes('scripture-builtin-') && runtime.includes('.svg') && runtime.includes('ChurchFlow built-in artwork')],
 ['managed local media accepts built-in SVG backgrounds', main.includes("'.svg'") && main.includes('localImageExtensions')],
 ['AI advanced settings, voice and privacy are collapsed by default', html.includes('class="pro-ai-advanced"') && html.includes('pro-ai-voice-advanced') && html.includes('pro-ai-privacy-details')],
 ['AI dock is compact and resizable', styles.includes('.churchflow-ai-dock-panel{width:min(430px') && styles.includes('resize:both') && styles.includes('height:min(70vh')],
 ['operator workspace uses a compact multi-panel console at desktop widths', styles.includes('BibleShow-inspired operator console') && styles.includes('grid-template-columns: minmax(225px,.76fr) minmax(500px,1.62fr) minmax(355px,1fr)')],
 ['central slide monitor is enlarged and framed for live presentation', styles.includes('.center-bottom .slide-preview {') && styles.includes('min-height: 330px') && styles.includes('border: 2px solid #4e83b8')],
];
const failed = checks.filter(([, ok]) => !ok);
if (failed.length) { for (const [name] of failed) console.error('FAIL:', name); process.exitCode = 1; }
else console.log('Local Scripture media checks passed (' + checks.length + ' checks).');
