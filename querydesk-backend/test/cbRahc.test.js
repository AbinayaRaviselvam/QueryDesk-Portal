import assert from "node:assert/strict";
import {
  CONTROLLED_RAHC_ALPHA,
  CONTROLLED_RAHC_MAX_MULTIPLIER,
  HDPS_CONFIG,
  HDPS_MODES,
} from "../utils/constants.js";
import {
  computeCalibratedImpact,
  computeCopyScores,
  computeHistoricalPropensityStats,
  computePropensity,
  resolveControlledRahcParams,
  scoreComplaintInCluster,
  compareHdpsModes,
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

console.log("Running CB-RAHC-HDPS mathematical invariant tests...");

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

const contaminatedStats = {
  totalVerifiedProblems: 10,
  yBar: 7.5,
  yBarStar: 2.2,
  priorK: 5,
  byGroup: {
    "Mess Hall": { mG: 6, yG: 12.0, yGStar: 1.5 },
    "Hostel Block A": { mG: 4, yG: 4.5, yGStar: 3.6 },
  },
};

const indepVocab = [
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
];

const indep10 = indepVocab.map(([t, d], i) => mkReport(100 + i, t, d, 10 + i * 24));

// 1. Provisional default constants preserved & BASELINE_HDPS remains production default
test("1. Defaults preserve BASELINE_HDPS and expose provisional alpha/lambda", () => {
  assert.equal(HDPS_CONFIG.DEFAULT_MODE, HDPS_MODES.BASELINE);
  assert.equal(HDPS_MODES.CONTROLLED_RAHC, "CONTROLLED_RAHC_HDPS");
  assert.equal(CONTROLLED_RAHC_ALPHA, 0.5);
  assert.equal(CONTROLLED_RAHC_MAX_MULTIPLIER, 2);
});

// 2. alpha = 0 reproduces original historical propensity
test("2. alpha = 0 reproduces original BASELINE_HDPS propensity", () => {
  const pBase = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.BASELINE);
  const pCtrl0 = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0, maxMultiplier: 2 });
  approx(pCtrl0.bG, pBase.bG, 1e-6, "b_g_controlled(alpha=0) == b_g");
  approx(pCtrl0.bGControlled, pBase.bGBaseline, 1e-6, "bGControlled == bGBaseline");
});

// 3. alpha = 1 reproduces full RAHC historical propensity before applying separate bound
test("3. alpha = 1 reproduces full RAHC propensity before bound", () => {
  const pRahc = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.RAHC);
  const pCtrl1 = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 1, maxMultiplier: 1 });
  approx(pCtrl1.bG, pRahc.bG, 1e-6, "b_g_controlled(alpha=1) == b_g*");

  const sRahc = scoreComplaintInCluster({
    complaint: indep10[0],
    reports: indep10,
    groupStats: contaminatedStats,
    now: NOW,
    mode: HDPS_MODES.RAHC,
  });
  const sCtrl1Unbound = scoreComplaintInCluster({
    complaint: indep10[0],
    reports: indep10,
    groupStats: contaminatedStats,
    now: NOW,
    mode: HDPS_MODES.CONTROLLED_RAHC,
    controlledOptions: { alpha: 1, maxMultiplier: 100 },
  });
  approx(sCtrl1Unbound.nCal, sRahc.nCal, 1e-6, "unbounded n_cal at alpha=1 matches RAHC");
  approx(sCtrl1Unbound.agedScore, sRahc.agedScore, 1e-6, "unbounded agedScore at alpha=1 matches RAHC");
});

// 4. Intermediate alpha lies strictly between baseline and RAHC propensity
test("4. Intermediate alpha lies between b_g* and b_g", () => {
  const p25 = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.25 });
  const p50 = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.5 });
  const p75 = computePropensity("Mess Hall", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.75 });
  assert.ok(p50.bGRahc < p75.bG && p75.bG < p50.bG && p50.bG < p25.bG && p25.bG < p50.bGBaseline);
  const expected50 = 0.5 * p50.bGBaseline + 0.5 * p50.bGRahc;
  approx(p50.bG, expected50, 1e-5, "linear interpolation at alpha=0.5");
});

// 5. Controlled propensity remains strictly positive
test("5. Controlled propensity remains strictly positive even on degenerate zero stats", () => {
  const p = computePropensity("Empty", { yBar: 0, yBarStar: 0, byGroup: {} }, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.7 });
  assert.ok(Number.isFinite(p.bG) && p.bG > 0);
  const pTiny = computePropensity("Tiny", { yBar: -5, yBarStar: -1, byGroup: {} }, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 1 });
  assert.ok(Number.isFinite(pTiny.bG) && pTiny.bG > 0);
});

