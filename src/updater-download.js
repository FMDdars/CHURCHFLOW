'use strict';

async function runDownloadWithRetry(options) {
  const {
    downloadUpdate,
    CancellationToken,
    publishState,
    onAttemptStart = () => {},
    getLastProgressAt,
    targetVersion,
    delays = [0, 2000, 5000],
    stallTimeoutMs = 45000,
    watchdogIntervalMs = 5000,
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval
  } = options || {};

  if (typeof downloadUpdate !== 'function' || typeof CancellationToken !== 'function' || typeof publishState !== 'function') {
    throw new TypeError('downloadUpdate, CancellationToken and publishState are required.');
  }
  if (!Array.isArray(delays) || delays.length === 0) throw new TypeError('At least one retry delay is required.');

  let lastError;
  let lastProgressAt = now();
  const readLastProgressAt = typeof getLastProgressAt === 'function' ? getLastProgressAt : () => lastProgressAt;

  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) await sleep(delays[attempt]);
    lastProgressAt = now();
    onAttemptStart({ attempt: attempt + 1, maxAttempts: delays.length, targetVersion });

    publishState('downloading', {
      version: targetVersion,
      attempt: attempt + 1,
      maxAttempts: delays.length,
      percent: 0,
      transferred: 0,
      total: 0
    });

    const cancellationToken = new CancellationToken();
    let watchdog;
    try {
      const downloadPromise = Promise.resolve().then(() => downloadUpdate(cancellationToken));
      const stalledPromise = new Promise((resolve, reject) => {
        watchdog = setIntervalFn(() => {
          if (now() - readLastProgressAt() < stallTimeoutMs) return;
          clearIntervalFn(watchdog);
          watchdog = null;
          cancellationToken.cancel();
          reject(new Error(`The update download stopped receiving data for ${Math.round(stallTimeoutMs / 1000)} seconds.`));
        }, watchdogIntervalMs);
      });
      await Promise.race([downloadPromise, stalledPromise]);
      return;
    } catch (error) {
      lastError = error;
      if (attempt === delays.length - 1) break;
      publishState('download-retrying', {
        version: targetVersion,
        attempt: attempt + 1,
        maxAttempts: delays.length,
        message: error?.message || 'The connection was interrupted. Retrying…'
      });
    } finally {
      if (watchdog) clearIntervalFn(watchdog);
      cancellationToken.dispose?.();
    }
  }

  publishState('download-error', {
    version: targetVersion,
    message: lastError?.message || 'The download was interrupted. Check your connection and retry.'
  });
  throw lastError || new Error('The update download failed.');
}

module.exports = { runDownloadWithRetry };
