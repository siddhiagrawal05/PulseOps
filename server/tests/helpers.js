const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY = '';
process.env.MONITOR_ENABLED = 'false';
process.env.SUPERVISOR_URL = 'http://127.0.0.1:4199';
process.env.HEAL_TOKEN = 'test-heal-token';
process.env.MONGO_URI = process.env.MONGO_URI_TEST || 'mongodb://127.0.0.1:27017/pulseops_test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';

const mongoose = require('mongoose');
const request = require('supertest');
const connectDB = require('../src/config/db');
const app = require('../src/app');
const { seed, DEMO_PASSWORD, DEMO_API_KEY } = require('../scripts/seedData');

async function setup() {
  await connectDB(process.env.MONGO_URI);
  await seed({ reset: true });
}

async function teardown() {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
}

async function login(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.body.message}`);
  return res.body.data.accessToken;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, { timeoutMs = 4000, intervalMs = 100 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = await check();
    if (result) return result;
    await sleep(intervalMs);
  }
  throw new Error('Condition not met in time');
}

module.exports = { app, request, setup, teardown, login, waitFor, DEMO_API_KEY };