// 6. Bounding invariants: 1 <= n_cal <= lambda * n_eff for valid n_eff >= 1
test("6. Calibration bound invariant: 1 <= n_cal <= lambda * n_eff", () => {
  const tinyPropStats = {
    totalVerifiedProblems: 10,
    yBar: 0.5,
    yBarStar: 0.2,
    priorK: 5,
    byGroup: { "Mess Hall": { mG: 8, yG: 0.5, yGStar: 0.2 } },
  };
  for (const lambda of [1, 1.5, 2, 3]) {
    const s = scoreComplaintInCluster({
      complaint: indep10[0],
      reports: indep10,
      groupStats: tinyPropStats,
      now: NOW,
      mode: HDPS_MODES.CONTROLLED_RAHC,
      controlledOptions: { alpha: 1, maxMultiplier: lambda },
    });
    assert.ok(s.nCal >= 1 - 1e-9, `n_cal >= 1 failed for lambda=${lambda}`);
    assert.ok(s.nCal <= lambda * s.nEff + 1e-5, `n_cal <= lambda*n_eff failed for lambda=${lambda}: ${s.nCal} > ${lambda * s.nEff}`);
    assert.equal(s.boundApplied, true, `bound should trigger for tiny propensity at lambda=${lambda}`);
  }
});

// 7. lambda = 1 prevents upward amplification while allowing downward calibration
test("7. lambda = 1 prevents upward amplification but allows downward calibration", () => {
  const lowProp = computeCalibratedImpact({ nEff: 8, bG: 0.5, applyBound: true, maxMultiplier: 1 });
  approx(lowProp.nCal, 8, 1e-6, "upward amplification blocked at lambda=1");
  assert.equal(lowProp.boundApplied, true);

  const highProp = computeCalibratedImpact({ nEff: 8, bG: 4.0, applyBound: true, maxMultiplier: 1 });
  approx(highProp.nCal, 2.0, 1e-6, "downward calibration still permitted at lambda=1");
  assert.equal(highProp.boundApplied, false);
});

// 8. Invalid alpha and lambda handled safely (and rejected in strict mode)
test("8. Invalid alpha and lambda handled safely and rejected in strict mode", () => {
  for (const badAlpha of [-0.5, 1.5, NaN, Infinity, -Infinity, null, "invalid"]) {
    const r = resolveControlledRahcParams({ alpha: badAlpha, maxMultiplier: 2 });
    assert.equal(r.alphaInvalid, true, `expected alphaInvalid for ${String(badAlpha)}`);
    assert.ok(r.alpha >= 0 && r.alpha <= 1, `alpha out of [0,1] for ${String(badAlpha)}`);
  }
  for (const badLambda of [0, 0.5, -2, NaN, Infinity, -Infinity, null, "invalid"]) {
    const r = resolveControlledRahcParams({ alpha: 0.5, maxMultiplier: badLambda });
    assert.equal(r.maxMultiplierInvalid, true, `expected maxMultiplierInvalid for ${String(badLambda)}`);
    assert.ok(Number.isFinite(r.maxMultiplier) && r.maxMultiplier >= 1, `lambda < 1 for ${String(badLambda)}`);
  }
  assert.throws(() => resolveControlledRahcParams({ alpha: 1.2, strict: true }), RangeError);
  assert.throws(() => resolveControlledRahcParams({ maxMultiplier: 0.9, strict: true }), RangeError);
});

// 9. Changing lambda does NOT alter BASELINE_HDPS or RAHC_HDPS
test("9. Changing lambda has zero effect on BASELINE_HDPS and RAHC_HDPS", () => {
  const sBase1 = scoreComplaintInCluster({
    complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW,
    mode: HDPS_MODES.BASELINE, controlledOptions: { alpha: 1, maxMultiplier: 1 },
  });
  const sBase5 = scoreComplaintInCluster({
    complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW,
    mode: HDPS_MODES.BASELINE, controlledOptions: { alpha: 0, maxMultiplier: 5 },
  });
  assert.equal(sBase1.nCal, sBase5.nCal);
  assert.equal(sBase1.agedScore, sBase5.agedScore);
  assert.equal(sBase1.boundApplied, false);

  const sRahc1 = scoreComplaintInCluster({
    complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW,
    mode: HDPS_MODES.RAHC, controlledOptions: { alpha: 0, maxMultiplier: 1 },
  });
  const sRahc5 = scoreComplaintInCluster({
    complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW,
    mode: HDPS_MODES.RAHC, controlledOptions: { alpha: 1, maxMultiplier: 5 },
  });
  assert.equal(sRahc1.nCal, sRahc5.nCal);
  assert.equal(sRahc1.agedScore, sRahc5.agedScore);
  assert.equal(sRahc1.boundApplied, false);
});

// 10. Cold-start group uses existing campus fallback
test("10. Cold-start group interpolates between campus means y_bar and y_bar*", () => {
  const p = computePropensity("Academic Block", contaminatedStats, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.5 });
  assert.equal(p.coldStart, true);
  approx(p.bG, 0.5 * 7.5 + 0.5 * 2.2, 1e-6, "cold-start controlled propensity");
});

