'use strict';

function describeDownloadFailure(error) {
  const message = String(error?.message || error || 'Unknown download error');
  const causeCode = String(error?.cause?.code || error?.code || '').trim();
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ERR_NETWORK|socket hang up|network/i.test(message) || causeCode) {
    const code = causeCode ? ` (${causeCode})` : '';
    return `The connection to the ChurchFlow update server was interrupted${code}. ChurchFlow retried the download but could not complete it. Check your internet connection and try again. Your installed version has not been changed.`;
  }
  return message;
}

async function runDownloadWithRetry(options) {
  const {
    downloadUpdate,
    CancellationToken,
    publishState,
    onAttemptStart = () => {},
    getLastProgressAt,
    targetVersion,
    delays = [0, 3000, 8000, 15000, 25000],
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
        message: describeDownloadFailure(error)
      });
    } finally {
      if (watchdog) clearIntervalFn(watchdog);
      cancellationToken.dispose?.();
    }
  }

  publishState('download-error', {
    version: targetVersion,
    message: describeDownloadFailure(lastError || new Error('The update download failed.'))
  });
  throw lastError || new Error('The update download failed.');
}

module.exports = { runDownloadWithRetry, describeDownloadFailure };
