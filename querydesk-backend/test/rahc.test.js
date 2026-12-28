import assert from "node:assert/strict";
import { HDPS_CONFIG, HDPS_MODES } from "../utils/constants.js";
import {
  computeCopyScores,
  computeHistoricalPropensityStats,
  computePropensity,
  resolveClusterEffectiveCount,
  scoreComplaintInCluster,
  compareHdpsModes,
  scoreAblationVariant,
} from "../utils/hdps.js";
import { runComparisonExperiment } from "../experiments/compareHdps.js";

const approx = (actual, expected, tol = 1e-5, label = "") => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
};

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log("Running RAHC-HDPS unit tests...");

const NOW = new Date("2026-12-28T12:00:00.000Z");
const mkReport = (id, title, desc, hoursAgo, extra = {}) => ({
  _id: id,
  title,
  description: desc,
  group: extra.group || "Hostel Block A",
  category: extra.category || "Hostel",
  priority: extra.priority || "Medium",
  scopeImpact: extra.scopeImpact ?? 0.35,
  safetyFlagged: Boolean(extra.safetyFlagged),
  createdAt: new Date(NOW.getTime() - hoursAgo * 3600000),
});

// 1. Original BASELINE_HDPS compatibility
test("1. Original BASELINE_HDPS compatibility", () => {
  const stats = {
    totalVerifiedProblems: 2,
    yBar: 5.0,
    yBarStar: 2.0,
    priorK: 5,
    byGroup: {
      "Hostel Block A": { mG: 5, yG: 8.0, yGStar: 2.0 },
    },
  };
  const p = computePropensity("Hostel Block A", stats, 5, HDPS_MODES.BASELINE);
  // (5 * 8 + 5 * 5) / (5 + 5) = 65 / 10 = 6.5
  approx(p.bG, 6.5, 1e-6, "baseline b_g");
  assert.equal(p.mode, HDPS_MODES.BASELINE);

  const rep = mkReport(1, "Damaged faucet", "Pipe dripping continuously in bathroom", 10);
  const sDefault = scoreComplaintInCluster({ complaint: rep, reports: [rep], groupStats: stats, now: NOW });
  const sBase = scoreComplaintInCluster({ complaint: rep, reports: [rep], groupStats: stats, now: NOW, mode: HDPS_MODES.BASELINE });
  assert.equal(sDefault.mode, HDPS_MODES.BASELINE);
  assert.equal(sDefault.agedScore, sBase.agedScore);
  assert.equal(sDefault.bG, sBase.bG);
  assert.ok(!sBase.explanation.includes("RAHC_HDPS"), "baseline explanation must remain unchanged");
});

// 2. Historical effective-count aggregation (y_g*, y_bar*, b_g*)
test("2. Historical effective-count aggregation", () => {
  const clusters = [
    { _id: 1, group: "Mess Hall", status: "confirmed", verified: true, n: 10, nEff: 2.0, verifiedAt: "2026-12-01T00:00:00Z" },
    { _id: 2, group: "Mess Hall", status: "confirmed", verified: true, n: 10, nEff: 4.0, verifiedAt: "2026-12-02T00:00:00Z" },
    { _id: 3, group: "Lab Complex", status: "confirmed", verified: true, n: 4, nEff: 4.0, verifiedAt: "2026-12-03T00:00:00Z" },
  ];
  const stats = computeHistoricalPropensityStats(clusters, { priorK: 5 });
  assert.equal(stats.totalVerifiedProblems, 3);
  approx(stats.yBar, 24 / 3, 1e-6, "y_bar"); // 8.0
  approx(stats.yBarStar, 10 / 3, 1e-6, "y_bar*"); // 3.333333
  approx(stats.byGroup["Mess Hall"].yG, 10.0, 1e-6, "Mess y_g");
  approx(stats.byGroup["Mess Hall"].yGStar, 3.0, 1e-6, "Mess y_g*");

  const pRahc = computePropensity("Mess Hall", stats, 5, HDPS_MODES.RAHC);
  const expectedBGStar = (2 * 3.0 + 5 * (10 / 3)) / (2 + 5);
  approx(pRahc.bG, expectedBGStar, 1e-5, "b_g*");
  assert.ok(pRahc.bG < pRahc.bGBaseline, "b_g* should be lower than raw b_g under contaminated history");
});

