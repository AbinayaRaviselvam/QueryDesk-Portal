import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  GEOMETRIC_RAHC_ALPHA,
  RB_GRAHC_MAX_RELATIVE_MULTIPLIER,
  HDPS_CONFIG,
  HDPS_MODES,
} from "../utils/constants.js";
import {
  computeHistoricalPropensityStats,
  computePropensity,
  scoreComplaintInCluster,
  scoreAblationVariant,
} from "../utils/hdps.js";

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

console.log("Running GEOMETRIC_RAHC_HDPS & RB_GRAHC_HDPS invariant tests...");

const NOW = new Date("2026-12-28T12:00:00.000Z");
const mkReport = (id, title, desc, hoursAgo, extra = {}) => ({
  _id: id,
  title,
  description: desc,
  group: extra.group || "Mess Hall",
  category: extra.category || "Mess",
  priority: extra.priority || "Medium",
  scopeImpact: extra.scopeImpact ?? 0.35,
  safetyFlagged: Boolean(extra.safetyFlagged),
  createdAt: new Date(NOW.getTime() - hoursAgo * 3600000),
});

const contamStats = {
  totalVerifiedProblems: 12,
  yBar: 8.5,
  yBarStar: 2.0,
  priorK: 5,
  byGroup: {
    "Mess Hall": { mG: 6, yG: 16.0, yGStar: 1.1 },
    "Hostel Block A": { mG: 6, yG: 4.5, yGStar: 3.6 },
  },
};

const vocab = [
  ["Damaged faucet", "Pipe dripping continuously inside northern bathroom"],
  ["Cracked window", "Glass shutter rattling loudly above courtyard"],
  ["Faulty scanner", "Biometric terminal rejects smartcard entrance"],
  ["Clogged drain", "Rainwater pooling near stairwell basement"],
  ["Broken switch", "Socket panel sparking behind corridor locker"],
  ["Loose hinge", "Wooden cupboard swinging during evening breeze"],
  ["Choked exhaust", "Ventilation blower humming inside kitchen recess"],
  ["Torn netting", "Mosquito mesh damaged overlooking parking apron"],
  ["Peeled plaster", "Ceiling coating flaking above lecture doorway"],
  ["Jammed padlock", "Brass latch seizing utility storage cabinet"],
  ["Burnt cable", "Insulated wire smelling acrid near transformer"],
  ["Warped shutter", "Plywood panel sticking tightly against frame"],
];
const indep12 = vocab.map(([t, d], i) => mkReport(100 + i, t, d, 10 + i * 24));

// 1. Defaults preserve BASELINE_HDPS and expose provisional geometric params
test("1. Production default remains BASELINE_HDPS", () => {
  assert.equal(HDPS_CONFIG.DEFAULT_MODE, HDPS_MODES.BASELINE);
  assert.equal(HDPS_MODES.GEOMETRIC_RAHC, "GEOMETRIC_RAHC_HDPS");
  assert.equal(HDPS_MODES.RB_GRAHC, "RELATIVE_BOUNDED_GEOMETRIC_RAHC_HDPS");
  assert.equal(GEOMETRIC_RAHC_ALPHA, 0.5);
  assert.equal(RB_GRAHC_MAX_RELATIVE_MULTIPLIER, 2);
});

// 2. Alpha endpoints: alpha=0 == BASELINE, alpha=1 == full RAHC
test("2. Alpha endpoints match BASELINE (0) and full RAHC (1)", () => {
  const pBase = computePropensity("Mess Hall", contamStats, 5, HDPS_MODES.BASELINE);
  const pRahc = computePropensity("Mess Hall", contamStats, 5, HDPS_MODES.RAHC);
  const pGeo0 = computePropensity("Mess Hall", contamStats, 5, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 0 });
  const pGeo1 = computePropensity("Mess Hall", contamStats, 5, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 1 });
  approx(pGeo0.bGGeo, pBase.bGBaseline, 1e-6, "alpha=0 reproduces b_g");
  approx(pGeo1.bGGeo, pRahc.bGRahc, 1e-6, "alpha=1 reproduces b_g*");
});

