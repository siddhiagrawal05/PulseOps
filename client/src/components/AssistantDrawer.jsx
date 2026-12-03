import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, errorMessage } from '../api/client.js';

function renderAnswer(text, codeLinks) {
  return text.split('\n').map((line, i) => (
    <p key={i}>
      {line.split(/(INC-\d+)/g).map((part, j) =>
        /^INC-\d+$/.test(part) && codeLinks[part] ? (
          <Link key={j} to={`/incidents/${codeLinks[part]}`}>
            {part}
          </Link>
        ) : (
          <span key={j}>{part}</span>
        )
      )}
    </p>
  ));
}

export default function AssistantDrawer({ open, onClose, initialQuestion }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [examples, setExamples] = useState([]);
  const [busy, setBusy] = useState(false);
  const [codeLinks, setCodeLinks] = useState({});
  const listRef = useRef(null);
  const askedInitial = useRef(null);

  useEffect(() => {
    if (!open) return;
    if (!examples.length) {
      get('/assistant/examples')
        .then(setExamples)
        .catch(() => setExamples([]));
    }
    get('/incidents', { limit: 100 })
      .then((d) => setCodeLinks(Object.fromEntries(d.items.map((i) => [i.code, i._id]))))
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, busy]);

  const ask = async (text) => {
    const value = (text || '').trim();
    if (!value || busy) return;
    const history = messages.slice(-4).map((m) => ({ role: m.role, content: m.content }));
    setMessages((list) => [...list, { role: 'user', content: value }]);
    setQuestion('');
    setBusy(true);
    try {
      const res = await post('/assistant/ask', { question: value, history });
      setMessages((list) => [...list, { role: 'assistant', content: res.data.answer, generatedBy: res.data.generatedBy }]);
    } catch (err) {
      setMessages((list) => [...list, { role: 'assistant', content: errorMessage(err), error: true }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && initialQuestion && askedInitial.current !== initialQuestion) {
      askedInitial.current = initialQuestion;
      ask(initialQuestion);
    }
  }, [open, initialQuestion]);

  if (!open) return null;

  return (
    <aside className="assistant-drawer" role="dialog" aria-label="Ask PulseOps">
      <div className="assistant-head">
        <div>
          <strong>✨ Ask PulseOps</strong>
          <span className="muted small">Answers from your live incident data</span>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close assistant">
          ✕
        </button>
      </div>
      <div className="assistant-list" ref={listRef}>
        {!messages.length && (
          <div className="assistant-empty">
            <p className="muted">Try one of these:</p>
            {examples.map((e) => (
              <button key={e} className="chip-button" onClick={() => ask(e)}>
                {e}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`assistant-msg ${m.role} ${m.error ? 'error' : ''}`}>
            {m.role === 'assistant' ? renderAnswer(m.content, codeLinks) : <p>{m.content}</p>}
            {m.generatedBy && (
              <span className="assistant-meta">{m.generatedBy === 'rules-engine' ? 'PulseOps rules engine' : m.generatedBy}</span>
            )}
          </div>
        ))}
        {busy && <div className="assistant-msg assistant typing-dots">Thinking…</div>}
      </div>
      <form
        className="chat-form assistant-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <input
          className="input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about incidents, on-call, SLOs…"
          maxLength={500}
        />
        <button className="btn btn-primary" disabled={busy || question.trim().length < 2}>
          Ask
        </button>
      </form>
    </aside>
  );
}
