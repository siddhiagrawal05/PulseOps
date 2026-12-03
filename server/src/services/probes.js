const net = require('net');
const tls = require('tls');
const { request } = require('../utils/httpClient');

const FRIENDLY_ERRORS = {
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection reset by server',
  ENOTFOUND: 'Host not found',
  EHOSTUNREACH: 'Host unreachable',
};

const friendly = (err) => FRIENDLY_ERRORS[err.code] || err.message;

const formatAge = (ms) => {
  const seconds = Math.round(ms / 1000);
  if (seconds < 120) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
};

async function probeHttp(component) {
  const res = await request({ url: component.checkUrl, method: component.method, timeoutMs: component.timeoutMs });
  const ok = res.statusCode === component.expectedStatus;
  return {
    ok,
    statusCode: res.statusCode,
    responseTimeMs: res.responseTimeMs,
    error: ok ? null : `Expected HTTP ${component.expectedStatus} but got ${res.statusCode}`,
  };
}

async function probeKeyword(component) {
  const res = await request({ url: component.checkUrl, method: 'GET', timeoutMs: component.timeoutMs });
  if (res.statusCode !== component.expectedStatus) {
    return {
      ok: false,
      statusCode: res.statusCode,
      responseTimeMs: res.responseTimeMs,
      error: `Expected HTTP ${component.expectedStatus} but got ${res.statusCode}`,
    };
  }
  const found = res.body.toLowerCase().includes(component.keyword.toLowerCase());
  return {
    ok: found,
    statusCode: res.statusCode,
    responseTimeMs: res.responseTimeMs,
    error: found ? null : `Keyword "${component.keyword}" not found in the response`,
  };
}

function probeTcp(component) {
  const target = new URL(component.checkUrl);
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = net.connect({ host: target.hostname, port: Number(target.port) });
    const finish = (result) => {
      socket.destroy();
      resolve({ statusCode: null, responseTimeMs: Date.now() - started, ...result });
    };
    socket.setTimeout(component.timeoutMs);
    socket.once('connect', () => finish({ ok: true, error: null }));
    socket.once('timeout', () => finish({ ok: false, error: `Timed out after ${component.timeoutMs}ms` }));
    socket.once('error', (err) => finish({ ok: false, error: friendly(err) }));
  });
}

function probeSsl(component) {
  const target = new URL(component.checkUrl);
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = tls.connect({
      host: target.hostname,
      port: Number(target.port) || 443,
      servername: target.hostname,
      rejectUnauthorized: false,
    });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ statusCode: null, responseTimeMs: Date.now() - started, ...result });
    };
    socket.setTimeout(component.timeoutMs, () => finish({ ok: false, error: `Timed out after ${component.timeoutMs}ms` }));
    socket.once('error', (err) => finish({ ok: false, error: friendly(err) }));
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      if (!cert || !cert.valid_to) {
        finish({ ok: false, error: 'Server did not present a certificate' });
        return;
      }
      const expiresAt = new Date(cert.valid_to);
      const daysLeft = Math.floor((expiresAt.getTime() - Date.now()) / 86400000);
      const issuer = cert.issuer ? cert.issuer.O || cert.issuer.CN || 'Unknown issuer' : 'Unknown issuer';
      const ssl = { expiresAt, daysLeft, issuer };
      if (daysLeft < 0) {
        finish({ ok: false, ssl, error: `Certificate expired ${Math.abs(daysLeft)} day(s) ago` });
      } else if (!socket.authorized) {
        finish({ ok: false, ssl, error: `Certificate is not trusted (${socket.authorizationError})` });
      } else {
        finish({ ok: true, ssl, error: null, degraded: daysLeft <= component.sslWarningDays });
      }
    });
  });
}

function probeHeartbeat(component) {
  const reference = component.lastHeartbeatAt || component.createdAt || new Date();
  const ageMs = Date.now() - new Date(reference).getTime();
  const allowedMs = (component.intervalSeconds + component.graceSeconds) * 1000;
  if (component.lastHeartbeatStatus === 'fail') {
    return {
      ok: false,
      statusCode: null,
      responseTimeMs: null,
      error: `Job reported a failure${component.lastHeartbeatMessage ? `: ${component.lastHeartbeatMessage}` : ''}`,
    };
  }
  if (ageMs > allowedMs) {
    return {
      ok: false,
      statusCode: null,
      responseTimeMs: null,
      error: component.lastHeartbeatAt
        ? `No heartbeat for ${formatAge(ageMs)} (expected every ${component.intervalSeconds}s)`
        : 'No heartbeat received yet',
    };
  }
  return { ok: true, statusCode: null, responseTimeMs: null, error: null };
}

const PROBES = { http: probeHttp, keyword: probeKeyword, tcp: probeTcp, ssl: probeSsl, heartbeat: probeHeartbeat };

async function runProbe(component) {
  const started = Date.now();
  const probe = PROBES[component.type] || probeHttp;
  try {
    return await probe(component);
  } catch (err) {
    return { ok: false, statusCode: null, responseTimeMs: Date.now() - started, error: err.message };
  }
}

module.exports = { runProbe, probeHttp, probeKeyword, probeTcp, probeSsl, probeHeartbeat };
