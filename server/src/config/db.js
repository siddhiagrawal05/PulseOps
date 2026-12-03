const mongoose = require('mongoose');
const config = require('./env');

async function connectDB(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  if (config.env !== 'test') {
    console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
  }
  return mongoose.connection;
}

module.exports = connectDB;
