const { Server } = require('socket.io');
const config = require('../config/env');
const { verifyAccessToken } = require('../utils/tokens');
const { User } = require('../models');
const { isSessionActive } = require('../services/sessionService');

let io = null;
const presence = new Map();

function viewersOf(incidentId) {
  const viewers = presence.get(incidentId);
  if (!viewers) return [];
  const unique = new Map();
  viewers.forEach((viewer) => unique.set(viewer.userId, viewer));
  return [...unique.values()];
}

function broadcastPresence(incidentId) {
  if (io) io.to(`incident:${incidentId}`).emit('incident:presence', { incidentId, viewers: viewersOf(incidentId) });
}

function leavePresence(socket, incidentId) {
  const viewers = presence.get(incidentId);
  if (!viewers || !viewers.delete(socket.id)) return;
  if (!viewers.size) presence.delete(incidentId);
  broadcastPresence(incidentId);
}

function initSockets(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: config.clientUrl, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyAccessToken(token);
      if (!payload.sid || !(await isSessionActive(payload.sid))) return next(new Error('Session ended'));
      const user = await User.findById(payload.sub);
      if (!user || !user.isActive) return next(new Error('Account not available'));
      if (user.mustChangePassword) return next(new Error('Password change required'));
      socket.user = user;
      return next();
    } catch (err) {
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket;
    socket.join('ops');
    socket.join(`user:${user._id}`);
    socket.join(`role:${user.role}`);
    if (user.team) socket.join(`team:${user.team}`);

    socket.on('incident:join', (incidentId) => {
      if (typeof incidentId !== 'string') return;
      socket.join(`incident:${incidentId}`);
      if (!presence.has(incidentId)) presence.set(incidentId, new Map());
      presence.get(incidentId).set(socket.id, { userId: String(user._id), name: user.name, role: user.role });
      broadcastPresence(incidentId);
    });

    socket.on('incident:leave', (incidentId) => {
      if (typeof incidentId !== 'string') return;
      socket.leave(`incident:${incidentId}`);
      leavePresence(socket, incidentId);
    });

    socket.on('disconnect', () => {
      [...presence.keys()].forEach((incidentId) => leavePresence(socket, incidentId));
    });

    socket.on('incident:typing', (incidentId) => {
      if (typeof incidentId === 'string') {
        socket.to(`incident:${incidentId}`).emit('incident:typing', { incidentId, name: user.name });
      }
    });
  });

  io.of('/public').on('connection', () => {});

  return io;
}

const emitOps = (event, payload) => {
  if (io) io.to('ops').emit(event, payload);
};

const emitToUser = (userId, event, payload) => {
  if (io && userId) io.to(`user:${userId}`).emit(event, payload);
};

const emitToIncident = (incidentId, event, payload) => {
  if (io && incidentId) io.to(`incident:${incidentId}`).emit(event, payload);
};

const emitPublic = (event, payload) => {
  if (io) io.of('/public').emit(event, payload);
};

const closeSockets = () => {
  if (io) io.close();
};

module.exports = { initSockets, emitOps, emitToUser, emitToIncident, emitPublic, closeSockets };
