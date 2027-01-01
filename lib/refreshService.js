'use strict';
const { candidate } = require('./cache');
const safeCodes = new Set(['INVALID_PAYLOAD','EMPTY','SHRINK_GUARD']);
function classify(err) {
  if (safeCodes.has(err?.code)) return err.code;
  if (err?.response?.status === 429) return 'RATE_LIMITED';
  if ([401,403].includes(err?.response?.status)) return 'UPSTREAM_AUTH';
  if (err?.response?.status) return 'UPSTREAM_HTTP';
  if (['ECONNABORTED','ETIMEDOUT'].includes(err?.code)) return 'TIMEOUT';
  return 'NETWORK';
}
const iso = (n) => n == null ? null : new Date(n).toISOString();

function createService({ settings, store, fetchPeople, log = () => {}, now = Date.now, random = Math.random,
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let snapshot = null, source = null, lastAttempt = null, lastApiSuccess = null, lastPersisted = null;
  let lastError = null, persistence = 'unknown', failures = 0, active = null, controller = null, timer = null;
  let nextAttempt = null, stopped = false;
  let diskTimer = null, diskActive = null;
  function state() {
    const age = snapshot ? Math.max(0, now() - snapshot.sourceFetchedAt) : null;
    const usable = age !== null && age < settings.maxAgeMs;
    const fresh = usable && age <= settings.freshMs && !lastError && !snapshot.legacy && !source?.includes('backup');
    const status = !snapshot && !lastError ? 'starting' :
      !fresh || persistence === 'failed' || persistence === 'recovered' ? 'degraded' : 'ok';
    return { status, state: fresh ? 'fresh' : usable ? 'stale' : snapshot ? 'expired' : 'unavailable',
      usable, fresh, cacheSize: usable ? Object.keys(snapshot.entries).length : 0,
      lastPreloadAt: iso(snapshot?.sourceFetchedAt), refreshInProgress: active !== null,
      error: lastError || (persistence === 'failed' ? 'DISK_WRITE' : null), cacheAgeSeconds: age == null ? null : Math.floor(age/1000),
      snapshotSource: source, lastAttemptAt: iso(lastAttempt), lastApiSuccessAt: iso(lastApiSuccess),
      lastPersistedAt: iso(lastPersisted), consecutiveFailures: failures, nextAttemptAt: iso(nextAttempt),
      persistenceStatus: persistence };
  }
  function lookup(phone) {
    const current = state();
    if (!current.usable) return { outcome: 'unavailable' };
    const entry = snapshot.entries[phone];
    if (entry) return { outcome: 'hit', name: entry.name };
    return { outcome: current.fresh ? 'miss' : 'unavailable' };
  }
  function schedule(delay) {
    if (timer) clearTimer(timer);
    if (stopped) return;
    nextAttempt = now() + delay;
    timer = setTimer(() => { timer = null; nextAttempt = null; void refresh('scheduled'); }, delay);
    timer?.unref?.();
  }
  async function restore() {
    try {
      const loaded = await store.load();
      snapshot = loaded.snapshot;
      source = loaded.source;
      if (snapshot) lastPersisted = snapshot.persistedAt ?? snapshot.sourceFetchedAt;
      persistence = loaded.primaryInvalid || source?.includes('backup') ? 'recovered' : snapshot ? 'ok' : 'unknown';
      log('info', 'cache_restore', { source, cacheSize: state().cacheSize, persistence });
    } catch {
      persistence = 'failed'; log('error','cache_restore_failed',{ error:'DISK_READ' });
    }
  }
  function cancelDiskRetry() {
    if (diskTimer) clearTimer(diskTimer);
    diskTimer = null;
  }
  function retryDisk() {
    cancelDiskRetry();
    if (stopped || !snapshot || persistence !== 'failed') return;
    diskTimer = setTimer(() => {
      diskTimer = null;
      if (stopped) return;
      if (active || diskActive) { retryDisk(); return; }
      const target = snapshot;
      diskActive = Promise.resolve().then(async () => {
        try {
          await store.save(target);
          lastPersisted = now(); persistence = 'ok';
          log('info','cache_persist_recovered',{});
        } catch {
          persistence = 'failed';
          log('error','cache_persist_failed',{error:'DISK_WRITE'});
        } finally {
          diskActive = null; retryDisk();
        }
      });
    },60000);
    diskTimer?.unref?.();
  }
  function refresh(trigger = 'manual') {
    if (stopped) return Promise.resolve({ outcome: 'unavailable' });
    if (active) return Promise.resolve({ outcome: 'busy' });
    if (timer) clearTimer(timer);
    timer = null; nextAttempt = null;
    controller = new AbortController();
    const start = now(); lastAttempt = start;
    log('info', 'refresh_start', { trigger });
    active = Promise.resolve().then(async () => {
      let delay = settings.refreshMs;
      try {
        const data = await fetchPeople(controller.signal);
        if (stopped) return { outcome: 'unavailable' };
        const next = candidate(data, now(), snapshot ? Object.keys(snapshot.entries).length : 0, settings.shrinkFraction);
        cancelDiskRetry();
        if (diskActive) await diskActive;
        if (stopped) return { outcome: 'unavailable' };
        cancelDiskRetry();
        snapshot = next; source = 'api'; lastApiSuccess = next.sourceFetchedAt; lastError = null; failures = 0;
        try {
          await store.save(next);
          lastPersisted = now(); persistence = 'ok';
        } catch {
          persistence = 'failed';
          log('error','cache_persist_failed',{ error:'DISK_WRITE' });
          retryDisk();
        }
        const result = { outcome: 'success', persisted: persistence === 'ok', ...next.counts };
        log('info','refresh_complete',{ trigger, durationMs: Math.max(0,now()-start), ...result });
        return result;
      } catch (err) {
        if (stopped) return { outcome: 'unavailable' };
        lastError = classify(err); failures++;
        delay = Math.min(900000, [60000,120000,300000,600000,900000][Math.min(failures-1,4)] * (1 + random()*0.15));
        if (lastError === 'RATE_LIMITED') {
          const header = err.response?.headers?.['retry-after'];
          const seconds = Number(header);
          const retry = header == null ? 0 : Number.isFinite(seconds) ? seconds*1000 : Date.parse(header)-now();
          if (Number.isFinite(retry)) delay = Math.min(3600000, Math.max(delay,retry));
        }
        log('error','refresh_failed',{ trigger, error:lastError, durationMs: Math.max(0,now()-start), consecutiveFailures:failures, retryMs:delay });
        return { outcome: 'failure', error: lastError };
      } finally {
        active = null; controller = null; schedule(delay);
      }
    });
    return active;
  }
  async function stop() {
    stopped = true;
    cancelDiskRetry();
    if (timer) clearTimer(timer);
    timer = null; nextAttempt = null;
    controller?.abort();
    if (active) await active;
    if (diskActive) await diskActive;
  }
  return { state, lookup, restore, refresh, stop, inspect: () => state().usable ? snapshot.entries : {} };
}
module.exports = { createService };
