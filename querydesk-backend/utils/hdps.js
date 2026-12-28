import { HDPS_CONFIG, HDPS_MODES, CONTROLLED_RAHC_CONFIG, GEOMETRIC_RAHC_CONFIG, SLA_HOURS, hoursBetween } from "./constants.js";
import { similarity } from "./nlp.js";

const round = (x, d = 6) => (Number.isFinite(x) ? Number(x.toFixed(d)) : 0);

/**
 * Validate and normalize the selectable HDPS scoring mode.
 * Defaults strictly to BASELINE_HDPS to preserve existing behavior.
 */
export function normalizeHdpsMode(mode) {
  if (mode === HDPS_MODES.RAHC) return HDPS_MODES.RAHC;
  if (mode === HDPS_MODES.CONTROLLED_RAHC) return HDPS_MODES.CONTROLLED_RAHC;
  if (mode === HDPS_MODES.GEOMETRIC_RAHC) return HDPS_MODES.GEOMETRIC_RAHC;
  if (mode === HDPS_MODES.RB_GRAHC) return HDPS_MODES.RB_GRAHC;
  return HDPS_MODES.BASELINE;
}

/**
 * Validate CB-RAHC-HDPS parameters (alpha in [0, 1], lambda finite and >= 1).
 *
 * When strict === true, throws RangeError on invalid inputs.
 * Otherwise safely falls back/clamps and sets explicit validity flags:
 *   - invalid/missing alpha -> 0 (original historical calibration)
 *   - finite alpha < 0 or > 1 -> clamped to [0, 1]
 *   - invalid/missing lambda (< 1 or non-finite) -> 1 (prevents upward amplification)
 */
export function resolveControlledRahcParams({
  alpha = HDPS_CONFIG.CONTROLLED_RAHC?.alpha ?? CONTROLLED_RAHC_CONFIG.alpha,
  maxMultiplier = HDPS_CONFIG.CONTROLLED_RAHC?.maxMultiplier ?? CONTROLLED_RAHC_CONFIG.maxMultiplier,
  strict = false,
} = {}) {
  const alphaRaw = alpha;
  const maxMultiplierRaw = maxMultiplier;
  let alphaInvalid = false;
  let maxMultiplierInvalid = false;
  const reasons = [];

  const aNum =
    alpha === null || alpha === undefined || alpha === "" || typeof alpha === "boolean"
      ? NaN
      : Number(alpha);
  let safeAlpha;
  if (!Number.isFinite(aNum)) {
    alphaInvalid = true;
    reasons.push(`Invalid alpha (${String(alpha)}); defaulted to 0`);
    safeAlpha = 0;
  } else if (aNum < 0) {
    alphaInvalid = true;
    reasons.push(`alpha (${aNum}) < 0; clamped to 0`);
    safeAlpha = 0;
  } else if (aNum > 1) {
    alphaInvalid = true;
    reasons.push(`alpha (${aNum}) > 1; clamped to 1`);
    safeAlpha = 1;
  } else {
    safeAlpha = aNum;
  }

  const lNum =
    maxMultiplier === null || maxMultiplier === undefined || maxMultiplier === "" || typeof maxMultiplier === "boolean"
      ? NaN
      : Number(maxMultiplier);
  let safeMaxMultiplier;
  if (!Number.isFinite(lNum) || lNum < 1) {
    maxMultiplierInvalid = true;
    reasons.push(`Invalid maxMultiplier/lambda (${String(maxMultiplier)}); defaulted to 1`);
    safeMaxMultiplier = 1;
  } else {
    safeMaxMultiplier = lNum;
  }

  if (strict && (alphaInvalid || maxMultiplierInvalid)) {
    throw new RangeError(reasons.join("; "));
  }

  return {
    alpha: round(safeAlpha, 6),
    alphaRaw,
    alphaInvalid,
    maxMultiplier: round(safeMaxMultiplier, 6),
    maxMultiplierRaw,
    maxMultiplierInvalid,
    paramFallbackReason: reasons.length ? reasons.join("; ") : null,
  };
}

/**
 * Resolve a historical cluster's raw report count (n_i) and effective report count (n_eff_i)
 * using the existing stored nEff field, or recomputing via the existing computeCopyScores() proxy.
 *
 * Never returns NaN, <= 0, Infinity, or n_eff_i > n_i.
 */
