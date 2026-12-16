'use strict';

// Local-only ComfyUI adapter. It deliberately accepts loopback URLs only and
// contains no cloud provider, billing, telemetry, or remote fallback.
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const crypto = require('node:crypto');

const BASE = 'http://127.0.0.1:8188';
const MAX_IMAGE_BYTES = 18 * 1024 * 1024;

function safePrompt(value) {
  const prompt = String(value || '').trim();
  if (prompt.length < 8 || prompt.length > 1200) throw new Error('Describe the Scripture background in 8–1,200 characters.');
  if (/\b(nudity|sexual|porn|gore|graphic violence|blood|torture|weapon|suicide|self.?harm|hate symbol)\b/i.test(prompt)) {
    throw new Error('That prompt is not suitable for a Scripture background. Try a peaceful, reverent scene.');
  }
  return prompt;
}
async function requestJson(route, options = {}) {
  const url = new URL(route, BASE);
  if (url.origin !== BASE) throw new Error('The local image engine address is not allowed.');
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(options.timeout || 15000) });
  if (!response.ok) throw new Error('The local image engine returned HTTP ' + response.status + '.');
  return response.json();
}
async function getCheckpoint() {
  const info = await requestJson('/object_info/CheckpointLoaderSimple');
  const choices = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
  if (!Array.isArray(choices) || !choices.length) {
    throw new Error('No compatible image checkpoint is installed in ComfyUI. Install an SDXL checkpoint, then restart ComfyUI.');
  }
  return String(choices[0]);
}
function workflow(prompt, checkpoint) {
  const seed = crypto.randomBytes(4).readUInt32BE(0);
  const scene = 'Reverent church Scripture presentation background, cinematic wide landscape, 16:9 composition, calm hopeful atmosphere, tasteful natural lighting, clear uncluttered negative space for Bible text, no typography, no lettering, no logos, no watermark, no identifiable real people. Scene: ' + prompt;
  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: scene, clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: 'text, letters, watermark, logo, low quality, blurry, distorted, frightening, violent', clip: ['1', 1] } },
    '4': { class_type: 'EmptyLatentImage', inputs: { width: 1344, height: 768, batch_size: 1 } },
    '5': { class_type: 'KSampler', inputs: { seed, steps: 24, cfg: 6.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'ChurchFlow-Scripture', images: ['6', 0] } }
  };
}
async function generateImage(prompt, mediaDirectory) {
  const cleanPrompt = safePrompt(prompt);
  const checkpoint = await getCheckpoint();
  const queued = await requestJson('/prompt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow(cleanPrompt, checkpoint), client_id: crypto.randomUUID() }),
    timeout: 30000
  });
  const promptId = String(queued?.prompt_id || '');
  if (!/^[a-f0-9-]{36}$/i.test(promptId)) throw new Error('ComfyUI did not accept the image-generation request.');
  let imageRecord = null;
  for (let attempt = 0; attempt < 180; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const history = await requestJson('/history/' + encodeURIComponent(promptId), { timeout: 15000 });
    const outputs = history?.[promptId]?.outputs || {};
    for (const output of Object.values(outputs)) {
      if (Array.isArray(output?.images) && output.images.length) { imageRecord = output.images[0]; break; }
    }
    if (imageRecord) break;
  }
  if (!imageRecord || !imageRecord.filename) throw new Error('Local image generation timed out or produced no image. Check the ComfyUI window for details.');
  const view = new URL('/view', BASE);
  view.searchParams.set('filename', String(imageRecord.filename));
  view.searchParams.set('subfolder', String(imageRecord.subfolder || ''));
  view.searchParams.set('type', String(imageRecord.type || 'output'));
  const response = await fetch(view, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('ChurchFlow could not retrieve the generated image from ComfyUI.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 8 || bytes.length > MAX_IMAGE_BYTES || !bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) throw new Error('The generated result is not a valid PNG image or exceeds ChurchFlow’s 18 MB limit.');
  await fs.mkdir(mediaDirectory, { recursive: true });
  const target = path.join(mediaDirectory, 'scripture-ai-' + crypto.randomUUID() + '.png');
  await fs.writeFile(target, bytes, { flag: 'wx' });
  return { name: 'ChurchFlow AI Scripture background', type: 'image', url: pathToFileURL(target).toString(), previewDataUrl: 'data:image/png;base64,' + bytes.toString('base64'), local: true };
}
async function saveMotionVideo(bytesInput, mediaDirectory) {
  const bytes = Buffer.from(bytesInput || []);
  if (bytes.length < 4 || bytes.length > 24 * 1024 * 1024 || bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) throw new Error('The motion background is not a valid WebM file or exceeds 24 MB.');
  // WebM is produced locally by the renderer's MediaRecorder; no network upload.
  await fs.mkdir(mediaDirectory, { recursive: true });
  const target = path.join(mediaDirectory, 'scripture-motion-' + crypto.randomUUID() + '.webm');
  await fs.writeFile(target, bytes, { flag: 'wx' });
  return { name: 'ChurchFlow Scripture motion background', type: 'video', url: pathToFileURL(target).toString(), local: true };
}
const BUILTIN_SCENES = Object.freeze({
  creation: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#101d3b"/><stop offset=".48" stop-color="#7c5571"/><stop offset=".78" stop-color="#f3a65f"/><stop offset="1" stop-color="#f9d69a"/></linearGradient><linearGradient id="glow" x2="0" y2="1"><stop stop-color="#fff7d6" stop-opacity=".95"/><stop offset="1" stop-color="#f5a34e" stop-opacity="0"/></linearGradient><linearGradient id="land" x2="0" y2="1"><stop stop-color="#526b70"/><stop offset="1" stop-color="#142b39"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#sky)"/><circle cx="1420" cy="420" r="290" fill="url(#glow)"/><circle cx="1420" cy="420" r="90" fill="#fff0c0" opacity=".88"/><path d="M0 700 240 520 410 650 690 430 930 680 1170 490 1450 690 1700 510 1920 660V1080H0Z" fill="#293d55" opacity=".8"/><path d="M0 810 260 650 520 780 790 590 1060 790 1320 630 1590 800 1800 650 1920 740V1080H0Z" fill="url(#land)"/><path d="M0 910Q280 810 510 900T980 880T1450 900T1920 850V1080H0Z" fill="#102b30"/><path d="M0 1020Q400 900 760 1000T1450 960T1920 980V1080H0Z" fill="#091d27"/><g fill="#0a2025"><path d="M160 930q-25-110 0-220 25 110 0 220m-55-120 55-80 55 80-55-30z"/><path d="M300 950q-20-90 0-175 20 85 0 175m-45-95 45-65 45 65-45-24z"/><path d="M1710 920q-24-100 0-200 24 100 0 200m-50-110 50-72 50 72-50-25z"/></g></svg>`,
  'still-waters': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#172d4a"/><stop offset=".55" stop-color="#8aa8b2"/><stop offset="1" stop-color="#e8c89d"/></linearGradient><linearGradient id="water" x2="0" y2="1"><stop stop-color="#8ab7b9"/><stop offset="1" stop-color="#173d50"/></linearGradient><linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fff2c8" stop-opacity=".9"/><stop offset="1" stop-color="#fff2c8" stop-opacity="0"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#sky)"/><circle cx="960" cy="410" r="250" fill="url(#sun)"/><circle cx="960" cy="410" r="74" fill="#fff0c7" opacity=".9"/><path d="M0 620 230 470 470 600 710 430 960 610 1210 430 1450 590 1690 460 1920 590V760H0Z" fill="#354f60"/><path d="M0 700 280 580 520 710 780 560 1030 700 1280 570 1540 700 1780 570 1920 640V810H0Z" fill="#567c7c"/><path d="M0 740Q450 690 900 750T1920 735V1080H0Z" fill="url(#water)"/><path d="M0 790Q400 750 800 800T1600 790T1920 780" fill="none" stroke="#e9d7b4" stroke-opacity=".55" stroke-width="5"/><g fill="none" stroke="#d8e7dc" stroke-opacity=".3" stroke-width="4"><path d="M180 870q220-35 440 0t440 0 440 0"/><path d="M500 950q180-25 360 0t360 0 360 0"/></g><path d="M0 900q260-170 520-30 170 95 350 40v170H0Z" fill="#173d37"/><path d="M1420 910q180-180 500-20v190h-500Z" fill="#173d37"/><g fill="#0e302d"><path d="M180 900q-20-180 10-310 40 140 20 310m-70-190 70-100 70 100-70-35z"/><path d="M1660 900q-20-150 10-270 35 120 20 270m-65-160 65-90 65 90-65-30z"/></g></svg>`,
  cross: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#201e48"/><stop offset=".48" stop-color="#9b5873"/><stop offset=".78" stop-color="#f0a05e"/><stop offset="1" stop-color="#f8d8a0"/></linearGradient><radialGradient id="light"><stop stop-color="#fff4d2" stop-opacity=".95"/><stop offset="1" stop-color="#ffc477" stop-opacity="0"/></radialGradient></defs><rect width="1920" height="1080" fill="url(#sky)"/><circle cx="1030" cy="470" r="420" fill="url(#light)"/><circle cx="1030" cy="470" r="90" fill="#fff0c8" opacity=".7"/><path d="M0 760 240 620 480 730 720 590 980 760 1240 600 1490 730 1730 590 1920 700V1080H0Z" fill="#394052"/><path d="M0 870Q300 730 580 850T1120 840T1640 820T1920 850V1080H0Z" fill="#171d2d"/><path d="M0 990Q480 870 900 970T1920 930V1080H0Z" fill="#0d1726"/><g fill="#271b20"><rect x="500" y="310" width="44" height="490" rx="5"/><rect x="390" y="430" width="264" height="42" rx="5"/></g><path d="M505 315q-35 90-8 170 28 55 75 76l-3-94q-48-35-38-152Z" fill="#6e3158"/><path d="M0 1030q100-70 200-15t200 5 200-10 200 15 200-5 200 10 200-10 200 5 200-10 200 15v55H0Z" fill="#0a1721"/></svg>`,
  prayer: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#17223c"/><stop offset=".55" stop-color="#79647b"/><stop offset="1" stop-color="#e9b87f"/></linearGradient><linearGradient id="beam"><stop stop-color="#fff0c6" stop-opacity=".5"/><stop offset="1" stop-color="#fff0c6" stop-opacity="0"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#sky)"/><path d="M760 0 1040 0 1470 1080H1180Z" fill="url(#beam)"/><path d="M1090 0 1260 0 1600 1080H1410Z" fill="url(#beam)" opacity=".7"/><path d="M0 720 250 560 480 710 720 520 970 730 1200 540 1450 720 1700 550 1920 680V1080H0Z" fill="#3c4857"/><path d="M0 900Q300 780 600 900T1200 890T1920 880V1080H0Z" fill="#1c302f"/><path d="M0 1030Q500 900 900 1010T1920 980V1080H0Z" fill="#101e25"/><g stroke="#1a2c25" stroke-width="30" stroke-linecap="round" fill="none"><path d="M330 960Q350 730 300 500M320 650Q170 520 120 360M330 700Q480 560 520 390M300 540Q230 390 250 240M330 520Q430 370 430 240"/></g><g fill="#1d392b"><ellipse cx="140" cy="365" rx="180" ry="105"/><ellipse cx="500" cy="390" rx="190" ry="120"/><ellipse cx="260" cy="250" rx="170" ry="100"/><ellipse cx="430" cy="250" rx="150" ry="95"/><ellipse cx="310" cy="480" rx="210" ry="125"/></g><path d="M1250 1080Q1350 900 1500 860T1920 870V1080Z" fill="#243a36"/></svg>`
});
function previewBuiltInBackground(sceneId) {
  const svg = BUILTIN_SCENES[String(sceneId || '')];
  if (!svg) throw new Error('Choose one of ChurchFlow’s built-in Scripture scenes.');
  if (/<script|foreignObject|on[a-z]+\\s*=|href\\s*=|url\\(\\s*https?:/i.test(svg)) throw new Error('The built-in artwork failed its safety check.');
  return { name: 'ChurchFlow built-in Scripture preview', type: 'image', previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'), local: true };
}
async function saveBuiltInBackground(sceneId, mediaDirectory) {
  const id = String(sceneId || '');
  const svg = BUILTIN_SCENES[id];
  if (!svg) throw new Error('Choose one of ChurchFlow’s built-in Scripture scenes.');
  if (/<script|foreignObject|on[a-z]+\s*=|href\s*=|url\(\s*https?:/i.test(svg)) throw new Error('The built-in artwork failed its safety check.');
  await fs.mkdir(mediaDirectory, { recursive: true });
  const target = path.join(mediaDirectory, 'scripture-builtin-' + id + '-' + crypto.randomUUID() + '.svg');
  await fs.writeFile(target, svg, { encoding: 'utf8', flag: 'wx' });
  return { name: 'ChurchFlow built-in Scripture background · ' + id.replace(/-/g, ' '), type: 'image', url: pathToFileURL(target).toString(), local: true, license: 'ChurchFlow built-in artwork' };
}
async function checkStatus() {
  try {
    const info = await requestJson('/system_stats', { timeout: 4000 });
    return { available: true, engine: 'ComfyUI', device: info?.system?.devices?.[0]?.name || 'Local device', billing: 'none' };
  } catch {
    return { available: false, engine: 'ComfyUI', billing: 'none', message: 'ComfyUI is not running on this computer.' };
  }
}
module.exports = { generateImage, saveMotionVideo, saveBuiltInBackground, previewBuiltInBackground, checkStatus };
