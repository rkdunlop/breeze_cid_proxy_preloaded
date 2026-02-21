const express = require('express');

function createAddressRoutes({
  fetchAddressByInput,
  resolvePersonIdByInput,
  processAddressUpdate,
  validateFilterJson,
  normalizePageValue,
  listPeople,
  getPersonDetailsObject,
  extractAddress,
  validateBulkArray,
  MAX_BULK_ITEMS,
}) {
  const router = express.Router();

  async function handleBulkAddressGet(req, res, source) {
    try {
      const payload =
        source === 'query'
          ? {
              filterJson: req.query?.filterJson ? JSON.parse(req.query.filterJson) : null,
              limit: req.query?.limit,
              offset: req.query?.offset,
            }
          : req.body || {};

      const { items, filterJson } = payload;
      const results = [];

      if (filterJson) {
        validateFilterJson(filterJson);
        const limit = normalizePageValue(payload?.limit, 0);
        const offset = normalizePageValue(payload?.offset, 0);

        const people = await listPeople({ details: 1, filterJson, limit, offset });
        if (people.length > MAX_BULK_ITEMS && limit === 0) {
          return res.status(400).json({
            error: 'Filtered result exceeds ' + MAX_BULK_ITEMS + ' people. Use limit/offset to batch.',
          });
        }

        for (const person of people) {
          const personId = String(person.id);
          const details = getPersonDetailsObject(person);

          results.push({
            ok: true,
            input: { personId },
            result: {
              personId,
              phone: null,
              address: extractAddress(details),
              details,
            },
          });
        }
      } else if (Array.isArray(items)) {
        validateBulkArray(items, 'items');

        for (const item of items) {
          try {
            const result = await fetchAddressByInput(item || {});
            results.push({ ok: true, input: item, result });
          } catch (err) {
            results.push({ ok: false, input: item, error: err.message });
          }
        }
      } else {
        const limit = normalizePageValue(payload?.limit, 0);
        const offset = normalizePageValue(payload?.offset, 0);

        if (limit > 0 || offset > 0) {
          const effectiveLimit = limit > 0 ? limit : 50;
          const people = await listPeople({ details: 1, limit: effectiveLimit, offset });

          for (const person of people) {
            const personId = String(person.id);
            const details = getPersonDetailsObject(person);

            results.push({
              ok: true,
              input: { personId },
              result: {
                personId,
                phone: null,
                address: extractAddress(details),
                details,
              },
            });
          }
        } else {
          const pageSize = 50;
          let fullOffset = 0;

          while (true) {
            const people = await listPeople({ details: 1, limit: pageSize, offset: fullOffset });

            for (const person of people) {
              const personId = String(person.id);
              const details = getPersonDetailsObject(person);

              results.push({
                ok: true,
                input: { personId },
                result: {
                  personId,
                  phone: null,
                  address: extractAddress(details),
                  details,
                },
              });
            }

            if (people.length < pageSize) break;
            fullOffset += pageSize;
          }
        }
      }

      const successCount = results.filter((r) => r.ok).length;
      return res.json({
        total: results.length,
        successCount,
        failureCount: results.length - successCount,
        results,
      });
    } catch (err) {
      if (
        err.message.includes('items') ||
        err.message.includes('filterJson') ||
        err.message.includes('limit/offset')
      ) {
        return res.status(400).json({ error: err.message });
      }

      if (err instanceof SyntaxError) {
        return res.status(400).json({ error: 'filterJson query value must be valid JSON' });
      }

      return res
        .status(502)
        .json({ error: 'Failed to process bulk address fetch', detail: err.message });
    }
  }

  router.get('/address/:number', async (req, res) => {
    try {
      const result = await fetchAddressByInput({ phone: req.params.number || '' });
      return res.json(result);
    } catch (err) {
      if (err.message === 'Invalid phone number') {
        return res.status(400).json({ error: err.message });
      }

      if (err.message === 'No matching person found for phone number') {
        return res.status(404).json({ error: err.message });
      }

      return res
        .status(502)
        .json({ error: 'Failed to fetch address from Breeze', detail: err.message });
    }
  });

  router.get('/breeze/people/:personId/address', async (req, res) => {
    try {
      const personId = req.params.personId;
      if (!personId) return res.status(400).json({ error: 'personId is required' });

      const result = await fetchAddressByInput({ personId });
      return res.json(result);
    } catch (err) {
      return res
        .status(502)
        .json({ error: 'Failed to fetch address from Breeze', detail: err.message });
    }
  });

  router.get('/address/bulk/get', async (req, res) => handleBulkAddressGet(req, res, 'query'));
  router.post('/address/bulk/get', async (req, res) => handleBulkAddressGet(req, res, 'body'));

  router.put('/breeze/people/:personId/address', async (req, res) => {
    try {
      const personId = req.params.personId;
      if (!personId) return res.status(400).json({ error: 'personId is required' });

      const result = await processAddressUpdate(personId, req.body);
      return res.json(result);
    } catch (err) {
      if (
        err.message.startsWith('Provide either') ||
        err.message.startsWith('No address fields') ||
        err.message.startsWith('Invalid value')
      ) {
        return res.status(400).json({ error: err.message });
      }

      return res
        .status(502)
        .json({ error: 'Failed to update address in Breeze', detail: err.message });
    }
  });

  router.put('/address/:number', async (req, res) => {
    try {
      const personId = await resolvePersonIdByInput({ phone: req.params.number || '' });
      const result = await processAddressUpdate(personId, req.body);
      return res.json(result);
    } catch (err) {
      if (err.message === 'Invalid phone number') {
        return res.status(400).json({ error: err.message });
      }

      if (err.message === 'No matching person found for phone number') {
        return res.status(404).json({ error: err.message });
      }

      if (
        err.message.startsWith('Provide either') ||
        err.message.startsWith('No address fields') ||
        err.message.startsWith('Invalid value')
      ) {
        return res.status(400).json({ error: err.message });
      }

      return res
        .status(502)
        .json({ error: 'Failed to update address in Breeze', detail: err.message });
    }
  });

  router.put('/address/bulk', async (req, res) => {
    try {
      const { updates, filterJson, fields, address } = req.body || {};
      const results = [];

      if (filterJson) {
        validateFilterJson(filterJson);
        const limit = normalizePageValue(req.body?.limit, 0);
        const offset = normalizePageValue(req.body?.offset, 0);

        if (!fields && !address) {
          return res.status(400).json({
            error: 'When using `filterJson`, provide shared `fields` or `address` payload for updates.',
          });
        }

        const people = await listPeople({ details: 0, filterJson, limit, offset });
        if (people.length > MAX_BULK_ITEMS && limit === 0) {
          return res.status(400).json({
            error: `Filtered result exceeds ${MAX_BULK_ITEMS} people. Use limit/offset to batch.`,
          });
        }

        for (const person of people) {
          const item = { personId: String(person.id), fields, address };
          try {
            const result = await processAddressUpdate(item.personId, item);
            results.push({ ok: true, input: item, result });
          } catch (err) {
            results.push({ ok: false, input: item, error: err.message });
          }
        }
      } else {
        validateBulkArray(updates, 'updates');

        for (const update of updates) {
          try {
            const personId = await resolvePersonIdByInput(update || {});
            const result = await processAddressUpdate(personId, update || {});
            results.push({ ok: true, input: update, result });
          } catch (err) {
            results.push({ ok: false, input: update, error: err.message });
          }
        }
      }

      const successCount = results.filter((r) => r.ok).length;
      return res.json({
        total: results.length,
        successCount,
        failureCount: results.length - successCount,
        results,
      });
    } catch (err) {
      if (
        err.message.includes('`updates`') ||
        err.message.includes('`filterJson`') ||
        err.message.includes('limit/offset')
      ) {
        return res.status(400).json({ error: err.message });
      }

      return res
        .status(502)
        .json({ error: 'Failed to process bulk address update', detail: err.message });
    }
  });

  return router;
}

module.exports = createAddressRoutes;
