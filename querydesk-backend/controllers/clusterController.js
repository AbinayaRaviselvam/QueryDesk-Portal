import { DuplicateCluster } from "../models/DuplicateCluster.js";
import { Complaint } from "../models/Complaint.js";
import { AuditLog, AUDIT_EVENT_TYPES } from "../models/AuditLog.js";
import { AppError } from "../middleware/error.js";
import { HDPS_CONFIG, PRIORITIES } from "../utils/constants.js";
import { computePropensity, normalizeHdpsMode } from "../utils/hdps.js";
import { serializeComplaint, serializeHdps, visibilityFilter } from "../utils/serialize.js";
import {
  buildRankedQueue,
  confirmCluster as confirmClusterSvc,
  splitCluster as splitClusterSvc,
  getGroupPropensityStats,
  logAudit,
  recomputeCluster,
} from "../services/clusterService.js";

const iso = (d) => (d ? new Date(d).toISOString() : null);

const parseId = (raw, label = "Resource") => {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(404, `${label} not found`);
  return id;
};

async function hydrateCluster(cl, { includeAudit = false } = {}) {
  const memberIds = cl.memberComplaintIds || [];
  const members = memberIds.length
    ? await Complaint.find({ _id: { $in: memberIds } })
        .select("title description category priority status group user assignedTo createdAt updatedAt safetyFlagged hdps")
        .populate([
          { path: "user", select: "name email" },
          { path: "assignedTo", select: "name" },
        ])
        .sort({ createdAt: 1 })
        .lean()
    : [];

  const userNameById = new Map(members.map((m) => [m.user?._id ?? m.user, m.user?.name || `User #${m.user}`]));

  const out = {
    id: cl._id,
    ref: `CL-${1000 + cl._id}`,
    category: cl.category,
    group: cl.group || "General",
    label: cl.label || members[0]?.title || "",
    status: cl.status,
    verified: Boolean(cl.verified),
    verified_by: cl.verifiedBy ?? null,
    verified_by_name: cl.verifiedByName || null,
    verified_at: iso(cl.verifiedAt),
    decision_note: cl.decisionNote || "",
    split_from_cluster_id: cl.splitFromClusterId ?? null,
    split_into_cluster_ids: cl.splitIntoClusterIds || [],
    n: cl.n ?? members.length,
    mean_rho: cl.meanRho ?? 0,
    n_eff: cl.nEff ?? 1,
    b_g: cl.bG ?? 1,
    y_g: cl.yG ?? null,
    m_g: cl.mG ?? 0,
    y_bar: cl.yBar ?? 1,
    cold_start: cl.coldStart ?? true,
    n_cal: cl.nCal ?? 1,
    i_crowd: cl.iCrowd ?? 0,
    i_scope: cl.iScope ?? 0.25,
    evidence_confidence: cl.evidenceConfidence ?? 0.3333,
    impact_score: cl.impactScore ?? 0.25,
    needs_review: Boolean(cl.needsReview),
    review_reason: cl.reviewReason || null,
    explanation: cl.explanation || "",
    reporter_list: (cl.reporterList || []).map((r) => ({
      complaint_id: r.complaintId,
      complaint_ref: `QD-${1000 + r.complaintId}`,
      user_id: r.userId,
      reporter_name: userNameById.get(r.userId) || `User #${r.userId}`,
      submitted_at: iso(r.submittedAt),
    })),
    copy_scores: (cl.copyScores || []).map((cs) => ({
      a: cs.a,
      a_ref: `QD-${1000 + cs.a}`,
      b: cs.b,
      b_ref: `QD-${1000 + cs.b}`,
      sim: cs.sim,
      time_diff_hours: cs.timeDiffHours,
      score: cs.score,
    })),
    members: members.map((m) => ({
      id: m._id,
      ref: `QD-${1000 + m._id}`,
      title: m.title,
      description: m.description,
      category: m.category,
      priority: m.priority,
      status: m.status,
      group: m.group || "General",
      user_id: m.user?._id ?? m.user,
      requester_name: m.user?.name || null,
      assignee_name: m.assignedTo?.name || null,
      safety_flagged: Boolean(m.safetyFlagged),
      created_at: iso(m.createdAt),
    })),
    created_at: iso(cl.createdAt),
    updated_at: iso(cl.updatedAt),
  };

  if (includeAudit) {
    const events = await AuditLog.find({ clusterId: cl._id }).sort({ createdAt: -1 }).limit(50).lean();
    out.audit_events = events.map((e) => ({
      id: String(e._id),
      event_type: e.eventType,
      complaint_id: e.complaintId,
      actor_name: e.actorName,
      actor_role: e.actorRole,
      payload: e.payload,
      created_at: iso(e.createdAt),
    }));
  }
  return out;
}

