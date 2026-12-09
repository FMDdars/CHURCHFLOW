'use strict';
(() => {
  const STORAGE_KEY = 'churchflow-service-order-history-v1';
  const MAX_RECORDS = 40;
  const $ = (id) => document.getElementById(id);
  let records = readRecords();
  let allowed = false;
  let accessReady = Promise.resolve();

  function readRecords() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object' && Array.isArray(entry.items)).slice(-MAX_RECORDS) : [];
    } catch { return []; }
  }
  function persist() {
    records = records.slice(-MAX_RECORDS);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); }
    catch (error) { console.warn('Could not save local service history:', error); }
    render();
  }
  async function archive(reason = 'Service replaced') {
    await accessReady;
    if (!allowed || !Array.isArray(data.service) || !data.service.length) return null;
    const items = data.service.map((id) => data.items.find((item) => item.id === id)).filter(Boolean)
      .map((item) => ({ id: String(item.id), title: String(item.title || 'Untitled item').slice(0, 120), type: String(item.type || 'song').slice(0, 32) }));
    if (!items.length) return null;
    const record = {
      id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + '-' + Math.random().toString(36).slice(2, 9),
      createdAt: new Date().toISOString(),
      reason: String(reason).slice(0, 80),
      items
    };
    records.push(record);
    persist();
    return record.id;
  }
  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
  }
  async function restore(id) {
    const record = records.find((entry) => entry.id === id);
    if (!record) return;
    const available = record.items.filter((entry) => data.items.some((item) => item.id === entry.id));
    const missing = record.items.length - available.length;
    if (!available.length) {
      const status = $('serviceOrderHistoryStatus');
      if (status) status.textContent = 'None of this service’s items are in the local library. Restore the missing songs or presentations first.';
      return;
    }
    await archive('Before restoring an earlier service');
    data.service = available.map((entry) => entry.id);
    selected = data.service[0] || null;
    slideIndex = 0;
    save();
    renderService();
    render();
    const status = $('serviceOrderHistoryStatus');
    if (status) status.textContent = missing
      ? 'Restored ' + available.length + ' items. ' + missing + ' unavailable item(s) were skipped. Live output was not changed.'
      : 'Service restored to the prepared service order. Live output was not changed.';
  }
  function render() {
    const panel = $('serviceOrderHistoryPanel'), list = $('serviceOrderHistoryList'), clear = $('serviceOrderHistoryClear');
    if (!panel || !list) return;
    panel.hidden = !allowed;
    if (!allowed) return;
    list.replaceChildren();
    if (clear) clear.hidden = records.length === 0;
    if (!records.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No previous service orders have been archived on this computer.';
      list.append(empty);
      return;
    }
    records.slice().reverse().forEach((record) => {
      const row = document.createElement('article');
      row.className = 'service-order-history-entry';
      const details = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = record.reason || 'Saved service';
      const meta = document.createElement('small');
      meta.textContent = formatDate(record.createdAt) + ' · ' + record.items.length + ' item(s)';
      const names = document.createElement('p');
      names.textContent = record.items.slice(0, 4).map((item) => item.title).join(' · ') + (record.items.length > 4 ? ' …' : '');
      details.append(title, meta, names);
      const actions = document.createElement('div');
      actions.className = 'service-order-history-actions';
      const restoreButton = document.createElement('button');
      restoreButton.type = 'button';
      restoreButton.className = 'btn btn-subtle';
      restoreButton.textContent = 'Restore';
      restoreButton.addEventListener('click', () => restore(record.id));
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'btn btn-subtle';
      deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', () => {
        records = records.filter((entry) => entry.id !== record.id);
        persist();
      });
      actions.append(restoreButton, deleteButton);
      row.append(details, actions);
      list.append(row);
    });
  }
  async function init() {
    try {
      const access = await window.churchflowDesktop?.checkProFeatureAccess?.('service-history');
      allowed = access?.allowed === true;
    } catch { allowed = false; }
    render();
    $('serviceOrderHistoryClear')?.addEventListener('click', () => {
      if (!allowed || !records.length || !window.confirm('Clear all archived service orders stored on this computer?')) return;
      records = [];
      persist();
      const status = $('serviceOrderHistoryStatus');
      if (status) status.textContent = 'Local service history cleared.';
    });
  }
  window.churchflowServiceHistory = Object.freeze({ archive, refresh: render });
  const begin = () => { accessReady = init(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
  else begin();
})();
