'use strict';
(() => {
  const desktop = window.churchflowDesktop, $ = (id) => document.getElementById(id);
  const actionSelect = $('proAiAction'), contextInput = $('proAiContext'), runButton = $('proAiRun'), copyButton = $('proAiCopy');
  const resultNode = $('proAiResult'), statusNode = $('proAiStatus'), studio = $('proAiTools'), undoButton = $('proAiUndo');
  const speakButton = $('proAiSpeak'), stopSpeakingButton = $('proAiStopSpeaking');
  const dataConsent = $('proAiDataConsent'), voiceConsent = $('proAiVoiceConsent'), voiceStartButton = $('proAiVoiceStart'), voiceStopButton = $('proAiVoiceStop'), voiceStatus = $('proAiVoiceStatus');
  let voiceRecorder = null, voiceStream = null, voiceChunks = [], voiceStopTimer = null, voiceRequestPending = false;
  const runtimeSelect = $('proAiRuntime'), modelSelect = $('proAiModel'), refreshModelsButton = $('proAiRefreshModels'), runtimeStatus = $('proAiRuntimeStatus');
  const cards = [...document.querySelectorAll('[data-ai-action]')];
  const fileInput = $('proAiFiles'), attachmentList = $('proAiAttachments');
  const attachedDocuments = [];
  let voiceChatAutoRun = false;
  const MAX_ATTACHMENT_CHARS = 8000;
  if (!desktop?.proAiRun || !actionSelect || !contextInput || !runButton || !resultNode || !statusNode) return;

  // Keep one assistant workspace mounted outside dialogs so it remains available
  // while the operator navigates between ChurchFlow screens.
  const aiDock = document.createElement('aside');
  aiDock.id = 'churchflowAiDock';
  aiDock.className = 'churchflow-ai-dock';
  aiDock.setAttribute('aria-label', 'ChurchFlow AI workspace');
  const dockToggle = document.createElement('button');
  dockToggle.id = 'churchflowAiDockToggle';
  dockToggle.className = 'churchflow-ai-dock-toggle';
  dockToggle.type = 'button';
  dockToggle.setAttribute('aria-expanded', 'false');
  dockToggle.setAttribute('aria-controls', 'churchflowAiDockPanel');
  dockToggle.innerHTML = '<span aria-hidden="true">✦</span><span>ChurchFlow AI</span>';
  const dockPanel = document.createElement('div');
  dockPanel.id = 'churchflowAiDockPanel';
  dockPanel.className = 'churchflow-ai-dock-panel';
  dockPanel.hidden = true;
  const dockHeader = document.createElement('div');
  dockHeader.className = 'churchflow-ai-dock-header';
  const dockTitle = document.createElement('strong');
  dockTitle.textContent = 'ChurchFlow AI';
  const dockHint = document.createElement('span');
  dockHint.textContent = 'Your app-wide assistant';
  const dockClose = document.createElement('button');
  dockClose.type = 'button';
  dockClose.className = 'churchflow-ai-dock-close';
  dockClose.textContent = 'Minimise';
  dockClose.setAttribute('aria-label', 'Minimise ChurchFlow AI workspace');
  dockHeader.append(dockTitle, dockHint, dockClose);
  dockPanel.append(dockHeader, studio);
  aiDock.append(dockToggle, dockPanel);
  document.body.append(aiDock);

  const setDockOpen = (open, focusPrompt = false) => {
    dockPanel.hidden = !open;
    dockToggle.setAttribute('aria-expanded', String(open));
    dockToggle.classList.toggle('is-open', open);
    if (open && focusPrompt) contextInput.focus();
    if (!open) dockToggle.focus();
  };
  dockToggle.addEventListener('click', () => setDockOpen(dockPanel.hidden, dockPanel.hidden));
  dockClose.addEventListener('click', () => setDockOpen(false));
  window.addEventListener('churchflow:open-ai-dock', () => setDockOpen(true, true));
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.shiftKey && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      setDockOpen(dockPanel.hidden, dockPanel.hidden);
    }
  });
  const features = { slides: 'ai-slide-designer', scripture: 'scripture-assistant', song: 'song-assistant', operator: 'command-centre' };
  actionSelect.value = 'operator';
  let allowed = false, busy = false, modelInstallBusy = false;
  const status = (message, error = false) => { statusNode.textContent = message; statusNode.dataset.state = error ? 'error' : 'info'; };
  const syncCards = () => cards.forEach((card) => { const active = card.dataset.aiAction === actionSelect.value; card.classList.toggle('is-selected', active); card.setAttribute('aria-pressed', String(active)); });
  cards.forEach((card) => card.addEventListener('click', () => { actionSelect.value = card.dataset.aiAction; actionSelect.dispatchEvent(new Event('change', { bubbles: true })); }));
  function update() {
    runButton.disabled = !allowed || busy || modelInstallBusy || !dataConsent?.checked || contextInput.value.trim().split(/\s+/).filter(Boolean).length < 2;
    refreshModelManager();
    if (copyButton) copyButton.disabled = !resultNode.textContent.trim();
    if (speakButton) speakButton.disabled = !resultNode.textContent.trim() || !window.speechSynthesis || !window.SpeechSynthesisUtterance;
    updateVoiceControls();
    const label = runButton.querySelector('span:nth-child(2)');
    if (label) label.textContent = 'Ask ChurchFlow AI';
  }

  // Local model provisioning uses a short, fixed allowlist. Model weights are
  // downloaded only after the operator explicitly chooses a model and starts.
  const modelManager = document.createElement('section');
  modelManager.className = 'pro-ai-voice-input';
  modelManager.setAttribute('aria-label', 'Local AI model management');
  modelManager.style.marginTop = '8px';
  const modelManagerTitle = document.createElement('strong');
  modelManagerTitle.textContent = 'Local model setup';
  const modelManagerHelp = document.createElement('p');
  modelManagerHelp.className = 'muted';
  modelManagerHelp.textContent = 'Install Ollama with its official Windows installer, then choose a model below. Downloads are optional and begin only when you press Install. Model files stay on this computer.';
  const ollamaLink = document.createElement('a');
  ollamaLink.href = 'https://ollama.com/download/windows';
  ollamaLink.target = '_blank';
  ollamaLink.rel = 'noopener noreferrer';
  ollamaLink.textContent = 'Get Ollama for Windows';
  ollamaLink.style.fontSize = '12px';
  const modelChoice = document.createElement('select');
  modelChoice.setAttribute('aria-label', 'Choose a local AI model to install');
  modelChoice.style.width = '100%';
  const modelActions = document.createElement('div');
  modelActions.className = 'pro-account-actions';
  const installModelButton = document.createElement('button');
  installModelButton.type = 'button';
  installModelButton.className = 'btn btn-primary';
  installModelButton.textContent = 'Install selected model';
  const cancelModelButton = document.createElement('button');
  cancelModelButton.type = 'button';
  cancelModelButton.className = 'btn btn-subtle';
  cancelModelButton.textContent = 'Cancel download';
  cancelModelButton.hidden = true;
  const removeModelButton = document.createElement('button');
  removeModelButton.type = 'button';
  removeModelButton.className = 'btn btn-subtle';
  removeModelButton.textContent = 'Remove selected model';
  const modelManagerStatus = document.createElement('p');
  modelManagerStatus.className = 'pro-account-notice';
  modelManagerStatus.setAttribute('role', 'status');
  modelManagerStatus.setAttribute('aria-live', 'polite');
  modelActions.append(installModelButton, cancelModelButton, removeModelButton);
  modelManager.append(modelManagerTitle, modelManagerHelp, ollamaLink, modelChoice, modelActions, modelManagerStatus);
  runtimeStatus?.insertAdjacentElement('afterend', modelManager);
  let localModelCatalog = [];
  let localRuntimeAvailable = false;
  let removeModelBusy = false;
  const formatModelProgress = (progress) => {
    const pct = Number.isFinite(progress?.percent) ? ' · ' + progress.percent + '%' : '';
    const bytes = Number(progress?.total) > 0
      ? ' (' + (Number(progress.completed || 0) / 1073741824).toFixed(2) + ' / ' + (Number(progress.total) / 1073741824).toFixed(2) + ' GB)'
      : '';
    return String(progress?.status || 'Downloading model') + pct + bytes;
  };
  const refreshModelManager = () => {
    const local = runtimeSelect?.value === 'local';
    modelManager.hidden = !local;
    installModelButton.disabled = !local || !localRuntimeAvailable || !allowed || modelInstallBusy || !localModelCatalog.length;
    cancelModelButton.hidden = !modelInstallBusy;
    cancelModelButton.disabled = !modelInstallBusy;
    removeModelButton.disabled = !local || !allowed || removeModelBusy || modelInstallBusy || !modelSelect?.value;
  };
  desktop.onLocalAiProgress?.((progress) => {
    if (!modelInstallBusy || !progress) return;
    modelManagerStatus.textContent = formatModelProgress(progress);
  });
  installModelButton.addEventListener('click', async () => {
    const model = localModelCatalog.find((item) => item.id === modelChoice.value);
    if (!model || !allowed || modelInstallBusy) return;
    const approved = window.confirm('Download ' + model.id + ' (' + model.sizeLabel + ')? This uses approximately ' + model.sizeLabel + ' of internet data and disk space. The model is licensed under ' + model.license + '. The download starts only after this confirmation.');
    if (!approved) return;
    modelInstallBusy = true;
    modelManagerStatus.textContent = 'Connecting to the local model runtime…';
    refreshModelManager(); update();
    try {
      const result = await desktop.proAiRun({ modelTask: 'install', model: model.id });
      modelManagerStatus.textContent = 'Installed ' + String(result?.model || model.id) + '. Refreshing installed models…';
      await refreshLocalModels();
      const installed = [...modelSelect.options].find((option) => option.value === model.id);
      if (installed) modelSelect.value = model.id;
      modelManagerStatus.textContent = 'Model installed. Select it in the Installed local model list to use ChurchFlow AI offline.';
    } catch (error) {
      modelManagerStatus.textContent = error.message || 'The local model could not be installed.';
    } finally {
      modelInstallBusy = false; refreshModelManager(); update();
    }
  });
  cancelModelButton.addEventListener('click', async () => {
    try {
      await desktop.proAiRun({ modelTask: 'cancel' });
      modelManagerStatus.textContent = 'Cancellation requested. The download will stop shortly.';
    } catch (error) { modelManagerStatus.textContent = error.message || 'Could not cancel the model download.'; }
  });
  removeModelButton.addEventListener('click', async () => {
    const model = modelSelect?.value;
    if (!model || !allowed || removeModelBusy || modelInstallBusy) return;
    if (!window.confirm('Remove ' + model + ' from this computer? This deletes its local model files and cannot be undone.')) return;
    removeModelBusy = true; refreshModelManager();
    try {
      await desktop.proAiRun({ modelTask: 'remove', model });
      modelManagerStatus.textContent = 'Removed ' + model + '.';
      await refreshLocalModels();
    } catch (error) { modelManagerStatus.textContent = error.message || 'The local model could not be removed.'; }
    finally { removeModelBusy = false; refreshModelManager(); }
  });

  async function refreshLocalModels() {
    if (!runtimeSelect || !modelSelect || !runtimeStatus) return;
    const local = runtimeSelect.value === 'local';
    modelSelect.disabled = !local;
    refreshModelManager();
    if (!local) { runtimeStatus.textContent = 'Online compatibility mode sends the request to the existing configured provider service.'; update(); return; }
    modelSelect.replaceChildren(new Option('Checking installed models…', ''));
    try {
      if (!desktop.localAiStatus) throw new Error('This ChurchFlow build does not include the local runtime bridge. Update the desktop application.');
      const result = await desktop.localAiStatus();
      localModelCatalog = Array.isArray(result.catalog) ? result.catalog : [];
      localRuntimeAvailable = result.available === true;
      modelChoice.replaceChildren();
      localModelCatalog.forEach((item) => modelChoice.add(new Option(item.label + ' · ' + item.sizeLabel, item.id)));
      modelSelect.replaceChildren();
      if (result.available && result.models.length) {
        result.models.forEach((model) => {
          const size = Number(model.size) > 0 ? ' · ' + (Number(model.size) / 1073741824).toFixed(1) + ' GB' : '';
          modelSelect.add(new Option(model.name + size, model.name));
        });
        runtimeStatus.textContent = 'Local runtime ready. Requests stay on this computer and do not fall back to online providers.';
      } else {
        modelSelect.add(new Option('No local models installed', ''));
        runtimeStatus.textContent = result.message || 'Install and start Ollama, then download a compatible model. Local mode never sends requests to online providers.';
      }
      modelManagerHelp.textContent = result.available
        ? 'Choose an approved model and explicitly start its download. Qwen3 weights are Apache-2.0; actual speed and quality depend on this computer.'
        : 'Install Ollama using its official Windows installer, then refresh models. Model downloads are optional and require your confirmation.';
    } catch (error) {
      modelSelect.replaceChildren(new Option('Local runtime unavailable', ''));
      runtimeStatus.textContent = error.message || 'Could not inspect the local AI runtime.';
    }
    refreshModelManager();
    update();
  }
  async function refresh() {
    try {
      const [account, access] = await Promise.all([desktop.getProAccountStatus(), desktop.checkProFeatureAccess(features[actionSelect.value])]);
      allowed = account?.hasProAccess === true && access?.allowed === true;
      status(allowed ? 'ChurchFlow AI access verified for this assistant.' : 'An active ChurchFlow Pro licence and activated device are required.', !allowed);
    } catch (error) { allowed = false; status(error.message || 'Could not verify ChurchFlow Pro access.', true); }
    await refreshLocalModels();
    update();
  }
  actionSelect.addEventListener('change', async () => {
    syncCards(); if (undoButton) undoButton.hidden = true;
    try { const access = await desktop.checkProFeatureAccess(features[actionSelect.value]); allowed = access?.allowed === true; status(allowed ? 'This AI mode is available.' : 'An active ChurchFlow Pro licence is required.', !allowed); }
    catch (error) { allowed = false; status(error.message || 'Could not verify access.', true); }
    update();
  });
  contextInput.addEventListener('input', update);
  contextInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (contextInput.value.trim().split(/\s+/).filter(Boolean).length >= 2 && dataConsent?.checked && !runButton.disabled) runButton.click();
    }
  });
  dataConsent?.addEventListener('change', update);
  if (runtimeSelect) { runtimeSelect.value = 'cloud'; runtimeSelect.disabled = true; }
  if (modelSelect) modelSelect.closest('label')?.setAttribute('hidden', '');
  if (refreshModelsButton) refreshModelsButton.hidden = true;

