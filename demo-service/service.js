const http = require('http');

const NAME = process.env.DEMO_NAME || 'pixelgram';
const PORT = Number(process.env.DEMO_PORT) || 4000;
const COMPONENT_NAMES = (process.env.DEMO_COMPONENTS || 'login,feed,stories,dms').split(',');

const components = Object.fromEntries(COMPONENT_NAMES.map((name) => [name, 'ok']));

const samples = {
  login: () => ({ session: 'valid', mfa: true }),
  feed: () => ({ posts: Math.floor(Math.random() * 50) + 10 }),
  stories: () => ({ active: Math.floor(Math.random() * 20) }),
  dms: () => ({ unread: Math.floor(Math.random() * 5) }),
  checkout: () => ({ gateway: 'up', currency: 'INR' }),
  refunds: () => ({ queue: Math.floor(Math.random() * 3) }),
};

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

process.on('message', (message) => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'chaos' && Object.prototype.hasOwnProperty.call(components, message.component)) {
    components[message.component] = message.state;
  }
});

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/health') {
    send(res, 200, { service: NAME, status: 'ok', pid: process.pid, components });
    return;
  }

  const match = /^\/api\/([a-z]+)$/.exec(url.pathname);
  if (!match || !Object.prototype.hasOwnProperty.call(components, match[1])) {
    send(res, 404, { error: 'Not found' });
    return;
  }

  const name = match[1];
  const state = components[name];

  if (state === 'down') {
    req.socket.destroy();
    return;
  }

  if (state === 'error') {
    send(res, 500, { error: `${name} failed with an internal error` });
    return;
  }

  if (state === 'wrong-content') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><body><h1>Something went wrong</h1><p>Please try again later.</p></body></html>');
    return;
  }

  const delay = state === 'slow' ? 2500 : 20 + Math.floor(Math.random() * 60);
  const sample = samples[name] ? samples[name]() : {};
  setTimeout(() => send(res, 200, { component: name, status: 'ok', data: sample }), delay);
});

server.listen(PORT, () => {
  console.log(`[${NAME}] listening on http://localhost:${PORT} (pid ${process.pid})`);
  if (process.send) process.send({ type: 'ready', port: PORT });
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