// 3. Cold-start group and empty history
test("3. Cold-start group fallback", () => {
  const clusters = [
    { _id: 1, group: "Hostel Block A", status: "confirmed", verified: true, n: 6, nEff: 3.0 },
  ];
  const stats = computeHistoricalPropensityStats(clusters, { priorK: 5 });
  const pColdRahc = computePropensity("Academic Block", stats, 5, HDPS_MODES.RAHC);
  assert.equal(pColdRahc.coldStart, true);
  assert.equal(pColdRahc.mG, 0);
  approx(pColdRahc.bG, 3.0, 1e-6, "cold-start RAHC uses y_bar*");
  approx(pColdRahc.bGBaseline, 6.0, 1e-6, "cold-start baseline uses y_bar");

  const emptyStats = computeHistoricalPropensityStats([]);
  const pEmpty = computePropensity("New Group", emptyStats, 5, HDPS_MODES.RAHC);
  assert.equal(pEmpty.coldStart, true);
  approx(pEmpty.bG, 1.0, 1e-6, "empty history falls back to 1.0");
});

// 4. Single-report cluster (lower bound & division-by-zero protection)
test("4. Single-report cluster floor and zero-division safety", () => {
  const rep = mkReport(10, "Broken fan", "Ceiling fan stopped working", 2);
  const cs = computeCopyScores([rep]);
  assert.equal(cs.n, 1);
  assert.equal(cs.nEff, 1);
  assert.equal(cs.meanRho, 0);

  const stats = { yBar: 0, yBarStar: 0, byGroup: {} }; // force degenerate zero values
  const cmp = compareHdpsModes({ complaint: rep, reports: [rep], groupStats: stats, now: NOW });
  assert.ok(Number.isFinite(cmp.baseline_final_priority_score));
  assert.ok(Number.isFinite(cmp.proposed_final_priority_score));
  assert.equal(cmp.baseline_calibrated_count, 1);
  assert.equal(cmp.proposed_calibrated_count, 1);
});

// 5. Highly dependent reports (n_eff approaches 1)
test("5. Highly dependent reports discount toward 1", () => {
  const reports = Array.from({ length: 12 }, (_, i) =>
    mkReport(i + 1, "Water outage Hostel Block A", "Urgent water outage in Hostel Block A please fix", 1 + i * 0.01)
  );
  const cs = computeCopyScores(reports, 24);
  assert.ok(cs.meanRho > 0.95, `expected high meanRho, got ${cs.meanRho}`);
  assert.ok(cs.nEff < 1.5, `expected nEff near 1, got ${cs.nEff}`);
});

// 6. Fully independent reports (n_eff == n)
test("6. Fully independent reports retain full count", () => {
  const vocab = [
    ["Damaged faucet", "Pipe dripping continuously inside northern bathroom"],
    ["Cracked window", "Glass shutter rattling loudly above courtyard"],
    ["Faulty scanner", "Biometric terminal rejects smartcard entrance"],
    ["Clogged drain", "Rainwater pooling near stairwell basement"],
  ];
  const reports = vocab.map(([t, d], i) => mkReport(i + 1, t, d, i * 48));
  const cs = computeCopyScores(reports, 24);
  approx(cs.meanRho, 0, 1e-6, "disjoint reports meanRho");
  approx(cs.nEff, 4, 1e-6, "disjoint reports nEff");
});

// 7. Missing nEff values (recompute from reports -> meanRho -> raw fallback)
test("7. Missing nEff fallback chain", () => {
  // Fallback via meanRho when reports & nEff missing
  const rRho = resolveClusterEffectiveCount({ n: 5, meanRho: 0.25 });
  approx(rRho.nEff, 5 / (1 + 4 * 0.25), 1e-6, "recomputed from meanRho");
  assert.equal(rRho.source, "recomputed_meanRho");
  assert.equal(rRho.usedFallback, false);

  // Fallback to raw count when nEff and meanRho both missing
  const rRaw = resolveClusterEffectiveCount({ n: 5 });
  assert.equal(rRaw.nEff, 5);
  assert.equal(rRaw.source, "raw_fallback");
  assert.equal(rRaw.usedFallback, true);

  // Recompute directly from supplied reports
  const reports = [
    mkReport(1, "Power failure", "Urgent power failure third floor corridor", 1),
    mkReport(2, "Power failure", "Urgent power failure third floor corridor", 1.1),
  ];
  const rRep = resolveClusterEffectiveCount({ n: 2, nEff: null }, { reports, tauHours: 24 });
  assert.equal(rRep.source, "recomputed_reports");
  assert.ok(rRep.nEff < 1.1, `expected recomputed nEff < 1.1, got ${rRep.nEff}`);
});

