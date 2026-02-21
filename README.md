# Breeze CID Proxy

Express proxy service for Breeze ChMS that provides:
- Caller ID lookup by phone number
- Address lookup/update endpoints
- Bulk address operations
- In-memory + disk-backed phone cache preload lifecycle

## Requirements
- Node.js 18+
- npm
- Breeze ChMS API key and subdomain

## Setup
1. Install dependencies:

```bash
npm install
```

2. Create `.env` in the project root:

```env
PORT=3000
BREEZE_SUBDOMAIN=your_subdomain
BREEZE_API_KEY=your_api_key
```

3. Start the server:

```bash
npm start
```

The service starts on `PORT` (default `3000`).

## Scripts
- `npm start` - run API server
- `npm test` - run unit tests
- `npm run test:watch` - run tests in watch mode

## How It Works
- On startup, the app tries to load `cache.json` from disk.
- If no disk cache exists, it preloads people from Breeze and caches phone -> `{ name, personId }`.
- Cache entries have a 24-hour TTL in memory.
- A full refresh runs every 6 hours.
- If the first startup preload fails, process exits so PM2/system supervisor can restart.

## API Endpoints

### CID
- `GET /lookup/:number`
  - `200 text/plain` caller name when matched
  - `400` invalid number
  - `404` no match

Example:

```bash
curl http://localhost:3000/lookup/5551234567
```

### Address Read
- `GET /address/:number` - lookup person by phone, then return address/details
- `GET /breeze/people/:personId/address` - lookup by personId
- `GET /address/bulk/get` - bulk fetch by query parameters
- `POST /address/bulk/get` - bulk fetch by JSON body

`POST /address/bulk/get` body options:
- `{ "items": [{ "phone": "5551234567" }, { "personId": "123" }] }`
- `{ "filterJson": { "883493060": "*" }, "limit": 50, "offset": 0 }`
- `{ "limit": 50, "offset": 0 }` (paged full directory)

### Address Update
- `PUT /address/:number` - resolve by phone and update
- `PUT /breeze/people/:personId/address` - update by personId
- `PUT /address/bulk` - bulk updates via `updates` array or `filterJson`

Single update payload requires either:
- `fields` (raw Breeze `fields_json` object), or
- `address` (canonical keys):
  - `address1`, `address2`, `city`, `state`, `postalCode`, `country`

Example:

```bash
curl -X PUT http://localhost:3000/breeze/people/123/address \
  -H "Content-Type: application/json" \
  -d '{
    "address": {
      "address1": "123 Main St",
      "city": "Nashville",
      "state": "TN",
      "postalCode": "37201"
    }
  }'
```

### System
- `GET /cache` - current active cache entries
- `POST /refresh` - force preload refresh
- `GET /health` - service health details
- `GET /ready` - readiness probe (`503` until ready)

## Testing
Tests are in `tests/` and use Jest + Supertest.

Run all tests:

```bash
npm test
```

Run one file:

```bash
npx jest tests/cidRoutes.test.js
```

## Security Notes
- Never commit `.env` or real API keys.
- `cache.json` can contain personally identifiable info (names/phone mappings). Keep it private.
- `.gitignore` already excludes `.env*`, `cache.json`, and test coverage artifacts.

## Development Workflow

Typical feature flow:

```bash
git switch -c feature/short-description
npm test
git add .
git commit -m "type(scope): short summary"
git push -u origin feature/short-description
```

Useful checks before push:

```bash
git status --short
npm test
```

If your branch is already created:

```bash
git switch <branch-name>
```
