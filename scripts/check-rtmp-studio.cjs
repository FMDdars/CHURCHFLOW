'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/rtmp-studio.js'), 'utf8');
const required = [
  ['Pro entitlement gate', main.includes("await requireObsProAccess()") && main.includes("churchflow:rtmp-studio-start")],
  ['Encrypted RTMP settings', main.includes("safeStorage.encryptString(JSON.stringify({ ffmpegPath, server, streamKey")],
  ['No shell execution', main.includes("spawn(config.ffmpegPath, args") && main.includes("shell: false")],
  ['Windows display capture', main.includes("'gdigrab'") && main.includes("'-offset_x'") && main.includes("'-video_size'")],
  ['Audio input support', main.includes("'-f', 'dshow'") && main.includes("'-c:a', 'aac'")],
  ['Windows DirectShow audio device discovery', main.includes('listRtmpStudioAudioDevices') && main.includes("'-list_devices', 'true'") && main.includes('churchflow:rtmp-studio-audio-devices') && preload.includes('rtmpStudioAudioDevices')],
  ['Audio input selection and refresh UI', html.includes('id="rtmpStudioAudio"') && html.includes('<select id="rtmpStudioAudio">') && html.includes('id="rtmpStudioRefreshAudio"') && ui.includes('refreshAudioDevices')],
  ['Sanitized capture diagnostics', main.includes('describeRtmpStudioFailure') && main.includes("replaceAll(config.streamKey, '[stream key]')") && main.includes('selected Windows audio device could not be opened')],
  ['FFmpeg capability preflight checks capture and encoders', main.includes('probeRtmpStudioEncoder') && main.includes('windowsDesktopCapture') && main.includes('h264Encoder') && main.includes('aacEncoder')],
  ['Preflight runs before streaming and is exposed through IPC', main.includes('await probeRtmpStudioEncoder(config.ffmpegPath, config.audioDevice)') && main.includes('churchflow:rtmp-studio-preflight') && preload.includes('rtmpStudioPreflight')],
  ['Separate preload bridge', preload.includes('rtmpStudioStart') && preload.includes('rtmpStudioStop')],
  ['Standalone studio UI', html.includes('id="rtmpStudioPanel"') && html.includes('src/rtmp-studio.js') && html.includes('id="rtmpStudioPreflight"')],
  ['No OBS dependency claim', html.includes('OBS Studio is not required')],
  ['Explicit operator start/stop', ui.includes("start.addEventListener('click'") && ui.includes("stop.addEventListener('click'")]
];
const failed = required.filter(([, ok]) => !ok);
for (const [name, ok] of required) console.log((ok ? 'PASS ' : 'FAIL ') + name);
if (failed.length) process.exitCode = 1;
