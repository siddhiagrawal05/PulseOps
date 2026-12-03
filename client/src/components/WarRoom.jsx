import { useEffect, useRef, useState } from 'react';
import { get, post, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket, useSocketEvent } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatTime } from '../utils/format.js';

export default function WarRoom({ incidentId, canPost }) {
  const { user } = useAuth();
  const { socket } = useSocket();
  const toast = useToast();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);
  const typingTimer = useRef(null);
  const lastTypingSent = useRef(0);

  useEffect(() => {
    get(`/incidents/${incidentId}/messages`)
      .then(setMessages)
      .catch(() => setMessages([]));
  }, [incidentId]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  useSocketEvent('chat:message', (message) => {
    if (message.incident !== incidentId) return;
    setMessages((list) => (list.some((m) => m._id === message._id) ? list : [...list, message]));
    setTyping(null);
  });

  useSocketEvent('incident:typing', (payload) => {
    if (payload.incidentId !== incidentId) return;
    setTyping(payload.name);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(null), 2500);
  });

  const onChange = (e) => {
    setText(e.target.value);
    if (socket && Date.now() - lastTypingSent.current > 1500) {
      socket.emit('incident:typing', incidentId);
      lastTypingSent.current = Date.now();
    }
  };

  const send = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setSending(true);
    try {
      const res = await post(`/incidents/${incidentId}/messages`, { text: value });
      setMessages((list) => (list.some((m) => m._id === res.data._id) ? list : [...list, res.data]));
      setText('');
    } catch (err) {
      toast.error('Message not sent', errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="war-room">
      <div className="chat-list" ref={listRef}>
        {!messages.length && <p className="muted center">No messages yet. Coordinate the fix here.</p>}
        {messages.map((m) => {
          const mine = m.author && m.author._id === user._id;
          return (
            <div key={m._id} className={`msg ${mine ? 'msg-me' : ''}`}>
              <div className="msg-meta">
                <strong>{mine ? 'You' : m.author ? m.author.name : 'Unknown'}</strong>
                <span>{formatTime(m.createdAt)}</span>
              </div>
              <div className="msg-bubble">{m.text}</div>
            </div>
          );
        })}
      </div>
      <div className="typing">{typing ? `${typing} is typing…` : ''}</div>
      {canPost ? (
        <form className="chat-form" onSubmit={send}>
          <input className="input" value={text} onChange={onChange} placeholder="Message the war room…" maxLength={1000} />
          <button className="btn btn-primary" disabled={sending || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <p className="muted small">Read-only: stakeholders can follow the conversation but not post.</p>
      )}
    </div>
  );
}
