'use strict';
(() => {
  const desktop = window.churchflowDesktop;
  if (!desktop?.generateScriptureMedia || !desktop?.downloadScriptureBackground) return;
  const library = document.getElementById('scripture-background-library');
  if (!library || document.getElementById('scriptureAiMediaGenerator')) return;

  const panel = document.createElement('section');
  panel.id = 'scriptureAiMediaGenerator';
  panel.className = 'scripture-ai-media-generator';
  panel.innerHTML = '<div class="scripture-ai-media-heading"><div><span class="scripture-ai-media-eyebrow">CHURCHFLOW · LOCAL AI STUDIO</span><h4>Create a Scripture background</h4><p>Generate images on this computer with ComfyUI. Create a short motion background from the generated image. No cloud AI, API keys, Google Cloud billing or paid generation service.</p></div><span class="scripture-ai-media-mark" aria-hidden="true">✦</span></div><div class="scripture-ai-offline"><strong>Ready now · Offline backgrounds</strong><p>These built-in scenes work immediately, without installing an AI model or connecting to the internet.</p><div class="scripture-ai-offline-grid"><button type="button" data-builtin-scene="creation">Creation</button><button type="button" data-builtin-scene="still-waters">Still waters</button><button type="button" data-builtin-scene="cross">Cross & resurrection</button><button type="button" data-builtin-scene="prayer">Prayer garden</button></div></div><div class="scripture-ai-media-runtime" id="scriptureAiRuntimeStatus" role="status">Checking local image engine…</div><label for="scriptureAiMediaPrompt">Describe the scene</label><textarea id="scriptureAiMediaPrompt" rows="3" maxlength="1200" placeholder="A quiet lake at sunrise, soft golden light across the water, distant hills and open space for Scripture text…"></textarea><div class="scripture-ai-media-presets" aria-label="Ready-made Scripture scene prompts"><button type="button" data-scene="creation">Creation</button><button type="button" data-scene="still-waters">Still waters</button><button type="button" data-scene="mountains">Mountains & refuge</button><button type="button" data-scene="cross">Cross & resurrection</button><button type="button" data-scene="prayer">Prayer</button><button type="button" data-scene="good-shepherd">Good Shepherd</button><button type="button" data-scene="promises">God’s promises</button><button type="button" data-scene="worship">Worship</button></div><div class="scripture-ai-media-actions"><button type="button" class="btn btn-primary" id="scriptureAiGenerateImage">Generate local AI image</button><button type="button" class="btn btn-subtle" id="scriptureAiGenerateVideo">Create motion video</button></div><p class="scripture-ai-media-status" id="scriptureAiMediaStatus" role="status" aria-live="polite">ComfyUI must be installed locally with an SDXL checkpoint. Motion video animates the generated still locally; it is not a cloud video model.</p><div class="scripture-ai-media-help"><strong>Free local setup</strong><p>Install ComfyUI and an SDXL checkpoint, then start its local server at 127.0.0.1:8188. ChurchFlow connects only to that loopback address.</p><a href="https://docs.comfy.org/get_started/introduction" target="_blank" rel="noreferrer">ComfyUI installation guide</a> · <a href="https://github.com/comfyanonymous/ComfyUI" target="_blank" rel="noreferrer">ComfyUI on GitHub</a></div>';
  library.prepend(panel);

  const prompt = panel.querySelector('#scriptureAiMediaPrompt');
  const scenePrompts = {
    creation: 'A breathtaking view of the heavens and earth at first light, vast mountains, a winding river, lush valleys, luminous clouds and golden rays, majestic and peaceful, no people, no text.',
    'still-waters': 'A quiet reflective lake beside green pasture at dawn, gentle water, distant hills, soft mist and warm sunlight, peaceful pastoral atmosphere inspired by Psalm 23, open negative space for Scripture text, no lettering.',
    mountains: 'A towering mountain range rising above a sea of clouds at sunrise, a narrow path leading toward a bright summit, dramatic natural light, atmosphere of strength, refuge and hope, no text.',
    cross: 'A wooden cross on a rocky hill at sunrise, a peaceful empty stone tomb in the distance, lilies and wildflowers, golden rays breaking through violet clouds, reverent Easter atmosphere, no people, no text.',
    prayer: 'A quiet garden at dawn with an ancient olive tree, a stone path, soft rays of light passing through leaves and gentle morning mist, contemplative and reverent atmosphere, no people, no text.',
    'good-shepherd': 'A shepherd guiding a small flock across a green hillside beside still water at golden hour, distant mountains and a luminous sky, peaceful biblical pastoral scene, no visible faces, no text.',
    promises: 'A winding path through a vast field of wildflowers toward a radiant sunrise, distant hills, gentle clouds and hopeful golden light, cinematic biblical landscape, no lettering.',
    worship: 'A spacious ancient stone courtyard at sunrise, warm beams of light through tall arches, olive branches and soft atmospheric haze, serene sacred architecture, no people, no symbols, no text.'
  };
  panel.querySelectorAll('[data-builtin-scene]').forEach(button => button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.disabled = true;
    status.textContent = 'Preparing your built-in offline Scripture artwork…';
    try {
      const asset = await desktop.generateScriptureMedia({ action: 'builtin-save', sceneId: button.dataset.builtinScene });
      if (!asset?.url || !asset.local) throw new Error('ChurchFlow could not prepare the offline background.');
      showPreview(asset);
      status.textContent = 'Offline background saved locally. Preview it, then choose Use generated background.';
    } catch (error) {
      status.textContent = error?.message || 'Could not prepare this offline background.';
    } finally {
      busy = false;
      button.disabled = false;
    }
  }));
  panel.querySelectorAll('[data-scene]').forEach(button => button.addEventListener('click', () => {
    prompt.value = scenePrompts[button.dataset.scene] || '';
    prompt.focus();
    status.textContent = 'Scene prompt loaded. You can edit it before generating.';
  }));
  const imageButton = panel.querySelector('#scriptureAiGenerateImage');
  const videoButton = panel.querySelector('#scriptureAiGenerateVideo');
  const status = panel.querySelector('#scriptureAiMediaStatus');
  const runtimeStatus = panel.querySelector('#scriptureAiRuntimeStatus');
  let busy = false;

  async function refreshRuntime() {
    try {
      const state = await desktop.scriptureMediaStatus();
      runtimeStatus.textContent = state.available
        ? 'Local engine connected · ' + (state.device || 'This computer') + ' · No provider billing'
        : 'Local engine not running. Start ComfyUI on this computer to enable AI image generation.';
      runtimeStatus.classList.toggle('is-ready', !!state.available);
      imageButton.disabled = !state.available || busy;
      videoButton.disabled = !state.available || busy;
    } catch (error) {
      runtimeStatus.textContent = error?.message || 'Could not check the local image engine.';
      imageButton.disabled = videoButton.disabled = true;
    }
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('ChurchFlow could not load the locally generated image for motion rendering.'));
      image.src = url;
    });
  }

  async function createMotionVideo(imageAsset) {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      throw new Error('This installation does not support local WebM recording. You can still use the generated image.');
    }
    const image = await loadImage(imageAsset.previewDataUrl || imageAsset.url);
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('The local motion renderer is unavailable.');
    const stream = canvas.captureStream(24);
    const mimeType = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) { stream.getTracks().forEach(track => track.stop()); throw new Error('This computer cannot encode a WebM motion background.'); }
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1100000 });
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
    const stopped = new Promise((resolve, reject) => {
      recorder.onerror = () => reject(new Error('Local motion recording failed.'));
      recorder.onstop = resolve;
    });
    const sourceRatio = image.width / image.height;
    const targetRatio = canvas.width / canvas.height;
    let drawWidth, drawHeight;
    if (sourceRatio > targetRatio) { drawHeight = canvas.height; drawWidth = drawHeight * sourceRatio; }
    else { drawWidth = canvas.width; drawHeight = drawWidth / sourceRatio; }
    const start = performance.now();
    let frame;
    const render = now => {
      const t = Math.min(1, (now - start) / 6500);
      const scale = 1.02 + 0.055 * t;
      const width = drawWidth * scale, height = drawHeight * scale;
      const drift = Math.sin(t * Math.PI) * 16;
      ctx.fillStyle = '#101827'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, (canvas.width-width)/2 + drift, (canvas.height-height)/2, width, height);
      if (t < 1) frame = requestAnimationFrame(render);
    };
    recorder.start(250);
    frame = requestAnimationFrame(render);
    await new Promise(resolve => setTimeout(resolve, 6500));
    cancelAnimationFrame(frame);
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track => track.stop());
    const blob = new Blob(chunks, { type: 'video/webm' });
    if (!blob.size) throw new Error('The motion renderer produced an empty video.');
    status.textContent = 'Saving the locally rendered motion background…';
    return desktop.generateScriptureMedia({ action: 'video-save', bytes: new Uint8Array(await blob.arrayBuffer()) });
  }

  function showPreview(asset) {
    panel.querySelector('.scripture-ai-media-preview')?.remove();
    const preview = document.createElement('div');
    preview.className = 'scripture-ai-media-preview';
    const heading = document.createElement('strong');
    heading.textContent = 'Generated result — review before applying';
    const mediaNode = document.createElement(asset.type === 'video' ? 'video' : 'img');
    mediaNode.className = 'scripture-ai-media-preview-content';
    mediaNode.src = asset.url;
    if (asset.type === 'video') { mediaNode.controls = true; mediaNode.muted = true; mediaNode.loop = true; mediaNode.playsInline = true; }
    else mediaNode.alt = 'Locally generated Scripture background preview';
    const apply = document.createElement('button');
    apply.type = 'button'; apply.className = 'btn btn-primary'; apply.textContent = 'Use generated background';
    apply.addEventListener('click', () => {
      apply.disabled = true;
      window.dispatchEvent(new CustomEvent('churchflow:scripture-media-generated', { detail: asset }));
      status.textContent = 'Applying the reviewed background to the selected Scripture item. It will not go live automatically.';
    });
    preview.append(heading, mediaNode, apply);
    panel.append(preview);
  }

  async function generate(kind) {
    if (busy) return;
    const text = String(prompt.value || '').trim();
    if (text.length < 8) { status.textContent = 'Describe the background in at least 8 characters.'; prompt.focus(); return; }
    busy = true;
    imageButton.disabled = videoButton.disabled = true;
    try {
      status.textContent = 'Generating your image on this computer. This can take several minutes depending on hardware…';
      const image = await desktop.generateScriptureMedia({ action: 'image', prompt: text });
      if (!image?.url || !image.local) throw new Error('The local image engine did not return a saved image.');
      if (kind === 'image') {
        showPreview(image);
        status.textContent = 'Local AI image saved. Preview it, then choose Use generated background.';
      } else {
        status.textContent = 'Creating a six-second motion background from the generated image locally…';
        const video = await createMotionVideo(image);
        if (!video?.url || !video.local) throw new Error('The local motion renderer did not save a video.');
        showPreview(video);
        status.textContent = 'Motion video saved locally. This is a ChurchFlow-generated camera-motion effect over your AI image, not a generated Veo clip. Preview it before applying.';
      }
    } catch (error) {
      status.textContent = error?.message || 'ChurchFlow could not create this local background.';
    } finally {
      busy = false;
      await refreshRuntime();
    }
  }
  imageButton.addEventListener('click', () => generate('image'));
  videoButton.addEventListener('click', () => generate('video'));
  refreshRuntime();
})();
