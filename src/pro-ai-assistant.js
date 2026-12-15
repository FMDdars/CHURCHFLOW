'use strict';
(() => {
  const desktop = window.churchflowDesktop, $ = (id) => document.getElementById(id);
  const actionSelect = $('proAiAction'), contextInput = $('proAiContext'), runButton = $('proAiRun'), copyButton = $('proAiCopy');
  const resultNode = $('proAiResult'), statusNode = $('proAiStatus');
  if (!desktop?.proAiRun || !actionSelect || !contextInput || !runButton || !resultNode || !statusNode) return;
  const features = { slides: 'ai-slide-designer', scripture: 'scripture-assistant', song: 'song-assistant' };
  let proAllowed = false, busy = false;
  function status(message, error = false) { statusNode.textContent = message; statusNode.dataset.state = error ? 'error' : 'info'; }
  function updateControls() {
    runButton.disabled = !proAllowed || busy || contextInput.value.trim().length < 8;
    if (copyButton) copyButton.disabled = !resultNode.textContent.trim();
  }
  async function refresh() {
    try {
      const [account, access] = await Promise.all([
        desktop.getProAccountStatus(),
        desktop.checkProFeatureAccess(features[actionSelect.value])
      ]);
      proAllowed = account?.hasProAccess === true && access?.allowed === true;
      status(proAllowed
        ? 'ChurchFlow AI is ready. Requests use the secure, administrator-managed provider service.'
        : 'Sign in, activate this computer and use an active ChurchFlow Pro licence to access AI assistants.', !proAllowed);
    } catch (error) {
      proAllowed = false;
      status(error.message || 'Could not verify ChurchFlow Pro access.', true);
    }
    updateControls();
  }
  actionSelect.addEventListener('change', async () => {
    try {
      const access = await desktop.checkProFeatureAccess(features[actionSelect.value]);
      proAllowed = access?.allowed === true;
      status(proAllowed ? 'This Pro assistant is available.' : 'An active ChurchFlow Pro licence is required.', !proAllowed);
    } catch (error) {
      proAllowed = false;
      status(error.message || 'Could not verify access.', true);
    }
    updateControls();
  });
  contextInput.addEventListener('input', updateControls);
  runButton.addEventListener('click', async () => {
    const context = contextInput.value.trim();
    if (!proAllowed || context.length < 8 || busy) return;
    const actionName = actionSelect.selectedOptions[0]?.textContent || 'AI assistant';
    const approved = window.confirm(
      `Send this ${actionName} request to ChurchFlow's secure AI service? The text you enter will be processed by a configured AI provider. Do not submit confidential pastoral, personal or sensitive information unless your church has approved that use.`
    );
    if (!approved) { status('AI request cancelled. No request was sent.'); return; }
    busy = true; updateControls(); resultNode.textContent = ''; status('ChurchFlow AI is preparing your response…');
    try {
      const result = await desktop.proAiRun({ action: actionSelect.value, context });
      resultNode.textContent = result.text || 'The AI provider returned an empty response.';
      status('Completed using ' + String(result.provider || 'a configured provider') + '. Review the response before using it in a live service.');
    } catch (error) {
      status(error.message || 'The AI request failed.', true);
    } finally { busy = false; updateControls(); }
  });
  copyButton?.addEventListener('click', async () => {
    const value = resultNode.textContent.trim(); if (!value) return;
    try { await navigator.clipboard.writeText(value); status('AI response copied.'); }
    catch { status('Clipboard access is unavailable. Select the response to copy it manually.', true); }
  });
  refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
