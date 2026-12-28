import { Complaint } from "../models/Complaint.js";
import { DuplicateCluster } from "../models/DuplicateCluster.js";
import { AuditLog } from "../models/AuditLog.js";
import { nextId } from "../models/Counter.js";
import { HDPS_CONFIG, HDPS_MODES, DONE_STATUSES } from "../utils/constants.js";
import { similarity } from "../utils/nlp.js";
import {
  computeHistoricalPropensityStats,
  normalizeHdpsMode,
  scoreComplaintInCluster,
} from "../utils/hdps.js";

const actorMeta = (actor) =>
  actor
    ? { actorId: actor._id ?? null, actorName: actor.name || "system", actorRole: actor.role || "system" }
    : { actorId: null, actorName: "system", actorRole: "system" };

export async function logAudit({ eventType, complaintId = null, clusterId = null, group = null, actor = null, payload = {} }) {
  try {
    await AuditLog.create({
      eventType,
      complaintId,
      clusterId,
      group,
      ...actorMeta(actor),
      payload,
    });
  } catch (err) {
    // Do not break user requests solely if audit write fails, but log loudly.
    console.error("Failed to write AuditLog:", err.message);
  }
}

/**
 * Compute reporting-propensity statistics (y_g, y_g_star, m_g, y_bar, y_bar_star) from
 * eligible staff-verified (confirmed) clusters, with leakage prevention:
 *   - excludes excludeClusterId so a cluster never calibrates against itself
 *   - when cutoffDate is provided, excludes clusters verified/created after cutoffDate
 *     and filters out member reports created after cutoffDate
 *
 * Delegates math directly to computeHistoricalPropensityStats() in utils/hdps.js.
 */
export async function getGroupPropensityStats({
  excludeClusterId = null,
  cutoffDate = null,
  tauHours = HDPS_CONFIG.TAU_HOURS,
} = {}) {
  const verified = await DuplicateCluster.find({ status: "confirmed", verified: true })
    .select("_id group memberComplaintIds n nEff meanRho verifiedAt createdAt")
    .lean();

  // Fetch member reports when either a chronological cutoff is requested (to prevent future-report leakage)
  // or a verified multi-report cluster is missing a valid stored nEff value.
  const needReportsIds = verified
    .filter((cl) => {
      const count = cl.memberComplaintIds?.length || cl.n || 1;
      const eff = Number(cl.nEff);
      const missingEff = count > 1 && !(Number.isFinite(eff) && eff >= 1 && eff <= count + 1e-6);
      return Boolean(cutoffDate) || missingEff;
    })
    .map((cl) => cl._id);

  let reportsByCluster = null;
  if (needReportsIds.length > 0) {
    const memberDocs = await Complaint.find({ clusterId: { $in: needReportsIds } })
      .select("_id title description user clusterId createdAt group")
      .sort({ createdAt: 1 })
      .lean();
    reportsByCluster = new Map();
    for (const r of memberDocs) {
      if (!reportsByCluster.has(r.clusterId)) reportsByCluster.set(r.clusterId, []);
      reportsByCluster.get(r.clusterId).push(r);
    }
  }

  return computeHistoricalPropensityStats(verified, {
    excludeClusterId,
    cutoffDate,
    priorK: HDPS_CONFIG.PRIOR_K,
    tauHours,
    reportsByCluster,
  });
}

/**
 * Recompute copy scores, n_eff, b_g, n_cal, c, i, B, P(t) for a cluster and every member complaint.
 * Excludes the target cluster itself from historical propensity statistics to prevent self-inclusion leakage.
 */
