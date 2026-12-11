(() => {
  const hub = document.getElementById('proHubDialog');
  const open = document.getElementById('openProHub');
  const close = document.getElementById('closeProHub');
  if (!hub || !open) return;
  open.addEventListener('click', () => {
    if (typeof hub.showModal === 'function') hub.showModal();
    else hub.setAttribute('open', '');
  });
  const closeHub = () => { if (hub.open && typeof hub.close === 'function') hub.close(); else hub.removeAttribute('open'); };
  close?.addEventListener('click', closeHub);
  hub.addEventListener('click', event => { if (event.target === hub) closeHub(); });
  hub.addEventListener('click', event => {
    const action = event.target.closest('[data-pro-target]');
    if (!action) return;
    const target = document.querySelector(action.dataset.proTarget);
    closeHub();
    if (!target) return;
    if (target.hidden || target.closest('[hidden]')) {
      const settingsDialog = document.getElementById('settingsDialog');
      const accountSection = settingsDialog?.querySelector('.settings-section');
      if (accountSection) accountSection.open = true;
      if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
      const notice = document.getElementById('proAccountNotice');
      if (notice) notice.textContent = 'Sign in and activate your ChurchFlow Pro licence to access this feature.';
      return;
    }
    const settings = target.closest('#settingsDialog');
    if (settings) {
      const section = target.closest('details.settings-section');
      if (section) section.open = true;
      if (!settings.open) settings.showModal();
      requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('pro-hub-focus');
        setTimeout(() => target.classList.remove('pro-hub-focus'), 1800);
      });
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('pro-hub-focus');
        setTimeout(() => target.classList.remove('pro-hub-focus'), 1800);
      });
      return;
    }
    if (target.hidden || target.closest('[hidden]')) {
      const settingsDialog = document.getElementById('settingsDialog');
      const accountSection = settingsDialog?.querySelector('.settings-section');
      if (accountSection) accountSection.open = true;
      if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
      const notice = document.getElementById('proAccountNotice');
      if (notice) notice.textContent = 'Sign in and activate your ChurchFlow Pro licence to access this feature.';
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('pro-hub-focus');
    setTimeout(() => target.classList.remove('pro-hub-focus'), 1800);
  });
})();
