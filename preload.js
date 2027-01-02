const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('churchflowDesktop', Object.freeze({
  getVersion: () => ipcRenderer.invoke('churchflow:app-version'),
  getEdition: () => ipcRenderer.invoke('churchflow:app-edition'),
  getUpdateState: () => ipcRenderer.invoke('churchflow:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('churchflow:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('churchflow:download-update'),
  installUpdate: () => ipcRenderer.invoke('churchflow:install-update'),
  restoreDefaults: () => ipcRenderer.invoke('churchflow:restore-defaults'),
  onUpdateStatus: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('churchflow:update-status', listener);
    return () => ipcRenderer.removeListener('churchflow:update-status', listener);
  },
  runDiagnostics: () => ipcRenderer.invoke('churchflow:diagnostics'),
  getProAccountStatus: () => ipcRenderer.invoke('churchflow:pro-status'),
  checkProFeatureAccess: (featureKey) => ipcRenderer.invoke('churchflow:pro-feature-access', featureKey),
  proAiRun: (request) => ipcRenderer.invoke('churchflow:pro-ai-run', request),
  exportPowerPoint: (request) => ipcRenderer.invoke('churchflow:ai-export-powerpoint', request),
  generateScriptureMedia: (request) => ipcRenderer.invoke('churchflow:scripture-media-generate', request),
  scriptureMediaStatus: () => ipcRenderer.invoke('churchflow:scripture-media-status'),
  localAiStatus: () => ipcRenderer.invoke('churchflow:local-ai-status'),
  onManagedAiRuntimeProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('churchflow:local-ai-progress', listener);
    return () => ipcRenderer.removeListener('churchflow:local-ai-progress', listener);
  },
  onLocalAiProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('churchflow:local-ai-progress', listener);
    return () => ipcRenderer.removeListener('churchflow:local-ai-progress', listener);
  },
  obsRtmpConfigGet: () => ipcRenderer.invoke('churchflow:obs-rtmp-config-get'),
  obsRtmpConfigSave: (request) => ipcRenderer.invoke('churchflow:obs-rtmp-config-save', request),
  obsRtmpApply: () => ipcRenderer.invoke('churchflow:obs-rtmp-apply'),
  obsRtmpStart: () => ipcRenderer.invoke('churchflow:obs-rtmp-start'),
  obsRtmpStop: () => ipcRenderer.invoke('churchflow:obs-rtmp-stop'),
  rtmpStudioDisplays: () => ipcRenderer.invoke('churchflow:rtmp-studio-displays'),
  rtmpStudioAudioDevices: () => ipcRenderer.invoke('churchflow:rtmp-studio-audio-devices'),
  rtmpStudioChooseFfmpeg: () => ipcRenderer.invoke('churchflow:rtmp-studio-choose-ffmpeg'),
  rtmpStudioConfigGet: () => ipcRenderer.invoke('churchflow:rtmp-studio-config-get'),
  rtmpStudioConfigSave: (request) => ipcRenderer.invoke('churchflow:rtmp-studio-config-save', request),
  rtmpStudioPreflight: () => ipcRenderer.invoke('churchflow:rtmp-studio-preflight'),
  rtmpStudioStart: () => ipcRenderer.invoke('churchflow:rtmp-studio-start'),
  rtmpStudioStop: () => ipcRenderer.invoke('churchflow:rtmp-studio-stop'),
  rtmpStudioStatus: () => ipcRenderer.invoke('churchflow:rtmp-studio-status'),
  obsConfigGet: () => ipcRenderer.invoke('churchflow:obs-config-get'),
  obsConfigSave: (request) => ipcRenderer.invoke('churchflow:obs-config-save', request),
  obsConnect: () => ipcRenderer.invoke('churchflow:obs-connect'),
  obsDisconnect: () => ipcRenderer.invoke('churchflow:obs-disconnect'),
  obsStatus: () => ipcRenderer.invoke('churchflow:obs-status'),
  obsScenes: () => ipcRenderer.invoke('churchflow:obs-scenes'),
  obsSetScene: (sceneName) => ipcRenderer.invoke('churchflow:obs-set-scene', sceneName),
  obsStreamStart: () => ipcRenderer.invoke('churchflow:obs-stream-start'),
  obsStreamStop: () => ipcRenderer.invoke('churchflow:obs-stream-stop'),
  proAiTranscribeAudio: (bytes, mimeType) => ipcRenderer.invoke('churchflow:pro-ai-transcribe-audio', { bytes, mimeType }),
  proSignIn: (credentials) => ipcRenderer.invoke('churchflow:pro-sign-in', credentials),
  onProAuthHandoff: (callback) => {
    const listener = (_event, result) => callback(result);
    ipcRenderer.on('churchflow:pro-auth-handoff', listener);
    return () => ipcRenderer.removeListener('churchflow:pro-auth-handoff', listener);
  },
  proSignOut: () => ipcRenderer.invoke('churchflow:pro-sign-out'),
  proActivateDevice: () => ipcRenderer.invoke('churchflow:pro-activate-device'),
  proValidateDevice: () => ipcRenderer.invoke('churchflow:pro-validate-device'),
  presenceHeartbeat: (state) => ipcRenderer.invoke('churchflow:presence-heartbeat', state),
  cloudBackupAuthStatus: () => ipcRenderer.invoke('churchflow:cloud-backup-auth-status'),
  cloudBackupSave: (request) => ipcRenderer.invoke('churchflow:cloud-backup-save', request),
  cloudBackupRestore: (passphrase) => ipcRenderer.invoke('churchflow:cloud-backup-restore', passphrase),
  cloudBackupStatus: () => ipcRenderer.invoke('churchflow:cloud-backup-status'),
  cloudBackupAutoStatus: () => ipcRenderer.invoke('churchflow:cloud-backup-auto-status'),
  cloudBackupAutoConfigure: (passphrase) => ipcRenderer.invoke('churchflow:cloud-backup-auto-configure', passphrase),
  cloudBackupAutoDisable: () => ipcRenderer.invoke('churchflow:cloud-backup-auto-disable'),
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
  searchSeraphmediaHymns: (query) => ipcRenderer.invoke('churchflow:search-seraphmedia-hymns', query),
  searchMusicUtilsLyrics: (query) => ipcRenderer.invoke('churchflow:search-music-utils-lyrics', query),
  getMusicUtilsLyrics: (track) => ipcRenderer.invoke('churchflow:get-music-utils-lyrics', track),
  getSeraphmediaHymn: (language, number) => ipcRenderer.invoke('churchflow:get-seraphmedia-hymn', language, number),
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
  importMedia: () => ipcRenderer.invoke('churchflow:import-media'),
  downloadScriptureBackground: (asset) => ipcRenderer.invoke('churchflow:download-scripture-background', asset),
  deleteMedia: (mediaUrl) => ipcRenderer.invoke('churchflow:delete-media', mediaUrl),
  getPresentationPdf: (presentationId) => ipcRenderer.invoke('churchflow:get-presentation-pdf', presentationId),
  deletePresentation: (presentationId) => ipcRenderer.invoke('churchflow:delete-presentation', presentationId),
  startWebController: () => ipcRenderer.invoke('churchflow:controller-start'),
  startCloudWebController: () => ipcRenderer.invoke('churchflow:cloud-controller-start'),
  stopCloudWebController: () => ipcRenderer.invoke('churchflow:cloud-controller-stop'),
  getCloudWebControllerStatus: () => ipcRenderer.invoke('churchflow:cloud-controller-status'),
  onCloudWebControllerStatus: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('churchflow:cloud-controller-status', listener);
    return () => ipcRenderer.removeListener('churchflow:cloud-controller-status', listener);
  },
  stopWebController: () => ipcRenderer.invoke('churchflow:controller-stop'),
  revokeWebControllerSession: (sessionId) => ipcRenderer.invoke('churchflow:controller-revoke-session', sessionId),
  getWebControllerStatus: () => ipcRenderer.invoke('churchflow:controller-status'),
  publishControllerState: (state) => ipcRenderer.invoke('churchflow:controller-state', state),
  onControllerCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('churchflow:controller-command', listener);
    return () => ipcRenderer.removeListener('churchflow:controller-command', listener);
  },
  ndiStart: (settings) => ipcRenderer.invoke('churchflow:ndi-start', settings),
  ndiSendFrame: (pixelData, width, height) => ipcRenderer.invoke('churchflow:ndi-frame', pixelData, width, height),
  ndiStop: () => ipcRenderer.invoke('churchflow:ndi-stop'),
  ndiGetConnections: () => ipcRenderer.invoke('churchflow:ndi-connections')
}));
