const express = require('express');

function createCidRoutes({ normalizePhone, cache }) {
  const router = express.Router();

  router.get('/lookup/:number', (req, res) => {
    const phone = normalizePhone(req.params.number || '');
    if (!phone) return res.status(400).json({ error: 'Invalid phone number' });

    const entry = cache.get(phone);
    if (entry) {
      return res.type('text/plain').send(entry.name);
    }

    return res.status(404).json({ error: 'No match found' });
  });

  return router;
}

module.exports = createCidRoutes;
