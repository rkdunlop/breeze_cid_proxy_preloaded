const axios = require('axios');
const rateLimit = require('axios-rate-limit');
const { env } = require('../src/config/env');

if (!env.BREEZE_SUBDOMAIN || !env.BREEZE_API_KEY) {
  throw new Error('Missing Breeze config. Set BREEZE_SUBDOMAIN and BREEZE_API_KEY in .env');
}

const breezeClient = rateLimit(
  axios.create({
    baseURL: `https://${env.BREEZE_SUBDOMAIN}.breezechms.com/api`,
    headers: { 'Api-Key': env.BREEZE_API_KEY },
    timeout: 60000,
  }),
  {
    maxRequests: 1,
    perMilliseconds: 3500,
  },
);

module.exports = breezeClient;