// GET /complaints/queue  (staff / admin)
export async function getRankedQueue(req, res) {
  const { priority, category, group, needs_review, include_done, log, mode, cutoff_date, alpha, max_multiplier } = req.query;
  const activeMode = normalizeHdpsMode(mode || HDPS_CONFIG.DEFAULT_MODE);
  const controlledOptions =
    alpha !== undefined || max_multiplier !== undefined
      ? {
          alpha: alpha !== undefined ? alpha : undefined,
          maxMultiplier: max_multiplier !== undefined ? max_multiplier : undefined,
        }
      : null;
  const { items, stats, generatedAt } = await buildRankedQueue(visibilityFilter(req.user), {
    priority,
    category,
    group,
    needsReview: needs_review === "true" || needs_review === "1",
    includeDone: include_done === "true" || include_done === "1",
    mode: activeMode,
    cutoffDate: cutoff_date || null,
    controlledOptions,
  });

  const shouldLog = log === "true" || log === "1";
  const ranked = [];

  for (let idx = 0; idx < items.length; idx++) {
    const { complaint, cluster, score } = items[idx];
    const base = serializeComplaint(complaint, req.user);
    const breakdown = {
      rank: idx + 1,
      mode: score.mode,
      n: score.n,
      reporter_count: cluster?.reporterList?.length ?? score.n,
      mean_rho: score.meanRho,
      n_eff: score.nEff,
      group: score.group,
      b_g: score.bG,
      b_g_baseline: score.bGBaseline,
      b_g_rahc: score.bGRahc,
      b_g_controlled: score.bGControlled,
      b_g_geo: score.bGGeo,
      log_b_geo: score.logBGeo,
      alpha: score.alpha,
      max_multiplier: score.maxMultiplier,
      bound_applied: score.boundApplied,
      baseline_n_cal: score.baselineNCal,
      relative_amplification: score.relativeAmplification,
      calibration_multiplier: score.calibrationMultiplier,
      y_g: score.yG,
      y_g_star: score.yGStar,
      m_g: score.mG,
      y_bar: score.yBar,
      y_bar_star: score.yBarStar,
      cold_start: score.coldStart,
      propensity_fallback: score.propensityFallback,
      n_cal: score.nCal,
      unbounded_n_cal: score.unboundedNCal,
      i_crowd: score.iCrowd,
      i_scope: score.iScope,
      evidence_confidence: score.evidenceConfidence,
      impact_score: score.impactScore,
      ahp_weights: score.ahpWeights,
      severity_score: score.severityScore,
      urgency_score: score.urgencyScore,
      impact_contribution: score.impactContribution,
      base_score: score.baseScore,
      priority_level: score.priorityLevel,
      sla_hours: score.slaHours,
      elapsed_hours: score.elapsedHours,
      aging_lambda: score.agingLambda,
      aging_term: score.agingTerm,
      aged_score: score.agedScore,
      safety_flagged: score.safetyFlagged,
      needs_review: score.needsReview,
      review_reason: score.reviewReason,
      cluster_id: cluster?._id ?? complaint.clusterId ?? null,
      cluster_ref: cluster?._id ? `CL-${1000 + cluster._id}` : null,
      cluster_status: cluster?.status ?? null,
      cluster_verified: Boolean(cluster?.verified),
      copy_scores: (score.copyScores || []).map((cs) => ({
        a: cs.a,
        b: cs.b,
        sim: cs.sim,
        time_diff_hours: cs.timeDiffHours,
        score: cs.score,
      })),
      explanation: score.explanation,
      scored_at: iso(score.scoredAt),
    };

    if (shouldLog) {
      await logAudit({
        eventType: "score_computed",
        complaintId: complaint._id,
        clusterId: cluster?._id ?? complaint.clusterId ?? null,
        group: score.group,
        actor: req.user,
        payload: { reason: "queue_evaluation", ...breakdown },
      });
    }

    ranked.push({
      ...base,
      rank: idx + 1,
      score_breakdown: breakdown,
      hdps: serializeHdps(score),
    });
  }

  res.json({
    generated_at: generatedAt,
    mode: activeMode,
    count: ranked.length,
    propensity_summary: {
      total_verified_problems: stats.totalVerifiedProblems,
      campus_mean_y_bar: stats.yBar,
      campus_mean_y_bar_star: stats.yBarStar,
      prior_k: stats.priorK,
    },
    config: {
      tau_hours: HDPS_CONFIG.TAU_HOURS,
      prior_k: HDPS_CONFIG.PRIOR_K,
      confidence_kc: HDPS_CONFIG.CONFIDENCE_KC,
      d_max: HDPS_CONFIG.D_MAX,
      aging_lambda: HDPS_CONFIG.AGING_LAMBDA,
      ahp_weights: HDPS_CONFIG.AHP_WEIGHTS,
      review_impact_threshold: HDPS_CONFIG.REVIEW_IMPACT_THRESHOLD,
      review_confidence_threshold: HDPS_CONFIG.REVIEW_CONFIDENCE_THRESHOLD,
    },
    items: ranked,
  });
}

