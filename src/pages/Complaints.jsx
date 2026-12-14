import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Icon from "../components/Icon.jsx";
import { usePolling } from "../utils/usePolling.js";
import { StatusBadge, PriorityBadge, CategoryBadge } from "../components/Badges.jsx";
import { STATUSES, PRIORITIES, CATEGORIES, fmtDate } from "../utils/helpers.js";

const TITLES = { user: "My complaints", staff: "Assigned to me", admin: "All complaints" };

export default function Complaints() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [complaints, setComplaints] = useState(null);
  const [staff, setStaff] = useState([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [category, setCategory] = useState("All");
  const [priority, setPriority] = useState("All");

  useEffect(() => {
    let on = true;
    api.getComplaints(user).then((d) => on && setComplaints(d)).catch((e) => on && setError(e.message));
    if (user.role === "admin") api.getStaff().then((s) => on && setStaff(s)).catch(() => {});
    return () => { on = false; };
  }, [user]);

  // Pick up complaints raised/assigned by other people without a manual reload.
  usePolling(() => { api.getComplaints(user).then(setComplaints).catch(() => {}); });

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (complaints || []).filter(
      (c) =>
        (status === "All" || c.status === status) &&
        (category === "All" || c.category === category) &&
        (priority === "All" || c.priority === priority) &&
        (!q || c.title.toLowerCase().includes(q) || c.ref.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
    );
  }, [complaints, query, status, category, priority]);

  const assign = async (id, staffId) => {
    setError("");
    try {
      const updated = await api.updateComplaint(id, user, { assigned_to: staffId ? Number(staffId) : null });
      setComplaints((list) => list.map((c) => (c.id === id ? { ...c, ...updated } : c)));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!complaints && !error) return <div className="spinner">Loading complaints...</div>;

  const isAdmin = user.role === "admin";

  return (
    <>
      <PageHeader eyebrow="Complaints" title={TITLES[user.role]} subtitle={`Showing ${shown.length} of ${complaints?.length ?? 0}`}>
        {user.role !== "staff" && <Link to="/complaints/new" className="btn">New complaint</Link>}
      </PageHeader>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="toolbar">
        <input placeholder="Search by reference, subject or description..." value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="All">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="All">All priorities</option>
          {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="All">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>

      <div className="card table-card">
        <div className="table-wrap">
          <table className="table-click">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Subject</th>
                <th>Priority</th>
                <th>Status</th>
                <th>{isAdmin ? "Assigned to" : user.role === "staff" ? "Requester" : "Handled by"}</th>
                <th>Raised</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={6} className="empty">No complaints match your filters.</td></tr>
              )}
              {shown.map((c) => (
                <tr key={c.id} onClick={() => navigate(`/complaints/${c.id}`)}>
                  <td className="ref">{c.ref}</td>
                  <td>
                    <strong>{c.title}</strong>
                    <div className="cell-meta">
                      <CategoryBadge category={c.category} />
                      {c.attachment_count > 0 && <span className="meta-chip"><Icon name="paperclip" size={13} /> {c.attachment_count}</span>}
                      {c.comment_count > 0 && <span className="meta-chip"><Icon name="message" size={13} /> {c.comment_count}</span>}
                    </div>
                  </td>
                  <td><PriorityBadge priority={c.priority} /></td>
                  <td><StatusBadge status={c.status} /></td>
                  <td onClick={isAdmin ? (e) => e.stopPropagation() : undefined}>
                    {isAdmin ? (
                      <select className="select-sm" value={c.assigned_to || ""} onChange={(e) => assign(c.id, e.target.value)}>
                        <option value="">Unassigned</option>
                        {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    ) : user.role === "staff" ? (
                      c.requester_name
                    ) : (
                      c.assignee_name || <span className="muted">Awaiting assignment</span>
                    )}
                  </td>
                  <td className="muted">{fmtDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}