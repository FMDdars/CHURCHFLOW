# ChurchFlow

ChurchFlow is an offline-first Windows worship presentation application. ChurchFlow Standard provides a local song and slide library, service order, audience display windows, PowerPoint/PDF presentation import, Presenter View, clean capture output, local media/background playback, configurable lyric formatting and keyboard shortcuts, OpenLyrics import, online lyrics search through Gospel Hymns & Songs, LRCLIB, lrc.red and Lyrics.ovh, and a local-network Web Controller. ChurchFlow Pro adds licensed production, AI, team and cloud capabilities, including optional NDI output.

## Build on Windows

- Windows x64
- Node.js 24.x or 26.x (x64)
- npm
- Internet access for dependency and Electron downloads

1. Extract the complete repository.
2. Run `Build-ChurchFlow-Installer.bat`.
3. When the build completes, open the `dist` folder and run the ChurchFlow installer.

The build script runs `npm run check` before creating the installer and portable build. The project check validates required files, JavaScript syntax and feature-specific regression checks.

## Presenter View

Presenter View is designed for the operator to monitor the presentation and control the live PowerPoint slide. Opening Presenter View does not itself send a preview slide to the audience. Use the Presenter View controls to navigate or explicitly send the selected slide live; verify the behaviour with the connected display before a service.

## ChurchFlow Pro

ChurchFlow Pro extends the offline presentation application with licensed production and team tools. The current source includes:

- ChurchFlow AI Operator, slide assistance, Scripture help and song assistance use a ChurchFlow-managed local inference runtime. Operators do not need to install or configure Ollama, choose an external AI provider, or enter model-provider API keys. On first use, ChurchFlow offers its pinned runtime setup and approved model download with explicit consent; it verifies the runtime archive before extraction, manages the local service, and keeps inference bound to loopback. Model availability and performance depend on the Windows computer’s CPU, memory, storage and supported GPU path. AI requests require an active Pro entitlement and activated device. App-assistance prompts and attached document text remain on the computer. Voice transcription and live sermon captions are separate consent-based online workflows; spoken replies use an available local speech voice.
- Independent content and layout routing for additional displays, confidence-monitor layouts and configurable slide transitions.
- Service automation, timed cues, scheduling, service history and recovery.
- The Standard Web Controller works on the local network without internet access. Pro adds account/device-authenticated Internet Controller pairing and named operator sessions/roles; cloud controller use depends on the production service being deployed and accepted.
- OBS WebSocket control as an optional integration, plus a separate standalone RTMP Studio. Standalone RTMP uses a separately supplied compatible FFmpeg executable; it does not require OBS to encode. OBS integration and standalone RTMP are separate workflows.
- Optional NDI output/receiver diagnostics and camera compositing.
- Pro team accounts, shared media, shared service plans and encrypted cloud backup/restore. Automatic backup is opt-in, debounced after local changes and periodically while the app is open. A newer remote revision is restored automatically only when the local library still matches the last successfully backed-up snapshot; otherwise automatic writes pause and the operator must resolve the conflict explicitly. The passphrase is remembered only in Windows secure storage on that device. This is revision-aware backup/restore, not live two-way multi-device sync.
- Command Centre monitoring for service progress, displays, NDI/controller state, connected operators and screen assignments.

Pro account/device entitlement checks and cloud/team features may require internet connectivity. After the local AI engine and a compatible model are installed, app-assistance prompts stay on the computer and are not routed to external model providers. Pro entitlement and activated-device checks still apply. The normal local presentation workflow remains available offline without account sign-in or AI setup. Camera, microphone, NDI, OBS, FFmpeg, LAN and multi-display features depend on the connected hardware, drivers, local network and separately installed software.

**Implementation and automated build checks are not the same as production acceptance.** Before relying on a Pro feature for a live service, test it on the target Windows computer with the actual displays, network, audio/video devices and receiver. Production account, payment, licence and private-download services must be deployed and tested separately; do not assume a successful installer build means paid customer onboarding is ready.

## Updates

ChurchFlow checks for updates at startup and when you select **Check for updates**. New Windows releases are published automatically by the project build workflow. When an update is found, select **Download update**, then **Restart and install** when the download completes. You do not need to visit GitHub or download an installer manually. Automatic in-app updates are supported by the installed NSIS setup version; the portable build should be updated by downloading and running the latest setup installer.

## Pro: Optional NDI output

The C++ NDI addon is optional. Building it requires the official NDI SDK and licence for the intended use, Windows x64, Visual Studio Build Tools with the MSVC C++ workload, and Node.js 24.x–26.x.

Set `NDI_SDK_DIR` to the SDK root, then run `Build-NDI-Module.bat` from the project root. The script builds the addon under `native/ndi`. After a successful build, run `Build-ChurchFlow-Installer.bat` to package it. Clean capture output remains available without the NDI addon. Lyrics can be shown full-screen or as a transparent lower-third overlay; for alpha-capable vMix workflows, use NDI after building and testing the optional NDI addon. Ordinary desktop capture may flatten transparency. Lyrics access and projection/storage rights depend on the provider's terms and the church's licence.

NDI functionality must be tested on the target Windows system and with the intended receiver before production use.

## Online lyrics

The Online lyrics tab searches all online sources together: **Gospel Hymns & Songs**, **LRCLIB**, **lrc.red**, **Lyrics.ovh**, **Seraphmedia’s English/Yoruba C&S Hymnary**, and **Music Utils**, a keyless multi-provider lyrics catalogue. Results identify their source so the operator can choose the matching song. ChurchFlow also checks the **Better Lyrics** cache for matching tracks discovered by the other providers; its API does not provide a general song-search endpoint, and uncached requests may require an API key that is not currently being issued. **OpenLyrics** is supported as an offline import format: import individual XML files or ZIP collections containing OpenLyrics XML songs. Imported songs are searchable in the local library. LRCLIB is a free community-maintained API; lrc.red requires app identification and visible credit; Lyrics.ovh provides song suggestions and lyrics retrieval; Better Lyrics serves cached timed lyrics without a key but may not return uncached songs. Provider availability and coverage vary. Before importing or projecting online lyrics, confirm that your church has permission or that the work is public domain; API access does not grant projection or offline-storage rights. See the [Music Utils API documentation](https://github.com/sillygru/music-utils/blob/main/API.md), [LRCLIB API documentation](https://lrclib.net/docs), [lrc.red API documentation](https://lrc.red/api), [Lyrics.ovh API](https://github.com/NTag/lyrics.ovh), [Better Lyrics API documentation](https://docs.betterlyrics.org/), and [OpenLyrics format documentation](https://docs.openlyrics.org/en/latest/).
