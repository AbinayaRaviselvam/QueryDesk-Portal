import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export const idOf = (x) => (x == null ? null : typeof x === "object" ? x._id : x);
const iso = (d) => (d ? new Date(d).toISOString() : null);

export const userPublic = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role });

export const canView = (viewer, c) =>
  viewer.role === "admin" ||
  idOf(c.user) === viewer._id ||
  (viewer.role === "staff" && idOf(c.assignedTo) === viewer._id);

// Query filter equivalent of canView, for list/find queries.
export const visibilityFilter = (viewer) => {
  if (viewer.role === "admin") return {};
  if (viewer.role === "staff") return { assignedTo: viewer._id }; // staff only see work assigned to them
  return { user: viewer._id };
};

// Plain <a href> links cannot send an Authorization header, so each attachment URL carries
// a short-lived signed token that is only issued to someone allowed to view the complaint.
export const signAttachment = (cid, filename) =>
  jwt.sign({ cid, f: filename }, env.JWT_SECRET, { expiresIn: "1h" });

const serializeAttachment = (cid, a) => ({
  name: a.name,
  size: a.size,
  type: a.type,
  url: `/attachments/${cid}/${a.filename}?t=${signAttachment(cid, a.filename)}`,
});

export function serializeHdps(h) {
  if (!h) return null;
  return {
    n: h.n ?? 1,
    mean_rho: h.meanRho ?? 0,
    n_eff: h.nEff ?? 1,
    group: h.group || "General",
    b_g: h.bG ?? 1,
    y_g: h.yG ?? null,
    m_g: h.mG ?? 0,
    y_bar: h.yBar ?? 1,
    cold_start: h.coldStart ?? true,
    n_cal: h.nCal ?? 1,
    i_crowd: h.iCrowd ?? 0,
    i_scope: h.iScope ?? 0.25,
    evidence_confidence: h.evidenceConfidence ?? 0.3333,
    impact_score: h.impactScore ?? 0.25,
    impact_contribution: h.impactContribution ?? 0.075,
    base_score: h.baseScore ?? 0.5,
    aged_score: h.agedScore ?? 0.5,
    priority_level: h.priorityLevel || "Medium",
    sla_hours: h.slaHours ?? 72,
    safety_flagged: Boolean(h.safetyFlagged),
    needs_review: Boolean(h.needsReview),
    review_reason: h.reviewReason || null,
    explanation: h.explanation || "",
    copy_scores: (h.copyScores || []).map((cs) => ({
      a: cs.a,
      b: cs.b,
      sim: cs.sim,
      time_diff_hours: cs.timeDiffHours,
      score: cs.score,
    })),
    scored_at: iso(h.scoredAt),
  };
}

export function serializeComplaint(c, viewer, { detail = false } = {}) {
  const isStaffView = viewer.role === "admin" || viewer.role === "staff";
  const comments = (c.comments || []).filter((m) => !m.internal || viewer.role !== "user");
  const out = {
    id: c._id,
    ref: `QD-${1000 + c._id}`,
    title: c.title,
    description: c.description,
    category: c.category,
    priority: c.priority,
    status: c.status,
    group: c.group || "General",
    user_id: idOf(c.user),
    requester_name: c.user?.name ?? null,
    assigned_to: idOf(c.assignedTo),
    assignee_name: c.assignedTo?.name ?? null,
    created_at: iso(c.createdAt),
    updated_at: iso(c.updatedAt),
    resolved_at: iso(c.resolvedAt),
    attachments: (c.attachments || []).map((a) => serializeAttachment(c._id, a)),
    attachment_count: (c.attachments || []).length,
    comment_count: comments.length,
  };

  // Privacy (Section 6): never expose linked-cluster details, other reporters, or copy scores to regular users.
  if (isStaffView) {
    out.cluster_id = c.clusterId ?? null;
    out.safety_flagged = Boolean(c.safetyFlagged);
    out.scope_impact = c.scopeImpact ?? 0.25;
    out.hdps = serializeHdps(c.hdps);
    out.score_override = c.scoreOverride?.active
      ? {
          active: true,
          priority: c.scoreOverride.priority || null,
          score: c.scoreOverride.score ?? null,
          reason: c.scoreOverride.reason || "",
          by_name: c.scoreOverride.byName || null,
          at: iso(c.scoreOverride.at),
        }
      : { active: false };
  }

  if (detail) {
    out.comments = comments.map((m) => ({
      id: m._id,
      author_id: m.author,
      author_name: m.authorName,
      role: m.role,
      text: m.text,
      internal: m.internal,
      created_at: iso(m.createdAt),
    }));
    out.history = (c.history || []).map((h) => ({ label: h.label, by: h.by, at: iso(h.at) }));
  }
  return out;
}