export async function recomputeCluster(
  clusterId,
  { actor = null, reason = "recompute", writeAudit = true, mode = HDPS_CONFIG.DEFAULT_MODE, controlledOptions = null } = {}
) {
  const safeMode = normalizeHdpsMode(mode);
  const cluster = await DuplicateCluster.findById(clusterId);
  if (!cluster) return null;

  const memberIds = cluster.memberComplaintIds || [];
  if (memberIds.length === 0) return cluster;

  const reports = await Complaint.find({ _id: { $in: memberIds } })
    .sort({ createdAt: 1 })
    .lean();
  if (!reports.length) return cluster;

  // Exclude self from historical calibration stats (no data leakage)
  const stats = await getGroupPropensityStats({ excludeClusterId: cluster._id });
  const now = new Date();

  // Compute representative score using the earliest complaint's createdAt for cluster-level summary
  const lead = reports[0];
  const clusterScore = scoreComplaintInCluster({
    complaint: { ...lead, group: cluster.group },
    reports,
    groupStats: stats,
    now,
    mode: safeMode,
    controlledOptions,
  });

  cluster.memberComplaintIds = reports.map((r) => r._id);
  cluster.reporterList = reports.map((r) => ({
    complaintId: r._id,
    userId: r.user,
    submittedAt: r.createdAt,
  }));
  cluster.copyScores = clusterScore.copyScores;
  cluster.n = clusterScore.n;
  cluster.meanRho = clusterScore.meanRho;
  cluster.nEff = clusterScore.nEff;
  cluster.bG = clusterScore.bG;
  cluster.yG = clusterScore.yG;
  cluster.mG = clusterScore.mG;
  cluster.yBar = clusterScore.yBar;
  cluster.coldStart = clusterScore.coldStart;
  cluster.nCal = clusterScore.nCal;
  cluster.iCrowd = clusterScore.iCrowd;
  cluster.iScope = clusterScore.iScope;
  cluster.evidenceConfidence = clusterScore.evidenceConfidence;
  cluster.impactScore = clusterScore.impactScore;
  cluster.needsReview = clusterScore.needsReview;
  cluster.reviewReason = clusterScore.reviewReason;
  cluster.explanation = clusterScore.explanation;
  if (!cluster.label) cluster.label = lead.title;
  await cluster.save();

  // Update each member complaint's HDPS snapshot (keeping each requester's own record intact!)
  for (const r of reports) {
    const score = scoreComplaintInCluster({
      complaint: r,
      reports,
      groupStats: stats,
      now,
      mode: safeMode,
      controlledOptions,
    });
    const snapshot = {
      n: score.n,
      meanRho: score.meanRho,
      nEff: score.nEff,
      group: score.group,
      bG: score.bG,
      yG: score.yG,
      mG: score.mG,
      yBar: score.yBar,
      coldStart: score.coldStart,
      nCal: score.nCal,
      iCrowd: score.iCrowd,
      iScope: score.iScope,
      evidenceConfidence: score.evidenceConfidence,
      impactScore: score.impactScore,
      impactContribution: score.impactContribution,
      baseScore: score.baseScore,
      agedScore: score.agedScore,
      priorityLevel: score.priorityLevel,
      slaHours: score.slaHours,
      safetyFlagged: score.safetyFlagged,
      needsReview: score.needsReview,
      reviewReason: score.reviewReason,
      explanation: score.explanation,
      copyScores: score.copyScores,
      scoredAt: score.scoredAt,
    };

    await Complaint.updateOne(
      { _id: r._id },
      { $set: { clusterId: cluster._id, hdps: snapshot } }
    );

    if (writeAudit) {
      await logAudit({
        eventType: "score_computed",
        complaintId: r._id,
        clusterId: cluster._id,
        group: score.group,
        actor,
        payload: {
          reason,
          n: score.n,
          mean_rho: score.meanRho,
          n_eff: score.nEff,
          b_g: score.bG,
          y_g: score.yG,
          m_g: score.mG,
          y_bar: score.yBar,
          cold_start: score.coldStart,
          n_cal: score.nCal,
          i_crowd: score.iCrowd,
          i_scope: score.iScope,
          evidence_confidence: score.evidenceConfidence,
          impact_score: score.impactScore,
          impact_contribution: score.impactContribution,
          base_score: score.baseScore,
          aged_score: score.agedScore,
          priority_level: score.priorityLevel,
          sla_hours: score.slaHours,
          safety_flagged: score.safetyFlagged,
          needs_review: score.needsReview,
        },
      });
    }
  }

  return cluster;
}

/**
 * Recompute all open clusters belonging to a given group (or all groups if omitted).
 * Called after a cluster is confirmed/split so updated y_g/b_g propagates immediately.
 */
