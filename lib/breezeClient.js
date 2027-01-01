'use strict';
const axios = require('axios');
const rateLimit = require('axios-rate-limit');

function createBreezeClient({ subdomain, apiKey }) {
  const client = rateLimit(axios.create({
    baseURL: `https://${subdomain}.breezechms.com/api`,
    headers: { 'Api-Key': apiKey },
    timeout: 60000,
    maxRedirects: 0,
    maxContentLength: 20 * 1024 * 1024,
  }), { maxRequests: 1, perMilliseconds: 3500 });
  const filter = encodeURIComponent(JSON.stringify({ 883493060: '*' }));
  return async (signal) => {
    const { data } = await client.get(`/people?details=1&filter_json=${filter}`, { signal });
    return data;
  };
}
module.exports = { createBreezeClient };
