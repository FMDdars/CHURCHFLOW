'use strict';
(() => {
  const desktop = window.churchflowDesktop;
  const $ = (id) => document.getElementById(id);
  const panel = $('proLiveCaptionsPanel');
  const consent = $('captionConsent');
  const sessionLimit = $('captionSessionLimit');
  const startButton = $('captionStart'), stopButton = $('captionStop');
  const showOutput = $('captionShowOutput'), clearButton = $('captionClear');
  const statusNode = $('captionStatus'), preview = $('captionLatest');
  if (!desktop?.proAiTranscribeAudio || !panel || !consent || !sessionLimit || !startButton || !stopButton || !statusNode) return;
  let allowed = false, configured = true, stream = null, recorder = null, busy = false;
  let sessionChunks = 0, maxSessionChunks = 120, sessionStopTimer = null;
  let sessionId = 0, queue = [], processing = false, mimeType = 'audio/webm';

  function status(message, error = false) {
    statusNode.textContent = message;
    statusNode.dataset.state = error ? 'error' : 'info';
  }
  function controls() {
    startButton.disabled = !allowed || !configured || !consent.checked || Boolean(recorder) || busy;
    stopButton.disabled = !recorder;
    consent.disabled = Boolean(recorder);
    sessionLimit.disabled = Boolean(recorder) || busy;
  }
  async function refresh() {
    try {
      const access = await desktop.checkProFeatureAccess('ai-live-captions');
      allowed = access?.allowed === true;
      panel.hidden = !allowed;
      if (!allowed) return;
      configured = true;
      status('Ready. Live captions have their own consent and session settings. Separate caption-provider credentials are supported and managed on ChurchFlow’s server.');
    } catch (error) {
      allowed = false; panel.hidden = true;
      status(error.message || 'Could not verify live-caption access.', true);
    }
    controls();
  }
  function enqueue(blob, ownerSession) {
    if (ownerSession !== sessionId || !blob || !blob.size || sessionChunks >= maxSessionChunks) return;
    sessionChunks += 1;
    if (queue.length >= 4) {
      queue.shift();
      status('The transcription queue was full; the oldest waiting audio chunk was skipped.');
    }
    queue.push({ blob, sessionId: ownerSession });
    processQueue();
    if (sessionChunks >= maxSessionChunks) {
      stop('The selected ' + sessionLimit.value + '-minute caption limit was reached. Microphone capture stopped to limit transcription usage.');
    }
  }
  async function processQueue() {
    if (processing) return;
    processing = true;
    try {
      while (queue.length) {
        const entry = queue.shift();
        if (entry.sessionId !== sessionId) continue;
        try {
          const bytes = new Uint8Array(await entry.blob.arrayBuffer());
          if (entry.sessionId !== sessionId) continue;
          const result = await desktop.proAiTranscribeAudio(bytes, entry.blob.type || mimeType);
          if (entry.sessionId !== sessionId) continue;
          const text = String(result?.text || '').trim();
          if (text) {
            preview.textContent = text;
            window.churchflowLiveCaptions?.setText(text);
            status('Live transcription is running via ' + String(result?.provider || 'ChurchFlow provider') + '. ' + (result?.providerSource === 'shared-fallback' ? 'Using the shared Pro AI provider as a compatibility fallback; dedicated caption credentials are not configured yet. ' : result?.providerSource === 'dedicated' ? 'Using dedicated caption provider credentials. ' : 'Provider credential source has not been reported. ') + 'Audio chunks are sent securely and are not saved by the desktop app.');
          }
        } catch (error) {
          if (entry.sessionId === sessionId) {
            const rawMessage = String(error.message || '');
            const message = rawMessage.replace(/^Error invoking remote method ['"]?churchflow:pro-ai-transcribe-audio['"]?:\s*Error:\s*/i, '')
              || 'ChurchFlow could not transcribe this audio chunk.';
            // Stop capture on any failed chunk so the app does not keep uploading
            // five-second audio chunks while the provider is unavailable.
            stop('Microphone capture stopped because transcription failed.');
            status(message, true);
          }
        }
      }
    } finally {
      processing = false;
      if (queue.length) processQueue();
    }
  }
  async function start() {
    if (!allowed || !configured || !consent.checked || recorder) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      status('Microphone recording is not available in this ChurchFlow runtime.', true);
      return;
    }
    busy = true;
    const activeSession = ++sessionId;
    queue.length = 0;
    controls();
    const requestedMinutes = Number(sessionLimit.value);
    const safeMinutes = [5, 10, 15, 30].includes(requestedMinutes) ? requestedMinutes : 10;
    maxSessionChunks = safeMinutes * 12;
    sessionChunks = 0;
    status('Requesting microphone permission…');
    try {
      const acquiredStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
      if (activeSession !== sessionId) {
        acquiredStream.getTracks().forEach((track) => track.stop());
        // A cancelled permission prompt must release the UI lock when it eventually resolves.
        busy = false;
        consent.checked = false;
        controls();
        return;
      }
      stream = acquiredStream;
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
      mimeType = preferred.find((type) => MediaRecorder.isTypeSupported(type)) || '';
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mimeType = recorder.mimeType || mimeType || 'audio/webm';
      recorder.addEventListener('dataavailable', (event) => enqueue(event.data, activeSession));
      recorder.addEventListener('error', (event) => {
        if (activeSession === sessionId) status(event.error?.message || 'Microphone recording failed.', true);
      });
      recorder.addEventListener('stop', () => {
        if (stream) stream.getTracks().forEach((track) => track.stop());
        stream = null; recorder = null;
        if (sessionStopTimer) window.clearTimeout(sessionStopTimer);
        sessionStopTimer = null;
        // Consent applies to one microphone session only; require a fresh opt-in before restarting.
        consent.checked = false;
        controls();
      });
      recorder.start(5000);
      sessionStopTimer = window.setTimeout(() => stop('The selected ' + safeMinutes + '-minute caption limit was reached. Microphone capture stopped to limit transcription usage.'), safeMinutes * 60 * 1000);
      busy = false;
      status('Microphone active. ChurchFlow sends short audio chunks to ChurchFlow’s configured transcription provider.');
      controls();
    } catch (error) {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      stream = null; recorder = null;
      if (sessionStopTimer) window.clearTimeout(sessionStopTimer);
      sessionStopTimer = null;
      busy = false;
      if (activeSession === sessionId) {
        status(error.message || 'Microphone permission was not granted.', true);
      } else {
        // Permission may be denied after the operator has already cancelled the request.
        consent.checked = false;
        status('Microphone permission request cancelled.');
      }
      controls();
    }
  }
  function stop(reason = '') {
    // Invalidate this session immediately: queued audio is discarded and an already-sent
    // transcription response is ignored if it arrives after the operator stops capture.
    sessionId += 1;
    queue.length = 0;
    if (recorder && recorder.state !== 'inactive') {
      status(typeof reason === 'string' && reason ? reason : 'Microphone capture stopped. Pending audio was discarded; a request already sent may finish but will not be displayed.');
      try { recorder.stop(); } catch { recorder = null; }
    } else if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (!recorder) consent.checked = false;
    controls();
  }
  consent.addEventListener('change', controls);
  showOutput.addEventListener('change', () => window.churchflowLiveCaptions?.setVisible(showOutput.checked));
  startButton.addEventListener('click', start);
  stopButton.addEventListener('click', () => stop());
  clearButton.addEventListener('click', () => {
    preview.textContent = 'Recognised speech will appear here.';
    window.churchflowLiveCaptions?.clear();
  });
  window.addEventListener('beforeunload', () => {
    stop();
    window.churchflowLiveCaptions?.setVisible(false);
  });
  refresh();
})();
