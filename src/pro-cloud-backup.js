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
  if (!desktop?.cloudBackupSave || !desktop?.cloudBackupRestore || !desktop?.cloudBackupStatus ||
      !desktop?.cloudBackupAutoStatus || !desktop?.cloudBackupAutoConfigure || !desktop?.cloudBackupAutoDisable ||
      !passphrase || !saveButton || !restoreButton || !autoEnableButton || !autoDisableButton || !status || !autoStatus) return;

  const LAST_SYNC_HASH_PREFIX = 'churchflow-cloud-backup-last-synced-hash:';
  let proReady = false;
  let authVerified = false;
  let verifiedEmail = '';
  let currentAccountId = null;
  let autoEnabled = false;
  let autoStored = false;
  let autoPaused = false;
  let autoBusy = false;
  let syncCheckBusy = false;
  let remoteSyncCheckedAt = 0;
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
  const passphraseValid = () => passphrase.value.length >= 16 && passphrase.value.length <= 256;
  // Existing backups created with the former six-character minimum remain restorable.
  const restorePassphraseValid = () => passphrase.value.length >= 6 && passphrase.value.length <= 256;
  const updateButtons = () => {
    const usableSavePassphrase = passphraseValid() || autoEnabled;
    const usableRestorePassphrase = restorePassphraseValid() || autoEnabled;
    saveButton.disabled = !authVerified || !proReady || !usableSavePassphrase || saveButton.dataset.busy === 'true' || autoBusy;
    restoreButton.disabled = !authVerified || !proReady || !usableRestorePassphrase || restoreButton.dataset.busy === 'true' || autoBusy;
    autoEnableButton.disabled = !authVerified || !proReady || !passphraseValid() || autoEnableButton.dataset.busy === 'true' || autoBusy;
    autoDisableButton.disabled = !autoStored || autoDisableButton.dataset.busy === 'true';
  };
  const readSnapshot = () => {
    const raw = localStorage.getItem('churchflow-data');
    if (!raw) throw new Error('No saved ChurchFlow library was found on this computer.');
    return { raw, data: JSON.parse(raw) };
  };
  const hashSnapshot = async (raw) => {
    if (!window.crypto?.subtle || typeof TextEncoder === 'undefined') return null;
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const rememberSyncedSnapshot = async (raw, accountId = currentAccountId) => {
    if (!accountId) return;
    const key = LAST_SYNC_HASH_PREFIX + accountId;
    const hash = await hashSnapshot(raw);
    if (hash) localStorage.setItem(key, hash);
    else localStorage.removeItem(key);
  };
  const clearAutoTimer = () => {
    if (autoTimer !== null) window.clearTimeout(autoTimer);
    autoTimer = null;
  };

  // Restore automatically only when the local library still matches the last
  // snapshot this device successfully backed up. Otherwise stop and ask the
  // operator to resolve the conflict explicitly; never overwrite local edits.
  const maybeSyncRemote = async () => {
    if (!autoEnabled || autoPaused || !proReady || syncCheckBusy || Date.now() - remoteSyncCheckedAt < 60000) return false;
    syncCheckBusy = true;
    remoteSyncCheckedAt = Date.now();
    try {
      const remote = await desktop.cloudBackupStatus();
      if (!remote.exists || Number(remote.revision) <= Number(remote.localRevision || 0)) return false;

      const snapshot = readSnapshot();
      const accountId = remote.accountId || currentAccountId;
      if (!accountId) {
        autoPaused = true;
        showAuto('ChurchFlow could not verify which account owns this backup. Automatic writes are paused; sign in again or restore manually.', true);
        return false;
      }
      const currentHash = await hashSnapshot(snapshot.raw);
      const lastSyncedHash = localStorage.getItem(LAST_SYNC_HASH_PREFIX + accountId);
      if (!currentHash || !lastSyncedHash || currentHash !== lastSyncedHash) {
        autoPaused = true;
        showAuto('A newer cloud revision exists, but this device cannot verify that its local library is unchanged since the last backup. Restore explicitly or keep the local copy; automatic writes are paused to prevent overwriting either copy.', true);
        return false;
      }

      const result = await desktop.cloudBackupRestore();
      if (!result.exists) return false;
      if (!result.data || !Array.isArray(result.data.items)) throw new Error('The newer cloud backup did not contain a valid ChurchFlow library.');
      const latestSnapshot = readSnapshot();
      const latestHash = await hashSnapshot(latestSnapshot.raw);
      if (!latestHash || latestHash !== currentHash) {
        autoPaused = true;
        showAuto('The local library changed while the remote backup was downloading. The restore was canceled to protect those local edits.', true);
        return false;
      }
      const restoredRaw = JSON.stringify(result.data);
      localStorage.setItem('churchflow-data', restoredRaw);
      lastBackupSnapshot = restoredRaw;
      await rememberSyncedSnapshot(restoredRaw, result.accountId || accountId);
      autoPaused = false;
      show('A newer cloud backup from another device was restored. ChurchFlow is reloading your library…');
      window.location.reload();
      return true;
    } catch (error) {
      const message = error.message || 'Could not check the cloud backup revision.';
      if (/newer backup|conflict/i.test(message)) {
        autoPaused = true;
        showAuto('A newer cloud revision exists. Restore it explicitly or disable automatic backup before continuing.', true);
      } else {
        showAuto('Could not check for a newer cloud backup. The next scheduled check will retry; revision protection remains active.', true);
      }
      return false;
    } finally {
      syncCheckBusy = false;
    }
  };

  const runAutoBackup = async () => {
    if (!autoEnabled || autoPaused || !proReady || autoBusy || syncCheckBusy) return;
    if (await maybeSyncRemote() || autoPaused) return;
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
      await rememberSyncedSnapshot(snapshot.raw, result.accountId || currentAccountId);
      show('Automatic encrypted backup saved. Cloud revision ' + result.revision + '.');
      showAuto('Automatic backup is enabled on this computer. It checks for safe remote updates and backs up local changes while ChurchFlow is open.');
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
      const identity = await desktop.cloudBackupAuthStatus();
      authVerified = identity?.authenticated === true && identity?.verified === true;
      verifiedEmail = authVerified ? String(identity.email || '') : '';
      const account = await desktop.getProAccountStatus().catch(() => null);
      proReady = authVerified && account?.hasProAccess === true;
      const settings = await desktop.cloudBackupAutoStatus();
      currentAccountId = settings?.accountId || null;
      autoStored = settings?.stored === true || settings?.enabled === true;
      autoEnabled = proReady && settings?.allowed === true && settings?.enabled === true;
      if (!settings?.secureStorageAvailable) {
        showAuto('Windows secure storage is unavailable. Automatic backup cannot safely remember a passphrase on this computer.', true);
      } else if (settings?.accountMismatch === true) {
        showAuto('The remembered backup passphrase belongs to a different ChurchFlow account. Enter a new passphrase to replace it, or disable automatic backup.', true);
      } else if (settings?.credentialUnavailable === true) {
        showAuto('The saved backup passphrase cannot be unlocked on this computer. Enter a new passphrase to replace it, or disable automatic backup.', true);
      } else if (autoStored && !autoEnabled) {
        showAuto('Automatic backup credentials are stored securely on this computer, but backups are paused until this account has verified Pro access. You can disable them here.');
      } else if (autoEnabled) {
        showAuto('Automatic encrypted backup is enabled. Safe remote updates are restored only when the local library has not changed since its last backup.');
      } else {
        showAuto('Automatic backup is off. Manual encrypted backup and restore remain available.');
      }
      updateButtons();
      if (!authVerified) {
        show('Sign in to your ChurchFlow account in this app and verify your email before uploading or restoring files.', true);
        return;
      }
      if (verifiedEmail) show('Signed in and verified as ' + verifiedEmail + '. Cloud transfers also require active Pro access and an activated computer.');
      if (autoEnabled) {
        const restoredRemote = await maybeSyncRemote();
        if (!restoredRemote) scheduleAutoBackup();
      }
    } catch (error) {
      proReady = false;
      authVerified = false;
      verifiedEmail = '';
      autoEnabled = false;
      updateButtons();
      show(error.message || 'Could not verify your Pro licence or backup settings.', true);
    }
  };

  passphrase.addEventListener('input', updateButtons);
  window.addEventListener('churchflow:pro-status-updated', refreshAccess);
  window.addEventListener('churchflow:data-saved', scheduleAutoBackup);

  saveButton.addEventListener('click', async () => {
    if (!authVerified || !proReady || (!passphraseValid() && !autoEnabled)) return;
    saveButton.dataset.busy = 'true'; updateButtons(); show('Preparing and encrypting your ChurchFlow backup…');
    try {
      const snapshot = readSnapshot();
      const result = await desktop.cloudBackupSave({ passphrase: passphraseValid() ? passphrase.value : undefined, data: snapshot.data });
      lastBackupSnapshot = snapshot.raw;
      await rememberSyncedSnapshot(snapshot.raw, result.accountId || currentAccountId);
      autoPaused = false;
      show('Backup saved securely. Cloud revision ' + result.revision + '. Keep your passphrase safe; ChurchFlow cannot recover it.');
    } catch (error) {
      const message = error.message || 'The backup could not be saved.';
      if (/newer backup|conflict/i.test(message)) {
        autoPaused = true;
        showAuto('A newer cloud revision exists. Restore it explicitly before saving again.', true);
      }
      show(message, true);
    } finally {
      saveButton.dataset.busy = 'false'; updateButtons();
    }
  });

  restoreButton.addEventListener('click', async () => {
    if (!authVerified || !proReady || (!restorePassphraseValid() && !autoEnabled)) return;
    if (!window.confirm('Restore the cloud backup and replace the ChurchFlow library currently saved on this computer? This cannot be undone.')) return;
    restoreButton.dataset.busy = 'true'; updateButtons(); show('Downloading and decrypting your backup…');
    try {
      const result = await desktop.cloudBackupRestore(restorePassphraseValid() ? passphrase.value : undefined);
      if (!result.exists) {
        show('No cloud backup exists for this ChurchFlow account yet.');
        return;
      }
      if (!result.data || !Array.isArray(result.data.items)) throw new Error('The backup did not contain a valid ChurchFlow library.');
      const restoredRaw = JSON.stringify(result.data);
      localStorage.setItem('churchflow-data', restoredRaw);
      lastBackupSnapshot = restoredRaw;
      await rememberSyncedSnapshot(restoredRaw, result.accountId || currentAccountId);
      autoPaused = false;
      remoteSyncCheckedAt = Date.now();
      show('Backup restored. ChurchFlow is reloading your restored library…');
      window.location.reload();
    } catch (error) {
      show(error.message || 'The backup could not be restored. Check your passphrase.', true);
    } finally {
      restoreButton.dataset.busy = 'false'; updateButtons();
    }
  });

  autoEnableButton.addEventListener('click', async () => {
    if (!authVerified || !proReady || !passphraseValid()) return;
    autoEnableButton.dataset.busy = 'true'; updateButtons();
    try {
      await desktop.cloudBackupAutoConfigure(passphrase.value);
      autoStored = true;
      passphrase.value = '';
      autoEnabled = true;
      autoPaused = false;
      remoteSyncCheckedAt = 0;
      lastBackupSnapshot = '';
      showAuto('Automatic backup enabled. Your passphrase is encrypted by Windows secure storage on this computer only; it is never uploaded.');
      show('Automatic encrypted backup is ready. It will check for safe remote updates and back up local changes.');
      updateButtons();
      if (await maybeSyncRemote()) return;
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

  window.setInterval(async () => {
    if (autoEnabled && !autoPaused) {
      const restoredRemote = await maybeSyncRemote();
      if (!restoredRemote && !autoPaused) await runAutoBackup();
    }
  }, 30 * 60 * 1000);

  refreshAccess();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshAccess().then(() => {
        if (autoEnabled && !autoPaused) runAutoBackup();
      });
    }
  });
})();