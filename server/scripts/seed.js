const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { User } = require('../src/models');
const { seed, DEMO_USERS, DEMO_PASSWORD, DEMO_API_KEY, DEMO_HEARTBEAT_TOKEN } = require('./seedData');

const args = process.argv.slice(2);
const reset = args.includes('--reset');

async function run() {
  await connectDB();

  if (!reset && (await User.estimatedDocumentCount()) > 0) {
    console.log('Database already has data. Run "npm run seed:reset" to wipe it and load fresh demo data.');
    await mongoose.connection.close();
    return;
  }

  console.log(reset ? 'Resetting database and loading demo data...' : 'Loading demo data...');
  await seed({ reset });

  console.log('\nDemo accounts (password for all: %s)', DEMO_PASSWORD);
  console.table(DEMO_USERS.map((u) => ({ role: u.role, name: u.name, email: u.email })));
  console.log(`PayFlow API integration key: ${DEMO_API_KEY}`);
  console.log(`Database Backup heartbeat URL: http://localhost:5000/api/heartbeat/${DEMO_HEARTBEAT_TOKEN}`);
  console.log('\nDone.');
  await mongoose.connection.close();
}

run().catch(async (err) => {
  console.error('Seeding failed:', err.message);
  await mongoose.connection.close();
  process.exit(1);
});
