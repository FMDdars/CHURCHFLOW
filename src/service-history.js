'use strict';

(() => {
  const KEY = 'churchflow-service-history-v1';
  const LIMIT = 40;
  const $ = (id) => document.getElementById(id);
  const panel = $('serviceHistoryPanel');
  const list = $('serviceHistoryList');
  const status = $('serviceHistoryStatus');
  let allowed = false;
  let records = read();

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter((entry) => entry && Array.isArray(entry.service)) : [];
    } catch { return []; }
  }
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(records.slice(0, LIMIT))); return true; }
    catch (error) { status.textContent = 'There is not enough local storage to save service history.'; console.warn(error); return false; }
  }
  function labelFor(record) {
    const date = new Date(record.createdAt);
    return Number.isNaN(date.getTime()) ? 'Saved service' : date.toLocaleString();
  }
  function render() {
    if (!allowed || !panel) return;
    list.replaceChildren();
    if (!records.length) {
      status.textContent = 'No completed service orders have been archived yet.';
      return;
    }
    status.textContent = `${records.length} saved service order${records.length === 1 ? '' : 's'} on this computer.`;
    records.forEach((record) => {
      const row = document.createElement('div');
      row.className = 'service-history-entry';
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = record.title || 'Church service';
      const detail = document.createElement('span');
      detail.textContent = `${labelFor(record)} · ${record.service.length} item${record.service.length === 1 ? '' : 's'}`;
      info.append(title, detail);
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'btn btn-subtle';
      restore.textContent = 'Restore order';
      restore.addEventListener('click', () => {
        const available = record.service.filter((id) => {
          try {
            const saved = JSON.parse(localStorage.getItem('churchflow-data') || '{}');
            return Array.isArray(saved.items) && saved.items.some((item) => item.id === id);
          } catch { return false; }
        });
        if (!available.length) {
          status.textContent = 'The items from this service are no longer in your library, so this order cannot be restored.';
          return;
        }
        window.dispatchEvent(new CustomEvent('churchflow:restore-service-history', { detail: { service: available } }));
        status.textContent = available.length === record.service.length
          ? 'Service order restored.'
          : `Restored ${available.length} of ${record.service.length} items still in your library.`;
      });
      row.append(info, restore);
      list.append(row);
    });
  }

  async function archiveCurrent() {
    if (!allowed) return false;
    let data;
    try { data = JSON.parse(localStorage.getItem('churchflow-data') || '{}'); }
    catch { return false; }
    const ids = Array.isArray(data.service) ? data.service.filter((id) => typeof id === 'string') : [];
    if (!ids.length) return false;
    const items = Array.isArray(data.items) ? data.items : [];
    const titles = ids.map((id) => items.find((item) => item.id === id)?.title).filter(Boolean);
    const record = {
      id: crypto.randomUUID(),
      title: titles[0] ? (titles.length > 1 ? `${titles[0]} + ${titles.length - 1} more` : titles[0]) : 'Church service',
      createdAt: new Date().toISOString(),
      service: ids
    };
    records = [record, ...records.filter((entry) => entry.id !== record.id)].slice(0, LIMIT);
    const saved = write();
    if (saved) render();
    return saved;
  }

  window.churchflowServiceHistory = { archiveCurrent };
  (async () => {
    try {
      const access = await window.churchflowDesktop?.checkProFeatureAccess?.('service-history');
      allowed = access?.allowed === true;
      if (!allowed) { panel.hidden = true; return; }
      panel.hidden = false;
      render();
    } catch {
      allowed = false;
      panel.hidden = true;
    }
  })();
})();