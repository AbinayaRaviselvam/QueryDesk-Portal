import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import PageHeader from "../components/PageHeader.jsx";
import StatCard from "../components/StatCard.jsx";
import { fmtDuration } from "../utils/helpers.js";

function DurationBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.avg_hours || 0));
  return rows.map((r) => (
    <div className="bar-row bar-row-wide" key={r.name}>
      <span>{r.name}</span>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${((r.avg_hours || 0) / max) * 100}%` }} />
      </div>
      <span className="bar-count">{fmtDuration(r.avg_hours)}</span>
    </div>
  ));
}

export default function Analytics() {
  const [data, setData] = useState(null);
  const [propensity, setPropensity] = useState(null);
  const [auditCount, setAuditCount] = useState(null);
  const [error, setError] = useState("");
  const [exportErr, setExportErr] = useState("");

  useEffect(() => {
    api.getAnalytics().then(setData).catch((e) => setError(e.message));
    api.getPropensity().then(setPropensity).catch(() => {});
    api.getAuditLogs({ limit: 500 }).then((r) => setAuditCount(r.count)).catch(() => {});
  }, []);

  const exportCsv = async () => {
    setExportErr("");
    try {
      const csv = await api.downloadAuditLogsCsv();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "querydesk-hdps-audit-log.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportErr(e.message);
    }
  };

  const exportJson = async () => {
    setExportErr("");
    try {
      const res = await api.getAuditLogs({ limit: 2000 });
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "querydesk-hdps-audit-log.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportErr(e.message);
    }
  };

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="spinner">Loading analytics...</div>;

  return (
    <>
      <PageHeader eyebrow="Insights" title="Resolution time analytics" subtitle="How quickly complaints are resolved, measured from submission to resolution." />

      <div className="stat-grid">
        <StatCard label="Average resolution time" value={fmtDuration(data.avg_resolution_hours)} icon="clock" tone="blue" />
        <StatCard label="Resolved complaints" value={`${data.resolved} / ${data.total}`} icon="check" tone="green" hint={`${data.open} still open`} />
        <StatCard label="Resolved within SLA" value={data.within_sla_pct === null ? "-" : `${data.within_sla_pct}%`} icon="shield" tone="violet" />
        <StatCard label="Fastest resolution" value={fmtDuration(data.fastest_hours)} icon="chart" tone="amber" />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head"><h2>Average time by category</h2></div>
          <DurationBars rows={data.by_category} />
        </div>

        <div className="card">
          <div className="card-head"><h2>Performance by priority</h2></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Priority</th><th>SLA target</th><th>Average</th><th>Resolved</th></tr>
              </thead>
              <tbody>
                {data.by_priority.map((r) => (
                  <tr key={r.name}>
                    <td><strong>{r.name}</strong></td>
                    <td>{fmtDuration(r.sla_hours)}</td>
                    <td>
                      <span className={r.avg_hours !== null && r.avg_hours > r.sla_hours ? "text-bad" : "text-ok"}>
                        {fmtDuration(r.avg_hours)}
                      </span>
                    </td>
                    <td>{r.resolved} / {r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card spaced">
        <div className="card-head"><h2>Staff performance</h2></div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Staff member</th><th>Assigned</th><th>Resolved</th><th>Average resolution time</th></tr>
            </thead>
            <tbody>
              {data.by_staff.map((r) => (
                <tr key={r.name}>
                  <td><strong>{r.name}</strong></td>
                  <td>{r.count}</td>
                  <td>{r.resolved}</td>
                  <td>{fmtDuration(r.avg_hours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {propensity && (
        <div className="card spaced">
          <div className="card-head">
            <div>
              <h2>Reporting-propensity calibration (b<sub>g</sub>) &amp; replay audit</h2>
              <p className="muted tiny">
                Verified problems: {propensity.total_verified_problems} · Campus mean ȳ = {Number(propensity.y_bar).toFixed(2)} · Prior strength k = {propensity.prior_k} · τ = {propensity.config?.tau_hours}h · k<sub>c</sub> = {propensity.config?.confidence_kc} · d<sub>max</sub> = {propensity.config?.d_max}
                {auditCount !== null ? ` · Logged audit events: ${auditCount}` : ""}
              </p>
            </div>
            <div className="action-row">
              <button type="button" className="btn btn-outline btn-xs" onClick={exportCsv}>Export Audit CSV</button>
              <button type="button" className="btn btn-outline btn-xs" onClick={exportJson}>Export Audit JSON</button>
            </div>
          </div>
          {exportErr && <div className="alert alert-error">{exportErr}</div>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Group</th><th>Verified problems (m<sub>g</sub>)</th><th>Observed mean (y<sub>g</sub>)</th><th>Shrunk baseline (b<sub>g</sub>)</th><th>Status</th></tr>
              </thead>
              <tbody>
                {propensity.groups.map((g) => (
                  <tr key={g.group}>
                    <td><strong>{g.group}</strong></td>
                    <td>{g.m_g}</td>
                    <td>{g.y_g === null ? "-" : Number(g.y_g).toFixed(2)}</td>
                    <td><strong>{Number(g.b_g).toFixed(2)}</strong></td>
                    <td>
                      {g.cold_start ? (
                        <span className="badge badge-open">Cold start (uses ȳ)</span>
                      ) : (
                        <span className="badge badge-resolved">Calibrated</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
