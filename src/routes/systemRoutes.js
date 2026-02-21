const express = require('express');

function createSystemRoutes({ cache, preloadPeople, getHealthState, getReadyState }) {
  const router = express.Router();

  router.get('/cache', (req, res) => {
    return res.json(cache.entries());
  });

  router.post('/refresh', async (req, res) => {
    await preloadPeople();
    return res.json({ message: 'Cache refreshed' });
  });

  router.get('/health', (req, res) => {
    return res.json(getHealthState());
  });

  router.get('/ready', (req, res) => {
    const ready = getReadyState();
    if (!ready.isReady) {
      return res.status(503).json({
        status: 'not-ready',
        cacheSize: ready.cacheSize,
        lastPreloadAt: ready.lastPreloadAt,
      });
    }

    return res.json({
      status: 'ready',
      cacheSize: ready.cacheSize,
      lastPreloadAt: ready.lastPreloadAt,
    });
  });

  return router;
}

module.exports = createSystemRoutes;