// 8. Invalid historical values (NaN, negative, Infinity, nEff > n)
test("8. Invalid historical values handled safely", () => {
  const clusters = [
    { _id: 1, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, nEff: NaN },
    { _id: 2, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, nEff: -3 },
    { _id: 3, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, nEff: Infinity },
    { _id: 4, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, nEff: 99 },
  ];
  const stats = computeHistoricalPropensityStats(clusters);
  assert.equal(stats.invalidClusters, 4);
  assert.equal(stats.fallbackClusters, 4);
  assert.ok(Number.isFinite(stats.yBarStar) && stats.yBarStar >= 1);

  // Missing yBarStar/yGStar triggers safe fallback in computePropensity
  const p = computePropensity("Hostel Block A", { yBar: 4, yBarStar: NaN, byGroup: { "Hostel Block A": { mG: 3, yG: 6, yGStar: -1 } } }, 5, HDPS_MODES.RAHC);
  assert.equal(p.propensityFallback, true);
  assert.ok(Number.isFinite(p.bG) && p.bG > 0);
});

// 9. No self-inclusion and chronological cutoff leakage prevention
test("9. No self-inclusion and chronological cutoffDate guard", () => {
  const earlyReports = [
    mkReport(1, "Mess food spoiled", "Dinner rice smelled sour in Mess Hall", 200),
    mkReport(2, "Mess food spoiled", "Dinner rice smelled sour in Mess Hall", 199),
  ];
  const futureReport = mkReport(3, "Mess food spoiled", "Dinner rice smelled sour in Mess Hall", -48); // in the future
  const clusters = [
    { _id: 10, group: "Mess Hall", status: "confirmed", verified: true, n: 3, nEff: 1.05, verifiedAt: "2026-12-20T00:00:00Z" },
    { _id: 20, group: "Mess Hall", status: "confirmed", verified: true, n: 50, nEff: 1.1, verifiedAt: "2026-12-25T00:00:00Z" },
    { _id: 30, group: "Mess Hall", status: "confirmed", verified: true, n: 100, nEff: 1.0, verifiedAt: "2027-01-10T00:00:00Z" }, // after cutoff
  ];
  const reportsByCluster = new Map([[10, [...earlyReports, futureReport]]]);
  const stats = computeHistoricalPropensityStats(clusters, {
    excludeClusterId: 20,
    cutoffDate: NOW,
    reportsByCluster,
  });
  assert.equal(stats.excludedSelf, 1);
  assert.equal(stats.excludedAfterCutoff, 1);
  assert.equal(stats.totalVerifiedProblems, 1);
  // Future report #3 must be stripped, leaving n = 2 instead of 3!
  approx(stats.byGroup["Mess Hall"].yG, 2, 1e-6, "future report excluded");
});

// 10. Preservation of safety-critical priority
test("10. Safety-critical floor preserved under both modes", () => {
  const stats = {
    yBar: 15,
    yBarStar: 1.2,
    byGroup: {
      "Mess Hall": { mG: 10, yG: 20, yGStar: 1.1 },
    },
  };
  const safetyComplaint = mkReport(77, "Gas leak near kitchen", "Strong gas leak danger in Mess Hall", 1, {
    group: "Mess Hall",
    priority: "Low",
    scopeImpact: 0.05,
    safetyFlagged: true,
  });
  const cmp = compareHdpsModes({ complaint: safetyComplaint, reports: [safetyComplaint], groupStats: stats, now: NOW });
  assert.equal(cmp.baseline_priority_level, "Critical");
  assert.equal(cmp.proposed_priority_level, "Critical");
  assert.ok(cmp.baseline.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR);
  assert.ok(cmp.rahc.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR);
});

// 11. Deterministic experiment output + ablation sanity
test("11. Deterministic compareHdps experiment & ablation variants", () => {
  const r1 = runComparisonExperiment({ writeOutputs: false, seed: 20261228 });
  const r2 = runComparisonExperiment({ writeOutputs: false, seed: 20261228 });
  assert.equal(r1.comparison.length, 8);
  assert.equal(r1.ablation.length, 40); // 8 scenarios x 5 variants
  assert.equal(r1.coordination_escalation_sweep.length, 7);
  for (let i = 0; i < r1.comparison.length; i++) {
    assert.equal(r1.comparison[i].baseline_final_priority_score, r2.comparison[i].baseline_final_priority_score);
    assert.equal(r1.comparison[i].proposed_final_priority_score, r2.comparison[i].proposed_final_priority_score);
    assert.equal(r1.comparison[i].proposed_propensity, r2.comparison[i].proposed_propensity);
  }
  const rep = mkReport(99, "Lab projector bulb dead", "Projector dark inside Lab Complex", 4, { group: "Lab Complex" });
  const ab = scoreAblationVariant({ variant: "M5_rahc_hdps", complaint: rep, reports: [rep], groupStats: r1.historical_summary, now: NOW });
  assert.equal(ab.variant, "M5_rahc_hdps");
  assert.ok(Number.isFinite(ab.agedScore));
});

console.log(`All ${passed} RAHC-HDPS unit tests passed.`);