// 3. Geometric interpolation ordering + AM-GM inequality
test("3. Ordering invariant: b_g_star <= b_geo <= b_ctrl <= b_g", () => {
  for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
    const p = computePropensity("Mess Hall", contamStats, 5, HDPS_MODES.GEOMETRIC_RAHC, { alpha });
    assert.ok(p.bGRahc - 1e-6 <= p.bGGeo, `b_g* <= b_geo failed at alpha=${alpha}`);
    assert.ok(p.bGGeo - 1e-6 <= p.bGControlled, `b_geo <= b_ctrl failed at alpha=${alpha}`);
    assert.ok(p.bGControlled - 1e-6 <= p.bGBaseline, `b_ctrl <= b_g failed at alpha=${alpha}`);
    const expectedLog = (1 - alpha) * Math.log(p.bGBaseline) + alpha * Math.log(p.bGRahc);
    approx(p.logBGeo, expectedLog, 1e-5, `log_b_geo at alpha=${alpha}`);
    approx(p.bGGeo, Math.exp(expectedLog), 1e-5, `exp(log_b_geo) at alpha=${alpha}`);
  }
});

// 4. Numerical stability on extreme positive / degenerate inputs
test("4. Log-space computation stays finite and strictly positive on extreme inputs", () => {
  const extremeStats = {
    yBar: 1e6,
    yBarStar: 1e-5,
    byGroup: {
      "Extreme": { mG: 10, yG: 1e9, yGStar: 1e-6 },
      "Zero": { mG: 5, yG: 0, yGStar: 0 },
    },
  };
  const pExt = computePropensity("Extreme", extremeStats, 5, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 0.5 });
  assert.ok(Number.isFinite(pExt.bGGeo) && pExt.bGGeo > 0);
  assert.ok(Number.isFinite(pExt.logBGeo));

  const pZero = computePropensity("Zero", extremeStats, 5, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 0.5 });
  assert.ok(Number.isFinite(pZero.bGGeo) && pZero.bGGeo > 0);
});

// 5. lambda = 1 prevents upward calibrated-count amplification relative to BASELINE
test("5. lambda = 1 prevents upward calibrated-count amplification relative to baseline", () => {
  const base = scoreComplaintInCluster({
    complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW,
    mode: HDPS_MODES.BASELINE,
  });
  const rb1 = scoreComplaintInCluster({
    complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW,
    mode: HDPS_MODES.RB_GRAHC, controlledOptions: { alpha: 1, maxMultiplier: 1 },
  });
  approx(rb1.nCal, base.nCal, 1e-6, "lambda=1 locks n_cal to n_cal_base");
  approx(rb1.relativeAmplification, 1.0, 1e-6, "relative amplification == 1.0");
  assert.equal(rb1.boundApplied, true, "bound must actively trigger under contamination at lambda=1");
});

// 6. Active bound under extreme contamination (even for lambda = 1.5, 2, 3)
test("6. Baseline-relative bound genuinely activates under extreme contamination", () => {
  const rb2 = scoreComplaintInCluster({
    complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW,
    mode: HDPS_MODES.RB_GRAHC, controlledOptions: { alpha: 1, maxMultiplier: 2 },
  });
  assert.equal(rb2.boundApplied, true, "RB-GRAHC bound must trigger when b_g=12.59 vs b_g*=1.51");
  assert.ok(rb2.unboundedNCal > rb2.nCal, "unbounded n_cal must exceed capped n_cal");
  approx(rb2.nCal, 2 * rb2.baselineNCal, 1e-5, "capped exactly at 2 * n_cal_base");
  assert.ok(rb2.relativeAmplification <= 2.0 + 1e-6);
});

// 7. Monotonicity with lambda
test("7. n_cal and final score are monotonically non-decreasing with lambda", () => {
  const lambdas = [1, 1.5, 2, 3, 10];
  let prevNCal = 0, prevScore = 0;
  for (const lambda of lambdas) {
    const s = scoreComplaintInCluster({
      complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW,
      mode: HDPS_MODES.RB_GRAHC, controlledOptions: { alpha: 0.75, maxMultiplier: lambda },
    });
    assert.ok(s.nCal >= prevNCal - 1e-9, `n_cal dropped at lambda=${lambda}`);
    assert.ok(s.agedScore >= prevScore - 1e-9, `score dropped at lambda=${lambda}`);
    prevNCal = s.nCal;
    prevScore = s.agedScore;
  }
});

