'use strict';
(() => {
  const desktop = window.churchflowDesktop, $ = (id) => document.getElementById(id);
  const actionSelect = $('proAiAction'), contextInput = $('proAiContext'), runButton = $('proAiRun'), copyButton = $('proAiCopy');
  const resultNode = $('proAiResult'), statusNode = $('proAiStatus'), studio = $('proAiTools'), undoButton = $('proAiUndo');
  const cards = [...document.querySelectorAll('[data-ai-action]')];
  if (!desktop?.proAiRun || !actionSelect || !contextInput || !runButton || !resultNode || !statusNode) return;
  const features = { slides: 'ai-slide-designer', scripture: 'scripture-assistant', song: 'song-assistant', operator: 'command-centre' };
  let allowed = false, busy = false;
  const status = (message, error = false) => { statusNode.textContent = message; statusNode.dataset.state = error ? 'error' : 'info'; };
  const syncCards = () => cards.forEach((card) => { const active = card.dataset.aiAction === actionSelect.value; card.classList.toggle('is-selected', active); card.setAttribute('aria-pressed', String(active)); });
  cards.forEach((card) => card.addEventListener('click', () => { actionSelect.value = card.dataset.aiAction; actionSelect.dispatchEvent(new Event('change', { bubbles: true })); }));
  function update() {
    runButton.disabled = !allowed || busy || contextInput.value.trim().length < 8;
    if (copyButton) copyButton.disabled = !resultNode.textContent.trim();
    const label = runButton.querySelector('span:nth-child(2)');
    if (label) label.textContent = actionSelect.value === 'operator' ? 'Ask ChurchFlow AI Operator' : 'Generate with ChurchFlow AI';
  }
  async function refresh() {
    try {
      const [account, access] = await Promise.all([desktop.getProAccountStatus(), desktop.checkProFeatureAccess(features[actionSelect.value])]);
      allowed = account?.hasProAccess === true && access?.allowed === true;
      status(allowed ? 'ChurchFlow AI is ready through the secure, administrator-managed provider service.' : 'An active ChurchFlow Pro licence and activated device are required.', !allowed);
    } catch (error) { allowed = false; status(error.message || 'Could not verify ChurchFlow Pro access.', true); }
    update();
  }
  actionSelect.addEventListener('change', async () => {
    syncCards(); if (undoButton) undoButton.hidden = true;
    try { const access = await desktop.checkProFeatureAccess(features[actionSelect.value]); allowed = access?.allowed === true; status(allowed ? 'This AI mode is available.' : 'An active ChurchFlow Pro licence is required.', !allowed); }
    catch (error) { allowed = false; status(error.message || 'Could not verify access.', true); }
    update();
  });
  contextInput.addEventListener('input', update);
  runButton.addEventListener('click', async () => {
    const prompt = contextInput.value.trim(), operator = actionSelect.value === 'operator', slideDesigner = actionSelect.value === 'slides', actionMode = operator || slideDesigner;
    if (!allowed || prompt.length < 8 || busy) return;
    if (actionMode && !window.churchflowAiOperator?.getContext) { status('The app action bridge is unavailable. Update ChurchFlow and try again.', true); return; }
    const approved = window.confirm(actionMode
      ? (operator ? 'Send your request and current library/service titles to ChurchFlow AI? After consent, supported reversible changes may be applied automatically and can be undone.' : 'Send your slide brief and selected slide context to ChurchFlow AI Slide Designer? After consent, supported reversible slide changes may be applied automatically and can be undone.')
      : "Send this request to ChurchFlow's secure AI service? The text is processed by a configured AI provider. Do not submit confidential or sensitive information unless your church has approved that use.");
    if (!approved) { status('AI request cancelled. No request was sent.'); return; }
    busy = true; studio?.classList.add('is-thinking'); studio?.classList.remove('has-response'); resultNode.textContent = ''; update(); status('ChurchFlow AI is preparing your response…');
    try {
      const context = actionMode ? JSON.stringify({ request: prompt, mode: operator ? 'operator' : 'slide-designer', app: window.churchflowAiOperator.getContext() }) : prompt;
      if (context.length > 12000) throw new Error('This request and app context exceed the AI service limit. Shorten the request or reduce the library/service list.');
      const response = await desktop.proAiRun({ action: actionSelect.value, context });
      if (actionMode) {
        const plan = response.plan;
        if (!plan || !Array.isArray(plan.actions) || plan.actions.length > 8) throw new Error('ChurchFlow AI returned an invalid action proposal. No app changes were made.');
        const descriptions = window.churchflowAiOperator.describe(plan.actions);
        let completion = '';
        if (plan.actions.length) {
          // Execute and validate before showing any success-oriented proposal text.
          // Consent above covers provider processing; supported changes are reversible.
          const outcome = window.churchflowAiOperator.execute(plan.actions);
          completion = '\n\nCOMPLETED\n' + outcome.results.join('\n');
          if (undoButton) undoButton.hidden = false;
          status('Actions completed. You can undo this change set.');
        } else status('Guidance only. No app changes were made.');
        resultNode.textContent = String(plan.message || response.text || 'Review the response.') +
          (descriptions.length ? '\n\nAPP ACTIONS\n' + descriptions.map((label, i) => (i + 1) + '. ' + label).join('\n') : '\n\nNo app changes were proposed.') + completion;
      } else {
        resultNode.textContent = response.text || 'The AI provider returned an empty response.';
        status('Completed using ' + String(response.provider || 'a configured provider') + '. Review before using in a live service.');
      }
      studio?.classList.add('has-response');
    } catch (error) {
      resultNode.textContent = 'ChurchFlow could not complete this request. No success is being reported.\n\n' + (error.message || 'The AI request failed.');
      studio?.classList.add('has-response');
      status(error.message || 'The AI request failed.', true);
    }
    finally { busy = false; studio?.classList.remove('is-thinking'); update(); }
  });
  window.addEventListener('churchflow:ai-undo-invalidated', () => {
    if (undoButton) undoButton.hidden = true;
    status('Undo expired because the presentation changed after the AI task.');
  });
  undoButton?.addEventListener('click', () => {
    try { const result = window.churchflowAiOperator?.undo(); if (result?.undone) { resultNode.textContent += '\n\nThe last AI change set was undone.'; undoButton.hidden = true; status('The last AI changes were undone.'); } else status('No AI change set is available to undo.', true); }
    catch (error) { status(error.message || 'Could not undo the AI changes.', true); }
  });
  copyButton?.addEventListener('click', async () => {
    const value = resultNode.textContent.trim(); if (!value) return;
    try { await navigator.clipboard.writeText(value); status('AI response copied.'); }
    catch { status('Clipboard access is unavailable. Select the response to copy it manually.', true); }
  });
  syncCards(); refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
