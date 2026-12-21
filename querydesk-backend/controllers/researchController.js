import { Complaint } from "../models/Complaint.js";
import { DuplicateCluster } from "../models/DuplicateCluster.js";
import { AuditLog } from "../models/AuditLog.js";
import { AppError } from "../middleware/error.js";
import { DONE_STATUSES, HDPS_CONFIG } from "../utils/constants.js";
import { visibilityFilter } from "../utils/serialize.js";
import { getGroupPropensityStats } from "../services/clusterService.js";
import {
  buildComplaintTrace,
  finalizeResearchDataset,
  traceDatasetToCsv,
} from "../utils/validation.js";
import { buildResearchXlsx } from "../utils/xlsxExport.js";

const iso = (d) => (d ? new Date(d).toISOString() : null);

function parseAsOf(raw) {
  if (!raw) return new Date();
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) throw new AppError(400, "Invalid as_of ISO timestamp");
  return d;
}

async function computeGroupRows(stats) {
  const activeGroups = await DuplicateCluster.distinct("group", { status: { $ne: "split" } });
  const allGroups = [...new Set([...Object.keys(stats.byGroup), ...activeGroups])].sort();
  return allGroups.map((group) => {
    const g = stats.byGroup[group] || { mG: 0, totalReports: 0, yG: null };
    const k = stats.priorK;
    const bG = g.mG > 0 ? (g.mG * g.yG + k * stats.yBar) / (g.mG + k) : stats.yBar;
    return {
      group,
      m_g: g.mG,
      total_verified_reports: g.totalReports,
      y_g: g.yG,
      b_g: Number(bG.toFixed(4)),
      cold_start: g.mG === 0,
    };
  });
}

async function buildDatasetForViewer(viewer, query = {}) {
  const asOf = parseAsOf(query.as_of);
  const includeDone = query.include_done === "true" || query.include_done === "1";

  const parts = [visibilityFilter(viewer)];
  if (!includeDone) parts.push({ status: { $nin: DONE_STATUSES } });
  if (query.category && query.category !== "All") parts.push({ category: query.category });
  if (query.group && query.group !== "All") parts.push({ group: query.group });
  if (query.priority && query.priority !== "All") parts.push({ priority: query.priority });

  const complaints = await Complaint.find({ $and: parts })
    .select("-history -comments -attachments")
    .sort({ createdAt: 1 })
    .lean();

  const clusterIds = [...new Set(complaints.map((c) => c.clusterId).filter(Boolean))];
  const [stats, clusterDocs, allMemberReports] = await Promise.all([
    getGroupPropensityStats(),
    clusterIds.length ? DuplicateCluster.find({ _id: { $in: clusterIds } }).lean() : [],
    clusterIds.length
      ? Complaint.find({ clusterId: { $in: clusterIds } })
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

  const traces = complaints.map((c) => {
    const cluster = c.clusterId ? clusterMap.get(c.clusterId) : null;
    const reports = c.clusterId && reportsByCluster.has(c.clusterId) ? reportsByCluster.get(c.clusterId) : [c];
    return buildComplaintTrace({
      complaint: c,
      reports,
      groupStats: stats,
      cluster,
      asOf,
      config: HDPS_CONFIG,
    });
  });

  const dataset = finalizeResearchDataset({
    traces,
    groupStats: stats,
    asOf,
    config: HDPS_CONFIG,
  });
  const groups = await computeGroupRows(stats);
  return { dataset, groups };
}

// GET /hdps/research/trace  (staff / admin)
// Query: ?as_of=<ISO>&include_done=true|false&group=...&category=...&priority=...&format=json|csv|xlsx
export async function getResearchTrace(req, res) {
  const { dataset, groups } = await buildDatasetForViewer(req.user, req.query);
  const format = String(req.query.format || "json").toLowerCase();
  const stamp = dataset.as_of.slice(0, 19).replace(/[:T]/g, "-");

  if (format === "csv") {
    const csv = traceDatasetToCsv(dataset);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="querydesk-research-trace-${stamp}.csv"`);
    res.setHeader("X-Reproducibility-Hash", dataset.reproducibility_hash);
    return res.send(csv);
  }

  if (format === "xlsx" || format === "excel") {
    const buf = buildResearchXlsx(dataset, groups);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="querydesk-research-trace-${stamp}.xlsx"`);
    res.setHeader("X-Reproducibility-Hash", dataset.reproducibility_hash);
    return res.send(buf);
  }

  res.json({ ...dataset, groups });
}

// GET /hdps/research/trace/:id  (staff / admin)
export async function getComplaintResearchTrace(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new AppError(404, "Complaint not found");

  const asOf = parseAsOf(req.query.as_of);
  const complaint = await Complaint.findOne({ $and: [{ _id: id }, visibilityFilter(req.user)] })
    .select("-comments -attachments")
    .lean();
  if (!complaint) throw new AppError(404, "Complaint not found");

  const [datasetRes, auditEvents] = await Promise.all([
    buildDatasetForViewer(req.user, {
      as_of: asOf.toISOString(),
      include_done: "true",
    }),
    AuditLog.find({
      $or: [
        { complaintId: complaint._id },
        ...(complaint.clusterId ? [{ clusterId: complaint.clusterId }] : []),
      ],
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const item = datasetRes.dataset.items.find((it) => it.id === complaint._id);
  if (!item) throw new AppError(404, "Trace not found");

  res.json({
    as_of: datasetRes.dataset.as_of,
    reproducibility_hash: datasetRes.dataset.reproducibility_hash,
    config: datasetRes.dataset.config,
    propensity_summary: datasetRes.dataset.propensity_summary,
    item,
    persisted_snapshot: complaint.hdps || null,
    calculation_history: auditEvents.map((e) => ({
      id: String(e._id),
      event_type: e.eventType,
      complaint_id: e.complaintId,
      cluster_id: e.clusterId,
      group: e.group,
      actor_name: e.actorName,
      actor_role: e.actorRole,
      payload: e.payload,
      created_at: iso(e.createdAt),
    })),
  });
}

// POST /hdps/research/validate  (staff / admin)
export async function runResearchValidation(req, res) {
  const { dataset } = await buildDatasetForViewer(req.user, {
    as_of: req.body?.as_of || req.query.as_of,
    include_done: req.body?.include_done ? "true" : req.query.include_done,
    category: req.body?.category || req.query.category,
    group: req.body?.group || req.query.group,
    priority: req.body?.priority || req.query.priority,
  });

  res.json({
    as_of: dataset.as_of,
    reproducibility_hash: dataset.reproducibility_hash,
    summary: dataset.validation_summary,
    results: dataset.items.map((it) => ({
      id: it.id,
      ref: it.ref,
      category: it.category,
      group: it.group,
      rank: it.rank,
      overall: it.validation.overall,
      passed: it.validation.passed,
      warnings: it.validation.warnings,
      failed: it.validation.failed,
      checks: it.validation.checks,
    })),
  });
}