export async function recomputeClustersForGroup(group, { actor = null, reason = "propensity_update" } = {}) {
  const filter = group ? { group, status: { $ne: "split" } } : { status: { $ne: "split" } };
  const clusters = await DuplicateCluster.find(filter).select("_id").lean();
  for (const cl of clusters) {
    await recomputeCluster(cl._id, { actor, reason, writeAudit: true });
  }
}

/**
 * Assign a newly created complaint to an existing similar cluster (same category & open)
 * or create a new cluster for it.
 * Note: similarity is text-based; reports from the same place are NOT treated as dependent
 * during copy-score calculation.
 */
export async function assignComplaintToCluster(complaint, actor = null) {
  const text = `${complaint.title} ${complaint.description}`;

  // Look for an unresolved complaint in the same category with similar wording
  const candidates = await Complaint.find({
    _id: { $ne: complaint._id },
    category: complaint.category,
    status: { $nin: DONE_STATUSES },
  })
    .select("_id title description clusterId group createdAt")
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  let bestMatch = null;
  let bestSim = 0;
  for (const cand of candidates) {
    const sim = similarity(text, `${cand.title} ${cand.description}`);
    if (sim >= HDPS_CONFIG.SIM_LINK_THRESHOLD && sim > bestSim) {
      bestSim = sim;
      bestMatch = cand;
    }
  }

  let cluster = null;
  let isNew = false;

  if (bestMatch && bestMatch.clusterId) {
    const existing = await DuplicateCluster.findById(bestMatch.clusterId);
    if (existing && existing.status !== "split") {
      if (!existing.memberComplaintIds.includes(complaint._id)) {
        existing.memberComplaintIds.push(complaint._id);
        // A confirmed cluster receiving a new unverified report returns to pending review?
        // Keep status as confirmed only if staff already verified it, or mark needsReview if copy score spikes.
        await existing.save();
      }
      cluster = existing;
    }
  } else if (bestMatch) {
    // Matched complaint didn't have a cluster yet: create one holding both
    const cid = await nextId("clusters");
    cluster = await DuplicateCluster.create({
      _id: cid,
      category: complaint.category,
      group: bestMatch.group || complaint.group || "General",
      label: bestMatch.title,
      memberComplaintIds: [bestMatch._id, complaint._id],
      status: "pending",
      verified: false,
    });
    isNew = true;
  }

  if (!cluster) {
    const cid = await nextId("clusters");
    cluster = await DuplicateCluster.create({
      _id: cid,
      category: complaint.category,
      group: complaint.group || "General",
      label: complaint.title,
      memberComplaintIds: [complaint._id],
      status: "pending",
      verified: false,
    });
    isNew = true;
  }

  const updated = await recomputeCluster(cluster._id, {
    actor,
    reason: isNew ? "complaint_created_new_cluster" : "complaint_linked_to_cluster",
    writeAudit: true,
  });

  await logAudit({
    eventType: isNew ? "cluster_created" : "cluster_updated",
    complaintId: complaint._id,
    clusterId: updated._id,
    group: updated.group,
    actor,
    payload: {
      matched_complaint_id: bestMatch?._id ?? null,
      match_similarity: bestMatch ? Number(bestSim.toFixed(4)) : 0,
      member_count: updated.n,
      n_eff: updated.nEff,
    },
  });

  return { cluster: updated, matchedComplaint: bestMatch, matchSimilarity: bestSim };
}

/**
 * Staff action: Confirm a duplicate cluster (supplies verified data for y_g estimation).
 */
