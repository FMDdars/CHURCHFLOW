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
async function checkStatus() {
  try {
    const info = await requestJson('/system_stats', { timeout: 4000 });
    return { available: true, engine: 'ComfyUI', device: info?.system?.devices?.[0]?.name || 'Local device', billing: 'none' };
  } catch {
    return { available: false, engine: 'ComfyUI', billing: 'none', message: 'ComfyUI is not running on this computer.' };
  }
}
module.exports = { generateImage, saveMotionVideo, checkStatus };
