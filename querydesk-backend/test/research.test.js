// Independent numerical verification for the Research Calculation Trace & Validation module.
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";

process.env.MONGO_URI = "mongodb://127.0.0.1:1/none";
process.env.JWT_SECRET = "test-secret";
process.env.UPLOAD_DIR = path.join(os.tmpdir(), "qd-test-uploads");
process.env.NODE_ENV = "production";

mongoose.set("bufferCommands", false);

const { default: app } = await import("../app.js");
const { HDPS_CONFIG } = await import("../utils/constants.js");
const {
  buildComplaintTrace,
  validateComplaintTrace,
  finalizeResearchDataset,
  traceDatasetToCsv,
  flattenTraceRows,
  computeKendallTau,
  computeSpearmanRho,
} = await import("../utils/validation.js");
const { buildResearchXlsx } = await import("../utils/xlsxExport.js");

const approx = (actual, expected, tol = 1e-3, label = "") => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label ? label + ": " : ""}expected ${expected}, got ${actual} (tol=${tol})`
  );
};

const check = (name, fn) =>
  Promise.resolve()
    .then(fn)
    .then(
      () => console.log(`  ok  ${name}`),
      (e) => {
        console.error(`FAIL  ${name}\n`, e.message);
        process.exitCode = 1;
      }
    );

const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;
const call = async (p, opts = {}) => {
  const res = await fetch(base + p, opts);
  return { status: res.status, body: await res.json().catch(() => null) };
};

await check("Research routes require auth", async () => {
  assert.equal((await call("/hdps/research/trace")).status, 401);
  assert.equal((await call("/hdps/research/trace/1")).status, 401);
  assert.equal((await call("/hdps/research/validate", { method: "POST" })).status, 401);
});

// Hand-verified numerical example:
//   Cluster of n = 3 identical reports in Hostel Block A:
//     Report 101 at t = 0h, Report 102 at t = 12h, Report 103 at t = 24h
//   tau = 24h:
//     s_12 = 1 * exp(-12/24) = exp(-0.5) = 0.60653066
//     s_13 = 1 * exp(-24/24) = exp(-1.0) = 0.36787944
//     s_23 = 1 * exp(-12/24) = exp(-0.5) = 0.60653066
//     rho_bar = (0.60653066 + 0.36787944 + 0.60653066) / 3 = 0.52698025 -> 0.5270
//     n_eff = 3 / (1 + 2 * 0.52698025) = 1.4606
//   Group propensity: m_g = 3, y_g = 1.0, k = 5, y_bar = 2.0
//     b_g = (3*1 + 5*2) / (3 + 5) = 13 / 8 = 1.6250
//     n_cal = max(1, 1.4606 / 1.6250) = 1.0000 (floored at 1!)
//     i_crowd = 0.0000
//     c = 1.4606 / (1.4606 + 2) = 0.4221
//     i = 1 - (1 - 0.4) * (1 - 0) = 0.4000
//   AHP Base Score (priority = High -> 0.78):
//     B_raw = 0.45*0.78 + 0.25*0.78 + 0.30*0.40 = 0.351 + 0.195 + 0.12 = 0.6660
//     L(B) = High (0.666 >= 0.55) -> SLA = 24h
//     as_of = 36h -> elapsed = 36h -> aging = 0.35 * (36 / 24) = 0.5250
//     P(t) = 0.6660 + 0.5250 = 1.1910
await check("Independently verified numerical example (floored n_cal = 1)", async () => {
  const t0 = new Date("2026-06-01T00:00:00.000Z");
  const t12 = new Date("2026-06-01T12:00:00.000Z");
  const t24 = new Date("2026-06-02T00:00:00.000Z");
  const asOf = new Date("2026-06-02T12:00:00.000Z"); // 36h after t0

  const reports = [
    { _id: 101, user: 1, title: "Water supply outage in block", description: "no water since morning", group: "Hostel Block A", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.4, clusterId: 50, createdAt: t0 },
    { _id: 102, user: 2, title: "Water supply outage in block", description: "no water since morning", group: "Hostel Block A", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.4, clusterId: 50, createdAt: t12 },
    { _id: 103, user: 1, title: "Water supply outage in block", description: "no water since morning", group: "Hostel Block A", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.4, clusterId: 50, createdAt: t24 },
  ];
  const groupStats = {
    totalVerifiedProblems: 6,
    totalVerifiedReports: 12,
    yBar: 2.0,
    priorK: 5,
    byGroup: { "Hostel Block A": { mG: 3, totalReports: 3, yG: 1.0 } },
  };

  const trace = buildComplaintTrace({ complaint: reports[0], reports, groupStats, cluster: { _id: 50, status: "pending", verified: false }, asOf, config: HDPS_CONFIG });
  const m = trace.metrics;

  approx(m.mean_rho, (Math.exp(-0.5) + Math.exp(-1.0) + Math.exp(-0.5)) / 3, 1e-3, "mean_rho");
  approx(m.n_eff, 3 / (1 + 2 * 0.52698025), 1e-3, "n_eff");
  assert.equal(m.n_distinct, 2);
  approx(m.b_g, 1.625, 1e-4, "b_g");
  assert.equal(m.n_cal, 1);
  assert.equal(m.i_crowd, 0);
  approx(m.evidence_confidence, m.n_eff / (m.n_eff + 2), 1e-3, "c");
  approx(m.impact_score, 0.4, 1e-4, "i");
  approx(m.base_score, 0.666, 1e-3, "B");
  approx(m.aging_term, 0.525, 1e-4, "aging");
  approx(m.aged_score, 1.191, 1e-3, "P(t)");

  const val = validateComplaintTrace(trace, HDPS_CONFIG);
  assert.equal(val.failed, 0, `Expected 0 validation failures, got: ${JSON.stringify(val.checks.filter((c) => c.status === "fail"))}`);
  assert.equal(val.overall, "pass");
});

// Hand-verified example where n_cal > 1 and i_crowd > 0:
//   n = 8 completely independent reports (sim = 0), same timestamp, Hostel Block B
//   n_eff = 8.0, b_g = 2.0 (cold start y_bar = 2.0)
//   n_cal = 8 / 2 = 4.0
//   d_max = 16 -> i_crowd = log2(4) / log2(16) = 2 / 4 = 0.5
//   k_c = 2 -> c = 8 / (8 + 2) = 0.8
//   i_scope = 0.2 -> i = 1 - (1 - 0.2)*(1 - 0.8 * 0.5) = 1 - 0.8 * 0.6 = 0.52
//   priority = Medium (0.5) -> B = 0.45*0.5 + 0.25*0.5 + 0.30*0.52 = 0.35 + 0.156 = 0.506
await check("Independently verified numerical example (n_cal = 4, i_crowd = 0.5)", async () => {
  const t0 = new Date("2026-06-01T00:00:00.000Z");
  const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"];
  const reports = words.map((w, idx) => ({
    _id: 200 + idx, user: idx + 1, title: w, description: w,
    group: "Hostel Block B", priority: "Medium", status: "Open", category: "Hostel",
    safetyFlagged: false, scopeImpact: 0.2, clusterId: 60, createdAt: t0,
  }));
  const groupStats = { totalVerifiedProblems: 4, totalVerifiedReports: 8, yBar: 2.0, priorK: 5, byGroup: {} };

  const trace = buildComplaintTrace({ complaint: reports[0], reports, groupStats, cluster: { _id: 60, status: "pending", verified: false }, asOf: t0, config: HDPS_CONFIG });
  const m = trace.metrics;

  assert.equal(m.n, 8);
  assert.equal(m.mean_rho, 0);
  assert.equal(m.n_eff, 8);
  assert.equal(m.cold_start, true);
  assert.equal(m.b_g, 2);
  assert.equal(m.n_cal, 4);
  assert.equal(m.i_crowd, 0.5);
  assert.equal(m.evidence_confidence, 0.8);
  assert.equal(m.impact_score, 0.52);
  assert.equal(m.base_score, 0.506);
  assert.equal(m.aging_term, 0);
  assert.equal(m.aged_score, 0.506);

  const val = validateComplaintTrace(trace, HDPS_CONFIG);
  assert.equal(val.failed, 0);
  assert.equal(val.overall, "warn"); // cold_start properly flagged as warning!
});

await check("Validator catches tampered intermediate values and broken safety floor", async () => {
  const t0 = new Date("2026-06-01T00:00:00.000Z");
  const c = {
    _id: 301, user: 1, title: "Gas leak hazard", description: "unsafe leak",
    group: "Mess Hall", priority: "Critical", status: "Open", category: "Mess",
    safetyFlagged: true, scopeImpact: 0.4, clusterId: 70, createdAt: t0,
  };
  const groupStats = { totalVerifiedProblems: 2, totalVerifiedReports: 2, yBar: 1.0, priorK: 5, byGroup: { "Mess Hall": { mG: 2, yG: 1.0 } } };
  const trace = buildComplaintTrace({ complaint: c, reports: [c], groupStats, asOf: t0, config: HDPS_CONFIG });
  // Tamper with values to simulate a bug
  trace.metrics.evidence_confidence = 0.999; // wrong (should be 1/3)
  trace.metrics.base_score = 0.2;            // violates safety floor 0.85!
  trace.metrics.priority_level = "Low";      // violates safety level Critical!
  const val = validateComplaintTrace(trace, HDPS_CONFIG);
  assert.equal(val.overall, "fail");
  assert.ok(val.checks.find((ch) => ch.id === "formula_evidence_confidence").status === "fail");
  assert.ok(val.checks.find((ch) => ch.id === "formula_ahp_and_safety").status === "fail");
});

await check("Reproducibility & Export parity (JSON == CSV == XLSX)", async () => {
  const t0 = new Date("2026-06-01T00:00:00.000Z");
  const asOf = new Date("2026-06-01T06:00:00.000Z");
  const c1 = { _id: 1, user: 1, title: "Fire alarm danger", description: "fire unsafe", group: "Mess Hall", priority: "Critical", status: "Open", category: "Mess", safetyFlagged: true, scopeImpact: 0.5, clusterId: 1, createdAt: t0 };
  const c2 = { _id: 2, user: 2, title: "Minor lamp request", description: "improve slow light", group: "Hostel Block A", priority: "Low", status: "Open", category: "Infrastructure", safetyFlagged: false, scopeImpact: 0.15, clusterId: 2, createdAt: t0 };
  const stats = { totalVerifiedProblems: 2, totalVerifiedReports: 2, yBar: 1.0, priorK: 5, byGroup: { "Mess Hall": { mG: 1, yG: 1.0 }, "Hostel Block A": { mG: 1, yG: 1.0 } } };

  const build = () =>
    finalizeResearchDataset({
      traces: [
        buildComplaintTrace({ complaint: c1, reports: [c1], groupStats: stats, asOf, config: HDPS_CONFIG }),
        buildComplaintTrace({ complaint: c2, reports: [c2], groupStats: stats, asOf, config: HDPS_CONFIG }),
      ],
      groupStats: stats,
      asOf,
      config: HDPS_CONFIG,
    });

  const ds1 = build();
  const ds2 = build();
  assert.equal(ds1.reproducibility_hash, ds2.reproducibility_hash);
  assert.equal(ds1.items[0].id, 1); // safety-flagged ranked #1

  // CSV parity check
  const csv = traceDatasetToCsv(ds1);
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 3); // header + 2 rows
  const headers = lines[0].split(",");
  const row1 = lines[1].split(",").map((v) => v.replace(/^"|"$/g, ""));
  const idxP = headers.indexOf("final_score_P_t");
  const idxHash = headers.indexOf("reproducibility_hash");
  assert.equal(Number(row1[idxP]), ds1.items[0].metrics.aged_score);
  assert.equal(row1[idxHash], ds1.reproducibility_hash);

  // Flatten parity check
  const flat = flattenTraceRows(ds1);
  assert.equal(flat[0].n_eff, ds1.items[0].metrics.n_eff);
  assert.equal(flat[0].b_g, ds1.items[0].metrics.b_g);
  assert.equal(flat[0].evidence_confidence_c, ds1.items[0].metrics.evidence_confidence);
  assert.equal(flat[0].collective_impact_i, ds1.items[0].metrics.impact_score);

  // XLSX structure & value parity check (parse stored ZIP archive XML directly)
  const buf = buildResearchXlsx(ds1, [{ group: "Mess Hall", m_g: 1, total_verified_reports: 1, y_g: 1.0, b_g: 1.0, cold_start: false }]);
  assert.equal(buf.readUInt32LE(0), 0x04034b50); // valid ZIP local header magic
  const rawStr = buf.toString("utf8");
  assert.ok(rawStr.includes("Calculations"));
  assert.ok(rawStr.includes("Parameters"));
  assert.ok(rawStr.includes("Validation"));
  assert.ok(rawStr.includes("PairwiseCopyScores"));
  assert.ok(rawStr.includes("Propensity"));
  assert.ok(rawStr.includes(String(ds1.items[0].metrics.aged_score)));
  assert.ok(rawStr.includes(ds1.reproducibility_hash));
});

await check("Rank correlation helpers (Kendall's tau & Spearman's rho)", async () => {
  const a = new Map([[1, 1], [2, 2], [3, 3], [4, 4]]);
  const b = new Map([[1, 1], [2, 2], [3, 3], [4, 4]]);
  const rev = new Map([[1, 4], [2, 3], [3, 2], [4, 1]]);
  assert.equal(computeKendallTau(a, b), 1);
  assert.equal(computeKendallTau(a, rev), -1);
  assert.equal(computeSpearmanRho(a, b), 1);
  assert.equal(computeSpearmanRho(a, rev), -1);
});

await check("Precision policy: S2 rounding drift eliminated at 6 decimals (tol=1e-5)", async () => {
  const t0 = new Date("2026-12-21T12:00:00.000Z");
  const h = 3600000;
  const reports = [
    { _id: 201, user: 911, title: "Drinking fountain stopped working", description: "ground floor dispenser gives zero flow since morning", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 40 * h) },
    { _id: 202, user: 912, title: "Empty storage tank upstairs", description: "taps dry across second wing washrooms today", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 32 * h) },
    { _id: 203, user: 913, title: "Pump tripped after midnight", description: "motor breaker keeps shutting off automatically", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 24 * h) },
    { _id: 204, user: 914, title: "No bathing supply available", description: "residents struggling before classes begin", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 16 * h) },
    { _id: 205, user: 915, title: "Pipeline pressure completely gone", description: "plumber inspection required immediately upstairs", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 10 * h) },
    { _id: 206, user: 916, title: "Utility valve leaking heavily", description: "basement junction flooding concrete staircase", group: "Hostel Block C", priority: "High", status: "Open", category: "Hostel", safetyFlagged: false, scopeImpact: 0.45, clusterId: 2, createdAt: new Date(t0.getTime() - 4 * h) },
  ];
  const stats = { totalVerifiedProblems: 31, totalVerifiedReports: 101, yBar: 101 / 31, priorK: 5, byGroup: { "Hostel Block C": { mG: 5, totalReports: 6, yG: 1.2 } } };
  const trace = buildComplaintTrace({ complaint: reports[0], reports, groupStats: stats, cluster: { _id: 2, status: "pending", verified: false }, asOf: t0, config: HDPS_CONFIG });
  const val = validateComplaintTrace(trace, HDPS_CONFIG, { tolerance: 1e-5 });
  assert.equal(val.failed, 0, `Unexpected validation failures: ${JSON.stringify(val.checks.filter((c) => c.status === "fail"))}`);
  const effCheck = val.checks.find((c) => c.id === "formula_effective_reporters");
  assert.equal(effCheck.status, "pass");
  assert.ok(effCheck.delta <= 1e-5, `Expected delta <= 1e-5, got ${effCheck.delta}`);
});

server.close();
mongoose.disconnect();
