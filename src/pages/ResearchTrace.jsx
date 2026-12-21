import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/index.js";
import PageHeader from "../components/PageHeader.jsx";
import StatCard from "../components/StatCard.jsx";
import { CategoryBadge, PriorityBadge, StatusBadge } from "../components/Badges.jsx";
import { CATEGORIES, GROUPS, PRIORITIES, fmtDateTime } from "../utils/helpers.js";

const fmt = (v, d = 4) => {
  if (v === null || v === undefined || v === "") return "UNAVAILABLE";
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(d) : String(v);
};

const provBadgeClass = (p) => {
  if (p === "actual") return "badge-prov-actual";
  if (p === "estimated") return "badge-prov-estimated";
  if (p === "derived") return "badge-prov-derived";
  return "badge-prov-unavailable";
};

const statusBadgeClass = (s) => {
  if (s === "pass") return "badge-val-pass";
  if (s === "warn") return "badge-val-warn";
  return "badge-val-fail";
};

export default function ResearchTrace() {
  const [tab, setTab] = useState("matrix");
  const [dataset, setDataset] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detailTrace, setDetailTrace] = useState(null);
  const [asOf, setAsOf] = useState("");
  const [category, setCategory] = useState("All");
  const [group, setGroup] = useState("All");
  const [priority, setPriority] = useState("All");
  const [includeDone, setIncludeDone] = useState(true);
  const [valFilter, setValFilter] = useState("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState("");

  const queryParams = (overrideAsOf) => ({
    as_of: overrideAsOf !== undefined ? overrideAsOf : asOf || undefined,
    category,
    group,
    priority,
    include_done: includeDone ? "true" : "false",
  });

  const loadDataset = (overrideAsOf) => {
    setError("");
    return api
      .getResearchTrace(queryParams(overrideAsOf))
      .then((res) => {
        setDataset(res);
        if (!asOf && res.as_of) setAsOf(res.as_of);
        if (res.items.length && (!selectedId || !res.items.some((x) => x.id === selectedId))) {
          setSelectedId(res.items[0].id);
        }
      })
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    loadDataset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, group, priority, includeDone]);

  useEffect(() => {
    if (!selectedId) {
      setDetailTrace(null);
      return;
    }
    let on = true;
    api
      .getComplaintResearchTrace(selectedId, { as_of: dataset?.as_of || asOf || undefined })
      .then((res) => on && setDetailTrace(res))
      .catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [selectedId, dataset?.as_of]);

  const pinNow = () => {
    const nowIso = new Date().toISOString();
    setAsOf(nowIso);
    setNotice(`Pinned evaluation timestamp to ${nowIso} for reproducible exports.`);
    loadDataset(nowIso);
  };

  const applyAsOf = (e) => {
    e.preventDefault();
    setNotice("");
    loadDataset(asOf.trim());
  };

  const handleExport = async (format) => {
    setExporting(format);
    setError("");
    setNotice("");
    try {
      const targetAsOf = dataset?.as_of || asOf;
      const { blob, filename, hash } = await api.downloadResearchExport(format, queryParams(targetAsOf));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${filename}${hash ? ` (SHA-256: ${hash.slice(0, 12)}…)` : ""}. Values match this dashboard snapshot.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setExporting("");
    }
  };

  const inspectComplaint = (id) => {
    setSelectedId(id);
    setTab("trace");
  };

  const items = dataset?.items || [];
  const valSummary = dataset?.validation_summary;
  const activeItem = detailTrace?.item || items.find((x) => x.id === selectedId) || null;
  const filteredValItems = items.filter((it) => valFilter === "all" || it.validation?.overall === valFilter);

  return (
    <>
      <PageHeader
        eyebrow="Research Verification"
        title="Calculation trace & mathematical validation"
        subtitle="Inspect every formula, intermediate variable, baseline comparison, and automatic invariant check using QueryDesk's live HDPS calculations."
      >
        <button type="button" className="btn btn-outline" disabled={!dataset || exporting !== ""} onClick={() => handleExport("csv")}>
          {exporting === "csv" ? "Exporting..." : "Export CSV"}
        </button>
        <button type="button" className="btn btn-outline" disabled={!dataset || exporting !== ""} onClick={() => handleExport("xlsx")}>
          {exporting === "xlsx" ? "Exporting..." : "Export Excel (.xlsx)"}
        </button>
        <button type="button" className="btn" disabled={!dataset || exporting !== ""} onClick={() => handleExport("json")}>
          {exporting === "json" ? "Exporting..." : "Export JSON"}
        </button>
      </PageHeader>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {dataset && (
        <div className="stat-grid">
          <StatCard label="Complaints traced" value={dataset.count} icon="layers" tone="blue" hint={`ȳ = ${fmt(dataset.propensity_summary?.campus_mean_y_bar, 2)} (k=${dataset.propensity_summary?.prior_k})`} />
          <StatCard label="Checks passed" value={`${valSummary?.passed ?? 0} / ${valSummary?.total_checks ?? 0}`} icon="check" tone="green" hint={`${valSummary?.warnings ?? 0} warning(s)`} />
          <StatCard label="Validation failures" value={valSummary?.failed ?? 0} icon="alert" tone={valSummary?.failed ? "amber" : "green"} hint={valSummary?.failed ? "Inspect Validation tab" : "All invariants hold"} />
          <StatCard
            label="Reproducibility hash"
            value={dataset.reproducibility_hash ? dataset.reproducibility_hash.slice(0, 10) : "-"}
            icon="shield"
            tone="violet"
            hint={`as_of: ${dataset.as_of.slice(0, 19).replace("T", " ")}Z`}
          />
        </div>
      )}

      <div className="card research-controls">
        <form className="toolbar" style={{ marginBottom: 0 }} onSubmit={applyAsOf}>
          <input
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
            placeholder="ISO timestamp (as_of) for reproducible aging"
            title="Fixed evaluation timestamp (ISO 8601)"
          />
          <button type="submit" className="btn btn-outline">Apply as_of</button>
          <button type="button" className="btn btn-outline" onClick={pinNow}>Pin now</button>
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
            <input type="checkbox" checked={includeDone} onChange={(e) => setIncludeDone(e.target.checked)} />
            <span>Include resolved</span>
          </label>
        </form>
      </div>

      <div className="tab-group spaced" style={{ marginBottom: 18 }}>
        {[
          ["matrix", "Calculation Matrix"],
          ["trace", "Individual Trace"],
          ["baselines", "Baseline Comparison"],
          ["validation", "Mathematical Validation"],
        ].map(([key, label]) => (
          <button key={key} type="button" className={`tab-btn ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {!dataset && !error && <div className="spinner">Running calculation trace &amp; validation...</div>}

      {dataset && tab === "matrix" && (
        <div className="card table-card">
          <div className="table-wrap">
            <table className="table-click table-compact">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>ID / Category</th>
                  <th>n / n<sub>dist</sub></th>
                  <th>ρ̄</th>
                  <th>n<sub>eff</sub></th>
                  <th>b<sub>g</sub></th>
                  <th>n<sub>cal</sub></th>
                  <th>i<sub>crowd</sub></th>
                  <th>i<sub>scope</sub></th>
                  <th>c (k<sub>c</sub>)</th>
                  <th>i</th>
                  <th>B</th>
                  <th>Aging</th>
                  <th>P(t)</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr><td colSpan={15} className="empty">No complaints match your filters.</td></tr>
                )}
                {items.map((it) => {
                  const m = it.metrics;
                  return (
                    <tr key={it.id} onClick={() => inspectComplaint(it.id)}>
                      <td className="rank-cell">{it.rank}</td>
                      <td>
                        <strong className="ref">{it.ref}</strong>
                        <div className="muted tiny">{it.category} · {it.group}</div>
                      </td>
                      <td className="num-cell">{m.n} / {m.n_distinct}</td>
                      <td className="num-cell">{fmt(m.mean_rho, 3)}</td>
                      <td className="num-cell"><strong>{fmt(m.n_eff, 3)}</strong></td>
                      <td className="num-cell">{fmt(m.b_g, 3)}{m.cold_start ? "*" : ""}</td>
                      <td className="num-cell">{fmt(m.n_cal, 3)}</td>
                      <td className="num-cell">{fmt(m.i_crowd, 3)}</td>
                      <td className="num-cell">{fmt(m.i_scope, 2)}</td>
                      <td className="num-cell">{fmt(m.evidence_confidence, 3)} <span className="muted tiny">({m.k_c})</span></td>
                      <td className="num-cell"><strong>{fmt(m.impact_score, 3)}</strong></td>
                      <td className="num-cell">{fmt(m.base_score, 3)}</td>
                      <td className="num-cell">+{fmt(m.aging_term, 3)}</td>
                      <td className="num-cell"><span className="score-pill">{fmt(m.aged_score, 4)}</span></td>
                      <td>
                        <span className={`badge ${statusBadgeClass(it.validation?.overall)}`}>
                          {it.validation?.overall?.toUpperCase()} ({it.validation?.passed}/{it.validation?.total})
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted tiny" style={{ padding: "10px 16px" }}>
            * Cold-start group (m<sub>g</sub> = 0): b<sub>g</sub> falls back to campus mean ȳ. Click any row to inspect the full step-by-step formula trace and audit history.
          </p>
        </div>
      )}

      {dataset && tab === "trace" && (
        <div className="trace-view">
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="card-head" style={{ flexWrap: "wrap", gap: 12 }}>
              <div className="field" style={{ marginBottom: 0, minWidth: 320, flex: 1 }}>
                <label htmlFor="trace-select">Select complaint to inspect</label>
                <select id="trace-select" value={selectedId || ""} onChange={(e) => setSelectedId(Number(e.target.value))}>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      #{it.rank} · {it.ref} — {it.title} ({it.category}, P={fmt(it.metrics.aged_score, 3)})
                    </option>
                  ))}
                </select>
              </div>
              {activeItem && (
                <div className="badge-row" style={{ marginBottom: 0 }}>
                  <CategoryBadge category={activeItem.category} />
                  <PriorityBadge priority={activeItem.priority} />
                  <StatusBadge status={activeItem.status} />
                  {activeItem.metrics.safety_flagged && <span className="badge badge-safety">Safety Override</span>}
                  {activeItem.metrics.manual_override_active && <span className="badge badge-override">Manual Override</span>}
                  <Link to={`/complaints/${activeItem.id}`} className="btn btn-outline btn-xs">Open complaint</Link>
                </div>
              )}
            </div>
            {activeItem && (
              <div className="provenance-legend">
                <span className="badge badge-prov-actual">Actual (DB / Input)</span>
                <span className="badge badge-prov-estimated">Estimated (Heuristic / Shrunk)</span>
                <span className="badge badge-prov-derived">Derived (Formula Output)</span>
                <span className="badge badge-prov-unavailable">Unavailable / Fallback</span>
              </div>
            )}
          </div>

          {activeItem && (
            <>
              <div className="step-list">
                {activeItem.steps.map((st) => (
                  <div className="card step-card" key={st.id}>
                    <div className="step-head">
                      <span className="step-tag">Step {st.section}</span>
                      <h3>{st.title}</h3>
                      <span className="step-output">
                        {st.output.name} = <strong>{st.output.value === null ? "UNAVAILABLE" : String(st.output.value)}</strong>
                      </span>
                    </div>
                    <div className="formula-box">
                      <code>{st.formula}</code>
                    </div>
                    <div className="input-chips">
                      {st.inputs.map((inp, idx) => (
                        <span key={idx} className={`input-chip badge ${provBadgeClass(inp.provenance)}`}>
                          {inp.name}: <strong>{inp.value === null ? "UNAVAILABLE" : String(inp.value)}</strong>
                        </span>
                      ))}
                    </div>
                    <p className="substituted-line"><strong>Substituted:</strong> <code>{st.substituted}</code></p>
                    {st.note && <p className="muted tiny">{st.note}</p>}
                  </div>
                ))}
              </div>

              {activeItem.copy_scores?.length > 0 && (
                <div className="card spaced">
                  <h2>Pairwise copy-score derivations</h2>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Pair</th><th>sim(x<sub>a</sub>, x<sub>b</sub>)</th><th>Δt (hrs)</th><th>exp(−Δt/τ)</th><th>Substitution</th><th>s<sub>ab</sub></th></tr>
                      </thead>
                      <tbody>
                        {activeItem.copy_scores.map((cs, i) => (
                          <tr key={i}>
                            <td className="ref">{cs.a_ref} ↔ {cs.b_ref}</td>
                            <td>{fmt(cs.sim, 4)}</td>
                            <td>{fmt(cs.time_diff_hours, 2)}</td>
                            <td>{fmt(cs.decay, 4)}</td>
                            <td className="tiny"><code>{cs.substituted}</code></td>
                            <td><strong>{fmt(cs.score, 4)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeItem.missing_or_unavailable?.length > 0 && (
                <div className="card spaced">
                  <h2>Unavailable / estimated input disclosures</h2>
                  <ul className="disclosure-list">
                    {activeItem.missing_or_unavailable.map((d, i) => (
                      <li key={i}>
                        <span className={`badge ${provBadgeClass(d.status === "unavailable" ? "unavailable" : "estimated")}`}>{d.status}</span>
                        <strong>{d.field}</strong>
                        <span className="muted">{d.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="card spaced">
                <h2>Persisted calculation history (AuditLog)</h2>
                {!detailTrace?.calculation_history?.length ? (
                  <p className="muted">No persisted audit log entries found for this complaint yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Timestamp</th><th>Event</th><th>Actor</th><th>Payload</th></tr>
                      </thead>
                      <tbody>
                        {detailTrace.calculation_history.map((e) => (
                          <tr key={e.id}>
                            <td className="muted tiny">{fmtDateTime(e.created_at)}</td>
                            <td><span className="role-tag">{e.event_type}</span></td>
                            <td>{e.actor_name}</td>
                            <td className="tiny"><code>{JSON.stringify(e.payload)}</code></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {dataset && tab === "baselines" && (
        <>
          {dataset.baseline_comparison && Object.keys(dataset.baseline_comparison).length > 0 && (
            <div className="card" style={{ marginBottom: 18 }}>
              <h2>Rank agreement summary (Proposed HDPS vs Baselines)</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Baseline / Ablation</th><th>Kendall&apos;s τ</th><th>Spearman&apos;s ρ</th></tr>
                  </thead>
                  <tbody>
                    {Object.entries(dataset.baseline_comparison).map(([k, v]) => (
                      <tr key={k}>
                        <td><strong>{v.label}</strong></td>
                        <td className="num-cell">{v.kendall_tau === null ? "UNAVAILABLE" : fmt(v.kendall_tau, 4)}</td>
                        <td className="num-cell">{v.spearman_rho === null ? "UNAVAILABLE" : fmt(v.spearman_rho, 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card table-card">
            <div className="table-wrap">
              <table className="table-compact">
                <thead>
                  <tr>
                    <th>Complaint</th>
                    <th>Proposed HDPS<br /><span className="tiny">(Score / Rank)</span></th>
                    <th>Raw Count<br /><span className="tiny">(n, b<sub>g</sub>=1)</span></th>
                    <th>Δ vs Raw</th>
                    <th>Distinct<br /><span className="tiny">(n<sub>dist</sub>, b<sub>g</sub>=1)</span></th>
                    <th>n<sub>eff</sub> Only<br /><span className="tiny">(b<sub>g</sub>=1)</span></th>
                    <th>Propensity Only<br /><span className="tiny">(n, b<sub>g</sub>)</span></th>
                    <th>Static / FCFS / SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <strong className="ref">{it.ref}</strong> {it.title}
                        <div className="muted tiny">{it.category} · {it.group} · n={it.metrics.n}, n<sub>eff</sub>={fmt(it.metrics.n_eff, 2)}, b<sub>g</sub>={fmt(it.metrics.b_g, 2)}</div>
                      </td>
                      <td className="num-cell"><strong>{fmt(it.metrics.aged_score, 4)}</strong> / #{it.rank}</td>
                      <td className="num-cell">{fmt(it.baselines.raw_count.aged_score, 4)} / #{it.baseline_ranks.raw_count}</td>
                      <td className="num-cell">
                        <span className={it.rank_deltas.vs_raw_count > 0 ? "text-ok" : it.rank_deltas.vs_raw_count < 0 ? "text-bad" : "muted"}>
                          {it.rank_deltas.vs_raw_count > 0 ? `+${it.rank_deltas.vs_raw_count}` : it.rank_deltas.vs_raw_count}
                        </span>
                      </td>
                      <td className="num-cell">{fmt(it.baselines.distinct_requesters.aged_score, 4)} / #{it.baseline_ranks.distinct_requesters}</td>
                      <td className="num-cell">{fmt(it.baselines.n_eff_only.aged_score, 4)} / #{it.baseline_ranks.n_eff_only}</td>
                      <td className="num-cell">{fmt(it.baselines.propensity_only.aged_score, 4)} / #{it.baseline_ranks.propensity_only}</td>
                      <td className="num-cell muted tiny">#{it.baseline_ranks.static_priority} / #{it.baseline_ranks.fcfs} / #{it.baseline_ranks.earliest_sla}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {dataset && tab === "validation" && (
        <>
          <div className="toolbar">
            <div className="tab-group">
              {["all", "pass", "warn", "fail"].map((s) => (
                <button key={s} type="button" className={`tab-btn ${valFilter === s ? "active" : ""}`} onClick={() => setValFilter(s)}>
                  {s.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {dataset.methodology_notes?.length > 0 && (
            <div className="card" style={{ marginBottom: 18 }}>
              <h2>Methodology &amp; data-integrity audit notes</h2>
              <ul className="disclosure-list">
                {dataset.methodology_notes.map((n, i) => (
                  <li key={i}>
                    <span className={`badge ${n.status === "unavailable" ? "badge-prov-unavailable" : "badge-prov-estimated"}`}>{n.status}</span>
                    <strong>{n.variable}</strong>
                    <span className="muted">{n.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {filteredValItems.map((it) => (
            <div className="card spaced" key={it.id}>
              <div className="card-head">
                <div>
                  <span className="ref">{it.ref}</span> <strong>{it.title}</strong>
                  <div className="muted tiny">{it.category} · {it.group} · Rank #{it.rank}</div>
                </div>
                <span className={`badge ${statusBadgeClass(it.validation.overall)}`}>
                  {it.validation.overall.toUpperCase()} · {it.validation.passed} pass / {it.validation.warnings} warn / {it.validation.failed} fail
                </span>
              </div>
              <div className="table-wrap">
                <table className="table-compact">
                  <thead>
                    <tr><th>Check</th><th>Status</th><th>Expected</th><th>Actual</th><th>Δ</th><th>Details</th></tr>
                  </thead>
                  <tbody>
                    {it.validation.checks.map((ch) => (
                      <tr key={ch.id}>
                        <td><strong>{ch.label}</strong></td>
                        <td><span className={`badge ${statusBadgeClass(ch.status)}`}>{ch.status.toUpperCase()}</span></td>
                        <td className="tiny"><code>{ch.expected === null ? "-" : String(ch.expected)}</code></td>
                        <td className="tiny"><code>{ch.actual === null ? "-" : String(ch.actual)}</code></td>
                        <td className="num-cell tiny">{ch.delta === null ? "-" : fmt(ch.delta, 6)}</td>
                        <td className="muted tiny">{ch.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
