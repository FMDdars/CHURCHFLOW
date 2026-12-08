// Pro team media sharing controls. File access and signed URLs remain in Electron main.
(() => {
  const desktop = window.churchflowDesktop;
  const share = document.getElementById('teamMediaShare');
  const refresh = document.getElementById('teamMediaRefresh');
  const folder = document.getElementById('teamMediaFolder');
  const status = document.getElementById('teamMediaStatus');
  const list = document.getElementById('teamMediaList');
  if (!desktop?.teamMediaList || !share || !refresh || !folder || !status || !list) return;

  let proReady = false;
  let busy = false;
  const show = (message, error = false) => {
    status.textContent = message;
    status.dataset.state = error ? 'error' : 'info';
  };
  const formatSize = (bytes) => {
    const value = Number(bytes) || 0;
    if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + ' KB';
    return (value / (1024 * 1024)).toFixed(1) + ' MB';
  };
  const updateButtons = () => {
    share.disabled = !proReady || busy;
    refresh.disabled = !proReady || busy;
    folder.disabled = busy;
  };
  const render = (items) => {
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No files have been shared with this team yet.';
      list.append(empty);
      return;
    }
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'team-media-row';
      const info = document.createElement('div');
      info.className = 'team-media-info';
      const name = document.createElement('strong');
      name.textContent = item.file_name;
      const meta = document.createElement('span');
      meta.textContent = formatSize(item.size_bytes) + ' · ' + new Date(item.created_at).toLocaleDateString();
      info.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'team-media-actions';
      const download = document.createElement('button');
      download.type = 'button';
      download.className = 'btn btn-subtle';
      download.textContent = 'Download';
      download.addEventListener('click', async () => {
        setBusy(true, 'Downloading ' + item.file_name + '…');
        try {
          const result = await desktop.teamMediaDownload(item.id);
          show(result.fileName + ' downloaded. Open the downloaded files folder to import it into ChurchFlow.');
        } catch (error) { show(error.message || 'Download failed.', true); }
        finally { setBusy(false); }
      });
      actions.append(download);
      if (item.canDelete === true) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'text-action';
        remove.textContent = 'Remove';
        remove.addEventListener('click', async () => {
          if (!window.confirm('Remove ' + item.file_name + ' from the shared team library?')) return;
          setBusy(true, 'Removing shared file…');
          try {
            await desktop.teamMediaDelete(item.id);
            show('Shared file removed.');
            await load();
          } catch (error) { show(error.message || 'Could not remove that file.', true); }
          finally { setBusy(false); }
        });
        actions.append(remove);
      }
      row.append(info, actions);
      list.append(row);
    }
  };
  const setBusy = (value, message) => {
    busy = value;
    updateButtons();
    if (message) show(message);
  };
  const load = async () => {
    if (!proReady) return;
    try {
      const items = await desktop.teamMediaList();
      render(items);
      if (!busy) show(items.length + ' shared file' + (items.length === 1 ? '' : 's') + ' available to your team.');
    } catch (error) { show(error.message || 'Could not load the team media library.', true); }
  };
  const refreshAccess = async () => {
    try {
      const account = await desktop.getProAccountStatus();
      proReady = account?.hasProAccess === true && Boolean(account?.entitlement?.teamId);
      updateButtons();
      if (proReady) await load();
      else {
        render([]);
        show(account?.hasProAccess ? 'Media sharing is available to ChurchFlow Pro team members.' : 'Sign in and activate a ChurchFlow Pro team account to share media.');
      }
    } catch (error) {
      proReady = false;
      updateButtons();
      show(error.message || 'Could not verify team media access.', true);
    }
  };
  share.addEventListener('click', async () => {
    if (!proReady || busy) return;
    setBusy(true, 'Choose a PowerPoint, PDF, image or video to share…');
    try {
      const result = await desktop.teamMediaShare();
      if (result?.canceled) { show('Sharing cancelled.'); return; }
      show(result.fileName + ' is now available to your ChurchFlow team.');
      await load();
    } catch (error) { show(error.message || 'The file could not be shared.', true); }
    finally { setBusy(false); }
  });
  refresh.addEventListener('click', load);
  folder.addEventListener('click', async () => {
    try { await desktop.teamMediaOpenFolder(); }
    catch (error) { show(error.message || 'Could not open the downloaded files folder.', true); }
  });
  window.addEventListener('churchflow:pro-status-updated', refreshAccess);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAccess(); });
  refreshAccess();
})();
