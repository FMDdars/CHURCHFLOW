'use strict';
(() => {
  const desktop = window.churchflowDesktop;
  const $ = (id) => document.getElementById(id);
  const panel = $('obsControlPanel');
  const hostInput = $('obsHost'), portInput = $('obsPort'), passwordInput = $('obsPassword');
  const saveButton = $('obsSave'), connectButton = $('obsConnect'), disconnectButton = $('obsDisconnect');
  const startButton = $('obsStartStream'), stopButton = $('obsStopStream');
  const sceneSelect = $('obsSceneSelect'), setSceneButton = $('obsSetScene');
  const statePill = $('obsStatePill'), statusNode = $('obsStatus');
  if (!desktop?.obsConfigGet || !panel || !hostInput || !portInput || !passwordInput || !statusNode) return;
  let allowed = false, connected = false, streamActive = false, busy = false;

  function status(message, error = false) {
    statusNode.textContent = message;
    statusNode.dataset.state = error ? 'error' : 'info';
  }
  function controls() {
    saveButton.disabled = busy || !allowed;
    connectButton.disabled = busy || !allowed || connected;
    disconnectButton.disabled = busy || !connected;
    startButton.disabled = busy || !connected || streamActive;
    stopButton.disabled = busy || !connected || !streamActive;
    sceneSelect.disabled = busy || !connected || !sceneSelect.options.length;
    setSceneButton.disabled = busy || !connected || !sceneSelect.value;
  }
  function paintState(state) {
    connected = state?.connected === true;
    streamActive = state?.streamActive === true;
    statePill.textContent = connected ? (streamActive ? 'Streaming' : 'Connected') : 'Disconnected';
    statePill.className = 'state-pill ' + (connected ? 'ready' : 'pending');
    controls();
  }
  async function loadScenes() {
    const result = await desktop.obsScenes();
    sceneSelect.replaceChildren();
    for (const scene of result.scenes || []) {
      const option = document.createElement('option');
      option.value = String(scene.sceneName || '');
      option.textContent = String(scene.sceneName || 'Untitled scene');
      sceneSelect.append(option);
    }
    if (result.currentProgramSceneName) sceneSelect.value = result.currentProgramSceneName;
    controls();
  }
  async function refresh() {
    try {
      const access = await desktop.checkProFeatureAccess('livestream-outputs');
      allowed = access?.allowed === true;
      panel.hidden = !allowed;
      if (!allowed) return;
      const [config, state] = await Promise.all([desktop.obsConfigGet(), desktop.obsStatus()]);
      if (config.configured) { hostInput.value = config.host; portInput.value = String(config.port); }
      paintState(state);
      if (connected && !sceneSelect.options.length) await loadScenes();
      if (!connected) status('Save your OBS connection settings, then connect to OBS Studio.');
    } catch (error) {
      allowed = false;
      panel.hidden = true;
      status(error.message || 'Could not verify OBS access.', true);
    }
    controls();
  }
  saveButton.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); status('Saving OBS connection settings securely…');
    try {
      const result = await desktop.obsConfigSave({ host: hostInput.value.trim(), port: Number(portInput.value), password: passwordInput.value });
      passwordInput.value = '';
      hostInput.value = result.host; portInput.value = String(result.port);
      status('OBS connection settings saved. The password is encrypted on this computer.');
    } catch (error) { status(error.message || 'Could not save OBS settings.', true); }
    finally { busy = false; controls(); }
  });
  connectButton.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); status('Connecting to OBS WebSocket…');
    try {
      const state = await desktop.obsConnect();
      paintState(state);
      await loadScenes();
      status('Connected to OBS. Scene switching and stream controls are ready.');
    } catch (error) { paintState({ connected: false }); status(error.message || 'Could not connect to OBS.', true); }
    finally { busy = false; controls(); }
  });
  disconnectButton.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls();
    try { const state = await desktop.obsDisconnect(); paintState(state); sceneSelect.replaceChildren(); status('Disconnected from OBS.'); }
    catch (error) { status(error.message || 'Could not disconnect from OBS.', true); }
    finally { busy = false; controls(); }
  });
  startButton.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); status('Sending StartStream to OBS…');
    try { const state = await desktop.obsStreamStart(); paintState(state); status(state.streamActive ? 'OBS stream is now active.' : 'OBS accepted the request; stream status is not active yet.'); }
    catch (error) { status(error.message || 'OBS could not start streaming.', true); }
    finally { busy = false; controls(); }
  });
  stopButton.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); status('Sending StopStream to OBS…');
    try { const state = await desktop.obsStreamStop(); paintState(state); status('OBS stream stop request completed.'); }
    catch (error) { status(error.message || 'OBS could not stop streaming.', true); }
    finally { busy = false; controls(); }
  });
  setSceneButton.addEventListener('click', async () => {
    if (!allowed || busy || !sceneSelect.value) return;
    busy = true; controls(); status('Changing OBS program scene…');
    try { const result = await desktop.obsSetScene(sceneSelect.value); sceneSelect.value = result.currentProgramSceneName || sceneSelect.value; status('OBS program scene changed to ' + sceneSelect.value + '.'); }
    catch (error) { status(error.message || 'Could not change the OBS scene.', true); }
    finally { busy = false; controls(); }
  });
  sceneSelect.addEventListener('change', controls);
  const rtmpServer = $('obsRtmpServer'), rtmpKey = $('obsRtmpKey'), rtmpStatus = $('obsRtmpStatus');
  const rtmpSave = $('obsRtmpSave'), rtmpApply = $('obsRtmpApply'), rtmpStart = $('obsRtmpStart'), rtmpStop = $('obsRtmpStop');
  async function refreshRtmpConfig() {
    try {
      const config = await desktop.obsRtmpConfigGet();
      if (rtmpStatus) rtmpStatus.textContent = config.configured ? 'RTMP destination saved securely. The stream key is not displayed.' : 'Save an RTMP server URL and stream key to configure the OBS encoder.';
    } catch (error) { if (rtmpStatus) rtmpStatus.textContent = error.message || 'RTMP destination status unavailable.'; }
  }
  rtmpSave?.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls();
    try {
      await desktop.obsRtmpConfigSave({ server: rtmpServer.value.trim(), streamKey: rtmpKey.value });
      rtmpKey.value = '';
      rtmpStatus.textContent = 'RTMP destination and stream key saved encrypted on this computer.';
    } catch (error) { rtmpStatus.textContent = error.message || 'Could not save RTMP destination.'; }
    finally { busy = false; controls(); }
  });
  rtmpApply?.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); rtmpStatus.textContent = 'Applying RTMP destination to OBS…';
    try { const result = await desktop.obsRtmpApply(); rtmpStatus.textContent = result.message || 'RTMP destination applied to OBS.'; }
    catch (error) { rtmpStatus.textContent = error.message || 'Could not configure OBS RTMP destination.'; }
    finally { busy = false; controls(); }
  });
  rtmpStart?.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); rtmpStatus.textContent = 'Applying destination and starting OBS RTMP stream…';
    try { const result = await desktop.obsRtmpStart(); paintState(result); rtmpStatus.textContent = result.streamActive ? 'OBS RTMP stream is active.' : 'OBS accepted the RTMP start request; confirm stream status in OBS.'; }
    catch (error) { rtmpStatus.textContent = error.message || 'Could not start RTMP stream.'; }
    finally { busy = false; controls(); }
  });
  rtmpStop?.addEventListener('click', async () => {
    if (!allowed || busy) return;
    busy = true; controls(); rtmpStatus.textContent = 'Stopping OBS RTMP stream…';
    try { const result = await desktop.obsRtmpStop(); paintState(result); rtmpStatus.textContent = 'OBS RTMP stop request completed.'; }
    catch (error) { rtmpStatus.textContent = error.message || 'Could not stop RTMP stream.'; }
    finally { busy = false; controls(); }
  });
  refreshRtmpConfig();
  refresh();
  window.setInterval(async () => {
    if (!allowed || busy || panel.hidden) return;
    try { paintState(await desktop.obsStatus()); }
    catch (error) { paintState({ connected: false }); status(error.message || 'OBS connection status unavailable.', true); }
  }, 5000);
})();