export function resolveClusterEffectiveCount(cluster = {}, { reports = null, tauHours = HDPS_CONFIG.TAU_HOURS } = {}) {
  const embeddedCount = Array.isArray(reports) ? reports.length : 0;
  const memberCount = Array.isArray(cluster.memberComplaintIds) ? cluster.memberComplaintIds.length : 0;
  const storedN = Number(cluster.n);
  const nRaw = embeddedCount > 0
    ? embeddedCount
    : memberCount > 0
    ? memberCount
    : Number.isFinite(storedN) && storedN >= 1
    ? storedN
    : 1;
  const n = Math.max(1, nRaw);

  // Singleton cluster always has n_eff = 1
  if (n <= 1) {
    return { n: 1, nEff: 1, source: "singleton", usedFallback: false, hadInvalidValue: false };
  }

  let hadInvalidValue = false;

  // When explicit report objects are supplied (e.g. cutoff-filtered evaluation), recompute directly
  // using the existing lexical-temporal dependence proxy so no future reports can leak into n_eff_i.
  if (Array.isArray(reports) && reports.length > 0) {
    const cs = computeCopyScores(reports, tauHours);
    const validEff = Number.isFinite(cs.nEff) && cs.nEff >= 1 && cs.nEff <= n + 1e-6;
    if (validEff) {
      return { n, nEff: round(Math.min(n, Math.max(1, cs.nEff)), 6), source: "recomputed_reports", usedFallback: false, hadInvalidValue: false };
    }
    hadInvalidValue = true;
  }

  // Otherwise try existing stored nEff if finite and in valid range [1, n]
  if (cluster.nEff !== undefined && cluster.nEff !== null && cluster.nEff !== "") {
    const storedEff = Number(cluster.nEff);
    if (Number.isFinite(storedEff) && storedEff >= 1 && storedEff <= n + 1e-6) {
      return { n, nEff: round(Math.min(n, Math.max(1, storedEff)), 6), source: "stored_nEff", usedFallback: false, hadInvalidValue };
    }
    hadInvalidValue = true;
  }

  // Fallback 1: reconstruct from valid stored meanRho via n_eff_i = n_i / (1 + (n_i - 1) * meanRho_i)
  if (cluster.meanRho !== undefined && cluster.meanRho !== null && cluster.meanRho !== "") {
    const rho = Number(cluster.meanRho);
    if (Number.isFinite(rho) && rho >= 0 && rho <= 1) {
      const denom = 1 + (n - 1) * rho;
      if (denom > 0) {
        const eff = Math.min(n, Math.max(1, n / denom));
        return { n, nEff: round(eff, 6), source: "recomputed_meanRho", usedFallback: false, hadInvalidValue };
      }
    }
    hadInvalidValue = true;
  }

  // Fallback 2: raw count n (explicitly flagged so callers know dependence data was unavailable)
  return { n, nEff: round(n, 6), source: "raw_fallback", usedFallback: true, hadInvalidValue };
}

/**
 * Compute BOTH baseline (raw count) and RAHC (effective count) historical propensity statistics
 * from eligible staff-verified clusters, with explicit leakage prevention:
 *   - Only clusters with status === "confirmed" and verified === true are eligible
 *   - Excludes excludeClusterId (no self-inclusion)
 *   - When cutoffDate is set, excludes clusters after cutoffDate and strips member reports after cutoffDate
 *
 * Baseline:
 *   y_g = (sum of n_i in group g) / m_g,     y_bar = (sum of n_i across all eligible clusters) / M
 * RAHC:
 *   y_g_star = (sum of n_eff_i in group g) / m_g,  y_bar_star = (sum of n_eff_i across all eligible clusters) / M
 */
export function computeHistoricalPropensityStats(
  clusters = [],
  {
    excludeClusterId = null,
    cutoffDate = null,
    priorK = HDPS_CONFIG.PRIOR_K,
    tauHours = HDPS_CONFIG.TAU_HOURS,
    reportsByCluster = null,
  } = {}
) {
  const cutoffMs = cutoffDate ? new Date(cutoffDate).getTime() : null;
  const hasValidCutoff = Number.isFinite(cutoffMs);
  const excludeId = excludeClusterId !== null && excludeClusterId !== undefined ? Number(excludeClusterId) : null;

  const buckets = new Map();
  let totalProblems = 0;
  let totalRawReports = 0;
  let totalEffectiveReports = 0;
  let fallbackClusters = 0;
  let invalidClusters = 0;
  let excludedSelf = 0;
  let excludedAfterCutoff = 0;

  for (const cl of clusters || []) {
    if (!cl || cl.status !== "confirmed" || !cl.verified) continue;

    const cid = cl._id ?? cl.id ?? null;
    if (excludeId !== null && cid !== null && Number(cid) === excludeId) {
      excludedSelf += 1;
      continue;
    }

    // Chronological cutoff: use verifiedAt if present, else createdAt
    const clTimestamp = cl.verifiedAt || cl.createdAt || null;
    if (hasValidCutoff && clTimestamp) {
      const clMs = new Date(clTimestamp).getTime();
      if (Number.isFinite(clMs) && clMs > cutoffMs) {
        excludedAfterCutoff += 1;
        continue;
      }
    }

    // Resolve member reports if available and enforce report-level cutoff to avoid future report leakage
    let eligibleReports = null;
    const rawReports =
      (reportsByCluster && cid !== null ? reportsByCluster.get(Number(cid)) : null) ||
      (Array.isArray(cl.reports) ? cl.reports : null);
    if (Array.isArray(rawReports)) {
      eligibleReports = hasValidCutoff
        ? rawReports.filter((rep) => {
            const ms = new Date(rep.createdAt).getTime();
            return Number.isFinite(ms) && ms <= cutoffMs;
          })
        : rawReports;
      if (eligibleReports.length === 0) {
        // All reports in this cluster occurred after the cutoff -> not yet historical
        excludedAfterCutoff += 1;
        continue;
      }
    }

    const { n, nEff, usedFallback, hadInvalidValue } = resolveClusterEffectiveCount(cl, {
      reports: eligibleReports,
      tauHours,
    });
    if (usedFallback) fallbackClusters += 1;
    if (hadInvalidValue) invalidClusters += 1;

    const g = cl.group || "General";
    totalProblems += 1;
    totalRawReports += n;
    totalEffectiveReports += nEff;

    const prev = buckets.get(g) || { count: 0, rawReports: 0, effReports: 0 };
    prev.count += 1;
    prev.rawReports += n;
    prev.effReports += nEff;
    buckets.set(g, prev);
  }

  const yBar = totalProblems > 0 ? totalRawReports / totalProblems : 1;
  const yBarStar = totalProblems > 0 ? totalEffectiveReports / totalProblems : 1;

  const byGroup = {};
  for (const [g, b] of buckets.entries()) {
    byGroup[g] = {
      mG: b.count,
      totalReports: round(b.rawReports, 6),
      totalEffectiveReports: round(b.effReports, 6),
      yG: round(b.rawReports / b.count, 6),
      yGStar: round(b.effReports / b.count, 6),
    };
  }

  return {
    totalVerifiedProblems: totalProblems,
    totalVerifiedReports: round(totalRawReports, 6),
    totalVerifiedEffectiveReports: round(totalEffectiveReports, 6),
    yBar: round(yBar, 6),
    yBarStar: round(yBarStar, 6),
    priorK: Math.max(0, Number(priorK) || 0),
    excludedClusterId: excludeId,
    excludedSelf,
    cutoffDate: hasValidCutoff ? new Date(cutoffMs).toISOString() : null,
    excludedAfterCutoff,
    fallbackClusters,
    invalidClusters,
    byGroup,
  };
}

