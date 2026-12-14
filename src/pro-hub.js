(() => {
  const hub = document.getElementById('proHubDialog');
  const open = document.getElementById('openProHub');
  const close = document.getElementById('closeProHub');
  const commandCentre = document.getElementById('commandCentrePanel');
  const expandCommandCentre = document.getElementById('commandCentreExpand');
  if (!hub || !open) return;

  function setCommandCentreExpanded(expanded) {
    if (!commandCentre || commandCentre.hidden) return;
    commandCentre.classList.toggle('is-expanded', expanded);
    document.documentElement.classList.toggle('command-centre-open', expanded);
    expandCommandCentre?.setAttribute('aria-expanded', String(expanded));
    if (expandCommandCentre) expandCommandCentre.textContent = expanded ? 'Exit full screen' : 'Full screen';
  }
  expandCommandCentre?.addEventListener('click', () => {
    setCommandCentreExpanded(!commandCentre.classList.contains('is-expanded'));
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && commandCentre?.classList.contains('is-expanded')) setCommandCentreExpanded(false);
  });

  open.addEventListener('click', () => {
    if (typeof hub.showModal === 'function') hub.showModal();
    else hub.setAttribute('open', '');
  });
  const configuration = document.getElementById('proHubConfiguration');
  const configurationContent = document.getElementById('proHubConfigurationContent');
  const openHub = () => {
    if (typeof hub.showModal === 'function' && !hub.open) hub.showModal();
    else hub.setAttribute('open', '');
  };
  const closeHub = () => {
    if (hub.open && typeof hub.close === 'function') hub.close();
    else hub.removeAttribute('open');
  };
  function focusTarget(target) {
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('pro-hub-focus');
      setTimeout(() => target.classList.remove('pro-hub-focus'), 1800);
    });
  }
  function showConfiguration() {
    if (!configuration) return;
    configuration.hidden = false;
  }
  document.getElementById('proHubOpenAccountSettings')?.addEventListener('click', () => {
    closeHub();
    const settingsDialog = document.getElementById('settingsDialog');
    const accountSection = settingsDialog?.querySelector('.settings-section');
    if (accountSection) accountSection.open = true;
    if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
    const notice = document.getElementById('proAccountNotice');
    if (notice) notice.textContent = 'Sign in and activate your ChurchFlow Pro licence to access this feature.';
  });
  close?.addEventListener('click', closeHub);
  hub.addEventListener('click', event => { if (event.target === hub) closeHub(); });
  hub.addEventListener('click', event => {
    const action = event.target.closest('[data-pro-target]');
    if (!action) return;
    const target = document.querySelector(action.dataset.proTarget);
    if (!target) return;
    if (target.hidden || target.closest('[hidden]')) {
      showConfiguration();
      const accessNotice = document.getElementById('proHubAccessNotice');
      if (accessNotice) {
        accessNotice.hidden = false;
        accessNotice.textContent = 'This tool requires an active ChurchFlow Pro licence and an activated computer. Sign in to your Pro account to unlock it.';
      }
      const accountButton = document.getElementById('proHubOpenAccountSettings');
      if (accountButton) accountButton.hidden = false;
      openHub();
      return;
    }
    if (target.id === 'commandCentrePanel') {
      closeHub();
      setCommandCentreExpanded(true);
      return;
    }

    const settingsSection = target.closest('#settingsDialog details.settings-section');
    if (settingsSection && configurationContent) {
      settingsSection.open = true;
      configurationContent.append(settingsSection);
      showConfiguration();
      openHub();
      focusTarget(target);
      return;
    }

    const settingsDialog = target.closest('#settingsDialog');
    if (settingsDialog) {
      const section = target.closest('details.settings-section');
      if (section && configurationContent) {
        section.open = true;
        configurationContent.append(section);
        showConfiguration();
        openHub();
        focusTarget(target);
        return;
      }
    }

    closeHub();
    focusTarget(target);
  });
})();