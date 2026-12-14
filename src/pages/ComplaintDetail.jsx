import { useEffect, useState } from "react";
import { usePolling } from "../utils/usePolling.js";
import { Link, useParams } from "react-router-dom";
import { api, BASE_URL } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";
import Timeline from "../components/Timeline.jsx";
import CommentThread from "../components/CommentThread.jsx";
import { StatusBadge, PriorityBadge, CategoryBadge } from "../components/Badges.jsx";
import { STATUSES, PRIORITIES, SLA_HOURS, fmtDateTime, fmtDuration, fmtSize, hoursBetween } from "../utils/helpers.js";

const attachmentHref = (a) => a.data || `${BASE_URL}${a.url}`;

export default function ComplaintDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [staff, setStaff] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let on = true;
    setC(null);
    api.getComplaint(Number(id), user).then((d) => on && setC(d)).catch((e) => on && setError(e.message));
    if (user.role === "admin") api.getStaff().then((s) => on && setStaff(s)).catch(() => {});
    return () => { on = false; };
  }, [id, user]);

  // Show new comments / status changes made by other people.
  usePolling(() => {
    if (busy) return;
    api.getComplaint(Number(id), user).then(setC).catch(() => {});
  });

  const patch = async (changes) => {
    setBusy(true);
    setError("");
    try {
      setC(await api.updateComplaint(c.id, user, changes));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const addComment = async (data) => setC(await api.addComment(c.id, user, data));

  if (error && !c) {
    return (
      <>
        <div className="alert alert-error">{error}</div>
        <Link to="/complaints" className="btn btn-outline">Back to complaints</Link>
      </>
    );
  }
  if (!c) return <div className="spinner">Loading complaint...</div>;

  const canManage = user.role === "admin" || user.role === "staff";
  const sla = SLA_HOURS[c.priority];
  const elapsed = c.resolved_at ? hoursBetween(c.created_at, c.resolved_at) : hoursBetween(c.created_at, new Date());
  const withinSla = elapsed <= sla;

  return (
    <>
      <PageHeader eyebrow={c.ref} title={c.title}>
        <Link to="/complaints" className="btn btn-outline">Back to list</Link>
      </PageHeader>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card">
            <div className="badge-row">
              <StatusBadge status={c.status} />
              <PriorityBadge priority={c.priority} />
              <CategoryBadge category={c.category} />
            </div>
            <h2>Description</h2>
            <p className="description">{c.description}</p>

            {c.attachments?.length > 0 && (
              <>
                <h2>Attachments</h2>
                <div className="attachments">
                  {c.attachments.map((a, i) => (
                    <a key={i} className="attachment" href={attachmentHref(a)} download={a.name} target="_blank" rel="noreferrer">
                      {a.type?.startsWith("image/") && a.data ? (
                        <img src={a.data} alt={a.name} />
                      ) : (
                        <span className="attachment-icon"><Icon name="file" size={22} /></span>
                      )}
                      <span className="attachment-info">
                        <strong>{a.name}</strong>
                        <span className="muted">{fmtSize(a.size)}</span>
                      </span>
                      <Icon name="download" size={16} />
                    </a>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h2>Communication</h2></div>
            <CommentThread comments={c.comments} role={user.role} onAdd={addComment} />
          </div>
        </div>

        <aside className="detail-side">
          {canManage && (
            <div className="card">
              <h2>Manage</h2>
              {user.role === "admin" && (
                <>
                  <div className="field">
                    <label htmlFor="assign">Assigned staff</label>
                    <select id="assign" disabled={busy} value={c.assigned_to || ""} onChange={(e) => patch({ assigned_to: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">Unassigned</option>
                      {staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.active} active)</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="prio">Priority</label>
                    <select id="prio" disabled={busy} value={c.priority} onChange={(e) => patch({ priority: e.target.value })}>
                      {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </div>
                </>
              )}
              <div className="field">
                <label htmlFor="stat">Status</label>
                <select id="stat" disabled={busy} value={c.status} onChange={(e) => patch({ status: e.target.value })}>
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
          )}

          <div className="card">
            <h2>Details</h2>
            <dl className="details">
              <dt>Requester</dt>
              <dd><Avatar name={c.requester_name} size="sm" /> {c.requester_name}</dd>
              <dt>Assigned to</dt>
              <dd>{c.assignee_name ? <><Avatar name={c.assignee_name} size="sm" /> {c.assignee_name}</> : <span className="muted">Awaiting assignment</span>}</dd>
              <dt>Raised</dt>
              <dd>{fmtDateTime(c.created_at)}</dd>
              <dt>Last updated</dt>
              <dd>{fmtDateTime(c.updated_at)}</dd>
              <dt>{c.resolved_at ? "Resolution time" : "Time open"}</dt>
              <dd>
                {fmtDuration(elapsed)}{" "}
                <span className={`sla ${withinSla ? "sla-ok" : "sla-bad"}`}>
                  {c.resolved_at ? (withinSla ? "Within SLA" : "SLA breached") : (withinSla ? "On track" : "Overdue")}
                </span>
              </dd>
              <dt>SLA target</dt>
              <dd>{fmtDuration(sla)} ({c.priority})</dd>
            </dl>
          </div>

          <div className="card">
            <h2>Activity</h2>
            <Timeline events={c.history} />
          </div>
        </aside>
      </div>
    </>
  );
}
