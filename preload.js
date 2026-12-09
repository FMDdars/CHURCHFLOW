const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('churchflowDesktop', Object.freeze({
  getVersion: () => ipcRenderer.invoke('churchflow:app-version'),
  getUpdateState: () => ipcRenderer.invoke('churchflow:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('churchflow:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('churchflow:download-update'),
  installUpdate: () => ipcRenderer.invoke('churchflow:install-update'),
  onUpdateStatus: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('churchflow:update-status', listener);
    return () => ipcRenderer.removeListener('churchflow:update-status', listener);
  },
  runDiagnostics: () => ipcRenderer.invoke('churchflow:diagnostics'),
  getProAccountStatus: () => ipcRenderer.invoke('churchflow:pro-status'),
  checkProFeatureAccess: (featureKey) => ipcRenderer.invoke('churchflow:pro-feature-access', featureKey),
  proAiGetConfig: () => ipcRenderer.invoke('churchflow:pro-ai-get-config'),
  proAiSaveConfig: (request) => ipcRenderer.invoke('churchflow:pro-ai-save-config', request),
  proAiClearConfig: () => ipcRenderer.invoke('churchflow:pro-ai-clear-config'),
  proAiRun: (request) => ipcRenderer.invoke('churchflow:pro-ai-run', request),
  proSignIn: (credentials) => ipcRenderer.invoke('churchflow:pro-sign-in', credentials),
  proSignOut: () => ipcRenderer.invoke('churchflow:pro-sign-out'),
  proActivateDevice: () => ipcRenderer.invoke('churchflow:pro-activate-device'),
  proValidateDevice: () => ipcRenderer.invoke('churchflow:pro-validate-device'),
  cloudBackupSave: (request) => ipcRenderer.invoke('churchflow:cloud-backup-save', request),
  cloudBackupRestore: (passphrase) => ipcRenderer.invoke('churchflow:cloud-backup-restore', passphrase),
  teamServicesList: () => ipcRenderer.invoke('churchflow:team-services-list'),
  teamServicesSave: (plan) => ipcRenderer.invoke('churchflow:team-services-save', plan),
  teamServicesDelete: (id) => ipcRenderer.invoke('churchflow:team-services-delete', id),
  teamMediaList: () => ipcRenderer.invoke('churchflow:team-media-list'),
  teamMediaShare: () => ipcRenderer.invoke('churchflow:team-media-share'),
  teamMediaDownload: (id) => ipcRenderer.invoke('churchflow:team-media-download', id),
  teamMediaDelete: (id) => ipcRenderer.invoke('churchflow:team-media-delete', id),
  teamMediaOpenFolder: () => ipcRenderer.invoke('churchflow:team-media-open-folder'),
  searchGospelHymns: (query) => ipcRenderer.invoke('churchflow:search-gospel-hymns', query),
  getGospelHymn: (number) => ipcRenderer.invoke('churchflow:get-gospel-hymn', number),
  searchLrclib: (query) => ipcRenderer.invoke('churchflow:search-lrclib', query),
  getLrclibLyrics: (trackId) => ipcRenderer.invoke('churchflow:get-lrclib-lyrics', trackId),
  searchLrcRed: (query) => ipcRenderer.invoke('churchflow:search-lrc-red', query),
  getLrcRedLyrics: (isrc) => ipcRenderer.invoke('churchflow:get-lrc-red-lyrics', isrc),
  searchLyricsOvh: (query) => ipcRenderer.invoke('churchflow:search-lyrics-ovh', query),
  getLyricsOvhLyrics: (artist, title) => ipcRenderer.invoke('churchflow:get-lyrics-ovh', artist, title),
  searchBetterLyrics: (tracks) => ipcRenderer.invoke('churchflow:search-better-lyrics', tracks),
  getBetterLyrics: (track) => ipcRenderer.invoke('churchflow:get-better-lyrics', track),
  importOpenLyrics: () => ipcRenderer.invoke('churchflow:import-openlyrics'),
  getPdfJsPaths: () => ipcRenderer.invoke('churchflow:pdfjs-paths'),
  importPresentation: () => ipcRenderer.invoke('churchflow:import-presentation'),
  importBackground: () => ipcRenderer.invoke('churchflow:import-background'),
  getPresentationPdf: (presentationId) => ipcRenderer.invoke('churchflow:get-presentation-pdf', presentationId),
  deletePresentation: (presentationId) => ipcRenderer.invoke('churchflow:delete-presentation', presentationId),
  startProRemoteController: () => ipcRenderer.invoke('churchflow:remote-controller-start'),
  stopProRemoteController: () => ipcRenderer.invoke('churchflow:remote-controller-stop'),
  getProRemoteControllerStatus: () => ipcRenderer.invoke('churchflow:remote-controller-status'),
  onRemoteControllerCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('churchflow:remote-controller-command', listener);
    return () => ipcRenderer.removeListener('churchflow:remote-controller-command', listener);
  },
  startWebController: () => ipcRenderer.invoke('churchflow:controller-start'),
  stopWebController: () => ipcRenderer.invoke('churchflow:controller-stop'),
  getWebControllerStatus: () => ipcRenderer.invoke('churchflow:controller-status'),
  publishControllerState: (state) => ipcRenderer.invoke('churchflow:controller-state', state),
  onControllerCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('churchflow:controller-command', listener);
    return () => ipcRenderer.removeListener('churchflow:controller-command', listener);
  },
  ndiStart: (settings) => ipcRenderer.invoke('churchflow:ndi-start', settings),
  ndiSendFrame: (pixelData, width, height) => ipcRenderer.invoke('churchflow:ndi-frame', pixelData, width, height),
  ndiStop: () => ipcRenderer.invoke('churchflow:ndi-stop')
}));
