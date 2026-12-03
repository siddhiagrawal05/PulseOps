const crypto = require('crypto');

const generateApiKey = () => `po_live_${crypto.randomBytes(24).toString('hex')}`;

const hashApiKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

const keyPrefix = (key) => `${key.slice(0, 12)}...`;

module.exports = { generateApiKey, hashApiKey, keyPrefix };