/**
 * Section 3.2: Coordination-robust effective reporters.
 *
 * For a cluster of n linked reports:
 *   s_ab = sim(x_a, x_b) * exp(-|t_a - t_b| / tau)
 *   rho_bar = mean_{a < b} s_ab
 *   n_eff = n / (1 + (n - 1) * rho_bar)
 *
 * Reports from the same place (group) are NOT treated as dependent.
 */
export function computeCopyScores(reports = [], tauHours = HDPS_CONFIG.TAU_HOURS) {
  const n = reports.length;
  if (n <= 1) {
    return { copyScores: [], meanRho: 0, nEff: n, n };
  }

  const tau = Math.max(1e-6, tauHours);
  const copyScores = [];
  let sumRho = 0;

  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const ra = reports[a];
      const rb = reports[b];
      const textA = `${ra.title || ""} ${ra.description || ""}`.trim();
      const textB = `${rb.title || ""} ${rb.description || ""}`.trim();
      const sim = similarity(textA, textB);
      const timeDiffHours = Math.abs(hoursBetween(ra.createdAt, rb.createdAt));
      const decay = Math.exp(-timeDiffHours / tau);
      const score = sim * decay;
      sumRho += score;
      copyScores.push({
        a: ra._id ?? ra.id ?? a,
        b: rb._id ?? rb.id ?? b,
        sim: round(sim, 6),
        timeDiffHours: round(timeDiffHours, 6),
        score: round(score, 6),
      });
    }
  }

  const meanRho = copyScores.length ? sumRho / copyScores.length : 0;
  const nEff = n / (1 + (n - 1) * meanRho);

  return {
    copyScores,
    meanRho: round(meanRho, 6),
    nEff: round(nEff, 6),
    n,
  };
}

/**
 * Section 3.3: Reporting-propensity calibration (supports BASELINE_HDPS, RAHC_HDPS, and CONTROLLED_RAHC_HDPS).
 *
 * BASELINE_HDPS:
 *   b_g = (m_g * y_g + k * y_bar) / (m_g + k)
 *
 * RAHC_HDPS (Reliability-Aware Historical Calibration):
 *   b_g_star = (m_g * y_g_star + k * y_bar_star) / (m_g + k)
 *
 * CONTROLLED_RAHC_HDPS (CB-RAHC-HDPS):
 *   b_g_controlled = (1 - alpha) * b_g + alpha * b_g_star,   alpha in [0, 1]
 *   Note: Since b_g_star <= b_g for the same eligible historical clusters,
 *   b_g_controlled <= b_g still holds and can amplify calibrated counts when
 *   not separately bounded.
 *
 * Cold start (m_g = 0) falls back to the respective campus mean (y_bar or y_bar_star;
 * fallback 1.0 if no eligible verified historical clusters exist).
 */
