const express = require('express');
const request = require('supertest');
const createAddressRoutes = require('../src/routes/addressRoutes');

function makeApp(overrides = {}) {
  const app = express();
  app.use(express.json());

  const deps = {
    fetchAddressByInput: jest.fn(),
    resolvePersonIdByInput: jest.fn(),
    processAddressUpdate: jest.fn(),
    validateFilterJson: jest.fn(),
    normalizePageValue: jest.fn((v, d) => (v == null ? d : Number(v))),
    listPeople: jest.fn(),
    getPersonDetailsObject: jest.fn((p) => p.details || {}),
    extractAddress: jest.fn(() => ({ city: 'X' })),
    validateBulkArray: jest.fn(),
    MAX_BULK_ITEMS: 100,
    ...overrides,
  };

  app.use(createAddressRoutes(deps));
  return { app, deps };
}

test('GET /address/:number returns 400 on invalid phone', async () => {
  const { app, deps } = makeApp({
    fetchAddressByInput: jest.fn().mockRejectedValue(new Error('Invalid phone number')),
  });

  const res = await request(app).get('/address/abc');
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('Invalid phone number');
  expect(deps.fetchAddressByInput).toHaveBeenCalled();
});
