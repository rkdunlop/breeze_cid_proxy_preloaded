const path = require('path');
const dotenv = require('dotenv');

function cleanEnvValue(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim().replace(/^['"]+|['"]+$/g, '');
}

dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });
dotenv.config({ path: path.join(__dirname, '..', '..', '..', '.env') });

const env = {
  PORT: Number(cleanEnvValue(process.env.PORT)) || 3000,
  BREEZE_SUBDOMAIN: cleanEnvValue(process.env.BREEZE_SUBDOMAIN),
  BREEZE_API_KEY: cleanEnvValue(process.env.BREEZE_API_KEY),
};

module.exports = { env, cleanEnvValue };
