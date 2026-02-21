const createAddressService = require('../src/services/addressService.js');

function makeService(overrides = {}) {
  return createAddressService({
    cache: { get: jest.fn(), set: jest.fn() },
    getDirectoryPeople: jest.fn(),
    getPersonDetailsObject: jest.fn(),
    getPersonDetails: jest.fn(),
    updatePersonFields: jest.fn(),
    ...overrides,
  });
}
test('normalizePhone strips punctuation and normalizes US number', () => {
  const svc = makeService();
  expect(svc.normalizePhone('(555) 123-4567')).toBe('15551234567');
});
test('validateBulkArray throws on empty array', () => {
  const svc = makeService();
  expect(() => svc.validateBulkArray([], 'updates')).toThrow('`updates` must be a non-empty array');
});
test('normalizePageValue rejects negative values', () => {
  const svc = makeService();
  expect(() => svc.normalizePageValue(-1, 0)).toThrow('limit/offset must be non-negative integers');
});
