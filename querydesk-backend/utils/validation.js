import crypto from "node:crypto";
import { HDPS_CONFIG, SLA_HOURS, hoursBetween } from "./constants.js";
import {
  computeCopyScores,
  computePropensity,
  computeCalibratedImpact,
  computeAgedScore,
  levelFromScore,
  scoreComplaintInCluster,
} from "./hdps.js";

const r = (x, d = 4) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);
const PRIORITY_RANK_ORDER = { Critical: 4, High: 3, Medium: 2, Low: 1 };

/**
 * Returns the exact provenance notes explaining which inputs are actual DB fields,
 * which are heuristic/statistical estimates, and which are unavailable in QueryDesk.
 */
export function getMethodologyAuditNotes(config = HDPS_CONFIG) {
  return [
    {
      variable: "severity & urgency",
      status: "shared_lookup",
      message: `Both severity (w=${config.AHP_WEIGHTS.severity}) and urgency (w=${config.AHP_WEIGHTS.urgency}) are derived from the same PRIORITY_SCORES lookup (Low=${config.PRIORITY_SCORES.Low}, Medium=${config.PRIORITY_SCORES.Medium}, High=${config.PRIORITY_SCORES.High}, Critical=${config.PRIORITY_SCORES.Critical}). No separate urgency field or pairwise AHP judgment matrix is stored.`,
    },
    {
      variable: "scopeImpact (i_scope)",
      status: "estimated",
      message: "Estimated from keyword heuristics in utils/nlp.js estimateScopeImpact() (range [0.15, 0.70], default 0.25) rather than a human-annotated impact rating.",
    },
    {
      variable: "y_g (group reporting mean)",
      status: "conditional",
      message: "Computed exclusively from DuplicateCluster documents with status='confirmed' and verified=true. Groups with m_g = 0 use the campus mean y_bar (cold start); if zero verified clusters exist campus-wide, y_bar defaults to 1.0.",
    },
    {
      variable: "similarity sim(x_a, x_b)",
      status: "heuristic",
      message: "Computed via overlap coefficient on lowercased words longer than 3 characters (|A ∩ B| / min(|A|, |B|)), with exact-match fallback returning 1.0.",
    },
    {
      variable: "ground_truth_impact",
      status: "unavailable",
      message: "Expert multi-annotator impact ratings required for H1 (Kendall's tau, NDCG@k) are not stored in QueryDesk complaints yet and are reported as unavailable.",
    },
  ];
}

/**
 * Deterministic rank assignment (1 = highest priority).
 * Ties preserve deterministic ordering by complaint ID ascending.
 */
function assignRanks(rows, scoreGetter, { tieBreaker = (a, b) => a.id - b.id, ascending = false } = {}) {
  const sorted = [...rows].sort((a, b) => {
    const sa = scoreGetter(a);
    const sb = scoreGetter(b);
    if (sa !== sb) return ascending ? sa - sb : sb - sa;
    return tieBreaker(a, b);
  });
  const rankMap = new Map();
  sorted.forEach((row, idx) => rankMap.set(row.id, idx + 1));
  return rankMap;
}

/**
 * Compute Kendall's tau-a between two rank maps over the same set of IDs.
 * Returns null if fewer than 2 items.
 */
export function computeKendallTau(rankMapA, rankMapB) {
  const ids = [...rankMapA.keys()].filter((id) => rankMapB.has(id));
  const n = ids.length;
  if (n < 2) return null;
  let concordant = 0;
  let discordant = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const da = rankMapA.get(ids[i]) - rankMapA.get(ids[j]);
      const db = rankMapB.get(ids[i]) - rankMapB.get(ids[j]);
      if (da * db > 0) concordant++;
      else if (da * db < 0) discordant++;
    }
  }
  const denom = (n * (n - 1)) / 2;
  return r((concordant - discordant) / denom, 4);
}

/**
 * Compute Spearman's rank correlation rho between two rank maps over the same set of IDs.
 */
export function computeSpearmanRho(rankMapA, rankMapB) {
  const ids = [...rankMapA.keys()].filter((id) => rankMapB.has(id));
  const n = ids.length;
  if (n < 2) return null;
  let sumD2 = 0;
  for (const id of ids) {
    const d = rankMapA.get(id) - rankMapB.get(id);
    sumD2 += d * d;
  }
  return r(1 - (6 * sumD2) / (n * (n * n - 1)), 4);
}

/**
 * Compute SHA-256 hash of canonical calculation outputs for reproducibility verification.
 */
