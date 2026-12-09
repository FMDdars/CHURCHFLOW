// Pro cloud backup controls. Encryption and remembered credentials stay in Electron's main process.
(() => {
  const desktop = window.churchflowDesktop;
  const $ = (id) => document.getElementById(id);
  const passphrase = $('cloudBackupPassphrase');
  const saveButton = $('cloudBackupSave');
  const restoreButton = $('cloudBackupRestore');
  const autoEnableButton = $('cloudBackupAutoEnable');
  const autoDisableButton = $('cloudBackupAutoDisable');
  const status = $('cloudBackupStatus');
  const autoStatus = $('cloudBackupAutoStatus');
  if (!desktop?.cloudBackupSave || !desktop?.cloudBackupRestore || !desktop?.cloudBackupAutoStatus ||
      !desktop?.cloudBackupAutoConfigure || !desktop?.cloudBackupAutoDisable ||
      !passphrase || !saveButton || !restoreButton || !autoEnableButton || !autoDisableButton || !status || !autoStatus) return;

  let proReady = false;
  let autoEnabled = false;
  let autoStored = false;
  let autoPaused = false;
  let autoBusy = false;
  let autoTimer = null;
  let lastBackupSnapshot = '';

  const show = (message, error = false) => {
    status.textContent = message;
    status.dataset.state = error ? 'error' : 'info';
  };
  const showAuto = (message, error = false) => {
    autoStatus.textContent = message;
    autoStatus.dataset.state = error ? 'error' : 'info';
  };
  const passphraseValid = () => passphrase.value.length >= 12 && passphrase.value.length <= 256;
  const updateButtons = () => {
    const usablePassphrase = passphraseValid() || autoEnabled;
    saveButton.disabled = !proReady || !usablePassphrase || saveButton.dataset.busy === 'true' || autoBusy;
    restoreButton.disabled = !proReady || !usablePassphrase || restoreButton.dataset.busy === 'true' || autoBusy;
    autoEnableButton.disabled = !proReady || !passphraseValid() || autoEnableButton.dataset.busy === 'true';
    autoDisableButton.disabled = !autoStored || autoDisableButton.dataset.busy === 'true';
  };
  const readSnapshot = () => {
    const raw = localStorage.getItem('churchflow-data');
    if (!raw) throw new Error('No saved ChurchFlow library was found on this computer.');
    return { raw, data: JSON.parse(raw) };
  };
  const clearAutoTimer = () => {
    if (autoTimer !== null) window.clearTimeout(autoTimer);
    autoTimer = null;
  };
  const runAutoBackup = async () => {
    if (!autoEnabled || autoPaused || !proReady || autoBusy || document.hidden) return;
    let snapshot;
    try { snapshot = readSnapshot(); }
    catch (error) { show(error.message || 'The local library could not be read for automatic backup.', true); return; }
    if (snapshot.raw === lastBackupSnapshot) return;

    autoBusy = true;
    updateButtons();
    show('Preparing, encrypting and uploading your automatic backup…');
    try {
      const result = await desktop.cloudBackupSave({ data: snapshot.data });
      lastBackupSnapshot = snapshot.raw;
      show('Automatic encrypted backup saved. Cloud revision ' + result.revision + '.');
      showAuto('Automatic backup is enabled on this computer. It runs after local changes and periodically while ChurchFlow is open.');
    } catch (error) {
      const message = error.message || 'Automatic backup could not be completed.';
      if (/newer backup|conflict/i.test(message)) {
        autoPaused = true;
        showAuto('Automatic backup paused: a newer cloud revision exists. Restore that backup or disable automatic backup before continuing.', true);
      }
      show(message, true);
    } finally {
      autoBusy = false;
      updateButtons();
    }
  };
  const scheduleAutoBackup = () => {
    if (!autoEnabled || autoPaused || !proReady) return;
    clearAutoTimer();
    autoTimer = window.setTimeout(() => {
      autoTimer = null;
      runAutoBackup();
    }, 30000);
  };
  const refreshAccess = async () => {
    try {
      const account = await desktop.getProAccountStatus().catch(() => null);
      proReady = account?.hasProAccess === true;
      const settings = await desktop.cloudBackupAutoStatus();
      autoStored = settings?.stored === true || settings?.enabled === true;
      autoEnabled = proReady && settings?.allowed === true && autoStored;
      if (!settings?.secureStorageAvailable) {
        showAuto('Windows secure storage is unavailable. Automatic backup cannot safely remember a passphrase on this computer.', true);
      } else if (settings?.accountMismatch === true) {
        showAuto('The remembered backup passphrase belongs to a different ChurchFlow account. Enter a new passphrase to replace it, or disable automatic backup.', true);
      } else if (settings?.credentialUnavailable === true) {
        showAuto('The saved backup passphrase cannot be unlocked on this computer. Enter a new passphrase to replace it, or disable automatic backup.', true);
      } else if (autoStored && !autoEnabled) {
        showAuto('Automatic backup credentials are stored securely on this computer, but backups are paused until Pro access is active. You can disable them here.');
      } else if (autoEnabled) {
        showAuto('Automatic encrypted backup is enabled on this computer. It runs after local changes and periodically while ChurchFlow is open.');
      } else {
        showAuto('Automatic backup is off. Manual encrypted backup and restore remain available.');
      }
      updateButtons();
      if (autoEnabled) scheduleAutoBackup();
    } catch (error) {
      proReady = false;
      autoEnabled = false;
      updateButtons();
      show(error.message || 'Could not verify your Pro licence or backup settings.', true);
    }
  };

  passphrase.addEventListener('input', updateButtons);
  window.addEventListener('churchflow:pro-status-updated', refreshAccess);
  window.addEventListener('churchflow:data-saved', scheduleAutoBackup);

  saveButton.addEventListener('click', async () => {
    if (!proReady || (!passphraseValid() && !autoEnabled)) return;
    saveButton.dataset.busy = 'true'; updateButtons(); show('Preparing and encrypting your ChurchFlow backup…');
    try {
      const snapshot = readSnapshot();
      const result = await desktop.cloudBackupSave({ passphrase: passphraseValid() ? passphrase.value : undefined, data: snapshot.data });
      lastBackupSnapshot = snapshot.raw;
      show('Backup saved securely. Cloud revision ' + result.revision + '. Keep your passphrase safe; ChurchFlow cannot recover it.');
    } catch (error) {
      show(error.message || 'The backup could not be saved.', true);
    } finally {
      saveButton.dataset.busy = 'false'; updateButtons();
    }
  });

  restoreButton.addEventListener('click', async () => {
    if (!proReady || (!passphraseValid() && !autoEnabled)) return;
    if (!window.confirm('Restore the cloud backup and replace the ChurchFlow library currently saved on this computer? This cannot be undone.')) return;
    restoreButton.dataset.busy = 'true'; updateButtons(); show('Downloading and decrypting your backup…');
    try {
      const result = await desktop.cloudBackupRestore(passphraseValid() ? passphrase.value : undefined);
      if (!result.exists) {
        show('No cloud backup exists for this ChurchFlow account yet.');
        return;
      }
      if (!result.data || !Array.isArray(result.data.items)) throw new Error('The backup did not contain a valid ChurchFlow library.');
      localStorage.setItem('churchflow-data', JSON.stringify(result.data));
      lastBackupSnapshot = JSON.stringify(result.data);
      autoPaused = false;
      show('Backup restored. ChurchFlow is reloading your restored library…');
      window.location.reload();
    } catch (error) {
      show(error.message || 'The backup could not be restored. Check your passphrase.', true);
    } finally {
      restoreButton.dataset.busy = 'false'; updateButtons();
    }
  });

  autoEnableButton.addEventListener('click', async () => {
    if (!proReady || !passphraseValid()) return;
    autoEnableButton.dataset.busy = 'true'; updateButtons();
    try {
      await desktop.cloudBackupAutoConfigure(passphrase.value);
      autoStored = true;
      passphrase.value = '';
      autoEnabled = true;
      autoPaused = false;
      lastBackupSnapshot = '';
      showAuto('Automatic backup enabled. Your passphrase is encrypted by Windows secure storage on this computer only; it is never uploaded.');
      show('Automatic encrypted backup is ready. Your first backup will begin after a short idle period.');
      updateButtons();
      scheduleAutoBackup();
    } catch (error) {
      showAuto(error.message || 'Automatic backup could not be enabled.', true);
    } finally {
      autoEnableButton.dataset.busy = 'false'; updateButtons();
    }
  });

  autoDisableButton.addEventListener('click', async () => {
    if (!autoStored) return;
    autoDisableButton.dataset.busy = 'true'; updateButtons();
    try {
      await desktop.cloudBackupAutoDisable();
      autoEnabled = false;
      autoStored = false;
      autoPaused = false;
      lastBackupSnapshot = '';
      clearAutoTimer();
      showAuto('Automatic backup is off. The locally remembered encrypted passphrase has been deleted.');
      show('Manual backup and restore are still available when you enter your passphrase.');
    } catch (error) {
      showAuto(error.message || 'Automatic backup could not be disabled.', true);
    } finally {
      autoDisableButton.dataset.busy = 'false'; updateButtons();
    }
  });

  window.setInterval(() => {
    if (autoEnabled && !autoPaused) runAutoBackup();
  }, 30 * 60 * 1000);

  refreshAccess();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshAccess();
      if (autoEnabled && !autoPaused) runAutoBackup();
    }
  });
})();