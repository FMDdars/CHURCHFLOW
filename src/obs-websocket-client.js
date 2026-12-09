'use strict';
const crypto = require('node:crypto');

function makeAuthentication(password, salt, challenge) {
  const secret = crypto.createHash('sha256').update(String(password) + String(salt)).digest('base64');
  return crypto.createHash('sha256').update(secret + String(challenge)).digest('base64');
}

class ObsWebSocketClient {
  constructor({ host, port = 4455, password = '', WebSocketImpl = globalThis.WebSocket, onState = () => {} }) {
    this.host = host;
    this.port = port;
    this.password = password;
    this.WebSocketImpl = WebSocketImpl;
    this.onState = onState;
    this.socket = null;
    this.identified = false;
    this.connectPromise = null;
    this.pending = new Map();
  }
  emitState(state) { try { this.onState(state); } catch { /* observer only */ } }
  connect() {
    if (this.identified) return Promise.resolve({ connected: true });
    if (this.connectPromise) return this.connectPromise;
    if (typeof this.WebSocketImpl !== 'function') return Promise.reject(new Error('This ChurchFlow runtime does not provide a WebSocket client.'));
    this.connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve({ connected: true });
      };
      const timer = setTimeout(() => {
        finish(new Error('Timed out while connecting to OBS WebSocket. Check the host, port and OBS WebSocket server setting.'));
        this.disconnect();
      }, 10000);
      try {
        this.socket = new this.WebSocketImpl('ws://' + this.host + ':' + this.port);
      } catch (error) {
        finish(error);
        return;
      }
      this.socket.addEventListener('message', (event) => {
        let message;
        try { message = JSON.parse(String(event.data)); }
        catch { finish(new Error('OBS sent an invalid WebSocket message.')); return; }
        if (message.op === 0) {
          const hello = message.d || {};
          const identify = { rpcVersion: Number(hello.rpcVersion) || 1, eventSubscriptions: 0 };
          if (hello.authentication) {
            if (!this.password) { finish(new Error('OBS requires a WebSocket password. Enter it in ChurchFlow settings.')); this.disconnect(); return; }
            identify.authentication = makeAuthentication(this.password, hello.authentication.salt, hello.authentication.challenge);
          }
          try { this.socket.send(JSON.stringify({ op: 1, d: identify })); }
          catch (error) { finish(error); }
          return;
        }
        if (message.op === 2) {
          this.identified = true;
          this.emitState({ connected: true });
          finish();
          return;
        }
        if (message.op === 7) {
          const response = message.d || {};
          const pending = this.pending.get(response.requestId);
          if (!pending) return;
          this.pending.delete(response.requestId);
          clearTimeout(pending.timer);
          if (response.requestStatus?.result === false) {
            pending.reject(new Error(response.requestStatus.comment || ('OBS request failed (' + response.requestStatus.code + ').')));
          } else pending.resolve(response.responseData || {});
          return;
        }
        if (message.op === 5 && message.d?.eventType === 'StreamStateChanged') {
          this.emitState({ connected: true, streamActive: message.d.eventData?.outputActive === true });
        }
      });
      this.socket.addEventListener('error', () => finish(new Error('Could not reach OBS WebSocket. Check OBS is running and WebSocket is enabled.')));
      this.socket.addEventListener('close', (event) => {
        const wasIdentified = this.identified;
        this.identified = false;
        for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('OBS WebSocket disconnected.')); }
        this.pending.clear();
        this.emitState({ connected: false });
        if (!wasIdentified) finish(new Error(event?.code === 4009 ? 'OBS rejected the WebSocket password.' : 'OBS closed the WebSocket connection before identification completed.'));
      });
    }).finally(() => { this.connectPromise = null; });
    return this.connectPromise;
  }
  request(requestType, requestData = {}) {
    if (!this.identified || !this.socket) return Promise.reject(new Error('Connect to OBS before sending commands.'));
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('OBS did not respond to ' + requestType + ' in time.'));
      }, 10000);
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        this.socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }
  async getStreamStatus() {
    const response = await this.request('GetStreamStatus');
    return { connected: true, streamActive: response.outputActive === true, outputReconnecting: response.outputReconnecting === true };
  }
  async startStream() { await this.request('StartStream'); return this.getStreamStatus(); }
  async stopStream() { await this.request('StopStream'); return this.getStreamStatus(); }
  async getScenes() { const result = await this.request('GetSceneList'); return { scenes: Array.isArray(result.scenes) ? result.scenes : [], currentProgramSceneName: result.currentProgramSceneName || '' }; }
  async setScene(sceneName) { await this.request('SetCurrentProgramScene', { sceneName: String(sceneName || '') }); return this.getScenes(); }
  async setStreamServiceSettings(server, key) {
    await this.request('SetStreamServiceSettings', {
      streamServiceType: 'rtmp_custom',
      streamServiceSettings: { server: String(server), key: String(key), use_auth: false },
      save: true
    });
    return { configured: true };
  }
  disconnect() {
    this.identified = false;
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      try { socket.close(); } catch { /* already closed */ }
    }
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('OBS WebSocket disconnected.')); }
    this.pending.clear();
    this.emitState({ connected: false });
    return { connected: false };
  }
}

function validateRtmpServerUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (!['rtmp:', 'rtmps:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) return null;
    if (url.port && (!Number.isInteger(Number(url.port)) || Number(url.port) < 1 || Number(url.port) > 65535)) return null;
    return url.toString();
  } catch { return null; }
}

function isPrivateIPv4(host) {
  if (host === 'localhost') return true;
  const parts = String(host || '').split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

module.exports = { ObsWebSocketClient, makeAuthentication, isPrivateIPv4, validateRtmpServerUrl };
