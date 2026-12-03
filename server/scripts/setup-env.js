const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const example = path.join(root, '.env.example');
const target = path.join(root, '.env');

if (fs.existsSync(target)) {
  console.log('server/.env already exists, leaving it unchanged.');
} else if (fs.existsSync(example)) {
  fs.copyFileSync(example, target);
  console.log('Created server/.env from .env.example');
}