export function computePropensity(
  group,
  stats = {},
  priorK = HDPS_CONFIG.PRIOR_K,
  mode = HDPS_CONFIG.DEFAULT_MODE,
  controlledOptions = {}
) {
  const safeMode = normalizeHdpsMode(mode);
  const ctrl = resolveControlledRahcParams(controlledOptions);
  const byGroup = stats.byGroup || {};
  const gStat = byGroup[group] || { mG: 0, yG: null, yGStar: null };
  const mG = Number.isFinite(Number(gStat.mG)) && Number(gStat.mG) > 0 ? Number(gStat.mG) : 0;
  const k = Math.max(0, Number.isFinite(Number(priorK)) ? Number(priorK) : 0);

  // Baseline raw-count historical stats
  const yBar = Number.isFinite(Number(stats.yBar)) && Number(stats.yBar) > 0 ? Number(stats.yBar) : 1;
  const yG = mG > 0 && Number.isFinite(Number(gStat.yG)) && Number(gStat.yG) > 0 ? Number(gStat.yG) : null;
  const bGBaselineRaw = mG > 0 && yG !== null ? (mG * yG + k * yBar) / (mG + k) : yBar;
  const bGBaseline = Math.max(1e-6, bGBaselineRaw);

  // RAHC effective-count historical stats (falls back safely to baseline if missing/invalid)
  const hasValidYBarStar = Number.isFinite(Number(stats.yBarStar)) && Number(stats.yBarStar) > 0;
  const yBarStar = hasValidYBarStar ? Number(stats.yBarStar) : yBar;
  const hasValidYGStar = mG > 0 && Number.isFinite(Number(gStat.yGStar)) && Number(gStat.yGStar) > 0;
  const yGStar = hasValidYGStar ? Number(gStat.yGStar) : null;
  const usesEffectiveHistory =
    safeMode === HDPS_MODES.RAHC ||
    safeMode === HDPS_MODES.CONTROLLED_RAHC ||
    safeMode === HDPS_MODES.GEOMETRIC_RAHC ||
    safeMode === HDPS_MODES.RB_GRAHC;
  const propensityFallback =
    usesEffectiveHistory && (!hasValidYBarStar || (mG > 0 && !hasValidYGStar));

  const bGRahcRaw =
    mG > 0 && yGStar !== null
      ? (mG * yGStar + k * yBarStar) / (mG + k)
      : mG > 0 && yG !== null && propensityFallback
      ? bGBaseline
      : yBarStar;
  const bGRahc = Math.max(1e-6, bGRahcRaw);

  // Controlled linear historical propensity interpolation (CB-RAHC-HDPS)
  const bGControlled = Math.max(1e-6, (1 - ctrl.alpha) * bGBaseline + ctrl.alpha * bGRahc);

  // Geometric historical interpolation computed in log-space for numerical stability:
  //   log_b_geo = (1 - alpha) * log(b_g) + alpha * log(b_g_star)
  //   b_geo = exp(log_b_geo)
  const logBG = Math.log(bGBaseline);
  const logBGRahc = Math.log(bGRahc);
  const logBGeo = (1 - ctrl.alpha) * logBG + ctrl.alpha * logBGRahc;
  const bGGeoRaw = Math.exp(logBGeo);
  const bGGeo = Number.isFinite(bGGeoRaw) && bGGeoRaw > 0 ? Math.max(1e-6, bGGeoRaw) : bGBaseline;

  const selectedBG =
    safeMode === HDPS_MODES.GEOMETRIC_RAHC || safeMode === HDPS_MODES.RB_GRAHC
      ? bGGeo
      : safeMode === HDPS_MODES.CONTROLLED_RAHC
      ? bGControlled
      : safeMode === HDPS_MODES.RAHC
      ? bGRahc
      : bGBaseline;

  return {
    mode: safeMode,
    group: group || "General",
    mG,
    yG: yG !== null ? round(yG, 6) : null,
    yBar: round(yBar, 6),
    yGStar: yGStar !== null ? round(yGStar, 6) : null,
    yBarStar: round(yBarStar, 6),
    bGBaseline: round(bGBaseline, 6),
    bGRahc: round(bGRahc, 6),
    bGControlled: round(bGControlled, 6),
    logBGeo: round(logBGeo, 6),
    bGGeo: round(bGGeo, 6),
    bG: round(selectedBG, 6),
    alpha: ctrl.alpha,
    alphaInvalid: ctrl.alphaInvalid,
    maxMultiplier: ctrl.maxMultiplier,
    maxMultiplierInvalid: ctrl.maxMultiplierInvalid,
    paramFallbackReason: ctrl.paramFallbackReason,
    priorK: k,
    coldStart: mG === 0,
    propensityFallback,
  };
}

/**
 * Sections 3.3 & 3.4: Calibrated crowd impact, evidence confidence, and review routing.
 *
 * Unbounded (BASELINE_HDPS and RAHC_HDPS):
 *   n_cal = max(1, n_eff / b_g)
 *
 * Bounded (CONTROLLED_RAHC_HDPS only, applyBound === true):
 *   n_cal_controlled = max(1, min(n_eff / b_g_controlled, lambda * n_eff))
 *   where lambda >= 1. The lower bound of 1 means lambda = 1 prevents upward
 *   amplification (n_cal <= n_eff) while still allowing downward calibration.
 *
 *   i_crowd = min(1, log2(n_cal) / log2(d_max))
 *   c = n_eff / (n_eff + k_c)
 *   i = 1 - (1 - i_scope) * (1 - c * i_crowd)
 *
 * Low confidence never lowers the priority of a safety-flagged complaint.
 */