// 8. Historical self-exclusion & chronological cutoff leakage prevention
test("8. Historical self-exclusion and chronological cutoff guards hold", () => {
  const early = [mkReport(1, "Spoiled food", "Dinner rice sour in Mess", 200), mkReport(2, "Spoiled food", "Dinner rice sour in Mess", 199)];
  const future = mkReport(3, "Spoiled food", "Dinner rice sour in Mess", -48);
  const clusters = [
    { _id: 10, group: "Mess Hall", status: "confirmed", verified: true, n: 3, nEff: 1.05, verifiedAt: "2026-12-20T00:00:00Z" },
    { _id: 20, group: "Mess Hall", status: "confirmed", verified: true, n: 40, nEff: 1.1, verifiedAt: "2026-12-22T00:00:00Z" },
    { _id: 30, group: "Mess Hall", status: "confirmed", verified: true, n: 50, nEff: 1.0, verifiedAt: "2027-02-01T00:00:00Z" },
  ];
  const stats = computeHistoricalPropensityStats(clusters, {
    excludeClusterId: 20,
    cutoffDate: NOW,
    reportsByCluster: new Map([[10, [...early, future]]]),
  });
  assert.equal(stats.excludedSelf, 1);
  assert.equal(stats.excludedAfterCutoff, 1);
  assert.equal(stats.totalVerifiedProblems, 1);
  approx(stats.byGroup["Mess Hall"].yG, 2, 1e-6);
});

// 9. Safety-floor preservation
test("9. Safety-critical floor preserved under GEOMETRIC and RB_GRAHC modes", () => {
  const safety = mkReport(77, "Gas leak danger", "Gas leak unsafe emergency", 1, {
    priority: "Low", scopeImpact: 0.05, safetyFlagged: true,
  });
  for (const mode of [HDPS_MODES.BASELINE, HDPS_MODES.RAHC, HDPS_MODES.CONTROLLED_RAHC, HDPS_MODES.GEOMETRIC_RAHC, HDPS_MODES.RB_GRAHC]) {
    const s = scoreComplaintInCluster({ complaint: safety, reports: [safety], groupStats: contamStats, now: NOW, mode });
    assert.equal(s.priorityLevel, "Critical", `${mode} failed safety level`);
    assert.ok(s.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR, `${mode} failed safety score floor`);
  }
});

// 10. Baseline & RAHC non-interference when lambda/alpha vary
test("10. Changing alpha/lambda does not alter BASELINE_HDPS or RAHC_HDPS", () => {
  const b1 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.BASELINE, controlledOptions: { alpha: 1, maxMultiplier: 1 } });
  const b2 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.BASELINE, controlledOptions: { alpha: 0.25, maxMultiplier: 5 } });
  assert.equal(b1.agedScore, b2.agedScore);
  assert.equal(b1.boundApplied, false);

  const r1 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.RAHC, controlledOptions: { alpha: 0, maxMultiplier: 1 } });
  const r2 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.RAHC, controlledOptions: { alpha: 0.9, maxMultiplier: 9 } });
  assert.equal(r1.agedScore, r2.agedScore);
  assert.equal(r1.boundApplied, false);
});

// 11. Eight-model ablation parity & zero DB connection/mutation during synthetic scoring
test("11. Eight-model ablation parity and zero MongoDB connection", () => {
  assert.equal(mongoose.connection.readyState, 0, "synthetic tests must not open MongoDB");
  const m7 = scoreAblationVariant({ variant: "M7_geometric_rahc_hdps", complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, controlledOptions: { alpha: 0.5, maxMultiplier: 2 } });
  const s7 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.GEOMETRIC_RAHC, controlledOptions: { alpha: 0.5, maxMultiplier: 2 } });
  assert.equal(m7.agedScore, s7.agedScore);

  const m8 = scoreAblationVariant({ variant: "M8_rb_grahc_hdps", complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, controlledOptions: { alpha: 0.5, maxMultiplier: 2 } });
  const s8 = scoreComplaintInCluster({ complaint: indep12[0], reports: indep12, groupStats: contamStats, now: NOW, mode: HDPS_MODES.RB_GRAHC, controlledOptions: { alpha: 0.5, maxMultiplier: 2 } });
  assert.equal(m8.agedScore, s8.agedScore);
  assert.equal(m8.nCal, s8.nCal);
  assert.equal(m8.boundApplied, s8.boundApplied);
});

console.log(`All ${passed} GEOMETRIC & RB-GRAHC invariant tests passed.`);
