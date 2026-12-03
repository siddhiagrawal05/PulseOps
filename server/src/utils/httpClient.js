const http = require('http');
const https = require('https');

function request({ url, method = 'GET', headers = {}, body, timeoutMs = 5000 }) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch (err) {
      reject(new Error(`Invalid URL: ${url}`));
      return;
    }

    const transport = target.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : JSON.stringify(body);
    const started = Date.now();

    const req = transport.request(
      target,
      {
        method,
        headers: {
          'User-Agent': 'PulseOps-Monitor/1.0',
          ...(payload && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            body: Buffer.concat(chunks).toString('utf8'),
            responseTimeMs: Date.now() - started,
          });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timed out after ${timeoutMs}ms`));
    });

    req.on('error', (err) => {
      const friendly = {
        ECONNREFUSED: 'Connection refused',
        ECONNRESET: 'Connection reset by server',
        ENOTFOUND: 'Host not found',
      };
      reject(new Error(friendly[err.code] || err.message));
    });

    if (payload) req.write(payload);
    req.end();
  });
}

module.exports = { request };
