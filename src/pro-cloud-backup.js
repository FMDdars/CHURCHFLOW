// Pro cloud backup controls. The encrypted payload is created in Electron's main process.
(() => {
  const desktop = window.churchflowDesktop;
  const $ = (id) => document.getElementById(id);
  const passphrase = $('cloudBackupPassphrase');
  const saveButton = $('cloudBackupSave');
  const restoreButton = $('cloudBackupRestore');
  const status = $('cloudBackupStatus');
  if (!desktop?.cloudBackupSave || !passphrase || !saveButton || !restoreButton || !status) return;

  let proReady = false;
  const show = (message, error = false) => {
    status.textContent = message;
    status.dataset.state = error ? 'error' : 'info';
  };
  const updateButtons = () => {
    const valid = passphrase.value.length >= 12 && passphrase.value.length <= 256;
    saveButton.disabled = !proReady || !valid || saveButton.dataset.busy === 'true';
    restoreButton.disabled = !proReady || !valid || restoreButton.dataset.busy === 'true';
  };
  const refreshAccess = async () => {
    try {
      const account = await desktop.getProAccountStatus();
      proReady = account?.hasProAccess === true;
      updateButtons();
      if (proReady) show('Your Pro licence is active. Enter a passphrase to back up or restore your library.');
    } catch (error) {
      proReady = false;
      updateButtons();
      show(error.message || 'Could not verify your Pro licence.', true);
    }
  };
  window.addEventListener('churchflow:pro-status-updated', (event) => {
    proReady = event.detail?.hasProAccess === true;
    updateButtons();
    if (proReady) show('Your Pro licence is active. Enter a passphrase to back up or restore your library.');
  });
  passphrase.addEventListener('input', updateButtons);
  saveButton.addEventListener('click', async () => {
    if (!proReady || passphrase.value.length < 12) return;
    saveButton.dataset.busy = 'true'; updateButtons(); show('Preparing and encrypting your ChurchFlow backup…');
    try {
      const raw = localStorage.getItem('churchflow-data');
      if (!raw) throw new Error('No saved ChurchFlow library was found on this computer.');
      const data = JSON.parse(raw);
      const result = await desktop.cloudBackupSave({ passphrase: passphrase.value, data });
      show('Backup saved securely. Revision ' + result.revision + '. Keep your passphrase somewhere safe; ChurchFlow cannot recover it.');
    } catch (error) {
      show(error.message || 'The backup could not be saved.', true);
    } finally {
      saveButton.dataset.busy = 'false'; updateButtons();
    }
  });
  restoreButton.addEventListener('click', async () => {
    if (!proReady || passphrase.value.length < 12) return;
    if (!window.confirm('Restore the cloud backup and replace the ChurchFlow library currently saved on this computer? This cannot be undone.')) return;
    restoreButton.dataset.busy = 'true'; updateButtons(); show('Downloading and decrypting your backup…');
    try {
      const result = await desktop.cloudBackupRestore(passphrase.value);
      if (!result.exists) {
        show('No cloud backup exists for this ChurchFlow account yet.');
        return;
      }
      if (!result.data || !Array.isArray(result.data.items)) throw new Error('The backup did not contain a valid ChurchFlow library.');
      localStorage.setItem('churchflow-data', JSON.stringify(result.data));
      show('Backup restored. ChurchFlow is reloading your restored library…');
      window.location.reload();
    } catch (error) {
      show(error.message || 'The backup could not be restored. Check your passphrase.', true);
    } finally {
      restoreButton.dataset.busy = 'false'; updateButtons();
    }
  });
  refreshAccess();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAccess(); });
})();
