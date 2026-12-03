const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const streams = new Map();
const enabled = process.env.NODE_ENV !== 'test';

if (enabled && !fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

const getStream = (fileName) => {
  if (!streams.has(fileName)) {
    streams.set(fileName, fs.createWriteStream(path.join(LOG_DIR, fileName), { flags: 'a' }));
  }
  return streams.get(fileName);
};

const write = (fileName, line) => {
  if (!enabled) return;
  getStream(fileName).write(`${new Date().toISOString()} ${line}\n`);
};

const closeAll = () => {
  streams.forEach((stream) => stream.end());
  streams.clear();
};

module.exports = { write, closeAll, LOG_DIR };
