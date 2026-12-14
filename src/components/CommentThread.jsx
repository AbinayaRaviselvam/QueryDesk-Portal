import { useState } from "react";
import Avatar from "./Avatar.jsx";
import Icon from "./Icon.jsx";
import { fmtDateTime } from "../utils/helpers.js";

export default function CommentThread({ comments, role, onAdd }) {
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    setError("");
    try {
      await onAdd({ text: text.trim(), internal });
      setText("");
      setInternal(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      {comments.length === 0 && <p className="empty">No messages yet. Start the conversation below.</p>}

      <div className="comments">
        {comments.map((c) => (
          <div key={c.id} className={`comment ${c.internal ? "comment-internal" : ""}`}>
            <Avatar name={c.author_name} size="sm" />
            <div className="comment-body">
              <div className="comment-head">
                <strong>{c.author_name}</strong>
                <span className="role-tag">{c.role}</span>
                {c.internal && <span className="badge badge-internal">Internal note</span>}
                <span className="muted">{fmtDateTime(c.created_at)}</span>
              </div>
              <p>{c.text}</p>
            </div>
          </div>
        ))}
      </div>

      <form className="comment-form" onSubmit={submit}>
        {error && <div className="alert alert-error">{error}</div>}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a message..."
          rows={3}
        />
        <div className="comment-actions">
          {role !== "user" ? (
            <label className="check">
              <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
              Internal note (hidden from the requester)
            </label>
          ) : <span />}
          <button className="btn" disabled={sending || !text.trim()}>
            <Icon name="send" size={16} /> {sending ? "Sending..." : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
