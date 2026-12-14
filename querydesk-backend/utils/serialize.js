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

export function serializeComplaint(c, viewer, { detail = false } = {}) {
  const comments = (c.comments || []).filter((m) => !m.internal || viewer.role !== "user");
  const out = {
    id: c._id,
    ref: `QD-${1000 + c._id}`,
    title: c.title,
    description: c.description,
    category: c.category,
    priority: c.priority,
    status: c.status,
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