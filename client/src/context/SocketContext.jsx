import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastContext.jsx';

const SocketContext = createContext({ socket: null, connected: false, page: null, clearPage: () => {} });

function playAlarm() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.25, 0.5].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.2);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch (err) {
    return;
  }
}

function showDesktopNotification(title, body, url) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
    const notification = new Notification(title, { body, tag: url, requireInteraction: true });
    notification.onclick = () => {
      window.focus();
      window.location.assign(url);
      notification.close();
    };
  } catch (err) {
    return;
  }
}

export function SocketProvider({ children }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [page, setPage] = useState(null);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setConnected(false);
      return undefined;
    }
    const instance = io({ auth: { token }, transports: ['websocket', 'polling'] });
    setSocket(instance);
    instance.on('connect', () => setConnected(true));
    instance.on('disconnect', () => setConnected(false));

    instance.on('page', (payload) => {
      setPage(payload);
      playAlarm();
      showDesktopNotification(
        payload.reason === 'escalated' ? 'Incident escalated to you' : 'You are being paged',
        `${payload.incident.code} · ${payload.incident.severity} · ${payload.incident.title}`,
        `/incidents/${payload.incident._id}`
      );
      toast.push({
        type: 'danger',
        title: payload.reason === 'escalated' ? 'Incident escalated to you' : 'You are being paged',
        message: `${payload.incident.code}: ${payload.incident.title}`,
        timeout: 10000,
      });
    });

    instance.on('incident:assigned', (payload) => {
      toast.push({ type: 'info', title: 'Incident assigned to you', message: `${payload.incident.code} by ${payload.by}` });
    });

    instance.on('incident:new', (incident) => {
      toast.push({ type: 'warning', title: `New incident ${incident.code}`, message: incident.title });
    });

    return () => {
      instance.disconnect();
    };
  }, [token, toast]);

  useEffect(() => {
    if (!user) setPage(null);
  }, [user]);

  return <SocketContext.Provider value={{ socket, connected, page, clearPage: () => setPage(null) }}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

export function useSocketEvent(event, handler) {
  const { socket } = useSocket();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!socket) return undefined;
    const events = Array.isArray(event) ? event : [event];
    const listener = (...args) => handlerRef.current(...args);
    events.forEach((name) => socket.on(name, listener));
    return () => events.forEach((name) => socket.off(name, listener));
  }, [socket, Array.isArray(event) ? event.join('|') : event]);
}
