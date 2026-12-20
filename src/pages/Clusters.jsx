import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { CategoryBadge, PriorityBadge, StatusBadge } from "../components/Badges.jsx";
import { GROUPS, fmtDateTime } from "../utils/helpers.js";

const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(Number(n)) ? "-" : Number(n).toFixed(d));

export default function Clusters() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [clusters, setClusters] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("All");
  const [needsReview, setNeedsReview] = useState(false);
  const [checkedIds, setCheckedIds] = useState([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadClusters = async (keepSelection = true) => {
    setError("");
    try {
      const list = await api.getClusters({
        status: statusFilter,
        group: groupFilter,
        needs_review: needsReview ? "true" : "",
      });
      setClusters(list);
      const paramId = Number(searchParams.get("id"));
      const nextId =
        paramId && list.some((c) => c.id === paramId)
          ? paramId
          : keepSelection && selectedId && list.some((c) => c.id === selectedId)
          ? selectedId
          : list[0]?.id ?? null;
      setSelectedId(nextId);
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    loadClusters(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, groupFilter, needsReview]);

  useEffect(() => {
    setCheckedIds([]);
    setNote("");
    if (!selectedId) {
      setSelectedDetail(null);
      return;
    }
    let on = true;
    api
      .getCluster(selectedId)
      .then((d) => on && setSelectedDetail(d))
      .catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [selectedId]);

  const selectCluster = (id) => {
    setSelectedId(id);
    setNotice("");
    setError("");
    setSearchParams({ id: String(id) });
  };

  const toggleMember = (id) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirm = async () => {
    if (!selectedDetail) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.confirmCluster(selectedDetail.id, user, { note: note.trim() });
      setSelectedDetail(updated);
      setNotice(`Cluster ${updated.ref} confirmed as a verified distinct problem. Reporting-propensity baselines (b_g) have been updated.`);
      await loadClusters(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSplit = async (mode) => {
    if (!selectedDetail || checkedIds.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.splitCluster(selectedDetail.id, user, {
        complaint_ids: checkedIds,
        mode,
        note: note.trim(),
      });
      setSelectedDetail(res.original_cluster);
      setCheckedIds([]);
      setNote("");
      const createdRefs = res.new_clusters.map((c) => c.ref).join(", ");
      setNotice(`Split ${res.new_clusters.length} new cluster${res.new_clusters.length === 1 ? "" : "s"} (${createdRefs}) and logged decision.`);
      await loadClusters(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const c = selectedDetail;

  return (
    <>
      <PageHeader
        eyebrow="Verification"
        title="Duplicate clusters"
        subtitle="Confirm genuine duplicate clusters to supply verified data for group propensity (y_g), or split unrelated reports apart. Regular users never see other requesters' linked records."
      >
        <Link to="/queue" className="btn btn-outline">View ranked queue</Link>
      </PageHeader>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="toolbar">
        <div className="tab-group">
          {["all", "pending", "confirmed", "split"].map((st) => (
            <button
              key={st}
              type="button"
              className={`tab-btn ${statusFilter === st ? "active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {st[0].toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
        <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
          <option value="All">All groups</option>
          {GROUPS.map((g) => <option key={g}>{g}</option>)}
        </select>
        <label className="check toolbar-check">
          <input type="checkbox" checked={needsReview} onChange={(e) => setNeedsReview(e.target.checked)} />
          <span>Needs review only</span>
        </label>
      </div>

      {!clusters && !error && <div className="spinner">Loading duplicate clusters...</div>}

      {clusters && (
        <div className="cluster-layout">
          <div className="card cluster-list-card">
            <div className="card-head">
              <h2>Clusters ({clusters.length})</h2>
            </div>
            {clusters.length === 0 && <p className="empty">No clusters match these filters.</p>}
            <ul className="cluster-list">
              {clusters.map((cl) => (
                <li key={cl.id}>
                  <button
                    type="button"
                    className={`cluster-item ${cl.id === selectedId ? "selected" : ""}`}
                    onClick={() => selectCluster(cl.id)}
                  >
                    <div className="cluster-item-top">
                      <span className="ref">{cl.ref}</span>
                      <span className={`badge badge-cluster-${cl.status}`}>{cl.status}</span>
                      {cl.needs_review && <span className="badge badge-review">Review</span>}
                    </div>
                    <strong className="cluster-item-title">{cl.label || `${cl.category} issue`}</strong>
                    <div className="cluster-item-meta muted tiny">
                      <span>{cl.group}</span>
                      <span>n={cl.n} → n<sub>eff</sub>={fmt(cl.n_eff, 2)}</span>
                      <span>n<sub>cal</sub>={fmt(cl.n_cal, 2)}</span>
                      <span>c={fmt(cl.evidence_confidence, 2)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="cluster-detail">
            {!c ? (
              <div className="card"><p className="empty">Select a cluster on the left to inspect its evidence and confirm or split reports.</p></div>
            ) : (
              <>
                <div className="card">
                  <div className="card-head">
                    <div>
                      <span className="eyebrow">{c.ref}</span>
                      <h2>{c.label || "Duplicate cluster"}</h2>
                    </div>
                    <div className="badge-row" style={{ marginBottom: 0 }}>
                      <CategoryBadge category={c.category} />
                      <span className={`badge badge-cluster-${c.status}`}>{c.status}</span>
                      {c.verified && <span className="badge badge-resolved">Verified for y<sub>g</sub></span>}
                      {c.needs_review && <span className="badge badge-review">Needs Review</span>}
                    </div>
                  </div>

                  {c.review_reason && <div className="alert alert-warning">{c.review_reason}</div>}

                  <p className="evidence-text" style={{ marginBottom: 16 }}>{c.explanation}</p>

                  <div className="metric-grid">
                    <div className="metric-box"><span>Reports (n)</span><strong>{c.n}</strong></div>
                    <div className="metric-box"><span>Effective (n<sub>eff</sub>)</span><strong>{fmt(c.n_eff, 2)}</strong></div>
                    <div className="metric-box"><span>Mean copy (ρ̄)</span><strong>{fmt(c.mean_rho, 3)}</strong></div>
                    <div className="metric-box"><span>Group</span><strong>{c.group}</strong></div>
                    <div className="metric-box"><span>Baseline (b<sub>g</sub>)</span><strong>{fmt(c.b_g, 2)}</strong></div>
                    <div className="metric-box"><span>Verified (m<sub>g</sub>)</span><strong>{c.m_g}</strong></div>
                    <div className="metric-box"><span>Calibrated (n<sub>cal</sub>)</span><strong>{fmt(c.n_cal, 2)}</strong></div>
                    <div className="metric-box"><span>Crowd impact</span><strong>{fmt(c.i_crowd, 3)}</strong></div>
                    <div className="metric-box"><span>Confidence (c)</span><strong>{fmt(c.evidence_confidence, 3)}</strong></div>
                  </div>

                  <div className="cluster-actions-box">
                    <div className="field" style={{ marginBottom: 10 }}>
                      <label htmlFor="decision-note">Staff decision note (logged for replay)</label>
                      <input
                        id="decision-note"
                        placeholder="e.g., Verified same Block C dispenser outage across 3 residents..."
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </div>
                    <div className="action-row">
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || c.status === "split"}
                        onClick={handleConfirm}
                      >
                        {c.status === "confirmed" ? "Re-confirm cluster" : "Confirm cluster"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy || checkedIds.length === 0}
                        onClick={() => handleSplit("new_cluster")}
                      >
                        Split selected ({checkedIds.length}) to new cluster
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy || checkedIds.length === 0}
                        onClick={() => handleSplit("individual")}
                      >
                        Split as individual
                      </button>
                    </div>
                  </div>
                </div>

                <div className="card">
                  <h2>Member complaints ({c.members?.length || 0})</h2>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th style={{ width: 38 }}></th>
                          <th>Complaint</th>
                          <th>Requester</th>
                          <th>Priority / Status</th>
                          <th>Submitted</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.members?.length === 0 && (
                          <tr><td colSpan={5} className="empty">All members were split into new clusters.</td></tr>
                        )}
                        {c.members?.map((m) => (
                          <tr key={m.id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={checkedIds.includes(m.id)}
                                onChange={() => toggleMember(m.id)}
                                aria-label={`Select ${m.ref}`}
                              />
                            </td>
                            <td>
                              <Link to={`/complaints/${m.id}`} className="ref">{m.ref}</Link>{" "}
                              <strong>{m.title}</strong>
                              <div className="muted tiny">{m.description}</div>
                            </td>
                            <td>{m.requester_name}</td>
                            <td>
                              <div className="cell-meta" style={{ marginTop: 0 }}>
                                <PriorityBadge priority={m.priority} />
                                <StatusBadge status={m.status} />
                              </div>
                            </td>
                            <td className="muted tiny">{fmtDateTime(m.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="two-col">
                  <div className="card">
                    <h2>Pairwise copy scores</h2>
                    {!c.copy_scores?.length ? (
                      <p className="muted">Only one report in this cluster — no pairwise copy discount needed.</p>
                    ) : (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr><th>Pair</th><th>Text sim</th><th>Δt (hrs)</th><th>Copy s<sub>ab</sub></th></tr>
                          </thead>
                          <tbody>
                            {c.copy_scores.map((cs, i) => (
                              <tr key={i}>
                                <td className="ref">{cs.a_ref || `QD-${1000 + cs.a}`} ↔ {cs.b_ref || `QD-${1000 + cs.b}`}</td>
                                <td>{fmt(cs.sim, 2)}</td>
                                <td>{fmt(cs.time_diff_hours, 2)}</td>
                                <td><strong>{fmt(cs.score, 3)}</strong></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="card">
                    <h2>Reporter list (staff only)</h2>
                    <p className="muted tiny" style={{ marginBottom: 10 }}>
                      Privacy safeguard: hidden from requesters so linked reports never reveal another person&apos;s complaint.
                    </p>
                    {!c.reporter_list?.length ? (
                      <p className="muted">No reporters.</p>
                    ) : (
                      <ul className="reporter-list">
                        {c.reporter_list.map((r, i) => (
                          <li key={i}>
                            <strong>{r.reporter_name || `User #${r.user_id}`}</strong>
                            <span className="ref">{r.complaint_ref || `QD-${1000 + r.complaint_id}`}</span>
                            <span className="muted tiny">{fmtDateTime(r.submitted_at)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {c.audit_events?.length > 0 && (
                  <div className="card">
                    <h2>Cluster decision &amp; replay log</h2>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr><th>When</th><th>Event</th><th>Actor</th><th>Details</th></tr>
                        </thead>
                        <tbody>
                          {c.audit_events.slice(0, 10).map((e) => (
                            <tr key={e.id}>
                              <td className="muted tiny">{fmtDateTime(e.created_at)}</td>
                              <td><span className="role-tag">{e.event_type}</span></td>
                              <td>{e.actor_name}</td>
                              <td className="muted tiny">{JSON.stringify(e.payload)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