// POST /complaints/:id/override  (staff / admin)
export async function overrideComplaintScore(req, res) {
  const id = parseId(req.params.id, "Complaint");
  const c = await Complaint.findOne({ $and: [{ _id: id }, visibilityFilter(req.user)] });
  if (!c) throw new AppError(404, "Complaint not found");

  const { priority, score, reason, clear } = req.body ?? {};
  const cleanReason = String(reason || "").trim();

  if (clear) {
    const prev = {
      priority: c.priority,
      override_priority: c.scoreOverride?.priority || null,
      override_score: c.scoreOverride?.score ?? null,
    };
    c.scoreOverride = { active: false, priority: null, score: null, reason: "", byId: null, byName: null, at: null };
    c.history.push({ label: `Score override cleared${cleanReason ? `: ${cleanReason}` : ""}`, by: req.user.name, at: new Date() });
    await c.save();
    await logAudit({
      eventType: "override",
      complaintId: c._id,
      clusterId: c.clusterId ?? null,
      group: c.group || "General",
      actor: req.user,
      payload: { action: "clear", previous: prev, reason: cleanReason },
    });
    if (c.clusterId) await recomputeCluster(c.clusterId, { actor: req.user, reason: "override_cleared", writeAudit: true });
    const fresh = await Complaint.findById(c._id).populate([
      { path: "user", select: "name" },
      { path: "assignedTo", select: "name" },
    ]);
    return res.json(serializeComplaint(fresh, req.user, { detail: true }));
  }

  if (!cleanReason) throw new AppError(400, "A reason is required for every score override");
  if (priority !== undefined && priority !== null && priority !== "" && !PRIORITIES.includes(priority)) {
    throw new AppError(400, "Invalid priority");
  }
  const hasScore = score !== undefined && score !== null && score !== "";
  const numScore = hasScore ? Number(score) : null;
  if (hasScore && (!Number.isFinite(numScore) || numScore < 0 || numScore > 2)) {
    throw new AppError(400, "Override score must be a number between 0 and 2");
  }
  if (!priority && !hasScore) {
    throw new AppError(400, "Provide a priority or score override");
  }

  const prevPriority = c.priority;
  const prevBaseScore = c.hdps?.baseScore ?? null;
  if (priority) c.priority = priority;
  c.scoreOverride = {
    active: true,
    priority: priority || c.priority,
    score: numScore,
    reason: cleanReason,
    byId: req.user._id,
    byName: req.user.name,
    at: new Date(),
  };

  const parts = [];
  if (priority) parts.push(`priority → ${priority}`);
  if (hasScore) parts.push(`score → ${numScore.toFixed(2)}`);
  c.history.push({ label: `Manual override (${parts.join(", ")}): ${cleanReason}`, by: req.user.name, at: new Date() });
  await c.save();

  await logAudit({
    eventType: "override",
    complaintId: c._id,
    clusterId: c.clusterId ?? null,
    group: c.group || "General",
    actor: req.user,
    payload: {
      action: "apply",
      previous_priority: prevPriority,
      new_priority: c.priority,
      previous_base_score: prevBaseScore,
      override_score: numScore,
      reason: cleanReason,
      safety_flagged: Boolean(c.safetyFlagged),
    },
  });

  if (c.clusterId) {
    await recomputeCluster(c.clusterId, { actor: req.user, reason: "manual_override", writeAudit: true });
  }

  const fresh = await Complaint.findById(c._id).populate([
    { path: "user", select: "name" },
    { path: "assignedTo", select: "name" },
  ]);
  res.json(serializeComplaint(fresh, req.user, { detail: true }));
}

