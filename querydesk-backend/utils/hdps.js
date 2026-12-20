import { HDPS_CONFIG, SLA_HOURS, hoursBetween } from "./constants.js";
import { similarity } from "./nlp.js";

const round = (x, d = 4) => (Number.isFinite(x) ? Number(x.toFixed(d)) : 0);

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
        sim: round(sim, 4),
        timeDiffHours: round(timeDiffHours, 2),
        score: round(score, 4),
      });
    }
  }

  const meanRho = copyScores.length ? sumRho / copyScores.length : 0;
  const nEff = n / (1 + (n - 1) * meanRho);

  return {
    copyScores,
    meanRho: round(meanRho, 4),
    nEff: round(nEff, 4),
    n,
  };
}

/**
 * Section 3.3: Reporting-propensity calibration.
 *
 * b_g = (m_g * y_g + k * y_bar) / (m_g + k)
 *
 * Cold start (m_g = 0) uses the campus mean y_bar (fallback 1.0 if no verified clusters exist yet).
 */
export function computePropensity(group, stats = {}, priorK = HDPS_CONFIG.PRIOR_K) {
  const byGroup = stats.byGroup || {};
  const gStat = byGroup[group] || { mG: 0, yG: null };
  const mG = Number(gStat.mG) || 0;
  const yBar = Number(stats.yBar) > 0 ? Number(stats.yBar) : 1;
  const yG = mG > 0 && Number(gStat.yG) > 0 ? Number(gStat.yG) : null;
  const k = Math.max(0, Number(priorK) || 0);

  const bG = mG > 0 && yG !== null ? (mG * yG + k * yBar) / (mG + k) : yBar;

  return {
    group: group || "General",
    mG,
    yG: yG !== null ? round(yG, 4) : null,
    yBar: round(yBar, 4),
    bG: round(Math.max(1e-6, bG), 4),
    priorK: k,
    coldStart: mG === 0,
  };
}

/**
 * Sections 3.3 & 3.4: Calibrated crowd impact, evidence confidence, and review routing.
 *
 * n_cal = max(1, n_eff / b_g)
 * i_crowd = min(1, log2(n_cal) / log2(d_max))
 * c = n_eff / (n_eff + k_c)
 * i = 1 - (1 - i_scope) * (1 - c * i_crowd)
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
}) {
  const safeNEff = Math.max(1, Number(nEff) || 1);
  const safeBG = Math.max(1e-6, Number(bG) || 1);
  const safeScope = Math.min(1, Math.max(0, Number(iScope) || 0));
  const safeDMax = Math.max(2, Number(dMax) || 16);
  const safeKC = Math.max(1e-6, Number(kC) || 2);

  const nCal = Math.max(1, safeNEff / safeBG);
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
    nCal: round(nCal, 4),
    iCrowd: round(iCrowd, 4),
    iScope: round(safeScope, 4),
    evidenceConfidence: round(c, 4),
    impactScore: round(impactScore, 4),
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
    severityScore: round(severity, 4),
    urgencyScore: round(urgency, 4),
    impactContribution: round(impactContribution, 4),
    baseScore: round(baseScore, 4),
    priorityLevel,
    slaHours,
    elapsedHours: round(elapsedHours, 2),
    agingLambda: config.AGING_LAMBDA,
    agingTerm: round(agingTerm, 4),
    agedScore: round(agedScore, 4),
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
 */
export function scoreComplaintInCluster({
  complaint,
  reports,
  groupStats,
  now = new Date(),
  config = HDPS_CONFIG,
}) {
  const group = complaint.group || "General";
  const clusterReports = reports?.length ? reports : [complaint];
  const { copyScores, meanRho, nEff, n } = computeCopyScores(clusterReports, config.TAU_HOURS);
  const propensity = computePropensity(group, groupStats, config.PRIOR_K);
  const iScope = typeof complaint.scopeImpact === "number" ? complaint.scopeImpact : 0.25;
  const safetyFlagged = Boolean(complaint.safetyFlagged);

  const calibrated = computeCalibratedImpact({
    nEff,
    bG: propensity.bG,
    iScope,
    dMax: config.D_MAX,
    kC: config.CONFIDENCE_KC,
    safetyFlagged,
    reviewImpactThreshold: config.REVIEW_IMPACT_THRESHOLD,
    reviewConfidenceThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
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

  const explanation = buildEvidenceExplanation({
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

  return {
    n,
    meanRho,
    nEff,
    copyScores,
    group: propensity.group,
    bG: propensity.bG,
    yG: propensity.yG,
    mG: propensity.mG,
    yBar: propensity.yBar,
    coldStart: propensity.coldStart,
    nCal: calibrated.nCal,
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
