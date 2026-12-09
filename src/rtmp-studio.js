'use strict';
(() => {
  const desktop = window.churchflowDesktop;
  const $ = (id) => document.getElementById(id);
  const panel = $('rtmpStudioPanel');
  if (!desktop?.rtmpStudioConfigGet || !panel) return;
  const ffmpeg = $('rtmpStudioFfmpeg'), server = $('rtmpStudioServer'), key = $('rtmpStudioKey');
  const display = $('rtmpStudioDisplay'), fps = $('rtmpStudioFps'), audio = $('rtmpStudioAudio');
  const refreshAudio = $('rtmpStudioRefreshAudio');
  const choose = $('rtmpStudioChooseFfmpeg'), save = $('rtmpStudioSave'), preflight = $('rtmpStudioPreflight'), start = $('rtmpStudioStart'), stop = $('rtmpStudioStop');
  const status = $('rtmpStudioStatus'), state = $('rtmpStudioState');
  let allowed = false, running = false, busy = false;
  function paint(value) {
    running = value?.running === true;
    status.textContent = value?.message || (running ? 'Standalone RTMP stream is running.' : 'RTMP Studio is stopped.');
    state.textContent = running ? 'Streaming' : 'Stopped';
    state.className = 'state-pill ' + (running ? 'ready' : 'pending');
    preflight.disabled = !allowed || busy || running;
    start.disabled = !allowed || busy || running;
    stop.disabled = !allowed || busy || !running;
    refreshAudio.disabled = !allowed || busy || running;
    save.disabled = !allowed || busy || running;
    choose.disabled = !allowed || busy || running;
  }
  async function refreshAudioDevices(selectedName = audio.value) {
    const ffmpegPath = ffmpeg.value.trim();
    audio.replaceChildren(new Option('No audio · video only', ''));
    if (!ffmpegPath) {
      audio.disabled = true;
      refreshAudio.disabled = true;
      status.textContent = 'Choose ffmpeg.exe before discovering Windows audio inputs.';
      return;
    }
    audio.disabled = true;
    refreshAudio.disabled = true;
    try {
      const devices = await desktop.rtmpStudioAudioDevices(ffmpegPath);
      for (const name of devices) audio.add(new Option(name, name));
      if (selectedName && !devices.includes(selectedName)) {
        audio.add(new Option('Unavailable saved device: ' + selectedName, selectedName));
      }
      audio.value = selectedName && [...audio.options].some((option) => option.value === selectedName) ? selectedName : '';
      status.textContent = devices.length
        ? `Found ${devices.length} Windows audio input(s). Choose one or leave video-only.`
        : 'No Windows audio inputs were found.';
    } catch (error) {
      status.textContent = error.message || 'Could not discover Windows audio devices.';
    } finally {
      audio.disabled = false;
      refreshAudio.disabled = false;
    }
  }
  async function load() {
    try {
      const access = await desktop.checkProFeatureAccess?.('livestream-outputs');
      allowed = access?.allowed === true;
      panel.hidden = !allowed;
      if (!allowed) return;
      const displays = await desktop.rtmpStudioDisplays();
      display.replaceChildren(...displays.map((item) => {
        const option = document.createElement('option'); option.value = item.id; option.textContent = item.label; return option;
      }));
      const config = await desktop.rtmpStudioConfigGet();
      if (config.configured) {
        ffmpeg.value = config.ffmpegPath || ''; fps.value = String(config.fps || 30);
        audio.value = config.audioDevice || '';
        if (config.displayId && [...display.options].some((item) => item.value === config.displayId)) display.value = config.displayId;
      }
      if (config.message) status.textContent = config.message;
      await refreshAudioDevices(config.configured ? (config.audioDevice || '') : '');
      paint(await desktop.rtmpStudioStatus());
    } catch (error) { status.textContent = error.message || 'RTMP Studio is unavailable.'; }
  }
  refreshAudio.addEventListener('click', () => refreshAudioDevices(audio.value));
  choose.addEventListener('click', async () => {
    if (!allowed || busy || running) return;
    try { const selected = await desktop.rtmpStudioChooseFfmpeg(); if (selected) { ffmpeg.value = selected; await refreshAudioDevices(''); } }
    catch (error) { status.textContent = error.message || 'Could not choose FFmpeg.'; }
  });
  save.addEventListener('click', async () => {
    if (!allowed || busy || running) return;
    busy = true; paint({});
    try {
      await desktop.rtmpStudioConfigSave({ ffmpegPath: ffmpeg.value, server: server.value.trim(), streamKey: key.value, displayId: display.value, fps: Number(fps.value), audioDevice: audio.value.trim() });
      key.value = ''; status.textContent = 'RTMP Studio settings saved securely. Enter the stream key again only when changing the destination.';
    } catch (error) { status.textContent = error.message || 'Could not save RTMP Studio settings.'; }
    finally { busy = false; paint(await desktop.rtmpStudioStatus().catch(() => ({ running: false }))); }
  });
  preflight.addEventListener('click', async () => {
    if (!allowed || busy || running) return;
    busy = true; paint({});
    let result = null;
    try {
      result = await desktop.rtmpStudioPreflight();
      status.textContent = result.message || 'FFmpeg compatibility check passed.';
    } catch (error) {
      status.textContent = error.message || 'FFmpeg compatibility check failed.';
    } finally {
      busy = false;
      paint(await desktop.rtmpStudioStatus().catch(() => ({ running: false })));
      if (!running && result?.message) status.textContent = result.message;
    }
  });
  start.addEventListener('click', async () => {
    if (!allowed || busy || running) return;
    busy = true; paint({});
    try { paint(await desktop.rtmpStudioStart()); }
    catch (error) { status.textContent = error.message || 'Could not start the standalone stream.'; }
    finally { busy = false; paint(await desktop.rtmpStudioStatus().catch(() => ({ running: false }))); }
  });
  stop.addEventListener('click', async () => {
    if (!allowed || busy || !running) return;
    busy = true; paint({});
    try { paint(await desktop.rtmpStudioStop()); }
    catch (error) { status.textContent = error.message || 'Could not stop the standalone stream.'; }
    finally { busy = false; paint(await desktop.rtmpStudioStatus().catch(() => ({ running: false }))); }
  });
  load();
  window.setInterval(async () => {
    if (!allowed || busy || panel.hidden) return;
    try { paint(await desktop.rtmpStudioStatus()); } catch (error) { status.textContent = error.message || 'RTMP Studio status unavailable.'; }
  }, 2500);
})();
