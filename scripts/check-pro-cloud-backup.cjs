'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const main = read('main.js');
const preload = read('preload.js');
const app = read('src/app.js');
const ui = read('src/pro-cloud-backup.js');
const html = read('index.html');
const backend = read('supabase/functions/cloud-backup/index.ts');
const migration = read('supabase/migrations/20261230000100_increase_pro_cloud_backup_capacity.sql');
const deviceValidation = read('supabase/functions/validate-device/index.ts');
const pkg = read('package.json');
const autoStatusBlock = main.slice(main.indexOf("ipcMain.handle('churchflow:cloud-backup-auto-status'"), main.indexOf("ipcMain.handle('churchflow:cloud-backup-auto-configure'"));

const checks = [
  ['Automatic backup passphrase is encrypted with Electron safeStorage and bound to the verified account', main.includes('safeStorage.encryptString(JSON.stringify({ accountId, passphrase: password }))') && main.includes('saved.accountId !== accountId') && main.includes('accountId: device.accountId || null') && deviceValidation.includes('accountId: authData.user.id') && main.includes('churchflow-cloud-backup-passphrase.bin')],
  ['Remembered passphrase file is written with owner-only permissions', main.includes('fs.writeFileSync(CLOUD_BACKUP_PASSPHRASE_PATH(), encrypted, { mode: 0o600 })')],
  ['Passphrase validation and safe-storage availability are required', main.includes('password.length < 6 || password.length > 256') && main.includes('safeStorage.isEncryptionAvailable()')],
  ['Auto-backup enable and save remain Pro-gated in the main process', main.includes("ipcMain.handle('churchflow:cloud-backup-auto-configure'") && main.includes("checkProFeatureAccess('cloud-backup')") && main.includes("ipcMain.handle('churchflow:cloud-backup-save'")],
  ['Auto-backup status never returns the remembered passphrase', autoStatusBlock.includes('secureStorageAvailable: safeStorage.isEncryptionAvailable()') && !/return\s*\{[^}]*passphrase/i.test(autoStatusBlock)],
  ['Users can always disable remembered credentials after licence expiry', main.includes("ipcMain.handle('churchflow:cloud-backup-auto-disable'") && main.includes('Disabling is always allowed, even after a Pro licence expires or is revoked.') && !main.slice(main.indexOf("ipcMain.handle('churchflow:cloud-backup-auto-disable'"), main.indexOf('const TEAM_MEDIA_MAX_BYTES')).includes('checkProFeatureAccess')],
  ['Manual save and restore can use the locally encrypted passphrase', main.includes('storedCloudBackupPassphrase(access.accountId)') && main.includes('encryptCloudBackup(archive, backupPassphrase)') && main.includes('decryptCloudBackup(encryptedBackup, backupPassphrase)')],
  ['Preload exposes explicit auto-backup and revision-status controls', preload.includes('cloudBackupAutoStatus') && preload.includes('cloudBackupAutoConfigure') && preload.includes('cloudBackupAutoDisable') && preload.includes('cloudBackupStatus')],
  ['Local saves emit a change event for the opt-in backup scheduler', app.includes("window.dispatchEvent(new CustomEvent('churchflow:data-saved'))")],
  ['Automatic backup is opt-in and clearly disclosed in the UI', html.includes('cloudBackupAutoEnable') && html.includes('cloudBackupAutoDisable') && html.includes('If you enable automatic backup') && html.includes('is never uploaded')],
  ['README accurately documents revision-aware restore and excludes live two-way sync claims', read('README.md').includes('restored automatically only when the local library still matches') && read('README.md').includes('not live two-way multi-device sync')],
  ['Automatic backups debounce local changes and run periodically', ui.includes("addEventListener('churchflow:data-saved', scheduleAutoBackup)") && ui.includes('}, 30000);') && ui.includes('30 * 60 * 1000')],
  ['Automatic backups skip unchanged snapshots and require Pro access', ui.includes('snapshot.raw === lastBackupSnapshot') && ui.includes('!autoEnabled || autoPaused || !proReady')],
  ['Revision conflicts pause automatic writes instead of overwriting newer data', ui.includes('newer cloud revision exists') && ui.includes('autoPaused = true') && backend.includes('conflict: true') && backend.includes('409')],
  ['Restore remains an explicit, confirmed operation', ui.includes("window.confirm('Restore the cloud backup and replace the ChurchFlow library") && ui.includes('cloudBackupRestore')],
  ['The renderer never stores the backup passphrase in localStorage', !/localStorage\.setItem\([^\n]*passphrase/i.test(ui)],
  ['Authenticated backend exposes revision-only status without downloading ciphertext', backend.includes('action === "status"') && backend.includes('select("revision,updated_at")') && main.includes("action: 'status'") && main.includes('localRevision: cloudBackupRevision(access.accountId)')],
  ['Cross-device restore requires matching local and last-synced hashes before download', ui.includes('maybeSyncRemote') && ui.includes('currentHash !== lastSyncedHash') && ui.includes('cloudBackupRestore()') && ui.includes('churchflow-cloud-backup-last-synced-hash') && ui.includes('latestHash !== currentHash') && ui.includes('restore was canceled to protect those local edits')],
  ['SHA-256 snapshot hashes support safe revision comparison', ui.includes("subtle.digest('SHA-256'") && ui.includes('rememberSyncedSnapshot(snapshot.raw,') && ui.includes('LAST_SYNC_HASH_PREFIX + accountId')],
  ['Cloud backup CAS and authentication remain enforced by the backend', backend.includes('auth.getUser()') && backend.includes('save_pro_cloud_backup') && backend.includes('p_expected_revision')],
  ['A different signed-in account cannot reuse remembered backup credentials', main.includes('accountMismatch') && main.includes('different ChurchFlow account') && ui.includes('settings?.accountMismatch === true')],
  ['Snapshot hashes are scoped to the verified account returned by the main process', ui.includes('LAST_SYNC_HASH_PREFIX + accountId') && ui.includes('result.accountId || currentAccountId') && main.includes('accountId: access.accountId || null')],
  ['Local cloud revision compare-and-swap state is also account-scoped', main.includes('function cloudBackupRevision(accountId)') && main.includes('value.accountId === accountId') && main.includes('const expectedRevision = cloudBackupRevision(access.accountId)') && main.includes('expectedRevision, ciphertextBytes: ciphertext.length') && main.includes('JSON.stringify({ accountId: access.accountId, revision: result.revision')],
  ['Unreadable saved credentials are reported without exposing the secret', main.includes('credentialUnavailable') && ui.includes('settings?.credentialUnavailable === true')],
  ['Automatic cloud backup checks run in the project validation suite', pkg.includes('check-pro-cloud-backup.cjs')],
  ['Desktop performs a fresh authenticated Supabase user verification before cloud transfers', main.includes('async function requireVerifiedCloudBackupLogin()') && main.includes("'/auth/v1/user'") && main.includes('user.email_confirmed_at') && main.includes('user.confirmed_at')],
  ['Save, restore, status and remembered-passphrase setup require verified in-app login', main.includes("ipcMain.handle('churchflow:cloud-backup-save'") && main.includes("ipcMain.handle('churchflow:cloud-backup-restore'") && main.includes("ipcMain.handle('churchflow:cloud-backup-status'") && main.includes("ipcMain.handle('churchflow:cloud-backup-auto-configure'") && (main.match(/await requireVerifiedCloudBackupLogin\(\);/g) || []).length >= 4],
  ['Renderer obtains verified login identity and disables transfer actions until verified', preload.includes('cloudBackupAuthStatus') && ui.includes('desktop.cloudBackupAuthStatus()') && ui.includes('authVerified') && ui.includes('!authVerified || !proReady')],
  ['New backup passphrases require 16 characters while existing backups remain restorable', ui.includes('passphrase.value.length >= 16') && ui.includes('restorePassphraseValid = () => passphrase.value.length >= 6') && ui.includes('desktop.cloudBackupRestore(restorePassphraseValid() ? passphrase.value : undefined)') && main.includes('password.length < 16') && html.includes('minlength="6"') && html.includes('16+ for new backups; 6+ for older backups') && main.includes('password.length < 6 || password.length > 256')],
  ['Cloud backup files use a private 64 MiB Storage bucket', migration.includes("'churchflow-cloud-backups'") && migration.includes("public = false") && migration.includes("67108864")],
  ['Storage upload, read, update and delete policies are scoped to the authenticated account folder', migration.includes('for insert to authenticated') && migration.includes('for select to authenticated') && migration.includes('for update to authenticated') && migration.includes('for delete to authenticated') && (migration.match(/storage.foldername\(name\)/g) || []).length >= 4 && migration.includes('auth.uid()::text')],
  ['Backup metadata supports encrypted object references while preserving legacy ciphertext rows', migration.includes('add column if not exists object_path text') && migration.includes('alter column ciphertext drop not null') && migration.includes('save_pro_cloud_backup_object') && migration.includes('save_pro_cloud_backup(')],
  ['Large backup uploads use Supabase TUS resumable transfer in bounded chunks', main.includes('/storage/v1/upload/resumable') && main.includes('Tus-Resumable') && main.includes('6 * 1024 * 1024') && main.includes("method: 'PATCH'")],
  ['Resumable upload destinations are restricted to the configured Storage origin', main.includes('resolvedUploadUrl.origin !== new URL(endpoint).origin') && main.includes("startsWith('/storage/v1/upload/resumable/')")],
  ['Upload preparation and finalization re-check Pro, device and revision state server-side', backend.includes('action === "prepare-upload"') && backend.includes('action === "finalize-upload"') && backend.includes('save_pro_cloud_backup_object') && backend.includes('activation?.status !== "active"')],
  ['Finalization verifies stored object size and removes abandoned or superseded objects', backend.includes('admin.storage.from(BUCKET).info(objectPath)') && backend.includes('storedBytes !== ciphertextBytes') && backend.includes('previousObjectPath') && backend.includes('remove([objectPath])')],
  ['New backups are binary AES-GCM objects and old CFB1 database backups remain restorable', main.includes("Buffer.from('CFB1.')") && main.includes('Buffer.isBuffer(value)') && main.includes("value.startsWith('CFB1.')") && backend.includes('ciphertext: data.ciphertext, objectPath: data.object_path')],
  ['Restore downloads new backup objects only through authenticated private Storage', main.includes('/object/authenticated/churchflow-cloud-backups/') && main.includes('Authorization: \'Bearer \' + token') && main.includes('remote.objectPath') && main.includes('remote.ciphertext')],
];

const failures = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failures.length) process.exitCode = 1;
else console.log('ChurchFlow opt-in encrypted cloud auto-backup checks passed.');