// GET /clusters  (staff / admin)
export async function listClusters(req, res) {
  const { status, group, needs_review, min_size } = req.query;
  const filter = {};
  if (status && status !== "all" && status !== "All") filter.status = status;
  if (group && group !== "all" && group !== "All") filter.group = group;
  if (needs_review === "true" || needs_review === "1") filter.needsReview = true;
  if (min_size) filter.n = { $gte: Math.max(1, Number(min_size) || 1) };

  const clusters = await DuplicateCluster.find(filter)
    .sort({ needsReview: -1, n: -1, updatedAt: -1 })
    .lean();

  const hydrated = await Promise.all(clusters.map((cl) => hydrateCluster(cl)));
  res.json(hydrated);
}

// GET /clusters/:id  (staff / admin)
export async function getCluster(req, res) {
  const id = parseId(req.params.id, "Cluster");
  const cl = await DuplicateCluster.findById(id).lean();
  if (!cl) throw new AppError(404, "Cluster not found");
  res.json(await hydrateCluster(cl, { includeAudit: true }));
}

// POST /clusters/:id/confirm  (staff / admin)
export async function confirmCluster(req, res) {
  const id = parseId(req.params.id, "Cluster");
  const note = String(req.body?.note || "").trim();
  let updated;
  try {
    updated = await confirmClusterSvc(id, req.user, note);
  } catch (err) {
    throw new AppError(400, err.message);
  }
  if (!updated) throw new AppError(404, "Cluster not found");
  res.json(await hydrateCluster(updated.toObject(), { includeAudit: true }));
}

// POST /clusters/:id/split  (staff / admin)
export async function splitCluster(req, res) {
  const id = parseId(req.params.id, "Cluster");
  const complaintIds = Array.isArray(req.body?.complaint_ids) ? req.body.complaint_ids : [];
  const mode = req.body?.mode === "individual" ? "individual" : "new_cluster";
  const note = String(req.body?.note || "").trim();

  if (complaintIds.length === 0) throw new AppError(400, "Provide complaint_ids to split from the cluster");

  let result;
  try {
    result = await splitClusterSvc(id, complaintIds, req.user, { mode, note });
  } catch (err) {
    throw new AppError(400, err.message);
  }
  if (!result) throw new AppError(404, "Cluster not found");

  const newClusters = await DuplicateCluster.find({ _id: { $in: result.newClusterIds } }).lean();
  res.json({
    original_cluster: await hydrateCluster(result.originalCluster.toObject(), { includeAudit: true }),
    new_clusters: await Promise.all(newClusters.map((c) => hydrateCluster(c))),
  });
}

