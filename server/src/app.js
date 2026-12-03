const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const config = require('./config/env');
const { requestId, requestLogger } = require('./middleware/logger');
const securityHeaders = require('./middleware/securityHeaders');
const { notFound, errorHandler } = require('./middleware/error');
const ai = require('./services/ai');

require('./events/listeners');

const app = express();

app.disable('x-powered-by');
if (config.env === 'production') app.set('trust proxy', 1);
app.use(securityHeaders);
app.use(cors({ origin: config.clientUrl, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(requestId);
app.use(requestLogger);

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      ai: ai.isEnabled() ? 'gemini' : 'rules-engine',
      timestamp: new Date().toISOString(),
    },
  });
});

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/teams', require('./routes/teamRoutes'));
app.use('/api/escalation-policies', require('./routes/policyRoutes'));
app.use('/api/services', require('./routes/serviceRoutes'));
app.use('/api/incidents', require('./routes/incidentRoutes'));
app.use('/api/analytics', require('./routes/analyticsRoutes'));
app.use('/api/audit-logs', require('./routes/auditRoutes'));
app.use('/api/public', require('./routes/publicRoutes'));
app.use('/api/integrations', require('./routes/integrationRoutes'));
app.use('/api/heartbeat', require('./routes/heartbeatRoutes'));
app.use('/api/maintenance', require('./routes/maintenanceRoutes'));
app.use('/api/assistant', require('./routes/assistantRoutes'));
app.use('/api/chaos', require('./routes/chaosRoutes'));

app.use('/api', notFound);

const clientBuild = path.join(__dirname, '..', '..', 'client', 'dist');
if (config.env === 'production' && fs.existsSync(clientBuild)) {
  app.use(express.static(clientBuild));
  app.get('*', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
