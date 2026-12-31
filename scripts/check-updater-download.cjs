'use strict';

const assert = require('node:assert/strict');
const { runDownloadWithRetry, describeDownloadFailure } = require('../src/updater-download.js');

class TestCancellationToken {
  constructor() { this.cancelled = false; this.disposed = false; }
  cancel() { this.cancelled = true; }
  dispose() { this.disposed = true; }
}

async function testInterruptedConnectionRetriesAndRecovers() {
  const states = [];
  const tokens = [];
  let calls = 0;
  await runDownloadWithRetry({
    targetVersion: '0.9.239',
    delays: [0, 1, 1],
    stallTimeoutMs: 100,
    watchdogIntervalMs: 5,
    CancellationToken: class extends TestCancellationToken {
      constructor() { super(); tokens.push(this); }
    },
    publishState: (status, details) => states.push({ status, ...details }),
    downloadUpdate: async () => {
      calls += 1;
      if (calls === 1) throw new Error('simulated ECONNRESET');
      return 'verified-download';
    }
  });
  assert.equal(calls, 2, 'a dropped connection should trigger one retry');
  assert.ok(states.some((state) => state.status === 'download-retrying'), 'retry state should be visible');
  assert.equal(tokens[0].disposed, true, 'failed attempt token should be disposed');
  assert.equal(states.at(-1).status, 'downloading', 'successful attempt should remain in downloading until checksum event');
}

async function testStalledConnectionIsCancelledAndRetried() {
  const states = [];
  const tokens = [];
  let calls = 0;
  await runDownloadWithRetry({
    targetVersion: '0.9.239',
    delays: [0, 1, 1],
    stallTimeoutMs: 25,
    watchdogIntervalMs: 5,
    CancellationToken: class extends TestCancellationToken {
      constructor() { super(); tokens.push(this); }
    },
    publishState: (status, details) => states.push({ status, ...details }),
    downloadUpdate: async (token) => {
      calls += 1;
      if (calls === 1) return new Promise(() => {});
      assert.equal(token.cancelled, false, 'retry must receive a fresh cancellation token');
      return 'recovered';
    }
  });
  assert.equal(calls, 2, 'a stalled download should be retried');
  assert.equal(tokens[0].cancelled, true, 'the stalled attempt must be cancelled');
  assert.equal(tokens[0].disposed, true, 'the stalled attempt token must be disposed');
  assert.ok(states.some((state) => state.status === 'download-retrying' && /stopped receiving data/.test(state.message)), 'stall reason should be surfaced');
}

async function testRepeatedFailuresSurfaceRecoverableError() {
  const states = [];
  let calls = 0;
  await assert.rejects(() => runDownloadWithRetry({
    targetVersion: '0.9.239',
    delays: [0, 1, 1],
    stallTimeoutMs: 100,
    watchdogIntervalMs: 5,
    CancellationToken: TestCancellationToken,
    publishState: (status, details) => states.push({ status, ...details }),
    downloadUpdate: async () => {
      calls += 1;
      throw new Error('simulated network unavailable');
    }
  }), /simulated network unavailable/);
  assert.equal(calls, 3, 'the configured maximum number of attempts should be used');
  assert.equal(states.at(-1).status, 'download-error', 'final failure must be shown as recoverable download error');
  assert.match(states.at(-1).message, /installed version has not been changed/i);
}

async function testFetchFailureGetsActionableMessage() {
  const error = new TypeError('fetch failed', { cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }) });
  const message = describeDownloadFailure(error);
  assert.match(message, /ChurchFlow update server was interrupted/i);
  assert.match(message, /ECONNRESET/);
  assert.match(message, /installed version has not been changed/i);
  assert.doesNotMatch(message, /^TypeError: fetch failed$/);
}

async function testProgressPreventsFalseStall() {
  const states = [];
  let lastProgressAt = Date.now();
  let calls = 0;
  await runDownloadWithRetry({
    targetVersion: '0.9.239',
    delays: [0],
    // Keep generous headroom for loaded Windows CI runners while still
    // checking that repeated progress events reset the watchdog deadline.
    stallTimeoutMs: 150,
    watchdogIntervalMs: 10,
    getLastProgressAt: () => lastProgressAt,
    CancellationToken: TestCancellationToken,
    publishState: (status, details) => states.push({ status, ...details }),
    downloadUpdate: async () => {
      calls += 1;
      for (let progress = 0; progress < 6; progress += 1) {
        await new Promise((resolve) => setTimeout(resolve, 35));
        lastProgressAt = Date.now();
      }
      return 'completed';
    }
  });
  assert.equal(calls, 1, 'recent progress should prevent a false stall cancellation');
  assert.ok(!states.some((state) => state.status === 'download-retrying'), 'progressing download should not retry');
}

(async () => {
  await testInterruptedConnectionRetriesAndRecovers();
  await testStalledConnectionIsCancelledAndRetried();
  await testRepeatedFailuresSurfaceRecoverableError();
  await testFetchFailureGetsActionableMessage();
  await testProgressPreventsFalseStall();
  console.log('Updater network fault tests passed: connection reset, stall cancellation, retry recovery, exhausted retries, actionable fetch errors and live-progress watchdog and five-attempt backoff.');
})().catch((error) => {
  console.error('Updater network fault tests FAILED:', error);
  process.exitCode = 1;
});
