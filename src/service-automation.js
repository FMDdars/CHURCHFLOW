'use strict';

(() => {
  const STORAGE_KEY = 'churchflow-service-automation-v1';
  const $ = (selector) => document.querySelector(selector);
  let records = readRecords();
  let selectedId = null;
  let remainingSeconds = 0;
  let interval = null;
  let running = false;
  let allowed = false;

  function readRecords() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }

  function saveRecords() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); }
    catch (error) { console.warn('Could not save service automation settings:', error); }
  }

  function serviceItems() {
    return [...document.querySelectorAll('#serviceList .service-item[data-service-id]')];
  }

  function selectedItem() {
    return serviceItems().find((item) => item.classList.contains('selected')) || null;
  }

  function recordFor(id) {
    if (!records[id] || typeof records[id] !== 'object') records[id] = { duration: 5, notes: '' };
    const duration = Number(records[id].duration);
    records[id].duration = Number.isFinite(duration) ? Math.max(1, Math.min(180, Math.round(duration))) : 5;
    records[id].notes = String(records[id].notes || '').slice(0, 500);
    return records[id];
  }

  function formatTime(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  function setStatus(message, state = 'ready') {
    const status = $('#serviceAutomationStatus');
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function stopTimer() {
    if (interval) clearInterval(interval);
    interval = null;
    running = false;
    const toggle = $('#serviceAutomationToggle');
    if (toggle) toggle.textContent = 'Start timer';
  }

  function resetTimer() {
    stopTimer();
    const item = selectedItem();
    selectedId = item?.dataset.serviceId || null;
    const record = selectedId ? recordFor(selectedId) : null;
    remainingSeconds = record ? record.duration * 60 : 0;
    updatePanel();
  }

  function updatePanel() {
    const item = selectedItem();
    const title = item?.querySelector('.service-name')?.textContent?.trim() || 'Select a service item';
    const titleNode = $('#serviceAutomationItem');
    const clock = $('#serviceAutomationClock');
    const toggle = $('#serviceAutomationToggle');
    const reset = $('#serviceAutomationReset');
    const next = $('#serviceAutomationNext');
    if (!titleNode || !clock || !toggle || !reset || !next) return;
    titleNode.textContent = title;
    clock.textContent = formatTime(remainingSeconds);
    toggle.disabled = !item;
    reset.disabled = !item;
    next.disabled = !item || serviceItems().length < 2;
    toggle.textContent = running ? 'Pause timer' : 'Start timer';
    const panel = $('#serviceAutomationPanel');
    if (panel) panel.hidden = !allowed;
  }

  function startTimer() {
    const item = selectedItem();
    if (!item) return;
    const id = item.dataset.serviceId;
    if (selectedId !== id) resetTimer();
    if (remainingSeconds <= 0) {
      remainingSeconds = recordFor(id).duration * 60;
    }
    if (running) {
      stopTimer();
      setStatus('Timer paused. Resume when ready.', 'paused');
      updatePanel();
      return;
    }
    running = true;
    $('#serviceAutomationToggle').textContent = 'Pause timer';
    setStatus('Timer running. ChurchFlow will cue you when the segment time is reached.', 'running');
    interval = setInterval(() => {
      remainingSeconds = Math.max(0, remainingSeconds - 1);
      $('#serviceAutomationClock').textContent = formatTime(remainingSeconds);
      if (remainingSeconds === 0) {
        stopTimer();
        setStatus('Time reached — move to the next service item when ready. Live output was not changed.', 'alert');
        updatePanel();
      }
    }, 1000);
    updatePanel();
  }

  function enhanceServiceItem(element) {
    if (element.dataset.automationEnhanced === 'true') return;
    const id = element.dataset.serviceId;
    if (!id) return;
    element.dataset.automationEnhanced = 'true';
    const record = recordFor(id);
    const controls = document.createElement('div');
    controls.className = 'service-automation-item';
    const durationLabel = document.createElement('label');
    durationLabel.className = 'service-automation-duration';
    durationLabel.textContent = 'Minutes';
    const duration = document.createElement('input');
    duration.type = 'number';
    duration.min = '1';
    duration.max = '180';
    duration.step = '1';
    duration.inputMode = 'numeric';
    duration.value = String(record.duration);
    duration.setAttribute('aria-label', `Duration in minutes for ${element.querySelector('.service-name')?.textContent || 'service item'}`);
    duration.addEventListener('click', (event) => event.stopPropagation());
    duration.addEventListener('change', (event) => {
      event.stopPropagation();
      const value = Number(duration.value);
      if (!Number.isFinite(value) || value < 1 || value > 180) {
        duration.value = String(recordFor(id).duration);
        return;
      }
      recordFor(id).duration = Math.round(value);
      saveRecords();
      if (selectedItem()?.dataset.serviceId === id && !running) resetTimer();
    });
    durationLabel.append(duration);
    const notes = document.createElement('details');
    notes.className = 'service-automation-notes';
    const summary = document.createElement('summary');
    summary.textContent = 'Cue notes';
    const textarea = document.createElement('textarea');
    textarea.rows = 2;
    textarea.maxLength = 500;
    textarea.placeholder = 'Add operator cues for this segment…';
    textarea.value = record.notes;
    textarea.setAttribute('aria-label', 'Operator cue notes');
    textarea.addEventListener('click', (event) => event.stopPropagation());
    textarea.addEventListener('input', () => {
      recordFor(id).notes = textarea.value.slice(0, 500);
      saveRecords();
    });
    notes.append(summary, textarea);
    controls.append(durationLabel, notes);
    element.append(controls);
  }

  function enhanceAll() {
    serviceItems().forEach(enhanceServiceItem);
    const item = selectedItem();
    if ((item?.dataset.serviceId || null) !== selectedId) resetTimer();
    else updatePanel();
  }

  function goToNextServiceItem() {
    const items = serviceItems();
    const currentIndex = items.findIndex((item) => item.classList.contains('selected'));
    if (currentIndex < 0 || currentIndex >= items.length - 1) return;
    stopTimer();
    items[currentIndex + 1].click();
    setStatus('Next item selected for preparation. Use Go live when you are ready.', 'ready');
  }

  async function init() {
    try {
      const access = await window.churchflowDesktop?.checkProFeatureAccess?.('service-automation');
      allowed = access?.allowed === true;
    } catch { allowed = false; }
    const panel = $('#serviceAutomationPanel');
    if (!panel) return;
    panel.hidden = !allowed;
    if (!allowed) return;
    $('#serviceAutomationToggle')?.addEventListener('click', startTimer);
    $('#serviceAutomationReset')?.addEventListener('click', () => {
      resetTimer();
      setStatus('Timer reset.', 'ready');
    });
    $('#serviceAutomationNext')?.addEventListener('click', goToNextServiceItem);
    const list = $('#serviceList');
    if (list) {
      new MutationObserver(enhanceAll).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      enhanceAll();
    }
    document.addEventListener('click', (event) => {
      if (event.target.closest('#serviceList .service-item')) {
        window.setTimeout(enhanceAll, 0);
      }
    });
    updatePanel();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
