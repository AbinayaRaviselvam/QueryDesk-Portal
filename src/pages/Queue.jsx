import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import StatCard from "../components/StatCard.jsx";
import { StatusBadge, PriorityBadge, CategoryBadge } from "../components/Badges.jsx";
import { CATEGORIES, GROUPS, PRIORITIES, fmtDuration } from "../utils/helpers.js";

const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(Number(n)) ? "-" : Number(n).toFixed(d));

export default function Queue() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [category, setCategory] = useState("All");
  const [group, setGroup] = useState("All");
  const [priority, setPriority] = useState("All");
  const [needsReview, setNeedsReview] = useState(false);
  const [includeDone, setIncludeDone] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [overrideTarget, setOverrideTarget] = useState(null);
  const [ovPriority, setOvPriority] = useState("High");
  const [ovScore, setOvScore] = useState("");
  const [ovReason, setOvReason] = useState("");
  const [busy, setBusy] = useState(false);

  const loadQueue = (opts = {}) => {
    setError("");
    return api
      .getQueue({
        category,
        group,
        priority,
        needs_review: needsReview ? "true" : "",
        include_done: includeDone ? "true" : "",
        log: opts.log ? "true" : "",
      })
      .then((res) => {
        setData(res);
        if (opts.log) setNotice("Logged current queue score snapshot to the audit log for offline replay.");
      })
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    loadQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, group, priority, needsReview, includeDone]);

  const openOverride = (item) => {
    setOverrideTarget(item);
    setOvPriority(item.priority);
    setOvScore(item.score_override?.active && item.score_override?.score !== null ? String(item.score_override.score) : "");
    setOvReason("");
    setNotice("");
    setError("");
  };

  const submitOverride = async (e) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setBusy(true);
    setError("");
    try {
      await api.overrideScore(overrideTarget.id, user, {
        priority: ovPriority,
        score: ovScore === "" ? null : Number(ovScore),
        reason: ovReason.trim(),
      });
      setNotice(`Override logged for ${overrideTarget.ref}.`);
      setOverrideTarget(null);
      await loadQueue();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const items = data?.items || [];
  const reviewCount = items.filter((i) => i.score_breakdown?.needs_review).length;
  const safetyCount = items.filter((i) => i.score_breakdown?.safety_flagged).length;

  return (
    <>
      <PageHeader
        eyebrow="HDPS Scheduling"
        title="Ranked priority queue"
        subtitle="Complaints ordered by propensity-calibrated collective impact with SLA-relative aging. Expand any row for its plain-word evidence breakdown."
      >
        <button className="btn btn-outline" onClick={() => loadQueue({ log: true })} disabled={!data}>
          Log replay snapshot
        </button>
        <Link to="/clusters" className="btn">Review duplicate clusters</Link>
      </PageHeader>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {data && (
        <div className="stat-grid">
          <StatCard label="Queued complaints" value={data.count} icon="layers" tone="blue" hint={`${safetyCount} safety override`} />
          <StatCard label="Routed for review" value={reviewCount} icon="alert" tone="amber" hint="High impact, low confidence" />
          <StatCard label="Verified problems" value={data.propensity_summary?.total_verified_problems ?? 0} icon="check" tone="green" hint="Supply baseline y_g" />
          <StatCard
            label="Campus mean (ȳ)"
            value={fmt(data.propensity_summary?.campus_mean_y_bar, 2)}
            icon="chart"
            tone="violet"
            hint={`Prior strength k = ${data.propensity_summary?.prior_k ?? 5}`}
          />
        </div>
      )}

      <div className="toolbar">
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="All">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="All">All groups</option>
          {GROUPS.map((g) => <option key={g}>{g}</option>)}
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="All">All priorities</option>
          {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <label className="check toolbar-check">
          <input type="checkbox" checked={needsReview} onChange={(e) => setNeedsReview(e.target.checked)} />
          <span>Needs review only</span>
        </label>
        <label className="check toolbar-check">
          <input type="checkbox" checked={includeDone} onChange={(e) => setIncludeDone(e.target.checked)} />
          <span>Include resolved</span>
        </label>
      </div>

      {!data && !error && <div className="spinner">Computing ranked queue...</div>}

      {data && (
        <div className="card table-card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Complaint</th>
                  <th>Priority</th>
                  <th>Reports → n<sub>eff</sub></th>
                  <th>Group / b<sub>g</sub></th>
                  <th>Conf. (c)</th>
                  <th>P(t) Score</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr><td colSpan={8} className="empty">No complaints match your queue filters.</td></tr>
                )}
                {items.map((item) => {
                  const sb = item.score_breakdown || {};
                  const isOpen = expanded === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr className={sb.needs_review ? "row-review" : ""}>
                        <td className="rank-cell">{item.rank}</td>
                        <td>
                          <div className="queue-title">
                            <Link to={`/complaints/${item.id}`} className="ref">{item.ref}</Link>{" "}
                            <strong>{item.title}</strong>
                          </div>
                          <div className="cell-meta">
                            <CategoryBadge category={item.category} />
                            <StatusBadge status={item.status} />
                            {sb.safety_flagged && <span className="badge badge-safety">Safety Override</span>}
                            {sb.needs_review && <span className="badge badge-review">Needs Review</span>}
                            {item.score_override?.active && <span className="badge badge-override">Override</span>}
                          </div>
                        </td>
                        <td><PriorityBadge priority={item.priority} /></td>
                        <td className="num-cell">
                          <strong>{sb.n}</strong> → <strong>{fmt(sb.n_eff, 2)}</strong>
                          {sb.n > 1 && <div className="muted tiny">ρ̄ = {fmt(sb.mean_rho, 2)}</div>}
                        </td>
                        <td>
                          <div>{sb.group}</div>
                          <div className="muted tiny">
                            b<sub>g</sub> = {fmt(sb.b_g, 2)} {sb.cold_start ? "(cold start)" : `(m=${sb.m_g})`}
                          </div>
                        </td>
                        <td className="num-cell">
                          <strong>{fmt(sb.evidence_confidence, 2)}</strong>
                          <div className="muted tiny">i = {fmt(sb.impact_score, 2)}</div>
                        </td>
                        <td className="num-cell">
                          <span className="score-pill">{fmt(sb.aged_score, 3)}</span>
                          <div className="muted tiny">B={fmt(sb.base_score, 2)} + {fmt(sb.aging_term, 2)}</div>
                        </td>
                        <td>
                          <div className="action-stack">
                            <button
                              type="button"
                              className="btn btn-outline btn-xs"
                              onClick={() => setExpanded(isOpen ? null : item.id)}
                            >
                              {isOpen ? "Hide evidence" : "Evidence"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-xs"
                              onClick={() => openOverride(item)}
                            >
                              Override
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="evidence-row">
                          <td colSpan={8}>
                            <div className="evidence-panel">
                              <div className="evidence-head">
                                <strong>Evidence Explanation (Plain Words)</strong>
                                {sb.cluster_id && (
                                  <Link to={`/clusters?id=${sb.cluster_id}`} className="ref">
                                    Open cluster {sb.cluster_ref} ({sb.cluster_status})
                                  </Link>
                                )}
                              </div>
                              <p className="evidence-text">{sb.explanation}</p>

                              <div className="metric-grid">
                                <div className="metric-box"><span>Reports (n)</span><strong>{sb.n}</strong></div>
                                <div className="metric-box"><span>Effective (n<sub>eff</sub>)</span><strong>{fmt(sb.n_eff, 2)}</strong></div>
                                <div className="metric-box"><span>Mean copy (ρ̄)</span><strong>{fmt(sb.mean_rho, 3)}</strong></div>
                                <div className="metric-box"><span>Baseline (b<sub>g</sub>)</span><strong>{fmt(sb.b_g, 2)}</strong></div>
                                <div className="metric-box"><span>Calibrated (n<sub>cal</sub>)</span><strong>{fmt(sb.n_cal, 2)}</strong></div>
                                <div className="metric-box"><span>Crowd impact (i<sub>crowd</sub>)</span><strong>{fmt(sb.i_crowd, 3)}</strong></div>
                                <div className="metric-box"><span>Scope impact (i<sub>scope</sub>)</span><strong>{fmt(sb.i_scope, 2)}</strong></div>
                                <div className="metric-box"><span>Confidence (c)</span><strong>{fmt(sb.evidence_confidence, 3)}</strong></div>
                                <div className="metric-box"><span>Combined impact (i)</span><strong>{fmt(sb.impact_score, 3)}</strong></div>
                                <div className="metric-box"><span>Impact contrib. (w<sub>i</sub>·i)</span><strong>+{fmt(sb.impact_contribution, 3)}</strong></div>
                                <div className="metric-box"><span>Base score (B)</span><strong>{fmt(sb.base_score, 3)}</strong></div>
                                <div className="metric-box"><span>SLA / Wait</span><strong>{fmtDuration(sb.elapsed_hours)} / {fmtDuration(sb.sla_hours)}</strong></div>
                              </div>

                              {sb.copy_scores?.length > 0 && (
                                <div className="mini-section">
                                  <h4>Pairwise Copy Scores (s<sub>ab</sub> = sim · e<sup>−Δt/τ</sup>)</h4>
                                  <div className="chip-list">
                                    {sb.copy_scores.map((cs, i) => (
                                      <span key={i} className="copy-chip">
                                        QD-{1000 + cs.a} ↔ QD-{1000 + cs.b}: sim {fmt(cs.sim, 2)}, Δt {fmt(cs.time_diff_hours, 2)}h → <strong>s={fmt(cs.score, 2)}</strong>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {overrideTarget && (
        <div className="modal-backdrop" onClick={() => setOverrideTarget(null)}>
          <form className="card modal-card" onClick={(e) => e.stopPropagation()} onSubmit={submitOverride}>
            <h2>Override priority / score — {overrideTarget.ref}</h2>
            <p className="muted" style={{ marginBottom: 14 }}>
              Every manual override is recorded in the append-only audit log for human oversight and offline replay.
            </p>
            {overrideTarget.score_breakdown?.safety_flagged && (
              <div className="alert alert-warning">
                Safety override is active on this complaint. Confirm any change carefully.
              </div>
            )}
            <div className="form-row">
              <div className="field">
                <label htmlFor="ov-prio">Priority</label>
                <select id="ov-prio" value={ovPriority} onChange={(e) => setOvPriority(e.target.value)}>
                  {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ov-score">Base score override (optional, 0–2)</label>
                <input
                  id="ov-score"
                  type="number"
                  step="0.01"
                  min="0"
                  max="2"
                  placeholder="Keep computed"
                  value={ovScore}
                  onChange={(e) => setOvScore(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="ov-reason">Reason (required)</label>
              <textarea
                id="ov-reason"
                value={ovReason}
                onChange={(e) => setOvReason(e.target.value)}
                placeholder="Explain why staff is overriding the computed score or priority..."
                required
              />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setOverrideTarget(null)}>Cancel</button>
              <button className="btn" disabled={busy}>{busy ? "Saving..." : "Save logged override"}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