export function computeCalibratedImpact({
  nEff,
  bG,
  iScope = 0.25,
  dMax = HDPS_CONFIG.D_MAX,
  kC = HDPS_CONFIG.CONFIDENCE_KC,
  safetyFlagged = false,
  reviewImpactThreshold = HDPS_CONFIG.REVIEW_IMPACT_THRESHOLD,
  reviewConfidenceThreshold = HDPS_CONFIG.REVIEW_CONFIDENCE_THRESHOLD,
  applyBound = false,
  applyRelativeBound = false,
  baselineNCal = null,
  maxMultiplier = null,
}) {
  const safeNEff = Math.max(1, Number.isFinite(Number(nEff)) ? Number(nEff) : 1);
  const safeBG = Math.max(1e-6, Number.isFinite(Number(bG)) && Number(bG) > 0 ? Number(bG) : 1);
  const safeScope = Math.min(1, Math.max(0, Number(iScope) || 0));
  const safeDMax = Math.max(2, Number(dMax) || 16);
  const safeKC = Math.max(1e-6, Number(kC) || 2);

  const rawRatio = safeNEff / safeBG;
  const unboundedNCal = Math.max(1, rawRatio);
  let nCal = unboundedNCal;
  let maxAllowedNCal = null;
  let boundApplied = false;
  let resolvedBaselineNCal =
    baselineNCal !== null && Number.isFinite(Number(baselineNCal)) && Number(baselineNCal) >= 1
      ? Number(baselineNCal)
      : null;

  if (applyRelativeBound) {
    const resolved = resolveControlledRahcParams({ maxMultiplier: maxMultiplier ?? 1 });
    if (resolvedBaselineNCal === null) resolvedBaselineNCal = unboundedNCal;
    maxAllowedNCal = resolved.maxMultiplier * resolvedBaselineNCal;
    nCal = Math.max(1, Math.min(unboundedNCal, maxAllowedNCal));
    boundApplied = nCal < unboundedNCal - 1e-12;
  } else if (applyBound) {
    const resolved = resolveControlledRahcParams({ maxMultiplier: maxMultiplier ?? 1 });
    maxAllowedNCal = resolved.maxMultiplier * safeNEff;
    nCal = Math.max(1, Math.min(rawRatio, maxAllowedNCal));
    boundApplied = nCal < unboundedNCal - 1e-12;
  }

  const iCrowd = Math.min(1, Math.max(0, Math.log2(nCal) / Math.log2(safeDMax)));
  const c = safeNEff / (safeNEff + safeKC);
  const impactScore = 1 - (1 - safeScope) * (1 - c * iCrowd);

  const needsReview = iCrowd >= reviewImpactThreshold && c < reviewConfidenceThreshold;
  let reviewReason = null;
  if (needsReview) {
    reviewReason = safetyFlagged
      ? "High calibrated impact with low evidence confidence; safety override remains active while staff verifies."
      : "High calibrated impact with low evidence confidence; routed for staff verification.";
  }

  return {
    nCal: round(nCal, 6),
    unboundedNCal: round(unboundedNCal, 6),
    baselineNCal: resolvedBaselineNCal !== null ? round(resolvedBaselineNCal, 6) : null,
    relativeAmplification: resolvedBaselineNCal !== null ? round(nCal / resolvedBaselineNCal, 6) : null,
    maxAllowedNCal: maxAllowedNCal !== null ? round(maxAllowedNCal, 6) : null,
    boundApplied,
    calibrationMultiplier: round(nCal / safeNEff, 6),
    iCrowd: round(iCrowd, 6),
    iScope: round(safeScope, 6),
    evidenceConfidence: round(c, 6),
    impactScore: round(impactScore, 6),
    needsReview,
    reviewReason,
  };
}

/**
 * Map numeric base score B in [0, 1] to discrete priority level L(B).
 */
export function levelFromScore(score, thresholds = HDPS_CONFIG.LEVEL_THRESHOLDS) {
  if (score >= thresholds.Critical) return "Critical";
  if (score >= thresholds.High) return "High";
  if (score >= thresholds.Medium) return "Medium";
  return "Low";
}

/**
 * Section 3.1: Baseline retained.
 *   B = w_severity * severity + w_urgency * urgency + w_impact * i
 *   P(t) = B + lambda * (t - t0) / SLA(L(B))
 *
 * Safety-flagged complaints keep their safety floor regardless of low confidence or propensity.
 */
export function computeAgedScore({
  priority,
  impactScore,
  createdAt,
  now = new Date(),
  safetyFlagged = false,
  override = null,
  config = HDPS_CONFIG,
}) {
  const weights = config.AHP_WEIGHTS;
  const pScore = config.PRIORITY_SCORES[priority] ?? config.PRIORITY_SCORES.Medium;
  const severity = pScore;
  const urgency = pScore;
  const impactContribution = weights.impact * impactScore;
  let baseScore = weights.severity * severity + weights.urgency * urgency + impactContribution;

  // Floor for safety-flagged complaints (Section 3.4 & Section 6)
  if (safetyFlagged) {
    baseScore = Math.max(baseScore, config.SAFETY_SCORE_FLOOR);
  }

  let priorityLevel = levelFromScore(baseScore, config.LEVEL_THRESHOLDS);
  if (safetyFlagged) {
    priorityLevel = config.SAFETY_PRIORITY_FLOOR;
  }

  // Respect explicit staff/admin override if active
  if (override?.active) {
    if (override.priority) priorityLevel = override.priority;
    if (typeof override.score === "number" && Number.isFinite(override.score)) {
      baseScore = override.score;
    }
  }

  const slaHours = SLA_HOURS[priorityLevel] || SLA_HOURS.Medium;
  const elapsedHours = Math.max(0, hoursBetween(createdAt, now));
  const agingTerm = config.AGING_LAMBDA * (elapsedHours / slaHours);
  const agedScore = baseScore + agingTerm;

  return {
    ahpWeights: { ...weights },
    severityScore: round(severity, 6),
    urgencyScore: round(urgency, 6),
    impactContribution: round(impactContribution, 6),
    baseScore: round(baseScore, 6),
    priorityLevel,
    slaHours,
    elapsedHours: round(elapsedHours, 6),
    agingLambda: config.AGING_LAMBDA,
    agingTerm: round(agingTerm, 6),
    agedScore: round(agedScore, 6),
  };
}

/**
 * Section 3.5: Plain-language evidence explanation shown to staff.
 * Includes:
 *   - how many reports (n)
 *   - how many effective independent reporters after copy discount (n_eff)
 *   - how many reports this group usually files per problem (b_g)
 *   - resulting impact contribution to the score
 */