export function computeReproducibilityHash({ asOf, config, items }) {
  const canonical = JSON.stringify({
    as_of: asOf,
    config,
    rows: items.map((it) => ({
      id: it.id,
      rank: it.rank,
      n: it.metrics.n,
      n_eff: it.metrics.n_eff,
      b_g: it.metrics.b_g,
      n_cal: it.metrics.n_cal,
      i_crowd: it.metrics.i_crowd,
      c: it.metrics.evidence_confidence,
      i: it.metrics.impact_score,
      base_score: it.metrics.base_score,
      aged_score: it.metrics.aged_score,
    })),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Build a complete, step-by-step calculation trace for ONE complaint using the
 * EXISTING functions in utils/hdps.js (zero duplicate methodology!).
 */
export function buildComplaintTrace({
  complaint,
  reports,
  groupStats,
  cluster = null,
  asOf = new Date(),
  config = HDPS_CONFIG,
}) {
  const now = asOf instanceof Date ? asOf : new Date(asOf);
  const clusterReports = reports?.length ? reports : [complaint];
  const group = complaint.group || "General";
  const iScope = typeof complaint.scopeImpact === "number" ? complaint.scopeImpact : 0.25;
  const safetyFlagged = Boolean(complaint.safetyFlagged);
  const override = complaint.scoreOverride?.active ? complaint.scoreOverride : null;

  // Call the EXISTING HDPS implementation functions directly
  const copyOut = computeCopyScores(clusterReports, config.TAU_HOURS);
  const propOut = computePropensity(group, groupStats, config.PRIOR_K);
  const calOut = computeCalibratedImpact({
    nEff: copyOut.nEff,
    bG: propOut.bG,
    iScope,
    dMax: config.D_MAX,
    kC: config.CONFIDENCE_KC,
    safetyFlagged,
    reviewImpactThreshold: config.REVIEW_IMPACT_THRESHOLD,
    reviewConfidenceThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
  });
  const ageOut = computeAgedScore({
    priority: complaint.priority,
    impactScore: calOut.impactScore,
    createdAt: complaint.createdAt,
    now,
    safetyFlagged,
    override,
    config,
  });

  // Also capture full scoreComplaintInCluster output for exact reproducibility check
  const fullScore = scoreComplaintInCluster({
    complaint,
    reports: clusterReports,
    groupStats,
    now,
    config,
  });

  // Pre-safety & pre-override base score so every safety/override effect is explicit
  const rawBaseScore =
    config.AHP_WEIGHTS.severity * ageOut.severityScore +
    config.AHP_WEIGHTS.urgency * ageOut.urgencyScore +
    ageOut.impactContribution;
  const preSafetyLevel = levelFromScore(rawBaseScore, config.LEVEL_THRESHOLDS);
  const safetyAdjustedBaseScore = safetyFlagged
    ? Math.max(rawBaseScore, config.SAFETY_SCORE_FLOOR)
    : rawBaseScore;
  const safetyTriggeredFloor = safetyFlagged && rawBaseScore < config.SAFETY_SCORE_FLOOR;
  const safetyOverrodeLevel = safetyFlagged && preSafetyLevel !== config.SAFETY_PRIORITY_FLOOR;
  const manualOverrideActive = Boolean(override?.active);
  const manualOverrideChangedScore = manualOverrideActive && typeof override.score === "number";
  const manualOverrideChangedPriority = manualOverrideActive && Boolean(override.priority);
  const manualOverrideSupersededSafety =
    safetyFlagged && manualOverrideActive && (override.priority && override.priority !== config.SAFETY_PRIORITY_FLOOR);

  // Distinct requesters count from actual report user IDs
  const distinctReporterIds = new Set(
    clusterReports.map((rep) => (typeof rep.user === "object" ? rep.user?._id : rep.user)).filter((v) => v !== null && v !== undefined)
  );
  const nDistinct = Math.max(1, distinctReporterIds.size || 1);

  // Baselines & ablations computed strictly via the SAME existing functions in utils/hdps.js
  const evalVariant = ({ nVal, bGVal }) => {
    const cCal = computeCalibratedImpact({
      nEff: nVal,
      bG: bGVal,
      iScope,
      dMax: config.D_MAX,
      kC: config.CONFIDENCE_KC,
      safetyFlagged,
      reviewImpactThreshold: config.REVIEW_IMPACT_THRESHOLD,
      reviewConfidenceThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
    });
    const cAge = computeAgedScore({
      priority: complaint.priority,
      impactScore: cCal.impactScore,
      createdAt: complaint.createdAt,
      now,
      safetyFlagged,
      override,
      config,
    });
    return {
      n_input: r(nVal, 4),
      b_g_input: r(bGVal, 4),
      n_cal: cCal.nCal,
      i_crowd: cCal.iCrowd,
      evidence_confidence: cCal.evidenceConfidence,
      impact_score: cCal.impactScore,
      base_score: cAge.baseScore,
      aging_term: cAge.agingTerm,
      aged_score: cAge.agedScore,
      priority_level: cAge.priorityLevel,
    };
  };

  const baselines = {
    raw_count: evalVariant({ nVal: copyOut.n, bGVal: 1.0 }),
    distinct_requesters: evalVariant({ nVal: nDistinct, bGVal: 1.0 }),
    n_eff_only: evalVariant({ nVal: copyOut.nEff, bGVal: 1.0 }),
    propensity_only: evalVariant({ nVal: copyOut.n, bGVal: propOut.bG }),
    proposed_hdps: evalVariant({ nVal: copyOut.nEff, bGVal: propOut.bG }),
    static_priority_score: PRIORITY_RANK_ORDER[complaint.priority] ?? 2,
    fcfs_timestamp_ms: new Date(complaint.createdAt).getTime(),
    earliest_sla_deadline_ms:
      new Date(complaint.createdAt).getTime() + (SLA_HOURS[complaint.priority] || SLA_HOURS.Medium) * 3600000,
  };

  // Enrich copy scores with decay term explicitly
  const detailedCopyPairs = copyOut.copyScores.map((cs) => {
    const decay = Math.exp(-cs.timeDiffHours / Math.max(1e-6, config.TAU_HOURS));
    return {
      a: cs.a,
      a_ref: `QD-${1000 + cs.a}`,
      b: cs.b,
      b_ref: `QD-${1000 + cs.b}`,
      sim: cs.sim,
      time_diff_hours: cs.timeDiffHours,
      tau_hours: config.TAU_HOURS,
      decay: r(decay, 4),
      score: cs.score,
      substituted: `${cs.sim.toFixed(4)} × e^(−${cs.timeDiffHours.toFixed(2)} / ${config.TAU_HOURS}) = ${cs.score.toFixed(4)}`,
    };
  });

  // Missing / unavailable / estimated input disclosures
  const missingInputs = [];
  if (!complaint.clusterId) {
    missingInputs.push({ field: "clusterId", status: "unavailable", reason: "Complaint is not linked to a DuplicateCluster document; evaluated as a singleton (n=1)." });
  }
  if (propOut.coldStart) {
    missingInputs.push({ field: "y_g", status: "unavailable", reason: `Group '${propOut.group}' has m_g = 0 staff-verified clusters; fell back to campus mean y_bar = ${propOut.yBar}.` });
  }
  if (groupStats.totalVerifiedProblems === 0) {
    missingInputs.push({ field: "y_bar", status: "unavailable", reason: "Zero staff-verified clusters exist campus-wide; defaulted y_bar to 1.0." });
  }
  if (typeof complaint.scopeImpact !== "number") {
    missingInputs.push({ field: "scopeImpact", status: "unavailable", reason: "scopeImpact missing on complaint record; defaulted to 0.25." });
  }
  missingInputs.push({ field: "urgency (separate)", status: "shared_lookup", reason: "Urgency uses the same PRIORITY_SCORES[priority] lookup as severity." });
  missingInputs.push({ field: "ground_truth_impact", status: "unavailable", reason: "No expert multi-annotator impact rating stored." });

  const nPairs = (copyOut.n * (copyOut.n - 1)) / 2;
  const copySum = copyOut.copyScores.reduce((acc, cs) => acc + cs.score, 0);

  // Ordered formula-level step breakdown (A–D + AHP, Safety, Override, SLA Aging, Final)
  const steps = [
    {
      id: "A_copy_scores",
      section: "A",
      title: "Pairwise Copy Scores",
      formula: "s_ab = sim(x_a, x_b) × exp(−|t_a − t_b| / τ)",
      inputs: [
        { name: "n", value: copyOut.n, provenance: "actual" },
        { name: "pairs", value: nPairs, provenance: "derived" },
        { name: "τ (TAU_HOURS)", value: config.TAU_HOURS, provenance: "actual" },
        { name: "Σ s_ab", value: r(copySum, 4), provenance: "derived" },
      ],
      substituted:
        nPairs > 0
          ? `mean of ${nPairs} pair(s): (${copyOut.copyScores.map((cs) => cs.score.toFixed(4)).join(" + ")}) / ${nPairs}`
          : "n ≤ 1 → no pairs; ρ̄ = 0",
      output: { name: "ρ̄", value: copyOut.meanRho, provenance: "derived" },
      note: "Same hostel/area group is NOT treated as dependent; only text similarity and submission time gap enter s_ab.",
    },
    {
      id: "A_effective_reporters",
      section: "A",
      title: "Coordination-Robust Effective Reporters",
      formula: "n_eff = n / [1 + (n − 1) × ρ̄]",
      inputs: [
        { name: "n (raw reports)", value: copyOut.n, provenance: "actual" },
        { name: "n_distinct (unique users)", value: nDistinct, provenance: "actual" },
        { name: "ρ̄ (avg copy score)", value: copyOut.meanRho, provenance: "derived" },
      ],
      substituted:
        copyOut.n > 1
          ? `${copyOut.n} / [1 + (${copyOut.n} − 1) × ${copyOut.meanRho.toFixed(4)}] = ${copyOut.nEff.toFixed(4)}`
          : `${copyOut.n} / [1 + (1 − 1) × 0] = ${copyOut.nEff.toFixed(4)}`,
      output: { name: "n_eff", value: copyOut.nEff, provenance: "derived" },
      note: copyOut.n > 1 ? `Copy discount: ${((1 - copyOut.nEff / copyOut.n) * 100).toFixed(1)}%` : "Singleton report (no discount).",
    },
    {
      id: "B_propensity_baseline",
      section: "B",
      title: "Empirical-Bayes Group Reporting Propensity",
      formula: propOut.coldStart
        ? "b_g = ȳ  (cold start: m_g = 0)"
        : "b_g = (m_g × y_g + k × ȳ) / (m_g + k)",
      inputs: [
        { name: "group", value: propOut.group, provenance: "actual" },
        { name: "m_g (verified problems)", value: propOut.mG, provenance: "actual" },
        { name: "y_g (group mean)", value: propOut.yG, provenance: propOut.yG !== null ? "actual" : "unavailable" },
        { name: "ȳ (campus mean)", value: propOut.yBar, provenance: groupStats.totalVerifiedProblems > 0 ? "actual" : "estimated" },
        { name: "k (PRIOR_K)", value: propOut.priorK, provenance: "actual" },
      ],
      substituted: propOut.coldStart
        ? `Cold start (m_g = 0) → b_g = ${propOut.yBar.toFixed(4)}`
        : `(${propOut.mG} × ${propOut.yG.toFixed(4)} + ${propOut.priorK} × ${propOut.yBar.toFixed(4)}) / (${propOut.mG} + ${propOut.priorK}) = ${propOut.bG.toFixed(4)}`,
      output: { name: "b_g", value: propOut.bG, provenance: "estimated" },
      note: propOut.coldStart ? "No staff-verified clusters in this group yet; uses campus mean." : "Shrunk toward campus mean ȳ using prior strength k.",
    },
    {
      id: "B_calibrated_count",
      section: "B",
      title: "Propensity-Calibrated Reporter Count",
      formula: "n_cal = max(1, n_eff / b_g)",
      inputs: [
        { name: "n_eff", value: copyOut.nEff, provenance: "derived" },
        { name: "b_g", value: propOut.bG, provenance: "estimated" },
      ],
      substituted: `max(1, ${copyOut.nEff.toFixed(4)} / ${propOut.bG.toFixed(4)}) = max(1, ${(copyOut.nEff / propOut.bG).toFixed(4)}) = ${calOut.nCal.toFixed(4)}`,
      output: { name: "n_cal", value: calOut.nCal, provenance: "derived" },
      note: copyOut.nEff / propOut.bG < 1 ? "Floored at 1.0 (normal cluster for group propensity)." : "Above group baseline.",
    },
    {
      id: "C_evidence_confidence",
      section: "C",
      title: "Evidence Confidence",
      formula: "c = n_eff / (n_eff + k_c)",
      inputs: [
        { name: "n_eff", value: copyOut.nEff, provenance: "derived" },
        { name: "k_c (CONFIDENCE_KC)", value: config.CONFIDENCE_KC, provenance: "actual" },
      ],
      substituted: `${copyOut.nEff.toFixed(4)} / (${copyOut.nEff.toFixed(4)} + ${config.CONFIDENCE_KC}) = ${calOut.evidenceConfidence.toFixed(4)}`,
      output: { name: "c", value: calOut.evidenceConfidence, provenance: "derived" },
      note: calOut.needsReview
        ? `Low confidence (c < ${config.REVIEW_CONFIDENCE_THRESHOLD}) with high crowd impact (i_crowd ≥ ${config.REVIEW_IMPACT_THRESHOLD}) → routed for staff verification.`
        : "No low-confidence review trigger.",
    },
    {
      id: "D_crowd_impact",
      section: "D",
      title: "Normalized Crowd Impact",
      formula: "i_crowd = min(1, max(0, log₂(n_cal) / log₂(d_max)))",
      inputs: [
        { name: "n_cal", value: calOut.nCal, provenance: "derived" },
        { name: "d_max (D_MAX)", value: config.D_MAX, provenance: "actual" },
      ],
      substituted: `min(1, max(0, log₂(${calOut.nCal.toFixed(4)}) / log₂(${config.D_MAX}))) = min(1, ${Math.log2(calOut.nCal).toFixed(4)} / ${Math.log2(config.D_MAX).toFixed(4)}) = ${calOut.iCrowd.toFixed(4)}`,
      output: { name: "i_crowd", value: calOut.iCrowd, provenance: "derived" },
      note: "Log-scaled crowd impact capped at d_max.",
    },
    {
      id: "D_collective_impact",
      section: "D",
      title: "Combined Collective Impact",
      formula: "i = 1 − (1 − i_scope) × (1 − c × i_crowd)",
      inputs: [
        { name: "i_scope", value: calOut.iScope, provenance: typeof complaint.scopeImpact === "number" ? "estimated" : "unavailable" },
        { name: "c", value: calOut.evidenceConfidence, provenance: "derived" },
        { name: "i_crowd", value: calOut.iCrowd, provenance: "derived" },
      ],
      substituted: `1 − (1 − ${calOut.iScope.toFixed(4)}) × (1 − ${calOut.evidenceConfidence.toFixed(4)} × ${calOut.iCrowd.toFixed(4)}) = ${calOut.impactScore.toFixed(4)}`,
      output: { name: "i", value: calOut.impactScore, provenance: "derived" },
      note: "Probabilistic OR combining scope baseline with confidence-weighted crowd impact.",
    },
    {
      id: "E_ahp_base_score",
      section: "E",
      title: "AHP-Weighted Base Score",
      formula: "B_raw = w_sev × severity + w_urg × urgency + w_imp × i",
      inputs: [
        { name: "priority", value: complaint.priority, provenance: "actual" },
        { name: "w_sev", value: config.AHP_WEIGHTS.severity, provenance: "actual" },
        { name: "severity", value: ageOut.severityScore, provenance: "estimated" },
        { name: "w_urg", value: config.AHP_WEIGHTS.urgency, provenance: "actual" },
        { name: "urgency", value: ageOut.urgencyScore, provenance: "estimated" },
        { name: "w_imp", value: config.AHP_WEIGHTS.impact, provenance: "actual" },
        { name: "i (impact)", value: calOut.impactScore, provenance: "derived" },
      ],
      substituted: `(${config.AHP_WEIGHTS.severity} × ${ageOut.severityScore.toFixed(2)}) + (${config.AHP_WEIGHTS.urgency} × ${ageOut.urgencyScore.toFixed(2)}) + (${config.AHP_WEIGHTS.impact} × ${calOut.impactScore.toFixed(4)}) = ${(config.AHP_WEIGHTS.severity * ageOut.severityScore).toFixed(4)} + ${(config.AHP_WEIGHTS.urgency * ageOut.urgencyScore).toFixed(4)} + ${ageOut.impactContribution.toFixed(4)} = ${rawBaseScore.toFixed(4)}`,
      output: { name: "B_raw", value: r(rawBaseScore, 4), provenance: "derived" },
      note: `Weighted contributions: severity=${(config.AHP_WEIGHTS.severity * ageOut.severityScore).toFixed(4)}, urgency=${(config.AHP_WEIGHTS.urgency * ageOut.urgencyScore).toFixed(4)}, impact=${ageOut.impactContribution.toFixed(4)}.`,
    },
    {
      id: "F_safety_override",
      section: "F",
      title: "Safety Override Condition",
      formula: "if safetyFlagged: B = max(B_raw, SAFETY_SCORE_FLOOR), L = Critical",
      inputs: [
        { name: "safety_flagged", value: safetyFlagged, provenance: "actual" },
        { name: "B_raw", value: r(rawBaseScore, 4), provenance: "derived" },
        { name: "L(B_raw)", value: preSafetyLevel, provenance: "derived" },
        { name: "SAFETY_SCORE_FLOOR", value: config.SAFETY_SCORE_FLOOR, provenance: "actual" },
        { name: "SAFETY_PRIORITY_FLOOR", value: config.SAFETY_PRIORITY_FLOOR, provenance: "actual" },
      ],
      substituted: safetyFlagged
        ? `max(${rawBaseScore.toFixed(4)}, ${config.SAFETY_SCORE_FLOOR}) = ${safetyAdjustedBaseScore.toFixed(4)}; level → ${config.SAFETY_PRIORITY_FLOOR}`
        : `Safety flag inactive → B stays ${rawBaseScore.toFixed(4)}, level stays ${preSafetyLevel}`,
      output: { name: "B_safe", value: r(safetyAdjustedBaseScore, 4), provenance: "derived" },
      note: safetyTriggeredFloor
        ? "Safety floor raised base score."
        : safetyOverrodeLevel
        ? "Safety override elevated priority level to Critical."
        : safetyFlagged
        ? "Safety flag active (score already met floor)."
        : "Not safety-flagged.",
    },
    {
      id: "G_manual_override",
      section: "G",
      title: "Staff / Admin Manual Override",
      formula: "if override.active: apply override.priority and/or override.score",
      inputs: [
        { name: "override_active", value: manualOverrideActive, provenance: "actual" },
        { name: "override_priority", value: override?.priority ?? null, provenance: manualOverrideActive ? "actual" : "unavailable" },
        { name: "override_score", value: override?.score ?? null, provenance: manualOverrideActive ? "actual" : "unavailable" },
        { name: "reason", value: override?.reason || null, provenance: manualOverrideActive ? "actual" : "unavailable" },
      ],
      substituted: manualOverrideActive
        ? `Active override: priority → ${ageOut.priorityLevel}, B → ${ageOut.baseScore.toFixed(4)}`
        : `No manual override → B = ${ageOut.baseScore.toFixed(4)}, L = ${ageOut.priorityLevel}`,
      output: { name: "B", value: ageOut.baseScore, provenance: "derived" },
      note: manualOverrideSupersededSafety
        ? "WARNING: Manual override changed priority below Critical on a safety-flagged complaint."
        : manualOverrideActive
        ? `Override by ${override?.byName || "staff"}.`
        : "Computed values unmodified.",
    },
    {
      id: "H_sla_aging",
      section: "H",
      title: "SLA-Aware Aging Term",
      formula: "aging = λ × (t − t₀) / SLA(L)",
      inputs: [
        { name: "λ (AGING_LAMBDA)", value: config.AGING_LAMBDA, provenance: "actual" },
        { name: "created_at (t₀)", value: new Date(complaint.createdAt).toISOString(), provenance: "actual" },
        { name: "as_of (t)", value: now.toISOString(), provenance: "actual" },
        { name: "elapsed (t − t₀ hrs)", value: ageOut.elapsedHours, provenance: "derived" },
        { name: "L (priorityLevel)", value: ageOut.priorityLevel, provenance: "derived" },
        { name: "SLA(L) (hrs)", value: ageOut.slaHours, provenance: "actual" },
      ],
      substituted: `${config.AGING_LAMBDA} × (${ageOut.elapsedHours.toFixed(2)} / ${ageOut.slaHours}) = ${ageOut.agingTerm.toFixed(4)}`,
      output: { name: "aging_term", value: ageOut.agingTerm, provenance: "derived" },
      note: `Queue evaluates SLA-relative aging at fixed timestamp ${now.toISOString()}.`,
    },
    {
      id: "I_final_score",
      section: "I",
      title: "Final Priority Score",
      formula: "P(t) = B + λ × (t − t₀) / SLA(L)",
      inputs: [
        { name: "B (base score)", value: ageOut.baseScore, provenance: "derived" },
        { name: "aging_term", value: ageOut.agingTerm, provenance: "derived" },
      ],
      substituted: `${ageOut.baseScore.toFixed(4)} + ${ageOut.agingTerm.toFixed(4)} = ${ageOut.agedScore.toFixed(4)}`,
      output: { name: "P(t)", value: ageOut.agedScore, provenance: "derived" },
      note: safetyFlagged
        ? "Safety-flagged complaints are placed in the guaranteed top tier before non-flagged complaints."
        : "Sorted descending by P(t) (ties broken by earlier arrival).",
    },
  ];

  const metrics = {
    n: copyOut.n,
    n_distinct: nDistinct,
    mean_rho: copyOut.meanRho,
    n_eff: copyOut.nEff,
    group: propOut.group,
    m_g: propOut.mG,
    y_g: propOut.yG,
    y_bar: propOut.yBar,
    prior_k: propOut.priorK,
    cold_start: propOut.coldStart,
    b_g: propOut.bG,
    n_cal: calOut.nCal,
    i_crowd: calOut.iCrowd,
    i_scope: calOut.iScope,
    k_c: config.CONFIDENCE_KC,
    d_max: config.D_MAX,
    tau_hours: config.TAU_HOURS,
    evidence_confidence: calOut.evidenceConfidence,
    impact_score: calOut.impactScore,
    w_severity: config.AHP_WEIGHTS.severity,
    w_urgency: config.AHP_WEIGHTS.urgency,
    w_impact: config.AHP_WEIGHTS.impact,
    severity_score: ageOut.severityScore,
    severity_contribution: r(config.AHP_WEIGHTS.severity * ageOut.severityScore, 4),
    urgency_score: ageOut.urgencyScore,
    urgency_contribution: r(config.AHP_WEIGHTS.urgency * ageOut.urgencyScore, 4),
    impact_contribution: ageOut.impactContribution,
    raw_base_score: r(rawBaseScore, 4),
    safety_flagged: safetyFlagged,
    safety_floor_triggered: safetyTriggeredFloor,
    safety_overrode_level: safetyOverrodeLevel,
    manual_override_active: manualOverrideActive,
    manual_override_changed_score: manualOverrideChangedScore,
    manual_override_changed_priority: manualOverrideChangedPriority,
    manual_override_superseded_safety: manualOverrideSupersededSafety,
    base_score: ageOut.baseScore,
    priority_level: ageOut.priorityLevel,
    pre_safety_level: preSafetyLevel,
    sla_hours: ageOut.slaHours,
    elapsed_hours: ageOut.elapsedHours,
    aging_lambda: config.AGING_LAMBDA,
    aging_term: ageOut.agingTerm,
    aged_score: ageOut.agedScore,
    needs_review: calOut.needsReview,
    review_reason: calOut.reviewReason,
    explanation: fullScore.explanation,
  };

  return {
    id: complaint._id ?? complaint.id,
    ref: `QD-${1000 + (complaint._id ?? complaint.id)}`,
    title: complaint.title,
    category: complaint.category,
    priority: complaint.priority,
    status: complaint.status,
    group: propOut.group,
    cluster_id: cluster?._id ?? complaint.clusterId ?? null,
    cluster_ref: (cluster?._id ?? complaint.clusterId) ? `CL-${1000 + (cluster?._id ?? complaint.clusterId)}` : null,
    cluster_status: cluster?.status ?? null,
    cluster_verified: Boolean(cluster?.verified),
    created_at: new Date(complaint.createdAt).toISOString(),
    as_of: now.toISOString(),
    metrics,
    steps,
    copy_scores: detailedCopyPairs,
    baselines,
    missing_or_unavailable: missingInputs,
    _repro_check_source: {
      complaint,
      clusterReports,
      groupStats,
      now,
      fullScore,
    },
  };
}

/**
 * Automatic mathematical validation suite for a complaint calculation trace.
 * Verifies formulas, division-by-zero safety, numerical ranges, safety invariants,
 * reproducibility, and missing/unavailable input flags.
 */
export function validateComplaintTrace(trace, config = HDPS_CONFIG, { tolerance = 1e-3 } = {}) {
  const m = trace.metrics;
  const checks = [];
  const addCheck = (id, label, status, expected, actual, message, delta = null) => {
    checks.push({
      id,
      label,
      status, // "pass" | "warn" | "fail"
      expected: expected === undefined ? null : expected,
      actual: actual === undefined ? null : actual,
      delta: delta === null ? null : r(delta, 6),
      tolerance,
      message,
    });
  };
  const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance;

  // 1. Parameter validity
  const weightSum = config.AHP_WEIGHTS.severity + config.AHP_WEIGHTS.urgency + config.AHP_WEIGHTS.impact;
  const paramsOk =
    config.TAU_HOURS > 0 &&
    config.PRIOR_K >= 0 &&
    config.CONFIDENCE_KC > 0 &&
    config.D_MAX >= 2 &&
    config.AGING_LAMBDA >= 0 &&
    m.sla_hours > 0 &&
    Math.abs(weightSum - 1) <= 1e-6;
  addCheck(
    "param_validity",
    "Parameter & AHP weight validity",
    paramsOk ? "pass" : "fail",
    "tau>0, k>=0, k_c>0, d_max>=2, lambda>=0, SLA>0, Σw=1",
    `tau=${config.TAU_HOURS}, k=${config.PRIOR_K}, k_c=${config.CONFIDENCE_KC}, d_max=${config.D_MAX}, λ=${config.AGING_LAMBDA}, SLA=${m.sla_hours}, Σw=${r(weightSum, 4)}`,
    paramsOk ? "All model parameters and AHP weights are valid." : "Invalid model parameter or AHP weights do not sum to 1."
  );

  // 2. Division-by-zero & finite numbers
  const denomsOk =
    1 + (m.n - 1) * m.mean_rho > 0 &&
    m.m_g + m.prior_k > 0 &&
    m.b_g > 0 &&
    Math.log2(config.D_MAX) > 0 &&
    m.n_eff + config.CONFIDENCE_KC > 0 &&
    m.sla_hours > 0;
  const numericFields = [
    m.n, m.mean_rho, m.n_eff, m.b_g, m.n_cal, m.i_crowd, m.i_scope,
    m.evidence_confidence, m.impact_score, m.base_score, m.aging_term, m.aged_score,
  ];
  const allFinite = numericFields.every((v) => typeof v === "number" && Number.isFinite(v));
  addCheck(
    "no_div_zero_or_nan",
    "Division-by-zero & finiteness",
    denomsOk && allFinite ? "pass" : "fail",
    "All denominators > 0 and all metrics finite",
    `denomsOk=${denomsOk}, allFinite=${allFinite}`,
    denomsOk && allFinite ? "No NaN, Infinity, or zero denominators detected." : "Detected zero/negative denominator or non-finite output."
  );

  // 3. Numerical range constraints
  const rangeIssues = [];
  if (!(m.mean_rho >= 0 && m.mean_rho <= 1)) rangeIssues.push(`mean_rho=${m.mean_rho}`);
  if (!(m.n_eff >= 1 && m.n_eff <= m.n + 1e-4)) rangeIssues.push(`n_eff=${m.n_eff} vs n=${m.n}`);
  if (!(m.b_g > 0)) rangeIssues.push(`b_g=${m.b_g}`);
  if (!(m.n_cal >= 1)) rangeIssues.push(`n_cal=${m.n_cal}`);
  if (!(m.i_crowd >= 0 && m.i_crowd <= 1)) rangeIssues.push(`i_crowd=${m.i_crowd}`);
  if (!(m.i_scope >= 0 && m.i_scope <= 1)) rangeIssues.push(`i_scope=${m.i_scope}`);
  if (!(m.evidence_confidence > 0 && m.evidence_confidence < 1)) rangeIssues.push(`c=${m.evidence_confidence}`);
  if (!(m.impact_score >= 0 && m.impact_score <= 1)) rangeIssues.push(`i=${m.impact_score}`);
  if (!(m.base_score >= 0)) rangeIssues.push(`base_score=${m.base_score}`);
  if (!(m.aged_score + 1e-6 >= m.base_score)) rangeIssues.push(`aged_score=${m.aged_score} < base_score=${m.base_score}`);
  addCheck(
    "range_constraints",
    "Numerical range constraints",
    rangeIssues.length === 0 ? "pass" : "fail",
    "All metrics within theoretical bounds",
    rangeIssues.length === 0 ? "Within bounds" : rangeIssues.join(", "),
    rangeIssues.length === 0 ? "Every intermediate and final value satisfies its theoretical bounds." : `Out-of-range: ${rangeIssues.join(", ")}`
  );

  // 4. n_eff equation consistency
  const expectedNEff = m.n <= 1 ? m.n : m.n / (1 + (m.n - 1) * m.mean_rho);
  const dNEff = Math.abs(m.n_eff - expectedNEff);
  addCheck(
    "formula_effective_reporters",
    "Formula: n_eff = n / [1 + (n−1)ρ̄]",
    close(m.n_eff, expectedNEff) ? "pass" : "fail",
    r(expectedNEff, 4),
    m.n_eff,
    close(m.n_eff, expectedNEff) ? "Matches formula within tolerance." : "Mismatch against n_eff formula.",
    dNEff
  );

  // 5. Propensity equation consistency
  const expectedBG = m.m_g > 0 && m.y_g !== null
    ? (m.m_g * m.y_g + m.prior_k * m.y_bar) / (m.m_g + m.prior_k)
    : m.y_bar;
  const dBG = Math.abs(m.b_g - expectedBG);
  addCheck(
    "formula_propensity",
    "Formula: b_g shrinkage",
    close(m.b_g, expectedBG) ? "pass" : "fail",
    r(expectedBG, 4),
    m.b_g,
    close(m.b_g, expectedBG) ? (m.cold_start ? "Cold start uses campus mean ȳ." : "Matches empirical-Bayes shrinkage formula.") : "Mismatch against b_g formula.",
    dBG
  );

  // 6. Calibrated count consistency
  const expectedNCal = Math.max(1, m.n_eff / m.b_g);
  const dNCal = Math.abs(m.n_cal - expectedNCal);
  addCheck(
    "formula_calibrated_count",
    "Formula: n_cal = max(1, n_eff / b_g)",
    close(m.n_cal, expectedNCal) ? "pass" : "fail",
    r(expectedNCal, 4),
    m.n_cal,
    close(m.n_cal, expectedNCal) ? "Matches calibrated count formula." : "Mismatch against n_cal formula.",
    dNCal
  );

  // 7. Crowd impact consistency
  const expectedICrowd = Math.min(1, Math.max(0, Math.log2(m.n_cal) / Math.log2(config.D_MAX)));
  const dICrowd = Math.abs(m.i_crowd - expectedICrowd);
  addCheck(
    "formula_crowd_impact",
    "Formula: i_crowd = min(1, log₂(n_cal)/log₂(d_max))",
    close(m.i_crowd, expectedICrowd) ? "pass" : "fail",
    r(expectedICrowd, 4),
    m.i_crowd,
    close(m.i_crowd, expectedICrowd) ? "Matches log-normalized crowd impact." : "Mismatch against i_crowd formula.",
    dICrowd
  );

  // 8. Evidence confidence consistency
  const expectedC = m.n_eff / (m.n_eff + config.CONFIDENCE_KC);
  const dC = Math.abs(m.evidence_confidence - expectedC);
  addCheck(
    "formula_evidence_confidence",
    "Formula: c = n_eff / (n_eff + k_c)",
    close(m.evidence_confidence, expectedC) ? "pass" : "fail",
    r(expectedC, 4),
    m.evidence_confidence,
    close(m.evidence_confidence, expectedC) ? "Matches evidence confidence formula." : "Mismatch against c formula.",
    dC
  );

  // 9. Collective impact consistency
  const expectedI = 1 - (1 - m.i_scope) * (1 - m.evidence_confidence * m.i_crowd);
  const dI = Math.abs(m.impact_score - expectedI);
  addCheck(
    "formula_collective_impact",
    "Formula: i = 1 − (1−i_scope)(1−c·i_crowd)",
    close(m.impact_score, expectedI) ? "pass" : "fail",
    r(expectedI, 4),
    m.impact_score,
    close(m.impact_score, expectedI) ? "Matches collective impact formula." : "Mismatch against collective impact formula.",
    dI
  );

  // 10. AHP base score & safety override consistency
  const expectedRawB =
    config.AHP_WEIGHTS.severity * m.severity_score +
    config.AHP_WEIGHTS.urgency * m.urgency_score +
    config.AHP_WEIGHTS.impact * m.impact_score;
  const dRawB = Math.abs(m.raw_base_score - expectedRawB);
  const safetyOk = !m.safety_flagged || m.manual_override_active || (
    m.base_score >= config.SAFETY_SCORE_FLOOR - tolerance &&
    m.priority_level === config.SAFETY_PRIORITY_FLOOR
  );
  const ahpStatus = !close(m.raw_base_score, expectedRawB) || !safetyOk
    ? "fail"
    : m.manual_override_superseded_safety
    ? "warn"
    : "pass";
  addCheck(
    "formula_ahp_and_safety",
    "Formula: AHP base score & safety override",
    ahpStatus,
    m.safety_flagged ? `raw_B=${r(expectedRawB, 4)}, safe_floor>=${config.SAFETY_SCORE_FLOOR}, L=Critical` : `raw_B=${r(expectedRawB, 4)}`,
    `raw_B=${m.raw_base_score}, B=${m.base_score}, L=${m.priority_level}`,
    m.manual_override_superseded_safety
      ? "Manual override lowered priority on a safety-flagged complaint; audit carefully."
      : ahpStatus === "pass"
      ? "AHP base score and safety override invariant hold."
      : "AHP base score or safety override mismatch.",
    dRawB
  );

  // 11. SLA aging consistency
  const expectedAging = config.AGING_LAMBDA * (m.elapsed_hours / m.sla_hours);
  const expectedAged = m.base_score + expectedAging;
  const dAged = Math.abs(m.aged_score - expectedAged);
  addCheck(
    "formula_sla_aging",
    "Formula: P(t) = B + λ·(t−t₀)/SLA(L)",
    close(m.aged_score, expectedAged) ? "pass" : "fail",
    r(expectedAged, 4),
    m.aged_score,
    close(m.aged_score, expectedAged) ? "Matches SLA-relative aging score." : "Mismatch against P(t) aging formula.",
    dAged
  );

  // 12. Reproducibility check (re-run scoreComplaintInCluster at exact same timestamp)
  let reproPass = true;
  let reproMsg = "Exact match across repeated evaluation at the same as_of timestamp.";
  if (trace._repro_check_source) {
    const { complaint, clusterReports, groupStats, now, fullScore } = trace._repro_check_source;
    const second = scoreComplaintInCluster({ complaint, reports: clusterReports, groupStats, now, config });
    reproPass =
      second.nEff === fullScore.nEff &&
      second.bG === fullScore.bG &&
      second.nCal === fullScore.nCal &&
      second.impactScore === fullScore.impactScore &&
      second.baseScore === fullScore.baseScore &&
      second.agedScore === fullScore.agedScore;
    if (!reproPass) reproMsg = "Non-deterministic difference detected between identical evaluations.";
  }
  addCheck(
    "reproducibility",
    "Deterministic reproducibility",
    reproPass ? "pass" : "fail",
    "Identical outputs on rerun",
    reproPass ? "Exact match" : "Diverged",
    reproMsg
  );

  // 13. Data completeness / missing-input disclosure
  const warnings = (trace.missing_or_unavailable || []).filter((x) => x.field !== "ground_truth_impact" && x.field !== "urgency (separate)");
  addCheck(
    "data_completeness",
    "Experimental input completeness",
    warnings.length === 0 ? "pass" : "warn",
    "All cluster & propensity inputs observed",
    warnings.length === 0 ? "Complete" : `${warnings.length} fallback/unavailable input(s)`,
    warnings.length === 0
      ? "Cluster and verified propensity baseline are present."
      : warnings.map((w) => `${w.field}: ${w.reason}`).join(" | ")
  );

  const summary = {
    total: checks.length,
    passed: checks.filter((c) => c.status === "pass").length,
    warnings: checks.filter((c) => c.status === "warn").length,
    failed: checks.filter((c) => c.status === "fail").length,
    overall: checks.some((c) => c.status === "fail")
      ? "fail"
      : checks.some((c) => c.status === "warn")
      ? "warn"
      : "pass",
  };

  return { ...summary, checks };
}

/**
 * Rank all traces under the proposed HDPS methodology and every baseline,
 * compute rank shifts, and compute overall Kendall's tau / Spearman's rho.
 */
export function finalizeResearchDataset({ traces, groupStats, asOf, config = HDPS_CONFIG }) {
  const safeAsOf = asOf instanceof Date ? asOf.toISOString() : String(asOf);

  // Proposed HDPS ranking (matches clusterService.js: safety-flagged guaranteed top tier, then P(t) desc)
  const proposedSorted = [...traces].sort((a, b) => {
    if (a.metrics.safety_flagged !== b.metrics.safety_flagged) return a.metrics.safety_flagged ? -1 : 1;
    if (b.metrics.aged_score !== a.metrics.aged_score) return b.metrics.aged_score - a.metrics.aged_score;
    return new Date(a.created_at) - new Date(b.created_at);
  });
  const rankProposed = new Map();
  proposedSorted.forEach((tr, idx) => rankProposed.set(tr.id, idx + 1));

  // Baseline rank maps
  const rankRaw = assignRanks(traces, (t) => (t.metrics.safety_flagged ? 1e6 + t.baselines.raw_count.aged_score : t.baselines.raw_count.aged_score));
  const rankDistinct = assignRanks(traces, (t) => (t.metrics.safety_flagged ? 1e6 + t.baselines.distinct_requesters.aged_score : t.baselines.distinct_requesters.aged_score));
  const rankNEffOnly = assignRanks(traces, (t) => (t.metrics.safety_flagged ? 1e6 + t.baselines.n_eff_only.aged_score : t.baselines.n_eff_only.aged_score));
  const rankPropOnly = assignRanks(traces, (t) => (t.metrics.safety_flagged ? 1e6 + t.baselines.propensity_only.aged_score : t.baselines.propensity_only.aged_score));
  const rankStatic = assignRanks(traces, (t) => t.baselines.static_priority_score, {
    tieBreaker: (a, b) => a.baselines.fcfs_timestamp_ms - b.baselines.fcfs_timestamp_ms,
  });
  const rankFcfs = assignRanks(traces, (t) => t.baselines.fcfs_timestamp_ms, { ascending: true });
  const rankSla = assignRanks(traces, (t) => t.baselines.earliest_sla_deadline_ms, { ascending: true });

  const items = proposedSorted.map((tr) => {
    const validation = validateComplaintTrace(tr, config);
    const rank = rankProposed.get(tr.id);
    const rRaw = rankRaw.get(tr.id);
    const rDist = rankDistinct.get(tr.id);
    const rNEff = rankNEffOnly.get(tr.id);
    const rProp = rankPropOnly.get(tr.id);
    const rStatic = rankStatic.get(tr.id);
    const rFcfs = rankFcfs.get(tr.id);
    const rSla = rankSla.get(tr.id);

    // Strip internal helper field before serializing
    const { _repro_check_source, ...cleanTrace } = tr;
    return {
      ...cleanTrace,
      rank,
      baseline_ranks: {
        raw_count: rRaw,
        distinct_requesters: rDist,
        n_eff_only: rNEff,
        propensity_only: rProp,
        static_priority: rStatic,
        fcfs: rFcfs,
        earliest_sla: rSla,
      },
      rank_deltas: {
        vs_raw_count: rRaw - rank,
        vs_distinct_requesters: rDist - rank,
        vs_n_eff_only: rNEff - rank,
        vs_propensity_only: rProp - rank,
        vs_static_priority: rStatic - rank,
        vs_fcfs: rFcfs - rank,
      },
      validation,
    };
  });

  const validationSummary = {
    complaints_checked: items.length,
    total_checks: items.reduce((s, it) => s + it.validation.total, 0),
    passed: items.reduce((s, it) => s + it.validation.passed, 0),
    warnings: items.reduce((s, it) => s + it.validation.warnings, 0),
    failed: items.reduce((s, it) => s + it.validation.failed, 0),
    complaints_with_failures: items.filter((it) => it.validation.failed > 0).length,
    complaints_with_warnings: items.filter((it) => it.validation.warnings > 0 && it.validation.failed === 0).length,
  };

  const baselineComparison = {
    vs_raw_count: {
      label: "Raw Duplicate Count (n, b_g=1)",
      kendall_tau: computeKendallTau(rankProposed, rankRaw),
      spearman_rho: computeSpearmanRho(rankProposed, rankRaw),
    },
    vs_distinct_requesters: {
      label: "Distinct Requesters (n_distinct, b_g=1)",
      kendall_tau: computeKendallTau(rankProposed, rankDistinct),
      spearman_rho: computeSpearmanRho(rankProposed, rankDistinct),
    },
    vs_n_eff_only: {
      label: "Coordination Discount Only (n_eff, b_g=1)",
      kendall_tau: computeKendallTau(rankProposed, rankNEffOnly),
      spearman_rho: computeSpearmanRho(rankProposed, rankNEffOnly),
    },
    vs_propensity_only: {
      label: "Propensity Calibration Only (n, b_g)",
      kendall_tau: computeKendallTau(rankProposed, rankPropOnly),
      spearman_rho: computeSpearmanRho(rankProposed, rankPropOnly),
    },
    vs_static_priority: {
      label: "Static Priority Level",
      kendall_tau: computeKendallTau(rankProposed, rankStatic),
      spearman_rho: computeSpearmanRho(rankProposed, rankStatic),
    },
    vs_fcfs: {
      label: "First-Come First-Served (FCFS)",
      kendall_tau: computeKendallTau(rankProposed, rankFcfs),
      spearman_rho: computeSpearmanRho(rankProposed, rankFcfs),
    },
    vs_earliest_sla: {
      label: "Earliest SLA Deadline",
      kendall_tau: computeKendallTau(rankProposed, rankSla),
      spearman_rho: computeSpearmanRho(rankProposed, rankSla),
    },
  };

  const hash = computeReproducibilityHash({ asOf: safeAsOf, config, items });

  return {
    as_of: safeAsOf,
    reproducibility_hash: hash,
    count: items.length,
    config: {
      tau_hours: config.TAU_HOURS,
      prior_k: config.PRIOR_K,
      confidence_kc: config.CONFIDENCE_KC,
      d_max: config.D_MAX,
      aging_lambda: config.AGING_LAMBDA,
      sim_link_threshold: config.SIM_LINK_THRESHOLD,
      review_impact_threshold: config.REVIEW_IMPACT_THRESHOLD,
      review_confidence_threshold: config.REVIEW_CONFIDENCE_THRESHOLD,
      safety_score_floor: config.SAFETY_SCORE_FLOOR,
      safety_priority_floor: config.SAFETY_PRIORITY_FLOOR,
      ahp_weights: config.AHP_WEIGHTS,
      priority_scores: config.PRIORITY_SCORES,
      level_thresholds: config.LEVEL_THRESHOLDS,
      sla_hours: SLA_HOURS,
    },
    propensity_summary: {
      total_verified_problems: groupStats.totalVerifiedProblems,
      total_verified_reports: groupStats.totalVerifiedReports,
      campus_mean_y_bar: groupStats.yBar,
      prior_k: groupStats.priorK,
    },
    validation_summary: validationSummary,
    baseline_comparison: baselineComparison,
    methodology_notes: getMethodologyAuditNotes(config),
    items,
  };
}

/**
 * Flatten a research dataset into tabular rows suitable for CSV / Excel / IEEE paper tables.
 * Uses the exact same values rendered in the dashboard.
 */
export function flattenTraceRows(dataset) {
  return dataset.items.map((it) => {
    const m = it.metrics;
    return {
      complaint_id: it.id,
      complaint_ref: it.ref,
      title: it.title,
      category: it.category,
      group: it.group,
      priority: it.priority,
      status: it.status,
      cluster_ref: it.cluster_ref || "",
      cluster_status: it.cluster_status || "",
      cluster_verified: it.cluster_verified,
      created_at: it.created_at,
      as_of: it.as_of,
      n_raw: m.n,
      n_distinct: m.n_distinct,
      mean_rho: m.mean_rho,
      n_eff: m.n_eff,
      m_g_verified: m.m_g,
      y_g_observed: m.y_g === null ? "UNAVAILABLE" : m.y_g,
      y_bar_campus: m.y_bar,
      prior_k: m.prior_k,
      cold_start: m.cold_start,
      b_g: m.b_g,
      n_cal: m.n_cal,
      tau_hours: m.tau_hours,
      k_c: m.k_c,
      d_max: m.d_max,
      i_crowd: m.i_crowd,
      i_scope: m.i_scope,
      evidence_confidence_c: m.evidence_confidence,
      collective_impact_i: m.impact_score,
      w_severity: m.w_severity,
      severity_score: m.severity_score,
      severity_contribution: m.severity_contribution,
      w_urgency: m.w_urgency,
      urgency_score: m.urgency_score,
      urgency_contribution: m.urgency_contribution,
      w_impact: m.w_impact,
      impact_contribution: m.impact_contribution,
      raw_base_score: m.raw_base_score,
      safety_flagged: m.safety_flagged,
      safety_floor_triggered: m.safety_floor_triggered,
      manual_override_active: m.manual_override_active,
      base_score_B: m.base_score,
      priority_level_L: m.priority_level,
      sla_hours: m.sla_hours,
      elapsed_hours: m.elapsed_hours,
      aging_lambda: m.aging_lambda,
      aging_term: m.aging_term,
      final_score_P_t: m.aged_score,
      needs_review: m.needs_review,
      rank_proposed_hdps: it.rank,
      baseline_raw_score: it.baselines.raw_count.aged_score,
      rank_raw_count: it.baseline_ranks.raw_count,
      rank_delta_vs_raw: it.rank_deltas.vs_raw_count,
      baseline_distinct_score: it.baselines.distinct_requesters.aged_score,
      rank_distinct: it.baseline_ranks.distinct_requesters,
      baseline_neff_only_score: it.baselines.n_eff_only.aged_score,
      rank_neff_only: it.baseline_ranks.n_eff_only,
      baseline_prop_only_score: it.baselines.propensity_only.aged_score,
      rank_prop_only: it.baseline_ranks.propensity_only,
      rank_static_priority: it.baseline_ranks.static_priority,
      rank_fcfs: it.baseline_ranks.fcfs,
      rank_earliest_sla: it.baseline_ranks.earliest_sla,
      validation_status: it.validation.overall,
      validation_passed: it.validation.passed,
      validation_warnings: it.validation.warnings,
      validation_failed: it.validation.failed,
      reproducibility_hash: dataset.reproducibility_hash,
    };
  });
}

export function traceDatasetToCsv(dataset) {
  const rows = flattenTraceRows(dataset);
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((h) => esc(row[h])).join(","))].join("\n");
}
