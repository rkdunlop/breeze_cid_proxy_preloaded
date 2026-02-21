const fs = require('fs');

function createPreloadLifecycleService({
  cache,
  cacheFile,
  getDirectoryPeople,
  getPersonDetailsObject,
  normalizePhone,
  phoneKeys,
}) {
  let refreshInProgress = false;
  let lastPreloadAt = null;
  let lastPreloadError = null;
  let isReady = false;
  let isFirstStarup = true;

  function loadCacheFromDisk() {
    try {
      if (!fs.existsSync(cacheFile)) return false;

      const raw = fs.readFileSync(cacheFile, 'utf8');
      const data = JSON.parse(raw);

      if (typeof data !== 'object' || !data.entries) {
        throw new Error('Invalid cache format');
      }

      cache.clear();
      for (const [phone, entry] of Object.entries(data.entries)) {
        cache.set(phone, entry);
      }

      lastPreloadAt = new Date(data.savedAt);
      isReady = cache.size() > 0;

      console.log(`Loaded ${cache.size()} entries from disk cache`);
      return true;
    } catch (err) {
      console.log('Failed to load disk cache:', err.message);
      return false;
    }
  }

  function saveCacheToDisk() {
    try {
      const tmpFile = `${cacheFile}.tmp`;

      const payload = {
        savedAt: new Date().toISOString(),
        entries: cache.entries(),
      };

      fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2));
      fs.renameSync(tmpFile, cacheFile);

      console.log(`Saved ${cache.size()} entries to disk cache`);
    } catch (err) {
      console.error('Failed to save disk cache:', err.message);
    }
  }

  async function preloadPeople() {
    if (refreshInProgress) {
      console.log('Refresh already in progress, skipping');
      return;
    }

    refreshInProgress = true;

    try {
      console.log('Preloading Breeze contacts...');

      const data = await getDirectoryPeople();
      let count = 0;

      for (const person of data) {
        const name = `${person.first_name || ''} ${person.last_name || ''}`.trim();
        const details = getPersonDetailsObject(person);

        const phones = new Set();

        for (const key of phoneKeys) {
          const phone = normalizePhone(details[key]);
          if (phone) phones.add(phone);
        }

        for (const phone of phones) {
          cache.set(phone, { name, personId: person.id });
          count++;
        }
      }

      if (cache.size() === 0) {
        throw new Error('Cache empty after preload');
      }

      saveCacheToDisk();

      console.log(`Cached ${count} phone numbers from Breeze.`);
      lastPreloadAt = new Date();
      lastPreloadError = null;
      isReady = cache.size() > 0;

      isFirstStarup = false;
    } catch (err) {
      console.error('Failed to preload Breeze contacts:', err.message);
      lastPreloadError = err.message;
      isReady = false;

      if (isFirstStarup) {
        console.error('Startup preload failed - exiting for PM2 restart');
        process.exit(1);
      }
    } finally {
      refreshInProgress = false;
    }
  }

  function getHealthState() {
    return {
      status: lastPreloadError ? 'degraded' : 'ok',
      cacheSize: cache.size(),
      lastPreloadAt,
      refreshInProgress,
      error: lastPreloadError,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  function getReadyState() {
    return {
      isReady,
      cacheSize: cache.size(),
      lastPreloadAt,
    };
  }

  return {
    loadCacheFromDisk,
    saveCacheToDisk,
    preloadPeople,
    getHealthState,
    getReadyState,
  };
}

module.exports = createPreloadLifecycleService;