export async function confirmCluster(clusterId, actor, note = "") {
  const cluster = await DuplicateCluster.findById(clusterId);
  if (!cluster) return null;
  if (cluster.status === "split") {
    throw new Error("Cannot confirm a cluster that has already been split");
  }

  const prevStatus = cluster.status;
  cluster.status = "confirmed";
  cluster.verified = true;
  cluster.verifiedBy = actor._id;
  cluster.verifiedByName = actor.name;
  cluster.verifiedAt = new Date();
  if (note) cluster.decisionNote = note;
  await cluster.save();

  await logAudit({
    eventType: "cluster_confirmed",
    clusterId: cluster._id,
    group: cluster.group,
    actor,
    payload: {
      previous_status: prevStatus,
      member_complaint_ids: cluster.memberComplaintIds,
      n: cluster.n,
      n_eff: cluster.nEff,
      note,
    },
  });

  // Recompute campus-wide propensity since y_bar changed
  await recomputeClustersForGroup(null, { actor, reason: `cluster_${cluster._id}_confirmed` });
  return DuplicateCluster.findById(cluster._id);
}

/**
 * Staff action: Split selected complaints out of a duplicate cluster.
 * mode = "new_cluster" puts all selected complaints into one new pending cluster.
 * mode = "individual" creates one singleton cluster per selected complaint.
 */
export async function splitCluster(clusterId, complaintIds, actor, { mode = "new_cluster", note = "" } = {}) {
  const cluster = await DuplicateCluster.findById(clusterId);
  if (!cluster) return null;

  const toSplit = [...new Set(complaintIds.map(Number))].filter((id) =>
    cluster.memberComplaintIds.includes(id)
  );
  if (toSplit.length === 0) {
    throw new Error("Select at least one complaint belonging to this cluster to split");
  }

  const remaining = cluster.memberComplaintIds.filter((id) => !toSplit.includes(id));
  const createdClusterIds = [];

  if (mode === "individual" || toSplit.length === 1) {
    for (const cid of toSplit) {
      const comp = await Complaint.findById(cid).select("title category group").lean();
      const newId = await nextId("clusters");
      await DuplicateCluster.create({
        _id: newId,
        category: comp?.category || cluster.category,
        group: comp?.group || cluster.group,
        label: comp?.title || "",
        memberComplaintIds: [cid],
        status: "pending",
        verified: false,
        splitFromClusterId: cluster._id,
        decisionNote: note,
      });
      createdClusterIds.push(newId);
      await recomputeCluster(newId, { actor, reason: `split_from_${cluster._id}`, writeAudit: true });
    }
  } else {
    const first = await Complaint.findById(toSplit[0]).select("title category group").lean();
    const newId = await nextId("clusters");
    await DuplicateCluster.create({
      _id: newId,
      category: first?.category || cluster.category,
      group: first?.group || cluster.group,
      label: first?.title || "",
      memberComplaintIds: toSplit,
      status: "pending",
      verified: false,
      splitFromClusterId: cluster._id,
      decisionNote: note,
    });
    createdClusterIds.push(newId);
    await recomputeCluster(newId, { actor, reason: `split_from_${cluster._id}`, writeAudit: true });
  }

  const wasVerified = cluster.verified;
  if (remaining.length === 0) {
    cluster.status = "split";
    cluster.verified = false;
    cluster.memberComplaintIds = [];
    cluster.splitIntoClusterIds = [...(cluster.splitIntoClusterIds || []), ...createdClusterIds];
    cluster.decisionNote = note || cluster.decisionNote;
    await cluster.save();
  } else {
    cluster.memberComplaintIds = remaining;
    cluster.splitIntoClusterIds = [...(cluster.splitIntoClusterIds || []), ...createdClusterIds];
    if (note) cluster.decisionNote = note;
    await cluster.save();
    await recomputeCluster(cluster._id, { actor, reason: "cluster_member_split", writeAudit: true });
  }

  await logAudit({
    eventType: "cluster_split",
    clusterId: cluster._id,
    group: cluster.group,
    actor,
    payload: {
      split_complaint_ids: toSplit,
      remaining_complaint_ids: remaining,
      new_cluster_ids: createdClusterIds,
      mode,
      note,
    },
  });

  if (wasVerified) {
    await recomputeClustersForGroup(null, { actor, reason: `verified_cluster_${cluster._id}_split` });
  }

  return {
    originalCluster: await DuplicateCluster.findById(cluster._id),
    newClusterIds: createdClusterIds,
  };
}

/**
 * Compute live ranked queue with fresh SLA-relative aging and full evidence explanation.
 */