export function buildEvidenceExplanation({
  n,
  nEff,
  meanRho,
  group,
  bG,
  mG,
  coldStart,
  nCal,
  iCrowd,
  iScope,
  evidenceConfidence,
  impactScore,
  impactContribution,
  safetyFlagged,
  needsReview,
}) {
  const reportWord = n === 1 ? "1 report" : `${n} reports`;
  const discountPct = n > 1 ? Math.round((1 - nEff / n) * 100) : 0;
  const effClause =
    n > 1
      ? `${nEff.toFixed(2)} effective independent reporters (${discountPct}% copy discount, mean copy score ${meanRho.toFixed(2)})`
      : "1 effective independent reporter (no duplicate links)";
  const baselineClause = coldStart
    ? `${group} has no verified clusters yet, so it uses the campus baseline of ${bG.toFixed(2)} reports per problem`
    : `${group} usually files ${bG.toFixed(2)} reports per problem (shrunk across ${mG} verified ${mG === 1 ? "problem" : "problems"})`;
  const impactClause = `Calibrated count n_cal = ${nCal.toFixed(2)} yields crowd impact ${iCrowd.toFixed(2)} (scope ${iScope.toFixed(2)}, confidence ${evidenceConfidence.toFixed(2)}), combined impact ${impactScore.toFixed(2)}, contributing +${impactContribution.toFixed(3)} to the base score.`;
  const extras = [];
  if (safetyFlagged) extras.push("Safety override active: priority cannot be lowered by confidence or propensity.");
  if (needsReview) extras.push("Routed to staff for verification (high calibrated impact, low evidence confidence).");
  return `${reportWord} → ${effClause}. ${baselineClause}. ${impactClause}${extras.length ? " " + extras.join(" ") : ""}`;
}

/**
 * Full end-to-end HDPS scoring for a complaint within its duplicate cluster.
 * Supports selectable mode:
 *   - "BASELINE_HDPS" (default, original)
 *   - "RAHC_HDPS" (full effective-count historical calibration)
 *   - "CONTROLLED_RAHC_HDPS" (interpolated propensity + bounded n_cal)
 */
export function scoreComplaintInCluster({
  complaint,
  reports,
  groupStats,
  now = new Date(),
  config = HDPS_CONFIG,
  mode = config.DEFAULT_MODE || HDPS_MODES.BASELINE,
  controlledOptions = null,
}) {
  const safeMode = normalizeHdpsMode(mode);
  const isGeometricMode = safeMode === HDPS_MODES.GEOMETRIC_RAHC || safeMode === HDPS_MODES.RB_GRAHC;
  const defaults = isGeometricMode
    ? config.GEOMETRIC_RAHC || GEOMETRIC_RAHC_CONFIG
    : config.CONTROLLED_RAHC || CONTROLLED_RAHC_CONFIG;
  const mergedCtrlOpts = {
    alpha: controlledOptions?.alpha ?? defaults.alpha,
    maxMultiplier: controlledOptions?.maxMultiplier ?? defaults.maxMultiplier,
    strict: Boolean(controlledOptions?.strict),
  };
  const group = complaint.group || "General";
  const clusterReports = reports?.length ? reports : [complaint];
  const { copyScores, meanRho, nEff, n } = computeCopyScores(clusterReports, config.TAU_HOURS);
  const propensity = computePropensity(group, groupStats, config.PRIOR_K, safeMode, mergedCtrlOpts);
  const iScope = typeof complaint.scopeImpact === "number" ? complaint.scopeImpact : 0.25;
  const safetyFlagged = Boolean(complaint.safetyFlagged);

  const isControlled = safeMode === HDPS_MODES.CONTROLLED_RAHC;
  const isRelativeBounded = safeMode === HDPS_MODES.RB_GRAHC;
  const baselineNCal = Math.max(1, nEff / Math.max(1e-6, propensity.bGBaseline));

  const calibrated = computeCalibratedImpact({
    nEff,
    bG: propensity.bG,
    iScope,
    dMax: config.D_MAX,
    kC: config.CONFIDENCE_KC,
    safetyFlagged,
    reviewImpactThreshold: config.REVIEW_IMPACT_THRESHOLD,
    reviewConfidenceThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
    applyBound: isControlled,
    applyRelativeBound: isRelativeBounded,
    baselineNCal: isRelativeBounded ? baselineNCal : null,
    maxMultiplier: isControlled || isRelativeBounded ? propensity.maxMultiplier : null,
  });

  const scoring = computeAgedScore({
    priority: complaint.priority,
    impactScore: calibrated.impactScore,
    createdAt: complaint.createdAt,
    now,
    safetyFlagged,
    override: complaint.scoreOverride,
    config,
  });

  let explanation = buildEvidenceExplanation({
    n,
    nEff,
    meanRho,
    group: propensity.group,
    bG: propensity.bG,
    mG: propensity.mG,
    coldStart: propensity.coldStart,
    nCal: calibrated.nCal,
    iCrowd: calibrated.iCrowd,
    iScope: calibrated.iScope,
    evidenceConfidence: calibrated.evidenceConfidence,
    impactScore: calibrated.impactScore,
    impactContribution: scoring.impactContribution,
    safetyFlagged,
    needsReview: calibrated.needsReview,
  });
  if (safeMode === HDPS_MODES.RAHC) {
    explanation += ` [Mode: RAHC_HDPS; historical baseline uses effective counts b_g*=${propensity.bG.toFixed(2)} vs raw b_g=${propensity.bGBaseline.toFixed(2)}.]`;
  } else if (safeMode === HDPS_MODES.CONTROLLED_RAHC) {
    explanation += ` [Mode: CONTROLLED_RAHC_HDPS; alpha=${propensity.alpha}, lambda=${propensity.maxMultiplier}, b_g_ctrl=${propensity.bG.toFixed(2)} (raw=${propensity.bGBaseline.toFixed(2)}, rahc=${propensity.bGRahc.toFixed(2)})${calibrated.boundApplied ? ", bound applied" : ""}.]`;
  } else if (safeMode === HDPS_MODES.GEOMETRIC_RAHC) {
    explanation += ` [Mode: GEOMETRIC_RAHC_HDPS; alpha=${propensity.alpha}, b_geo=${propensity.bG.toFixed(2)} (raw=${propensity.bGBaseline.toFixed(2)}, rahc=${propensity.bGRahc.toFixed(2)}).]`;
  } else if (safeMode === HDPS_MODES.RB_GRAHC) {
    explanation += ` [Mode: RELATIVE_BOUNDED_GEOMETRIC_RAHC_HDPS; alpha=${propensity.alpha}, lambda=${propensity.maxMultiplier}, b_geo=${propensity.bG.toFixed(2)}, n_cal_base=${baselineNCal.toFixed(2)}${calibrated.boundApplied ? ", relative bound applied" : ""}.]`;
  }

  const usesParams = isControlled || isGeometricMode;
  return {
    mode: safeMode,
    n,
    meanRho,
    nEff,
    copyScores,
    group: propensity.group,
    bG: propensity.bG,
    bGBaseline: propensity.bGBaseline,
    bGRahc: propensity.bGRahc,
    bGControlled: propensity.bGControlled,
    bGGeo: propensity.bGGeo,
    logBGeo: propensity.logBGeo,
    alpha: usesParams ? propensity.alpha : null,
    maxMultiplier: isControlled || isRelativeBounded ? propensity.maxMultiplier : null,
    alphaInvalid: usesParams ? propensity.alphaInvalid : false,
    maxMultiplierInvalid: isControlled || isRelativeBounded ? propensity.maxMultiplierInvalid : false,
    yG: propensity.yG,
    yGStar: propensity.yGStar,
    mG: propensity.mG,
    yBar: propensity.yBar,
    yBarStar: propensity.yBarStar,
    coldStart: propensity.coldStart,
    propensityFallback: propensity.propensityFallback,
    nCal: calibrated.nCal,
    unboundedNCal: calibrated.unboundedNCal,
    baselineNCal: round(baselineNCal, 6),
    relativeAmplification: round(calibrated.nCal / baselineNCal, 6),
    maxAllowedNCal: calibrated.maxAllowedNCal,
    boundApplied: calibrated.boundApplied,
    calibrationMultiplier: calibrated.calibrationMultiplier,
    iCrowd: calibrated.iCrowd,
    iScope: calibrated.iScope,
    evidenceConfidence: calibrated.evidenceConfidence,
    impactScore: calibrated.impactScore,
    needsReview: calibrated.needsReview,
    reviewReason: calibrated.reviewReason,
    safetyFlagged,
    ...scoring,
    explanation,
    scoredAt: now instanceof Date ? now : new Date(now),
  };
}

