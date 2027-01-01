'use strict';
const path = require('node:path');
const { HOUR, fault } = require('./cache');
function config(env = process.env) {
  const number = (key, fallback, min, max) => {
    const value = env[key] === undefined || env[key] === '' ? fallback : Number(env[key]);
    if (!Number.isFinite(value) || value < min || value > max) throw fault('INVALID_CONFIG_' + key);
    return value;
  };
  const subdomain = env.BREEZE_SUBDOMAIN;
  const apiKey = env.BREEZE_API_KEY;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(subdomain || '') || !apiKey || /[\r\n]/.test(apiKey)) throw fault('INVALID_BREEZE_CONFIG');
  const refreshMs = number('REFRESH_INTERVAL_HOURS', 6, 0.1, 24) * HOUR;
  const maxAgeMs = number('CACHE_MAX_AGE_HOURS', 24, 1, 168) * HOUR;
  const freshMs = refreshMs + number('CACHE_FRESH_GRACE_MINUTES', 15, 0, 120) * 60000;
  if (freshMs >= maxAgeMs) throw fault('INVALID_CACHE_AGES');
  const port = number('PORT', 3000, 1, 65535);
  if (!Number.isInteger(port)) throw fault('INVALID_CONFIG_PORT');
  const host = env.BIND_HOST || '0.0.0.0';
  if (!['0.0.0.0', '127.0.0.1', '::', '::1'].includes(host)) throw fault('INVALID_CONFIG_BIND_HOST');
  const adminToken = env.ADMIN_TOKEN || '';
  if (adminToken && (Buffer.byteLength(adminToken) < 32 || /\s/.test(adminToken))) throw fault('INVALID_CONFIG_ADMIN_TOKEN');
  return { subdomain, apiKey, port, host, refreshMs, freshMs, maxAgeMs,
    shrinkFraction: number('CACHE_MAX_SHRINK_FRACTION', .25, 0, 1),
    cacheFile: path.resolve(env.CACHE_FILE || path.join(__dirname, '..', 'cache.json')),
    adminToken, enableCacheInspection: env.ENABLE_CACHE_INSPECTION === 'true' };
}
module.exports = { config };
