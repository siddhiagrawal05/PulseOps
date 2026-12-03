const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const required = ['MONGO_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const missing = required.filter((key) => !process.env[key]);

if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  console.error('Copy server/.env.example to server/.env and fill in the values.');
  process.exit(1);
}

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
    refreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  },
  healToken: process.env.HEAL_TOKEN || 'pulseops-heal-token',
  supervisorUrl: process.env.SUPERVISOR_URL || 'http://localhost:4100',
  startDemoServices: process.env.START_DEMO_SERVICES === 'true',
  monitorEnabled: process.env.MONITOR_ENABLED !== 'false',
  autoSeed: process.env.AUTO_SEED !== 'false',
  timezone: process.env.TIMEZONE || 'Asia/Kolkata',
  get allowRegistration() {
    return process.env.ALLOW_REGISTRATION !== 'false';
  },
};
