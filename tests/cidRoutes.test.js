const express = require('express');
const request = require('supertest');
const createCidRoutes = require('../src/routes/cidRoutes');

function makeApp(overrides = {}) {
  const normalizePhone = jest.fn((input) => String(input).replace(/\D/g, '') || null);
  const cache = { get: jest.fn() };

  const deps = {
    normalizePhone,
    cache,
    ...overrides,
  };

  const app = express();
  app.use(createCidRoutes(deps));

  return { app, deps };
}

test('GET /lookup/:number returns 400 when number is invalid', async () => {
  const { app, deps } = makeApp({
    normalizePhone: jest.fn(() => null),
  });

  const res = await request(app).get('/lookup/not-a-number');

  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: 'Invalid phone number' });
  expect(deps.normalizePhone).toHaveBeenCalledWith('not-a-number');
});

test('GET /lookup/:number returns caller name as plain text when cache has a match', async () => {
  const { app, deps } = makeApp({
    normalizePhone: jest.fn(() => '15551234567'),
    cache: { get: jest.fn(() => ({ name: 'Ada Lovelace', personId: 42 })) },
  });

  const res = await request(app).get('/lookup/(555)-123-4567');

  expect(res.status).toBe(200);
  expect(res.text).toBe('Ada Lovelace');
  expect(res.headers['content-type']).toContain('text/plain');
  expect(deps.cache.get).toHaveBeenCalledWith('15551234567');
});

test('GET /lookup/:number returns 404 when cache has no match', async () => {
  const { app, deps } = makeApp({
    normalizePhone: jest.fn(() => '15551234567'),
    cache: { get: jest.fn(() => undefined) },
  });

  const res = await request(app).get('/lookup/5551234567');

  expect(res.status).toBe(404);
  expect(res.body).toEqual({ error: 'No match found' });
  expect(deps.cache.get).toHaveBeenCalledWith('15551234567');
});