// 11. Single-report cluster remains valid with n_cal = 1
test("11. Single-report cluster remains valid and bounded at n_cal = 1", () => {
  const single = mkReport(1, "Broken fan", "Fan stopped working", 3);
  const s = scoreComplaintInCluster({
    complaint: single, reports: [single], groupStats: contaminatedStats, now: NOW,
    mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: { alpha: 0.5, maxMultiplier: 2 },
  });
  assert.equal(s.n, 1);
  assert.equal(s.nEff, 1);
  assert.equal(s.nCal, 1);
  assert.ok(Number.isFinite(s.agedScore));
});

// 12. Missing historical effective counts are flagged
test("12. Missing historical effective counts are flagged cleanly", () => {
  const clusters = [
    { _id: 1, group: "Mess Hall", status: "confirmed", verified: true, n: 6, verifiedAt: "2026-12-01T00:00:00Z" },
  ];
  const stats = computeHistoricalPropensityStats(clusters);
  assert.equal(stats.fallbackClusters, 1);
  assert.equal(stats.invalidClusters, 0);
  const p = computePropensity("Mess Hall", { yBar: 6, yBarStar: null, byGroup: { "Mess Hall": { mG: 1, yG: 6, yGStar: null } } }, 5, HDPS_MODES.CONTROLLED_RAHC, { alpha: 0.5 });
  assert.equal(p.propensityFallback, true);
});

// 13. Self-inclusion & chronological cutoff prevent future-data leakage
test("13. Self-inclusion and chronological cutoff guards hold", () => {
  const early = [mkReport(1, "Spoiled meal", "Dinner rice sour in Mess", 200), mkReport(2, "Spoiled meal", "Dinner rice sour in Mess", 199)];
  const future = mkReport(3, "Spoiled meal", "Dinner rice sour in Mess", -24);
  const clusters = [
    { _id: 10, group: "Mess Hall", status: "confirmed", verified: true, n: 3, nEff: 1.1, verifiedAt: "2026-12-20T00:00:00Z" },
    { _id: 20, group: "Mess Hall", status: "confirmed", verified: true, n: 40, nEff: 1.2, verifiedAt: "2026-12-22T00:00:00Z" },
    { _id: 30, group: "Mess Hall", status: "confirmed", verified: true, n: 50, nEff: 1.0, verifiedAt: "2027-01-05T00:00:00Z" },
  ];
  const stats = computeHistoricalPropensityStats(clusters, {
    excludeClusterId: 20,
    cutoffDate: NOW,
    reportsByCluster: new Map([[10, [...early, future]]]),
  });
  assert.equal(stats.excludedSelf, 1);
  assert.equal(stats.excludedAfterCutoff, 1);
  assert.equal(stats.totalVerifiedProblems, 1);
  approx(stats.byGroup["Mess Hall"].yG, 2, 1e-6, "future report excluded");
});

// 14. Safety floor remains unchanged under CONTROLLED_RAHC_HDPS
test("14. Safety-critical floor preserved under all three modes", () => {
  const safety = mkReport(99, "Gas leak emergency", "Gas leak danger unsafe kitchen", 1, {
    priority: "Low",
    scopeImpact: 0.05,
    safetyFlagged: true,
  });
  const cmp = compareHdpsModes({
    complaint: safety,
    reports: [safety],
    groupStats: contaminatedStats,
    now: NOW,
    controlledOptions: { alpha: 0.5, maxMultiplier: 2 },
  });
  assert.equal(cmp.baseline_priority_level, "Critical");
  assert.equal(cmp.proposed_priority_level, "Critical");
  assert.equal(cmp.controlled_priority_level, "Critical");
  assert.ok(cmp.baseline.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR);
  assert.ok(cmp.rahc.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR);
  assert.ok(cmp.controlled.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR);
});

// 15. Extended ablation M1-M6 preserves M1-M5 and evaluates M6 identically to CONTROLLED_RAHC_HDPS
test("15. Extended ablation M6 matches CONTROLLED_RAHC_HDPS while preserving M1-M5", () => {
  const m4 = scoreAblationVariant({ variant: "M4_baseline_hdps", complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW });
  const m5 = scoreAblationVariant({ variant: "M5_rahc_hdps", complaint: indep10[0], reports: indep10, groupStats: contaminatedStats, now: NOW });
  const m6 = scoreAblationVariant({
    variant: "M6_controlled_rahc_hdps",
    complaint: indep10[0],
    reports: indep10,
    groupStats: contaminatedStats,
    now: NOW,
    controlledOptions: { alpha: 0.5, maxMultiplier: 2 },
  });
  const cmp = compareHdpsModes({
    complaint: indep10[0],
    reports: indep10,
    groupStats: contaminatedStats,
    now: NOW,
    controlledOptions: { alpha: 0.5, maxMultiplier: 2 },
  });
  assert.equal(m4.agedScore, cmp.baseline_final_priority_score);
  assert.equal(m5.agedScore, cmp.proposed_final_priority_score);
  assert.equal(m6.agedScore, cmp.controlled_final_priority_score);
  assert.equal(m6.nCal, cmp.controlled_calibrated_count);
});

console.log(`All ${passed} CB-RAHC-HDPS invariant tests passed.`);