export async function buildRankedQueue(
  visibilityFilter,
  { priority, category, group, needsReview, includeDone = false, mode = HDPS_CONFIG.DEFAULT_MODE, cutoffDate = null, controlledOptions = null } = {}
) {
  const safeMode = normalizeHdpsMode(mode);
  const queryParts = [visibilityFilter];
  if (!includeDone) queryParts.push({ status: { $nin: DONE_STATUSES } });
  if (priority && priority !== "All") queryParts.push({ priority });
  if (category && category !== "All") queryParts.push({ category });
  if (group && group !== "All") queryParts.push({ group });

  const complaints = await Complaint.find({ $and: queryParts })
    .select("-history")
    .populate([
      { path: "user", select: "name" },
      { path: "assignedTo", select: "name" },
    ])
    .lean();

  const clusterIds = [...new Set(complaints.map((c) => c.clusterId).filter(Boolean))];
  const verifiedClusters = await DuplicateCluster.find({ status: "confirmed", verified: true })
    .select("_id group memberComplaintIds n nEff meanRho verifiedAt createdAt")
    .lean();
  const reportClusterIds = cutoffDate
    ? [...new Set([...clusterIds, ...verifiedClusters.map((vc) => vc._id)])]
    : clusterIds;
  const [clusterDocs, allMemberReports] = await Promise.all([
    clusterIds.length ? DuplicateCluster.find({ _id: { $in: clusterIds } }).lean() : [],
    reportClusterIds.length
      ? Complaint.find({ clusterId: { $in: reportClusterIds } })
          .select("_id title description user clusterId createdAt group")
          .sort({ createdAt: 1 })
          .lean()
      : [],
  ]);

  const clusterMap = new Map(clusterDocs.map((cl) => [cl._id, cl]));
  const reportsByCluster = new Map();
  for (const r of allMemberReports) {
    if (!reportsByCluster.has(r.clusterId)) reportsByCluster.set(r.clusterId, []);
    reportsByCluster.get(r.clusterId).push(r);
  }

  // Global summary stats (used for response header); per-item stats exclude self to prevent leakage
  const stats = computeHistoricalPropensityStats(verifiedClusters, {
    cutoffDate,
    priorK: HDPS_CONFIG.PRIOR_K,
    tauHours: HDPS_CONFIG.TAU_HOURS,
    reportsByCluster,
  });

  const statsCache = new Map();
  const getStatsForCluster = (cid) => {
    const key = cid ?? "__none__";
    if (!statsCache.has(key)) {
      const hasVerifiedSelf = cid && verifiedClusters.some((vc) => vc._id === cid);
      statsCache.set(
        key,
        hasVerifiedSelf
          ? computeHistoricalPropensityStats(verifiedClusters, {
              excludeClusterId: cid,
              cutoffDate,
              priorK: HDPS_CONFIG.PRIOR_K,
              tauHours: HDPS_CONFIG.TAU_HOURS,
              reportsByCluster,
            })
          : stats
      );
    }
    return statsCache.get(key);
  };

  const now = new Date();
  let items = complaints.map((c) => {
    const cluster = c.clusterId ? clusterMap.get(c.clusterId) : null;
    const reports = c.clusterId && reportsByCluster.has(c.clusterId) ? reportsByCluster.get(c.clusterId) : [c];
    const score = scoreComplaintInCluster({
      complaint: c,
      reports,
      groupStats: getStatsForCluster(c.clusterId ?? null),
      now,
      mode: safeMode,
      controlledOptions,
    });
    return {
      complaint: c,
      cluster,
      score,
    };
  });

  if (needsReview) {
    items = items.filter((item) => item.score.needsReview);
  }

  // Sort: safety-flagged complaints stay guaranteed in top tier, then descending P(t)
  items.sort((a, b) => {
    if (a.score.safetyFlagged !== b.score.safetyFlagged) return a.score.safetyFlagged ? -1 : 1;
    if (b.score.agedScore !== a.score.agedScore) return b.score.agedScore - a.score.agedScore;
    return new Date(a.complaint.createdAt) - new Date(b.complaint.createdAt);
  });

  return { items, stats, mode: safeMode, generatedAt: now.toISOString() };
}
