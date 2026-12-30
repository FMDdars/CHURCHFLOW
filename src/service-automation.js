'use strict';
(() => {
  const STORAGE_KEY = 'churchflow-service-automation-v1';
  const HISTORY_KEY = 'churchflow-service-history-v1';
  const RUNTIME_KEY = 'churchflow-service-timer-runtime-v1';
  const $ = (selector) => document.querySelector(selector);
  let records = readObject(STORAGE_KEY);
  let history = readArray(HISTORY_KEY);
  let runtime = readObject(RUNTIME_KEY);
  let selectedId = null, remainingSeconds = 0, interval = null;
  let running = false, allowed = false, historyAllowed = false;

  function readObject(key) {
    try { const value = JSON.parse(localStorage.getItem(key) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
    catch { return {}; }
  }
  function readArray(key) {
    try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : []; }
    catch { return []; }
  }
  function persist(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (error) { console.warn('Could not save ChurchFlow service data:', error); }
  }
  function saveRecords() { persist(STORAGE_KEY, records); }
  function saveRuntime() { persist(RUNTIME_KEY, runtime); }
  function saveHistory() { history = history.slice(-100); persist(HISTORY_KEY, history); renderHistory(); }
  function serviceItems() { return [...document.querySelectorAll('#serviceList .service-item[data-service-id]')]; }
  function selectedItem() { return serviceItems().find((item) => item.classList.contains('selected')) || null; }
  function itemTitle(item) { return item && item.querySelector('.service-name') ? item.querySelector('.service-name').textContent.trim() || 'Service item' : 'Service item'; }
  function recordFor(id) {
    if (!records[id] || typeof records[id] !== 'object') records[id] = { duration: 5, notes: '', cues: [] };
    const duration = Number(records[id].duration);
    records[id].duration = Number.isFinite(duration) ? Math.max(1, Math.min(180, Math.round(duration))) : 5;
    records[id].notes = String(records[id].notes || '').slice(0, 500);
    records[id].cues = Array.isArray(records[id].cues) ? records[id].cues.filter((cue) => cue && typeof cue.id === 'string' && Number.isInteger(cue.remainingSeconds) && cue.remainingSeconds >= 60 && cue.remainingSeconds <= 10800 && typeof cue.text === 'string' && cue.text.trim()).slice(0, 10) : [];
    return records[id];
  }
  function addHistory(action, item, detail) {
    if (!historyAllowed) return;
    history.push({ id: (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : String(Date.now()) + '-' + Math.random()), at: new Date().toISOString(), action: String(action).slice(0, 80), item: itemTitle(item).slice(0, 120), detail: String(detail || '').slice(0, 180) });
    saveHistory();
  }
  function formatTime(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    return String(Math.floor(safe / 60)).padStart(2, '0') + ':' + String(safe % 60).padStart(2, '0');
  }
  function setStatus(message, state) {
    const status = $('#serviceAutomationStatus');
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state || 'ready';
  }
  function renderHistory() {
    const list = $('#serviceHistoryList'), clear = $('#serviceHistoryClear');
    if (!list) return;
    list.replaceChildren();
    if (!historyAllowed) { list.textContent = 'Service history is available with ChurchFlow Pro.'; if (clear) clear.hidden = true; return; }
    if (clear) clear.hidden = history.length === 0;
    if (!history.length) {
      const empty = document.createElement('p'); empty.className = 'muted';
      empty.textContent = 'No service activity recorded on this computer yet.'; list.append(empty); return;
    }
    history.slice().reverse().slice(0, 12).forEach((entry) => {
      const row = document.createElement('div'); row.className = 'service-history-entry';
      const heading = document.createElement('strong'); heading.textContent = entry.item || 'Service activity';
      const meta = document.createElement('span'); const date = new Date(entry.at);
      meta.textContent = entry.action + ' · ' + (Number.isNaN(date.getTime()) ? 'Unknown time' : date.toLocaleString());
      row.append(heading, meta);
      if (entry.detail) { const detail = document.createElement('small'); detail.textContent = entry.detail; row.append(detail); }
      list.append(row);
    });
  }
  function stopTicker() { if (interval) clearInterval(interval); interval = null; }
  function stopTimer(clearRuntime) {
    stopTicker(); running = false;
    if (clearRuntime !== false) { runtime = {}; saveRuntime(); }
    const toggle = $('#serviceAutomationToggle'); if (toggle) toggle.textContent = 'Start timer';
  }
  function updatePanel() {
    const item = selectedItem(), titleNode = $('#serviceAutomationItem'), clock = $('#serviceAutomationClock');
    const toggle = $('#serviceAutomationToggle'), reset = $('#serviceAutomationReset'), next = $('#serviceAutomationNext');
    if (!titleNode || !clock || !toggle || !reset || !next) return;
    titleNode.textContent = itemTitle(item); clock.textContent = formatTime(remainingSeconds);
    toggle.disabled = !item; reset.disabled = !item; next.disabled = !item || serviceItems().length < 2;
    toggle.textContent = running ? 'Pause timer' : 'Start timer';
    const panel = $('#serviceAutomationPanel'); if (panel) panel.hidden = !allowed || !item;
  }
  function tick() {
    remainingSeconds = Math.max(0, Math.ceil((Number(runtime.deadline) - Date.now()) / 1000));
    const clock = $('#serviceAutomationClock'); if (clock) clock.textContent = formatTime(remainingSeconds);
    const item = selectedItem();
    if (item && runtime.serviceId === item.dataset.serviceId) {
      const fired = Array.isArray(runtime.firedCueIds) ? runtime.firedCueIds : [];
      for (const cue of recordFor(item.dataset.serviceId).cues) {
        if (remainingSeconds <= cue.remainingSeconds && !fired.includes(cue.id)) {
          fired.push(cue.id); runtime.firedCueIds = fired; saveRuntime();
          addHistory('Timed cue', item, cue.text);
          setStatus('TIMED CUE: ' + cue.text, 'alert');
        }
      }
    }
    if (remainingSeconds <= 0) {
      const item = selectedItem(); stopTimer();
      addHistory('Timer completed', item, 'Time reached; audience output was not changed.');
      setStatus('Time reached — move to the next service item when ready. Live output was not changed.', 'alert');
      updatePanel();
    }
  }
  function startTimer() {
    const item = selectedItem(); if (!item) return;
    const id = item.dataset.serviceId;
    if (selectedId !== id) resetTimer();
    if (running) {
      remainingSeconds = Math.max(0, Math.ceil((Number(runtime.deadline) - Date.now()) / 1000));
      const firedCueIds = Array.isArray(runtime.firedCueIds) ? runtime.firedCueIds : []; stopTimer(false); runtime = { serviceId: id, remainingSeconds: remainingSeconds, pausedAt: Date.now(), firedCueIds }; saveRuntime();
      addHistory('Timer paused', item, formatTime(remainingSeconds) + ' remaining');
      setStatus('Timer paused. Resume when ready.', 'paused'); updatePanel(); return;
    }
    if (remainingSeconds <= 0) remainingSeconds = recordFor(id).duration * 60;
    const firedCueIds = runtime.serviceId === id && Array.isArray(runtime.firedCueIds) ? runtime.firedCueIds : [];
    runtime = { serviceId: id, deadline: Date.now() + remainingSeconds * 1000, firedCueIds }; saveRuntime();
    running = true; addHistory('Timer started', item, String(recordFor(id).duration) + ' minute segment');
    setStatus('Timer running. ChurchFlow will cue you when the segment time is reached.', 'running');
    tick(); if (running) interval = setInterval(tick, 250); updatePanel();
  }
  function resetTimer() {
    stopTimer();
    const item = selectedItem(); selectedId = item ? item.dataset.serviceId : null;
    remainingSeconds = selectedId ? recordFor(selectedId).duration * 60 : 0; updatePanel();
  }
  function restoreTimer() {
    const item = selectedItem(); selectedId = item ? item.dataset.serviceId : null;
    if (runtime.serviceId && runtime.serviceId === selectedId) {
      if (Number.isFinite(Number(runtime.deadline))) {
        running = true; tick(); if (running) interval = setInterval(tick, 250);
        setStatus('Resumed the active segment timer after reopening ChurchFlow.', 'running'); return;
      }
      remainingSeconds = Math.max(0, Math.min(10800, Number(runtime.remainingSeconds) || 0));
    } else {
      runtime = {}; saveRuntime(); remainingSeconds = selectedId ? recordFor(selectedId).duration * 60 : 0;
    }
    updatePanel();
  }
  function enhanceServiceItem(element) {
    if (element.dataset.automationEnhanced === 'true') return;
    const id = element.dataset.serviceId; if (!id) return;
    element.dataset.automationEnhanced = 'true';
    const record = recordFor(id), controls = document.createElement('div'); controls.className = 'service-automation-item';
    const durationLabel = document.createElement('label'); durationLabel.className = 'service-automation-duration'; durationLabel.textContent = 'Minutes';
    const duration = document.createElement('input'); duration.type = 'number'; duration.min = '1'; duration.max = '180'; duration.step = '1'; duration.inputMode = 'numeric'; duration.value = String(record.duration);
    duration.setAttribute('aria-label', 'Duration in minutes for ' + itemTitle(element));
    duration.addEventListener('click', (event) => event.stopPropagation());
    duration.addEventListener('change', (event) => {
      event.stopPropagation(); const value = Number(duration.value);
      if (!Number.isFinite(value) || value < 1 || value > 180) { duration.value = String(recordFor(id).duration); return; }
      recordFor(id).duration = Math.round(value); recordFor(id).cues = recordFor(id).cues.filter((cue) => cue.remainingSeconds <= recordFor(id).duration * 60); cueMinutes.max = String(recordFor(id).duration); saveRecords(); renderCues();
      if (selectedItem() && selectedItem().dataset.serviceId === id && !running) resetTimer();
    });
    durationLabel.append(duration);
    const notes = document.createElement('details'); notes.className = 'service-automation-notes';
    const summary = document.createElement('summary'); summary.textContent = 'Cue notes';
    const textarea = document.createElement('textarea'); textarea.rows = 2; textarea.maxLength = 500; textarea.placeholder = 'Add operator cues for this segment…'; textarea.value = record.notes;
    textarea.setAttribute('aria-label', 'Operator cue notes');
    textarea.addEventListener('click', (event) => event.stopPropagation());
    textarea.addEventListener('input', () => { recordFor(id).notes = textarea.value.slice(0, 500); saveRecords(); });
    notes.append(summary, textarea);
    const cueDetails = document.createElement('details'); cueDetails.className = 'service-automation-cues';
    const cueSummary = document.createElement('summary'); cueSummary.textContent = 'Timed cues';
    const cueForm = document.createElement('div'); cueForm.className = 'service-automation-cue-form';
    const cueMinutes = document.createElement('input'); cueMinutes.type = 'number'; cueMinutes.min = '1'; cueMinutes.max = String(record.duration); cueMinutes.step = '1'; cueMinutes.value = String(Math.min(2, record.duration)); cueMinutes.setAttribute('aria-label', 'Minutes remaining when cue should appear');
    const cueText = document.createElement('input'); cueText.type = 'text'; cueText.maxLength = 140; cueText.placeholder = 'Operator cue message'; cueText.setAttribute('aria-label', 'Timed cue message');
    const cueAdd = document.createElement('button'); cueAdd.type = 'button'; cueAdd.className = 'btn btn-subtle'; cueAdd.textContent = 'Add cue';
    const cueList = document.createElement('div'); cueList.className = 'service-automation-cue-list';
    function renderCues() {
      cueList.replaceChildren();
      recordFor(id).cues.forEach((cue) => {
        const row = document.createElement('div'); row.className = 'service-automation-cue-row';
        const label = document.createElement('span'); label.textContent = formatTime(cue.remainingSeconds) + ' remaining · ' + cue.text;
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-action'; remove.textContent = 'Remove';
        remove.addEventListener('click', (event) => { event.stopPropagation(); recordFor(id).cues = recordFor(id).cues.filter((entry) => entry.id !== cue.id); saveRecords(); renderCues(); });
        row.append(label, remove); cueList.append(row);
      });
      cueAdd.disabled = recordFor(id).cues.length >= 10;
    }
    cueAdd.addEventListener('click', (event) => {
      event.stopPropagation(); const minutes = Number(cueMinutes.value), message = cueText.value.trim();
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > recordFor(id).duration || !message || recordFor(id).cues.length >= 10) return;
      recordFor(id).cues.push({ id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random(), remainingSeconds: minutes * 60, text: message.slice(0, 140) });
      saveRecords(); cueText.value = ''; renderCues();
    });
    for (const input of [cueMinutes, cueText]) input.addEventListener('click', (event) => event.stopPropagation());
    cueForm.append(cueMinutes, cueText, cueAdd); cueDetails.append(cueSummary, cueForm, cueList); controls.append(durationLabel, notes, cueDetails); element.append(controls); renderCues();
  }
  function enhanceAll() {
    // The tour's practice songs must not reach the timer or the activity history.
    if (typeof practiceMode !== 'undefined' && practiceMode) return;
    const items = serviceItems();
    items.forEach(enhanceServiceItem);
    const item = selectedItem(), id = item ? item.dataset.serviceId : null;
    // Keep each song's settings saved, but show the timer, notes and timed cues
    // only on the currently selected service item.
    items.forEach((serviceItem) => {
      const controls = serviceItem.querySelector('.service-automation-item');
      if (controls) controls.hidden = serviceItem !== item;
    });
    if (id !== selectedId) {
      if (selectedId) stopTimer();
      selectedId = id; remainingSeconds = id ? recordFor(id).duration * 60 : 0;
      if (id) addHistory('Segment selected', item);
      updatePanel();
    } else updatePanel();
  }
  function goToNextServiceItem() {
    const items = serviceItems(), index = items.findIndex((item) => item.classList.contains('selected'));
    if (index < 0 || index >= items.length - 1) return;
    const next = items[index + 1]; stopTimer();
    items[index + 1].click();
    addHistory('Next segment selected', next, 'Selected for preparation; use Go live when ready.');
    setStatus('Next item selected for preparation. Use Go live when you are ready.', 'ready');
  }
  window.churchflowServiceAutomation = Object.freeze({
    getRecentActivity() {
      if (!historyAllowed) return [];
      return history.slice().reverse().slice(0, 6).map((entry) => ({
        action: String(entry.action || '').slice(0, 80),
        item: String(entry.item || '').slice(0, 120),
        time: (() => { const date = new Date(entry.at); return Number.isNaN(date.getTime()) ? 'Unknown time' : date.toLocaleTimeString(); })()
      }));
    },
    getTimerStatus() {
      return { running, remaining: formatTime(remainingSeconds), item: itemTitle(selectedItem()) };
    }
  });
  async function init() {
    try {
      const access = await Promise.all([
        window.churchflowDesktop?.checkProFeatureAccess?.('service-automation'),
        window.churchflowDesktop?.checkProFeatureAccess?.('service-history')
      ]);
      allowed = access[0] && access[0].allowed === true;
      historyAllowed = access[1] && access[1].allowed === true;
    } catch { allowed = false; historyAllowed = false; }
    const panel = $('#serviceAutomationPanel'); if (!panel) return;
    panel.hidden = !allowed;
    const historyPanel = $('#serviceHistoryPanel'); if (historyPanel) historyPanel.hidden = !historyAllowed;
    renderHistory();
    if (!allowed && !historyAllowed) return;
    if (allowed) {
      $('#serviceAutomationToggle') && $('#serviceAutomationToggle').addEventListener('click', startTimer);
      $('#serviceAutomationReset') && $('#serviceAutomationReset').addEventListener('click', () => { resetTimer(); addHistory('Timer reset', selectedItem()); setStatus('Timer reset.', 'ready'); });
      $('#serviceAutomationNext') && $('#serviceAutomationNext').addEventListener('click', goToNextServiceItem);
    }
    $('#serviceHistoryClear') && $('#serviceHistoryClear').addEventListener('click', () => {
      if (!historyAllowed || !window.confirm('Clear the service activity history stored on this computer?')) return;
      history = []; saveHistory();
    });
    const list = $('#serviceList');
    if (list && allowed) {
      new MutationObserver(enhanceAll).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      enhanceAll(); restoreTimer();
      document.addEventListener('click', (event) => { if (event.target.closest('#serviceList .service-item')) window.setTimeout(enhanceAll, 0); });
    }
    updatePanel();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();