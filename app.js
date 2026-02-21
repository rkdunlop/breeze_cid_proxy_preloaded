const path = require('path');
const express = require('express');

const cache = require('./lib/cache');
const { env } = require('./src/config/env');
const {
  listPeople,
  getDirectoryPeople,
  getPersonDetailsObject,
  getPersonDetails,
  updatePersonFields,
} = require('./src/services/breezePeopleService');
const createAddressService = require('./src/services/addressService');
const createPreloadLifecycleService = require('./src/services/preloadLifecycleService');

const createCidRoutes = require('./src/routes/cidRoutes');
const createAddressRoutes = require('./src/routes/addressRoutes');
const createSystemRoutes = require('./src/routes/systemRoutes');

const CACHE_FILE = path.join(__dirname, 'cache.json');
const app = express();

app.use(express.json());

const addressService = createAddressService({
  cache,
  getDirectoryPeople,
  getPersonDetailsObject,
  getPersonDetails,
  updatePersonFields,
});

const lifecycleService = createPreloadLifecycleService({
  cache,
  cacheFile: CACHE_FILE,
  getDirectoryPeople,
  getPersonDetailsObject,
  normalizePhone: addressService.normalizePhone,
  phoneKeys: addressService.PHONE_KEYS,
});

app.use(
  createCidRoutes({
    normalizePhone: addressService.normalizePhone,
    cache,
  })
);

app.use(
  createAddressRoutes({
    fetchAddressByInput: addressService.fetchAddressByInput,
    resolvePersonIdByInput: addressService.resolvePersonIdByInput,
    processAddressUpdate: addressService.processAddressUpdate,
    validateFilterJson: addressService.validateFilterJson,
    normalizePageValue: addressService.normalizePageValue,
    listPeople,
    getPersonDetailsObject,
    extractAddress: addressService.extractAddress,
    validateBulkArray: addressService.validateBulkArray,
    MAX_BULK_ITEMS: addressService.MAX_BULK_ITEMS,
  })
);

app.use(
  createSystemRoutes({
    cache,
    preloadPeople: lifecycleService.preloadPeople,
    getHealthState: lifecycleService.getHealthState,
    getReadyState: lifecycleService.getReadyState,
  })
);

const PORT = env.PORT;
app.listen(PORT, async () => {
  console.log(`Breeze CID Proxy starting on port ${PORT}`);

  const loadedFromDisk = lifecycleService.loadCacheFromDisk();

  if (!loadedFromDisk) {
    console.log('No disk cache found, loading from Breeze...');
  }

  await lifecycleService.preloadPeople();

  const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

  setInterval(() => {
    console.log('Auto-refresh triggered');
    lifecycleService.preloadPeople();
  }, REFRESH_INTERVAL_MS);

  console.log(`Breeze CID Proxy running on port ${PORT}`);
});