// GET /hdps/propensity  (staff / admin)
export async function getPropensityReport(req, res) {
  const mode = normalizeHdpsMode(req.query?.mode || HDPS_CONFIG.DEFAULT_MODE);
  const controlledOptions =
    req.query?.alpha !== undefined || req.query?.max_multiplier !== undefined
      ? {
          alpha: req.query?.alpha !== undefined ? req.query.alpha : undefined,
          maxMultiplier: req.query?.max_multiplier !== undefined ? req.query.max_multiplier : undefined,
        }
      : undefined;
  const stats = await getGroupPropensityStats();
  const activeGroups = await DuplicateCluster.distinct("group", { status: { $ne: "split" } });
  const allGroups = [...new Set([...Object.keys(stats.byGroup), ...activeGroups])].sort();

  const groups = allGroups.map((group) => {
    const g = stats.byGroup[group] || { mG: 0, totalReports: 0, totalEffectiveReports: 0, yG: null, yGStar: null };
    const p = computePropensity(group, stats, stats.priorK, mode, controlledOptions);
    return {
      group,
      m_g: g.mG,
      total_verified_reports: g.totalReports,
      total_verified_effective_reports: g.totalEffectiveReports,
      y_g: g.yG,
      y_g_star: g.yGStar,
      b_g: p.bG,
      b_g_baseline: p.bGBaseline,
      b_g_rahc: p.bGRahc,
      b_g_controlled: p.bGControlled,
      b_g_geo: p.bGGeo,
      log_b_geo: p.logBGeo,
      cold_start: p.coldStart,
      propensity_fallback: p.propensityFallback,
    };
  });

  res.json({
    mode,
    total_verified_problems: stats.totalVerifiedProblems,
    total_verified_reports: stats.totalVerifiedReports,
    total_verified_effective_reports: stats.totalVerifiedEffectiveReports,
    y_bar: stats.yBar,
    y_bar_star: stats.yBarStar,
    prior_k: stats.priorK,
    fallback_clusters: stats.fallbackClusters,
    invalid_clusters: stats.invalidClusters,
    config: {
      tau_hours: HDPS_CONFIG.TAU_HOURS,
      prior_k: HDPS_CONFIG.PRIOR_K,
      confidence_kc: HDPS_CONFIG.CONFIDENCE_KC,
      d_max: HDPS_CONFIG.D_MAX,
      aging_lambda: HDPS_CONFIG.AGING_LAMBDA,
      sim_link_threshold: HDPS_CONFIG.SIM_LINK_THRESHOLD,
      review_impact_threshold: HDPS_CONFIG.REVIEW_IMPACT_THRESHOLD,
      review_confidence_threshold: HDPS_CONFIG.REVIEW_CONFIDENCE_THRESHOLD,
      ahp_weights: HDPS_CONFIG.AHP_WEIGHTS,
    },
    groups,
  });
}

const csvEscape = (v) => {
  const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return `"${s.replace(/"/g, '""')}"`;
};

// GET /hdps/audit-logs  (admin / staff)
export async function getAuditLogs(req, res) {
  const { event_type, complaint_id, cluster_id, group, format, limit } = req.query;
  const filter = {};
  if (event_type && AUDIT_EVENT_TYPES.includes(event_type)) filter.eventType = event_type;
  if (complaint_id && Number.isInteger(Number(complaint_id))) filter.complaintId = Number(complaint_id);
  if (cluster_id && Number.isInteger(Number(cluster_id))) filter.clusterId = Number(cluster_id);
  if (group && group !== "All") filter.group = group;

  const lim = Math.min(2000, Math.max(1, Number(limit) || 200));
  const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(lim).lean();
  const rows = logs.map((e) => ({
    id: String(e._id),
    event_type: e.eventType,
    complaint_id: e.complaintId,
    cluster_id: e.clusterId,
    group: e.group,
    actor_id: e.actorId,
    actor_name: e.actorName,
    actor_role: e.actorRole,
    payload: e.payload,
    created_at: iso(e.createdAt),
  }));

  if (format === "csv") {
    const header = ["id", "created_at", "event_type", "complaint_id", "cluster_id", "group", "actor_name", "actor_role", "payload"];
    const lines = [header.join(","), ...rows.map((r) => header.map((k) => csvEscape(r[k])).join(","))];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="querydesk-hdps-audit-log.csv"');
    return res.send(lines.join("\n"));
  }

  res.json({ count: rows.length, items: rows });
}
