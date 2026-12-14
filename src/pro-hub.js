(() => {
  const hub = document.getElementById('proHubDialog');
  const open = document.getElementById('openProHub');
  const close = document.getElementById('closeProHub');
  const commandCentre = document.getElementById('commandCentrePanel');
  const expandCommandCentre = document.getElementById('commandCentreExpand');
  const desktop = window.churchflowDesktop;
  if (!hub || !open) return;

  let verifiedPro = false;
  const featureDialogs = new Map();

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

  function hasActiveDeviceLicence(state) {
    return state?.signedIn === true
      && state?.entitlement?.active === true
      && state?.deviceActive === true;
  }
  function applyLicenceState(state) {
    verifiedPro = hasActiveDeviceLicence(state);
    open.hidden = !verifiedPro;
    if (!verifiedPro && hub.open) closeHub();
    if (!verifiedPro) {
      for (const dialog of featureDialogs.values()) {
        if (dialog.open) dialog.close();
      }
    }
  }
  async function refreshLicence() {
    if (typeof desktop?.getProAccountStatus !== 'function') {
      applyLicenceState(null);
      return;
    }
    try { applyLicenceState(await desktop.getProAccountStatus()); }
    catch { applyLicenceState(null); }
  }

  open.addEventListener('click', async () => {
    await refreshLicence();
    if (!verifiedPro) return;
    if (typeof hub.showModal === 'function') hub.showModal();
    else hub.setAttribute('open', '');
  });
  const closeHub = () => {
    if (hub.open && typeof hub.close === 'function') hub.close();
    else hub.removeAttribute('open');
  };
  close?.addEventListener('click', closeHub);
  hub.addEventListener('click', event => { if (event.target === hub) closeHub(); });

  function featureContent(target) {
    if (target.matches('details.settings-section')) return target.querySelector('.settings-section-content') || target;
    if (target.matches('#cameraInputSection, #churchBrandingPanel')) return target;
    if (target.matches('input, button, select, textarea')) {
      return target.closest('.settings-section-content') || target.parentElement;
    }
    return target;
  }
  function createFeatureDialog(action) {
    const selectors = String(action.dataset.proTarget || '').split(',').map(value => value.trim()).filter(Boolean);
    const targets = selectors.flatMap(selector => Array.from(document.querySelectorAll(selector)));
    if (!targets.length) return null;

    const title = action.querySelector('strong')?.textContent?.trim() || 'Pro feature';
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'feature';
    const dialog = document.createElement('dialog');
    dialog.className = 'pro-hub-dialog pro-feature-dialog';
    dialog.id = 'proFeatureDialog-' + slug;
    dialog.setAttribute('aria-label', title);

    const header = document.createElement('div');
    header.className = 'dialog-head pro-hub-head';
    const heading = document.createElement('div');
    const kicker = document.createElement('span');
    kicker.className = 'pro-hub-kicker';
    kicker.textContent = 'CHURCHFLOW PRO';
    const h2 = document.createElement('h2');
    h2.textContent = title;
    const description = document.createElement('p');
    description.className = 'muted';
    description.textContent = action.querySelector('span:not(.pro-hub-icon)')?.textContent?.trim()
      || 'Configure this ChurchFlow Pro feature.';
    heading.append(kicker, h2, description);
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'icon-btn';
    closeButton.setAttribute('aria-label', 'Close ' + title);
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => dialog.close());
    header.append(heading, closeButton);
    dialog.append(header);

    const body = document.createElement('div');
    body.className = 'pro-feature-dialog-body';
    let moved = 0;
    for (const candidate of targets) {
      const content = featureContent(candidate);
      if (!content || content === hub || content.contains(hub) || content.dataset.proDialogMoved === 'true') continue;
      content.dataset.proDialogMoved = 'true';
      content.hidden = false;
      content.classList.add('pro-feature-content');
      body.append(content);
      moved += 1;
    }
    if (!moved) {
      const notice = document.createElement('p');
      notice.className = 'muted';
      notice.textContent = 'This feature is already open in its dedicated window.';
      body.append(notice);
    }
    dialog.append(body);
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => setCommandCentreExpanded(false));
    document.body.append(dialog);
    featureDialogs.set(action, dialog);
    return dialog;
  }

  hub.addEventListener('click', async event => {
    const action = event.target.closest('[data-pro-target]');
    if (!action) return;
    event.preventDefault();
    await refreshLicence();
    if (!verifiedPro) {
      closeHub();
      return;
    }
    closeHub();
    let dialog = featureDialogs.get(action);
    if (!dialog) dialog = createFeatureDialog(action);
    if (!dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    if (commandCentre && dialog.contains(commandCentre)) setCommandCentreExpanded(true);
  });

  // Move every Pro-only panel out of Settings at startup. Each Studio card owns a
  // separate dialog, so no Pro tool remains buried in the Settings pop-up.
  hub.querySelectorAll('[data-pro-target]').forEach(action => createFeatureDialog(action));

  window.addEventListener('churchflow:pro-status-updated', event => applyLicenceState(event.detail));
  window.addEventListener('focus', refreshLicence);
  window.setInterval(refreshLicence, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshLicence();
  });
  applyLicenceState(null);
  refreshLicence();
})();