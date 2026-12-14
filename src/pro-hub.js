(() => {
  const hub = document.getElementById('proHubDialog');
  const open = document.getElementById('openProHub');
  const close = document.getElementById('closeProHub');
  const commandCentre = document.getElementById('commandCentrePanel');
  const expandCommandCentre = document.getElementById('commandCentreExpand');
  if (!hub || !open) return;

  // Keep premium controls out of the general Settings dialog from startup onward.
  let parking = document.getElementById('proFeatureParking');
  if (!parking) {
    parking = document.createElement('div');
    parking.id = 'proFeatureParking';
    parking.hidden = true;
    document.body.append(parking);
  }
  const parkedSelectors = [
    '#proAccountAccessPanel', '#cloudBackupTools', '#teamMediaTools', '#proAiTools',
    '#proLiveCaptionsPanel', '#displayProControls', '#ndiCard', '#obsControlPanel',
    '#rtmpStudioPanel', '#controllerRoleCodes', '#cloudControllerTools',
    '#backgroundScheduler', '#churchBrandingPanel', '#cameraInputSection'
  ];
  parkedSelectors.forEach(selector => {
    const node = document.querySelector(selector);
    if (node && node.parentElement !== parking) parking.append(node);
  });
  document.getElementById('proAccountSettingsSection')?.remove();
  document.getElementById('broadcastSettingsSection')?.remove();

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

  const openHub = () => {
    if (typeof hub.showModal === 'function' && !hub.open) hub.showModal();
    else hub.setAttribute('open', '');
  };
  const closeHub = () => {
    if (hub.open && typeof hub.close === 'function') hub.close();
    else hub.removeAttribute('open');
  };
  open.addEventListener('click', openHub);
  close?.addEventListener('click', closeHub);
  hub.addEventListener('click', event => { if (event.target === hub) closeHub(); });

  function featureContainer(target) {
    if (target.matches('input, select, textarea, button')) {
      return target.closest('.output-card') || target.closest('.settings-section-content') || target;
    }
    return target;
  }

  function openFeatureDialog(action, target) {
    const title = action.querySelector('strong')?.textContent?.trim() || 'Pro tool';
    const slug = (action.dataset.proTarget || title).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    let dialog = document.getElementById('proFeatureDialog-' + slug);
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'pro-feature-dialog';
      dialog.id = 'proFeatureDialog-' + slug;
      dialog.setAttribute('aria-labelledby', dialog.id + '-title');
      dialog.innerHTML = '<div class="dialog-head"><div><span class="pro-hub-kicker">CHURCHFLOW PRO</span><h2 id="' + dialog.id + '-title"></h2><p class="muted">Configure this tool independently of the other Pro tools.</p></div><button class="icon-btn" type="button" aria-label="Close tool settings">×</button></div><div class="pro-feature-dialog-content"></div><p class="pro-feature-access" role="status" hidden></p><div class="pro-feature-dialog-actions"><button class="btn btn-subtle pro-feature-account" type="button" hidden>Open Pro account settings</button></div>';
      document.body.append(dialog);
      dialog.querySelector('.dialog-head h2').textContent = title;
      dialog.querySelector('.dialog-head button').addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
      dialog.addEventListener('close', () => {
        const content = dialog.querySelector('.pro-feature-dialog-content');
        const placeholder = dialog._proPlaceholder;
        const parking = document.getElementById('proFeatureParking');
        if (dialog._proMovedContent && parking) parking.append(dialog._proMovedContent);
        else if (placeholder?.parentNode) placeholder.parentNode.insertBefore(dialog._proMovedContent, placeholder);
        placeholder?.remove();
        dialog._proPlaceholder = null;
        dialog._proMovedContent = null;
        content.replaceChildren();
      });
      dialog.querySelector('.pro-feature-account').addEventListener('click', () => {
        dialog.close();
        const accountAction = hub.querySelector('[data-pro-target="#proAccountAccessPanel"]');
        const accountTarget = document.getElementById('proAccountAccessPanel');
        if (accountAction && accountTarget) openFeatureDialog(accountAction, accountTarget);
      });
    }

    const content = dialog.querySelector('.pro-feature-dialog-content');
    const access = dialog.querySelector('.pro-feature-access');
    const accountButton = dialog.querySelector('.pro-feature-account');
    const hiddenAncestor = target.closest('[hidden]');
    const isLocked = target.hidden || Boolean(hiddenAncestor && hiddenAncestor !== parking && !hiddenAncestor.closest('#proFeatureParking'));
    access.hidden = !isLocked;
    accountButton.hidden = !isLocked;
    access.textContent = isLocked
      ? 'This tool requires an active ChurchFlow Pro licence and an activated computer. Sign in to your Pro account to unlock it.'
      : '';
    if (!isLocked) {
      const movable = featureContainer(target);
      if (movable.matches('details')) movable.open = true;
      const settingsSection = movable.closest('details.settings-section');
      if (settingsSection) settingsSection.open = true;
      if (movable.parentNode) {
        const placeholder = document.createComment('ChurchFlow Pro tool location');
        movable.parentNode.insertBefore(placeholder, movable);
        dialog._proPlaceholder = placeholder;
        dialog._proMovedContent = movable;
        content.append(movable);
      }
    }
    if (!dialog.open) dialog.showModal();
  }

  hub.addEventListener('click', event => {
    const action = event.target.closest('[data-pro-target]');
    if (!action) return;
    const target = document.querySelector(action.dataset.proTarget);
    if (!target) return;
    closeHub();
    openFeatureDialog(action, target);
  });
})();