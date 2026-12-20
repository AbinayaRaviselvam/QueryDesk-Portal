import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, isMock } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Icon from "../components/Icon.jsx";
import { PriorityBadge, CategoryBadge } from "../components/Badges.jsx";
import { CATEGORIES, GROUPS, PRIORITIES, fmtSize } from "../utils/helpers.js";

const MAX_FILES = 5;
const MAX_MB = isMock ? 1 : 5;

export default function NewComplaint() {
  const { user } = useAuth();
  const inputRef = useRef(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Auto");
  const [priority, setPriority] = useState("Auto");
  const [group, setGroup] = useState("Auto");
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const addFiles = (list) => {
    setError("");
    const next = [...files];
    for (const f of Array.from(list)) {
      if (next.length >= MAX_FILES) { setError(`You can attach up to ${MAX_FILES} files.`); break; }
      if (f.size > MAX_MB * 1024 * 1024) { setError(`${f.name} is larger than ${MAX_MB} MB.`); continue; }
      if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    setFiles(next);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const created = await api.createComplaint(user, {
        title: title.trim(), description: description.trim(), category, priority, group, files,
      });
      setResult(created);
      setTitle(""); setDescription(""); setCategory("Auto"); setPriority("Auto"); setGroup("Auto"); setFiles([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Complaints" title="Raise a new complaint" subtitle="Describe the issue clearly. Category and priority are detected automatically unless you choose them." />

      {result && (
        <div className="card success-card">
          <div className="success-head">
            <span className="success-icon"><Icon name="check" size={22} /></span>
            <div>
              <h2>Complaint {result.ref} submitted</h2>
              <p className="muted">It has been recorded and will be assigned to a staff member shortly.</p>
            </div>
          </div>
          <div className="success-meta">
            <span>Category <CategoryBadge category={result.category} /></span>
            <span>Priority <PriorityBadge priority={result.priority} /></span>
            {result.group && <span>Group <strong>{result.group}</strong></span>}
            <span>Attachments <strong>{result.attachment_count ?? 0}</strong></span>
          </div>
          {result.similar_complaint ? (
            <div className="alert alert-warning">
              A similar open complaint already exists: <strong>{result.similar_complaint.ref}</strong> {result.similar_complaint.title}
            </div>
          ) : result.possible_duplicate ? (
            <div className="alert alert-warning">
              A similar issue in this area may already be under review by staff. Your complaint is recorded individually so you will receive your own updates.
            </div>
          ) : null}
          <Link className="btn" to={`/complaints/${result.id}`}>Track this complaint</Link>
        </div>
      )}

      <form className="card form-card" onSubmit={submit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label htmlFor="title">Subject</label>
          <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Brief summary of the issue" maxLength={120} required />
        </div>

        <div className="form-row-3">
          <div className="field">
            <label htmlFor="category">Category</label>
            <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="Auto">Auto-detect</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="priority">Priority</label>
            <select id="priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="Auto">Auto-detect</option>
              {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="group">Area / Group</label>
            <select id="group" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="Auto">Auto-detect</option>
              {GROUPS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="desc">Description</label>
          <textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Include what happened, where, and since when." required />
        </div>

        <div className="field">
          <label>Attachments <span className="muted">(optional, up to {MAX_FILES} files, {MAX_MB} MB each)</span></label>
          <div
            className={`dropzone ${dragging ? "dragging" : ""}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
          >
            <Icon name="upload" size={26} />
            <strong>Drag and drop files here, or click to browse</strong>
            <span className="muted">Images, PDF or documents</span>
            <input ref={inputRef} type="file" multiple hidden accept="image/*,.pdf,.doc,.docx,.txt"
              onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          </div>

          {files.length > 0 && (
            <ul className="file-list">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  <Icon name="file" size={16} />
                  <span className="file-name">{f.name}</span>
                  <span className="muted">{fmtSize(f.size)}</span>
                  <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    <Icon name="x" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button className="btn btn-lg" disabled={loading}>{loading ? "Submitting..." : "Submit complaint"}</button>
      </form>
    </>
  );
}
