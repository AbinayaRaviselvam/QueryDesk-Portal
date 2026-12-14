import { Complaint } from "../models/Complaint.js";
import { User } from "../models/User.js";
import { CATEGORIES, PRIORITIES, SLA_HOURS, DONE_STATUSES, hoursBetween } from "../utils/constants.js";

// GET /staff  ->  [{id, name, active}]
export async function listStaff(_req, res) {
  const [staff, counts] = await Promise.all([
    User.find({ role: "staff", active: { $ne: false } }).sort({ name: 1 }).lean(),
    Complaint.aggregate([
      { $match: { assignedTo: { $ne: null }, status: { $nin: DONE_STATUSES } } },
      { $group: { _id: "$assignedTo", n: { $sum: 1 } } },
    ]),
  ]);
  const active = new Map(counts.map((r) => [r._id, r.n]));
  res.json(staff.map((s) => ({ id: s._id, name: s.name, active: active.get(s._id) || 0 })));
}

const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

// GET /analytics  (admin)
export async function getAnalytics(_req, res) {
  const [list, staff] = await Promise.all([
    Complaint.find().select("category priority assignedTo createdAt resolvedAt").lean(),
    User.find({ role: "staff" }).sort({ name: 1 }).lean(),
  ]);

  const hrs = (c) => hoursBetween(c.createdAt, c.resolvedAt);
  const done = list.filter((c) => c.resolvedAt);
  const group = (items) => {
    const resolved = items.filter((c) => c.resolvedAt);
    return { count: items.length, resolved: resolved.length, avg_hours: avg(resolved.map(hrs)) };
  };
  const withinSla = done.filter((c) => hrs(c) <= SLA_HOURS[c.priority]).length;

  res.json({
    total: list.length,
    resolved: done.length,
    open: list.length - done.length,
    avg_resolution_hours: avg(done.map(hrs)),
    fastest_hours: done.length ? Math.min(...done.map(hrs)) : null,
    within_sla_pct: done.length ? Math.round((withinSla / done.length) * 100) : null,
    by_category: CATEGORIES.map((name) => ({ name, ...group(list.filter((c) => c.category === name)) })).filter((r) => r.count),
    by_priority: PRIORITIES.map((name) => ({ name, sla_hours: SLA_HOURS[name], ...group(list.filter((c) => c.priority === name)) })).filter((r) => r.count),
    by_staff: staff.map((s) => ({ name: s.name, ...group(list.filter((c) => c.assignedTo === s._id)) })),
  });
}
