import { useEffect, useMemo, useState } from "react";
import { usePolling } from "../utils/usePolling.js";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import StatCard from "../components/StatCard.jsx";
import { StatusBadge, PriorityBadge } from "../components/Badges.jsx";
import { firstName, fmtDate, fmtDuration, isDone } from "../utils/helpers.js";

const SUBTITLE = {
  user: "Here is an overview of the complaints you have raised.",
  staff: "Here is an overview of the complaints assigned to you.",
  admin: "Here is an overview of all complaints across the organisation.",
};

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [complaints, setComplaints] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let on = true;
    api.getComplaints(user).then((d) => on && setComplaints(d)).catch((e) => on && setError(e.message));
    if (user.role === "admin") api.getAnalytics().then((a) => on && setAnalytics(a)).catch(() => {});
    return () => { on = false; };
  }, [user]);

  usePolling(() => {
    api.getComplaints(user).then(setComplaints).catch(() => {});
    if (user.role === "admin") api.getAnalytics().then(setAnalytics).catch(() => {});
  });

  const counts = useMemo(() => {
    const list = complaints || [];
    return {
      total: list.length,
      open: list.filter((c) => c.status === "Open" || c.status === "Assigned").length,
      progress: list.filter((c) => c.status === "In Progress").length,
      done: list.filter((c) => isDone(c.status)).length,
      unassigned: list.filter((c) => !c.assigned_to && !isDone(c.status)).length,
    };
  }, [complaints]);

  const categories = useMemo(() => {
    const map = {};
    (complaints || []).forEach((c) => { map[c.category] = (map[c.category] || 0) + 1; });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [complaints]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!complaints) return <div className="spinner">Loading dashboard...</div>;

  const max = Math.max(1, ...categories.map(([, n]) => n));

  return (
    <>
      <PageHeader eyebrow="Dashboard" title={`Welcome back, ${firstName(user.name)}`} subtitle={SUBTITLE[user.role]}>
        {user.role !== "staff" && <Link to="/complaints/new" className="btn">New complaint</Link>}
      </PageHeader>

      <div className="stat-grid">
        <StatCard label="Total complaints" value={counts.total} icon="layers" tone="blue" />
        {user.role === "admin" ? (
          <StatCard label="Awaiting assignment" value={counts.unassigned} icon="alert" tone="amber" hint="Open, no staff assigned" />
        ) : (
          <StatCard label="Open" value={counts.open} icon="alert" tone="amber" />
        )}
        <StatCard label="In progress" value={counts.progress} icon="clock" tone="violet" />
        {user.role === "admin" ? (
          <StatCard label="Avg. resolution time" value={fmtDuration(analytics?.avg_resolution_hours)} icon="check" tone="green" hint={`${counts.done} resolved`} />
        ) : (
          <StatCard label="Resolved" value={counts.done} icon="check" tone="green" />
        )}
      </div>

      <div className="grid-main">
        <div className="card">
          <div className="card-head">
            <h2>Recent complaints</h2>
            <Link to="/complaints">View all</Link>
          </div>
          {complaints.length === 0 ? (
            <p className="empty">No complaints to show yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table-click">
                <thead>
                  <tr><th>Reference</th><th>Subject</th><th>Priority</th><th>Status</th><th>Raised</th></tr>
                </thead>
                <tbody>
                  {complaints.slice(0, 6).map((c) => (
                    <tr key={c.id} onClick={() => navigate(`/complaints/${c.id}`)}>
                      <td className="ref">{c.ref}</td>
                      <td><strong>{c.title}</strong></td>
                      <td><PriorityBadge priority={c.priority} /></td>
                      <td><StatusBadge status={c.status} /></td>
                      <td className="muted">{fmtDate(c.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head"><h2>By category</h2></div>
          {categories.length === 0 && <p className="empty">No data yet.</p>}
          {categories.map(([name, n]) => (
            <div className="bar-row" key={name}>
              <span>{name}</span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${(n / max) * 100}%` }} /></div>
              <span className="bar-count">{n}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}