/**
 * Step 5: Side-by-side explainability comparison between BASELINE_HDPS, RAHC_HDPS,
 * and optionally CONTROLLED_RAHC_HDPS (preserves all existing baseline/rahc fields).
 */
export function compareHdpsModes({
  complaint,
  reports,
  groupStats,
  now = new Date(),
  config = HDPS_CONFIG,
  controlledOptions = null,
}) {
  const baseline = scoreComplaintInCluster({
    complaint,
    reports,
    groupStats,
    now,
    config,
    mode: HDPS_MODES.BASELINE,
  });
  const rahc = scoreComplaintInCluster({
    complaint,
    reports,
    groupStats,
    now,
    config,
    mode: HDPS_MODES.RAHC,
  });
  const controlled = scoreComplaintInCluster({
    complaint,
    reports,
    groupStats,
    now,
    config,
    mode: HDPS_MODES.CONTROLLED_RAHC,
    controlledOptions,
  });
  const scoreDiff = round(rahc.agedScore - baseline.agedScore, 6);
  const pctChange = baseline.agedScore > 0 ? round(((rahc.agedScore - baseline.agedScore) / baseline.agedScore) * 100, 4) : 0;
  const controlledScoreDiff = round(controlled.agedScore - baseline.agedScore, 6);
  const controlledPctChange =
    baseline.agedScore > 0 ? round(((controlled.agedScore - baseline.agedScore) / baseline.agedScore) * 100, 4) : 0;

  return {
    complaint_id: complaint._id ?? complaint.id ?? null,
    group: baseline.group,
    raw_report_count: baseline.n,
    mean_dependence_score: baseline.meanRho,
    effective_report_count: baseline.nEff,
    historical_cluster_count: baseline.mG,
    baseline_group_historical_mean: baseline.yG,
    proposed_effective_historical_mean: rahc.yGStar,
    baseline_campus_historical_mean: baseline.yBar,
    proposed_campus_effective_mean: rahc.yBarStar,
    baseline_propensity: baseline.bG,
    proposed_propensity: rahc.bG,
    controlled_propensity: controlled.bG,
    controlled_alpha: controlled.alpha,
    controlled_max_multiplier: controlled.maxMultiplier,
    baseline_calibrated_count: baseline.nCal,
    proposed_calibrated_count: rahc.nCal,
    controlled_calibrated_count: controlled.nCal,
    controlled_unbounded_calibrated_count: controlled.unboundedNCal,
    controlled_bound_applied: controlled.boundApplied,
    baseline_impact_score: baseline.impactScore,
    proposed_impact_score: rahc.impactScore,
    controlled_impact_score: controlled.impactScore,
    baseline_final_priority_score: baseline.agedScore,
    proposed_final_priority_score: rahc.agedScore,
    controlled_final_priority_score: controlled.agedScore,
    baseline_priority_level: baseline.priorityLevel,
    proposed_priority_level: rahc.priorityLevel,
    controlled_priority_level: controlled.priorityLevel,
    score_diff: scoreDiff,
    pct_change: pctChange,
    controlled_score_diff: controlledScoreDiff,
    controlled_pct_change: controlledPctChange,
    baseline,
    rahc,
    controlled,
  };
}

