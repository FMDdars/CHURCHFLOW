'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { ObsWebSocketClient, makeAuthentication, isPrivateIPv4, validateRtmpServerUrl } = require('../src/obs-websocket-client');

const password = 'churchflow-test';
const salt = 'obs-salt';
const challenge = 'obs-challenge';
const secret = crypto.createHash('sha256').update(password + salt).digest('base64');
const expected = crypto.createHash('sha256').update(secret + challenge).digest('base64');
assert.equal(makeAuthentication(password, salt, challenge), expected);
assert.equal(isPrivateIPv4('127.0.0.1'), true);
assert.equal(isPrivateIPv4('192.168.1.20'), true);
assert.equal(isPrivateIPv4('10.0.0.5'), true);
assert.equal(isPrivateIPv4('172.20.1.8'), true);
assert.equal(isPrivateIPv4('8.8.8.8'), false);
assert.equal(isPrivateIPv4('172.32.0.1'), false);
assert.equal(isPrivateIPv4('obs.example.com'), false);
assert.equal(validateRtmpServerUrl('rtmp://stream.example/live'), 'rtmp://stream.example/live');
assert.equal(validateRtmpServerUrl('rtmps://stream.example:443/live'), 'rtmps://stream.example:443/live');
assert.equal(validateRtmpServerUrl('https://stream.example/live'), null);
assert.equal(validateRtmpServerUrl('rtmp://user:secret@stream.example/live'), null);

class MockSocket {
  constructor() {
    this.listeners = new Map();
    queueMicrotask(() => this.emit('message', { data: JSON.stringify({ op: 0, d: { rpcVersion: 1, authentication: { salt, challenge } } }) }));
  }
  addEventListener(type, callback) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(callback); }
  emit(type, event) { for (const callback of this.listeners.get(type) || []) callback(event); }
  send(raw) {
    const message = JSON.parse(raw);
    if (message.op === 1) {
      assert.equal(message.d.authentication, expected);
      queueMicrotask(() => this.emit('message', { data: JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }) }));
    } else if (message.op === 6) {
      if (message.d.requestType === 'SetStreamServiceSettings') {
        assert.equal(message.d.requestData.streamServiceType, 'rtmp_custom');
        assert.equal(message.d.requestData.streamServiceSettings.key, 'test-stream-key');
      }
      const responseData = message.d.requestType === 'GetStreamStatus' ? { outputActive: true, outputReconnecting: false } : {};
      queueMicrotask(() => this.emit('message', { data: JSON.stringify({ op: 7, d: { requestType: message.d.requestType, requestId: message.d.requestId, requestStatus: { result: true, code: 100 }, responseData } }) }));
    }
  }
  close() { queueMicrotask(() => this.emit('close', { code: 1000 })); }
}
(async () => {
  const client = new ObsWebSocketClient({ host: '127.0.0.1', port: 4455, password, WebSocketImpl: MockSocket });
  await client.connect();
  const status = await client.getStreamStatus();
  assert.deepEqual(status, { connected: true, streamActive: true, outputReconnecting: false });
  await client.startStream();
  await client.setStreamServiceSettings('rtmp://stream.example/live', 'test-stream-key');
  client.disconnect();
  console.log('OBS WebSocket protocol checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