/**
 * Extended experiment-level ablation scoring variants (M1–M6).
 * Preserves M1–M5 definitions identically and adds M6_controlled_rahc_hdps.
 * Reuses production computeCopyScores(), computePropensity(), computeCalibratedImpact(), and computeAgedScore().
 */
export function scoreAblationVariant({
  variant,
  complaint,
  reports,
  groupStats,
  now = new Date(),
  config = HDPS_CONFIG,
  controlledOptions = null,
}) {
  const clusterReports = reports?.length ? reports : [complaint];
  const group = complaint.group || "General";
  const { meanRho, nEff, n } = computeCopyScores(clusterReports, config.TAU_HOURS);
  const mergedCtrlOpts = {
    alpha: controlledOptions?.alpha ?? config.CONTROLLED_RAHC?.alpha ?? CONTROLLED_RAHC_CONFIG.alpha,
    maxMultiplier:
      controlledOptions?.maxMultiplier ?? config.CONTROLLED_RAHC?.maxMultiplier ?? CONTROLLED_RAHC_CONFIG.maxMultiplier,
    strict: Boolean(controlledOptions?.strict),
  };

  const propBase = computePropensity(group, groupStats, config.PRIOR_K, HDPS_MODES.BASELINE);
  const propRahc = computePropensity(group, groupStats, config.PRIOR_K, HDPS_MODES.RAHC);
  const propCtrl = computePropensity(group, groupStats, config.PRIOR_K, HDPS_MODES.CONTROLLED_RAHC, mergedCtrlOpts);
  const propGeo = computePropensity(group, groupStats, config.PRIOR_K, HDPS_MODES.GEOMETRIC_RAHC, mergedCtrlOpts);

  let nInput = nEff;
  let bGInput = propBase.bG;
  let applyBound = false;
  let applyRelativeBound = false;
  let baselineNCal = null;
  let maxMultiplier = null;

  if (variant === "M1_raw_no_calib") { nInput = n; bGInput = 1.0; }
  else if (variant === "M2_neff_only") { nInput = nEff; bGInput = 1.0; }
  else if (variant === "M3_raw_propensity_only") { nInput = n; bGInput = propBase.bG; }
  else if (variant === "M4_baseline_hdps") { nInput = nEff; bGInput = propBase.bG; }
  else if (variant === "M5_rahc_hdps") { nInput = nEff; bGInput = propRahc.bG; }
  else if (variant === "M6_controlled_rahc_hdps") {
    nInput = nEff;
    bGInput = propCtrl.bGControlled;
    applyBound = true;
    maxMultiplier = propCtrl.maxMultiplier;
  } else if (variant === "M6_linear_interpolation") {
    nInput = nEff;
    bGInput = propCtrl.bGControlled;
  } else if (variant === "M7_geometric_rahc_hdps") {
    nInput = nEff;
    bGInput = propGeo.bGGeo;
  } else if (variant === "M8_rb_grahc_hdps") {
    nInput = nEff;
    bGInput = propGeo.bGGeo;
    applyRelativeBound = true;
    baselineNCal = Math.max(1, nEff / Math.max(1e-6, propBase.bGBaseline));
    maxMultiplier = propGeo.maxMultiplier;
  }

  const iScope = typeof complaint.scopeImpact === "number" ? complaint.scopeImpact : 0.25;
  const safetyFlagged = Boolean(complaint.safetyFlagged);
  const cal = computeCalibratedImpact({
    nEff: nInput,
    bG: bGInput,
    iScope,
    dMax: config.D_MAX,
    kC: config.CONFIDENCE_KC,
    safetyFlagged,
    applyBound,
    applyRelativeBound,
    baselineNCal,
    maxMultiplier,
  });
  const age = computeAgedScore({
    priority: complaint.priority,
    impactScore: cal.impactScore,
    createdAt: complaint.createdAt,
    now,
    safetyFlagged,
    override: complaint.scoreOverride,
    config,
  });
  const baseNCalOut = baselineNCal ?? Math.max(1, nEff / Math.max(1e-6, propBase.bGBaseline));
  return {
    variant,
    n,
    meanRho,
    nEff,
    nInput: round(nInput, 6),
    bGInput: round(bGInput, 6),
    alpha: variant.startsWith("M6") || variant.startsWith("M7") || variant.startsWith("M8") ? propGeo.alpha : null,
    maxMultiplier: applyBound || applyRelativeBound ? maxMultiplier : null,
    boundApplied: cal.boundApplied,
    unboundedNCal: cal.unboundedNCal,
    baselineNCal: round(baseNCalOut, 6),
    relativeAmplification: round(cal.nCal / baseNCalOut, 6),
    calibrationMultiplier: cal.calibrationMultiplier,
    nCal: cal.nCal,
    iCrowd: cal.iCrowd,
    evidenceConfidence: cal.evidenceConfidence,
    impactScore: cal.impactScore,
    ...age,
  };
}
