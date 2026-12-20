// Demo backend stored in localStorage so the UI works without the Node/Mongo backend.
// Implements the same HDPS Propensity-Calibrated Collective Impact math, cluster workflow,
// privacy filtering, and replay audit log.

import { CATEGORIES, PRIORITIES, SLA_HOURS, isDone, hoursBetween } from "../utils/helpers.js";

const DB_KEY = "querydesk_mock_db_v2";
const H = 3600000;
const MOCK_MAX_FILE = 1024 * 1024; // 1 MB per file in demo mode

const HDPS_CONFIG = {
  TAU_HOURS: 24,
  PRIOR_K: 5,
  CONFIDENCE_KC: 2,
  D_MAX: 16,
  AGING_LAMBDA: 0.35,
  SIM_LINK_THRESHOLD: 0.5,
  REVIEW_IMPACT_THRESHOLD: 0.45,
  REVIEW_CONFIDENCE_THRESHOLD: 0.65,
  SAFETY_PRIORITY_FLOOR: "Critical",
  SAFETY_SCORE_FLOOR: 0.85,
  AHP_WEIGHTS: { severity: 0.45, urgency: 0.25, impact: 0.30 },
  PRIORITY_SCORES: { Low: 0.2, Medium: 0.5, High: 0.78, Critical: 1.0 },
  LEVEL_THRESHOLDS: { Critical: 0.8, High: 0.55, Medium: 0.3, Low: 0 },
};

const USERS = [
  { id: 1, name: "Demo User", email: "user@querydesk.com", password: "user123", role: "user" },
  { id: 2, name: "Administrator", email: "admin@querydesk.com", password: "admin123", role: "admin" },
  { id: 3, name: "Ravi Shankar", email: "staff@querydesk.com", password: "staff123", role: "staff" },
  { id: 4, name: "Meena Iyer", email: "meena@querydesk.com", password: "staff123", role: "staff" },
  { id: 5, name: "Karthik Raja", email: "karthik@querydesk.com", password: "user123", role: "user" },
];

const CATEGORY_KEYWORDS = {
  Hostel: ["hostel", "room", "warden", "bed", "water", "bathroom", "fan"],
  Mess: ["mess", "food", "canteen", "meal", "dinner", "lunch", "breakfast", "hygiene", "kitchen"],
  Lab: ["lab", "computer", "system", "projector", "equipment", "software"],
  Transport: ["bus", "transport", "route", "driver", "van"],
  Academic: ["exam", "class", "faculty", "timetable", "marks", "syllabus", "attendance", "assessment"],
  Infrastructure: ["wifi", "wi-fi", "internet", "light", "streetlight", "road", "building", "lift", "roof", "ceiling", "gate"],
};
const CRITICAL_WORDS = ["fire", "shock", "danger", "harass", "injury", "unsafe", "gas leak"];
const HIGH_WORDS = ["leak", "no water", "urgent", "outage", "power cut", "broken", "exam"];
const LOW_WORDS = ["suggestion", "request", "improve", "minor", "slow"];

const round = (x, d = 4) => (Number.isFinite(x) ? Number(x.toFixed(d)) : 0);
const userById = (id) => USERS.find((u) => u.id === id);
const nameOf = (id) => userById(id)?.name ?? null;
const iso = (ms) => new Date(ms).toISOString();
const nowIso = () => new Date().toISOString();
const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms));

// ---------- NLP helpers ----------
const classify = (text) => {
  const t = text.toLowerCase();
  let category = "Other";
  let best = 0;
  for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS)) {
    const score = words.filter((w) => t.includes(w)).length;
    if (score > best) { category = cat; best = score; }
  }
  let priority = "Medium";
  if (CRITICAL_WORDS.some((w) => t.includes(w))) priority = "Critical";
  else if (HIGH_WORDS.some((w) => t.includes(w))) priority = "High";
  else if (LOW_WORDS.some((w) => t.includes(w))) priority = "Low";
  return { category, priority };
};

const isSafetyFlagged = (text, priority) =>
  priority === "Critical" || CRITICAL_WORDS.some((w) => String(text || "").toLowerCase().includes(w));

const detectGroup = (text, category) => {
  const t = String(text || "").toLowerCase();
  if (/block\s*a\b/.test(t)) return "Hostel Block A";
  if (/block\s*b\b/.test(t)) return "Hostel Block B";
  if (/block\s*c\b/.test(t)) return "Hostel Block C";
  if (t.includes("mess") || t.includes("canteen") || t.includes("kitchen")) return "Mess Hall";
  if (t.includes("library")) return "Library";
  if (t.includes("lab")) return "Lab Complex";
  if (t.includes("main block") || t.includes("seminar hall") || t.includes("auditorium")) return "Main Block";
  if (t.includes("gate") || t.includes("road") || t.includes("streetlight") || t.includes("campus")) return "Campus Grounds";
  if (t.includes("bus") || t.includes("route") || t.includes("transport") || t.includes("van")) return "Transport";
  if (t.includes("exam") || t.includes("timetable") || t.includes("marks") || t.includes("class")) return "Academic Block";
  const map = { Hostel: "Hostel Block A", Mess: "Mess Hall", Lab: "Lab Complex", Transport: "Transport", Academic: "Academic Block", Infrastructure: "Campus Grounds" };
  return map[category] || "General";
};

const estimateScopeImpact = (text, category) => {
  const t = String(text || "").toLowerCase();
  if (/\b(campus|entire|all students|all blocks|whole|everyone)\b/.test(t)) return 0.7;
  if (/\b(block|floor|hall|section|library|mess|kitchen|hostel|route|lab)\b/.test(t)) return 0.4;
  if (/\b(\d{2,})\s*(students|people|residents|users)\b/.test(t)) return 0.6;
  if (/\b(room\s*\d+|my |single)\b/.test(t)) return 0.15;
  if (category === "Infrastructure" || category === "Mess" || category === "Transport") return 0.35;
  return 0.25;
};

const wordSet = (s) => new Set(s.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
const similarity = (a, b) => {
  const na = String(a || "").trim().toLowerCase();
  const nb = String(b || "").trim().toLowerCase();
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const A = wordSet(na), B = wordSet(nb);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
};

// ---------- HDPS calculations ----------
function computePropensityStats(db) {
  const verified = db.clusters.filter((cl) => cl.status === "confirmed" && cl.verified);
  const buckets = {};
  let totalProblems = 0;
  let totalReports = 0;
  for (const cl of verified) {
    const g = cl.group || "General";
    const cnt = Math.max(1, cl.member_complaint_ids.length);
    totalProblems++;
    totalReports += cnt;
    buckets[g] = buckets[g] || { count: 0, reports: 0 };
    buckets[g].count++;
    buckets[g].reports += cnt;
  }
  const yBar = totalProblems > 0 ? totalReports / totalProblems : 1;
  const byGroup = {};
  for (const [g, b] of Object.entries(buckets)) {
    byGroup[g] = { mG: b.count, totalReports: b.reports, yG: round(b.reports / b.count, 4) };
  }
  return { totalVerifiedProblems: totalProblems, totalVerifiedReports: totalReports, yBar: round(yBar, 4), priorK: HDPS_CONFIG.PRIOR_K, byGroup };
}

function levelFromScore(score) {
  if (score >= HDPS_CONFIG.LEVEL_THRESHOLDS.Critical) return "Critical";
  if (score >= HDPS_CONFIG.LEVEL_THRESHOLDS.High) return "High";
  if (score >= HDPS_CONFIG.LEVEL_THRESHOLDS.Medium) return "Medium";
  return "Low";
}

function scoreClusterComplaint(complaint, reports, stats, now = new Date()) {
  const list = reports.length ? reports : [complaint];
  const n = list.length;
  const copyScores = [];
  let sumRho = 0;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const ra = list[a], rb = list[b];
      const sim = similarity(`${ra.title} ${ra.description}`, `${rb.title} ${rb.description}`);
      const dt = Math.abs(hoursBetween(ra.created_at, rb.created_at));
      const score = sim * Math.exp(-dt / HDPS_CONFIG.TAU_HOURS);
      sumRho += score;
      copyScores.push({ a: ra.id, b: rb.id, a_ref: ra.ref, b_ref: rb.ref, sim: round(sim), time_diff_hours: round(dt, 2), score: round(score) });
    }
  }
  const meanRho = copyScores.length ? round(sumRho / copyScores.length) : 0;
  const nEff = n <= 1 ? n : round(n / (1 + (n - 1) * meanRho));

  const group = complaint.group || "General";
  const gStat = stats.byGroup[group] || { mG: 0, yG: null };
  const k = HDPS_CONFIG.PRIOR_K;
  const bG = round(gStat.mG > 0 && gStat.yG !== null ? (gStat.mG * gStat.yG + k * stats.yBar) / (gStat.mG + k) : stats.yBar);
  const coldStart = gStat.mG === 0;

  const nCal = round(Math.max(1, nEff / Math.max(1e-6, bG)));
  const iCrowd = round(Math.min(1, Math.max(0, Math.log2(nCal) / Math.log2(HDPS_CONFIG.D_MAX))));
  const iScope = typeof complaint.scope_impact === "number" ? complaint.scope_impact : 0.25;
  const c = round(nEff / (nEff + HDPS_CONFIG.CONFIDENCE_KC));
  const impactScore = round(1 - (1 - iScope) * (1 - c * iCrowd));
  const safetyFlagged = Boolean(complaint.safety_flagged);
  const needsReview = iCrowd >= HDPS_CONFIG.REVIEW_IMPACT_THRESHOLD && c < HDPS_CONFIG.REVIEW_CONFIDENCE_THRESHOLD;
  const reviewReason = needsReview
    ? safetyFlagged
      ? "High calibrated impact with low evidence confidence; safety override remains active while staff verifies."
      : "High calibrated impact with low evidence confidence; routed for staff verification."
    : null;

  const pScore = HDPS_CONFIG.PRIORITY_SCORES[complaint.priority] ?? 0.5;
  const w = HDPS_CONFIG.AHP_WEIGHTS;
  const impactContribution = round(w.impact * impactScore);
  let baseScore = w.severity * pScore + w.urgency * pScore + impactContribution;
  if (safetyFlagged) baseScore = Math.max(baseScore, HDPS_CONFIG.SAFETY_SCORE_FLOOR);
  let priorityLevel = safetyFlagged ? HDPS_CONFIG.SAFETY_PRIORITY_FLOOR : levelFromScore(baseScore);
  if (complaint.score_override?.active) {
    if (complaint.score_override.priority) priorityLevel = complaint.score_override.priority;
    if (typeof complaint.score_override.score === "number") baseScore = complaint.score_override.score;
  }
  const slaHours = SLA_HOURS[priorityLevel] || 72;
  const elapsedHours = round(Math.max(0, hoursBetween(complaint.created_at, now)), 2);
  const agingTerm = round(HDPS_CONFIG.AGING_LAMBDA * (elapsedHours / slaHours));
  const agedScore = round(baseScore + agingTerm);

  const discountPct = n > 1 ? Math.round((1 - nEff / n) * 100) : 0;
  const effClause = n > 1
    ? `${nEff.toFixed(2)} effective independent reporters (${discountPct}% copy discount, mean copy score ${meanRho.toFixed(2)})`
    : "1 effective independent reporter (no duplicate links)";
  const baseClause = coldStart
    ? `${group} has no verified clusters yet, so it uses the campus baseline of ${bG.toFixed(2)} reports per problem`
    : `${group} usually files ${bG.toFixed(2)} reports per problem (shrunk across ${gStat.mG} verified ${gStat.mG === 1 ? "problem" : "problems"})`;
  const explanation = `${n === 1 ? "1 report" : `${n} reports`} → ${effClause}. ${baseClause}. Calibrated count n_cal = ${nCal.toFixed(2)} yields crowd impact ${iCrowd.toFixed(2)} (scope ${iScope.toFixed(2)}, confidence ${c.toFixed(2)}), combined impact ${impactScore.toFixed(2)}, contributing +${impactContribution.toFixed(3)} to the base score.${safetyFlagged ? " Safety override active: priority cannot be lowered by confidence or propensity." : ""}${needsReview ? " Routed to staff for verification (high calibrated impact, low evidence confidence)." : ""}`;

  return {
    n, mean_rho: meanRho, n_eff: nEff, group, b_g: bG, y_g: gStat.yG ?? null, m_g: gStat.mG, y_bar: stats.yBar, cold_start: coldStart,
    n_cal: nCal, i_crowd: iCrowd, i_scope: iScope, evidence_confidence: c, impact_score: impactScore,
    ahp_weights: { ...w }, severity_score: pScore, urgency_score: pScore, impact_contribution: impactContribution,
    base_score: round(baseScore), priority_level: priorityLevel, sla_hours: slaHours, elapsed_hours: elapsedHours,
    aging_lambda: HDPS_CONFIG.AGING_LAMBDA, aging_term: agingTerm, aged_score: agedScore,
    safety_flagged: safetyFlagged, needs_review: needsReview, review_reason: reviewReason,
    copy_scores: copyScores, explanation, scored_at: now.toISOString(),
  };
}

function appendAudit(db, { event_type, complaint_id = null, cluster_id = null, group = null, actor = null, payload = {} }) {
  db.auditLogs.unshift({
    id: `log-${db.nextAuditId++}`,
    event_type, complaint_id, cluster_id, group,
    actor_id: actor?.id ?? null, actor_name: actor?.name || "system", actor_role: actor?.role || "system",
    payload, created_at: nowIso(),
  });
}

function recomputeClusterInDb(db, cluster, actor = null, reason = "recompute") {
  const reports = db.complaints.filter((c) => cluster.member_complaint_ids.includes(c.id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!reports.length) return;
  const stats = computePropensityStats(db);
  const lead = reports[0];
  const s = scoreClusterComplaint({ ...lead, group: cluster.group }, reports, stats);
  Object.assign(cluster, {
    n: s.n, mean_rho: s.mean_rho, n_eff: s.n_eff, b_g: s.b_g, y_g: s.y_g, m_g: s.m_g, y_bar: s.y_bar, cold_start: s.cold_start,
    n_cal: s.n_cal, i_crowd: s.i_crowd, i_scope: s.i_scope, evidence_confidence: s.evidence_confidence, impact_score: s.impact_score,
    needs_review: s.needs_review, review_reason: s.review_reason, explanation: s.explanation,
    copy_scores: s.copy_scores,
    reporter_list: reports.map((r) => ({ complaint_id: r.id, complaint_ref: r.ref, user_id: r.user_id, reporter_name: nameOf(r.user_id), submitted_at: r.created_at })),
    updated_at: nowIso(),
  });
  for (const r of reports) {
    r.cluster_id = cluster.id;
    r.hdps = scoreClusterComplaint(r, reports, stats);
    appendAudit(db, { event_type: "score_computed", complaint_id: r.id, cluster_id: cluster.id, group: r.group, actor, payload: { reason, n: r.hdps.n, n_eff: r.hdps.n_eff, b_g: r.hdps.b_g, aged_score: r.hdps.aged_score } });
  }
}

// ---------- seed data ----------
const seedDb = () => {
  const t = Date.now();
  const rows = [
    [1, 1, "Water supply failure in Hostel Block C", "There has been no water supply in Block C since early morning. Around 80 students are affected.", "Hostel", "Critical", "Resolved", 120, 3, 6, "Hostel Block C"],
    [2, 5, "Mess food quality below standard", "Dinner served yesterday was undercooked and the hygiene of the serving area needs attention.", "Mess", "Medium", "Resolved", 200, 4, 40, "Mess Hall"],
    [3, 1, "Projector not working in Lab 3", "The projector in computer lab 3 does not turn on, which disrupts practical sessions.", "Lab", "Medium", "Resolved", 150, 3, 90, "Lab Complex"],
    [4, 5, "Bus route 12 consistently late", "Route 12 reaches campus about 20 minutes late every day this week.", "Transport", "Low", "In Progress", 90, 4, null, "Transport"],
    [5, 1, "Timetable clash on Wednesday afternoon", "Two core subjects are scheduled in the same slot for the third-year section.", "Academic", "Medium", "Assigned", 50, 3, null, "Academic Block"],
    [6, 5, "Wi-Fi outage in the central library", "Internet has been down on the first floor of the library since Monday.", "Infrastructure", "High", "Resolved", 300, 4, 20, "Library"],
    [7, 1, "Streetlight not working near Gate 2", "The streetlight near Gate 2 is broken, and the road is dark after 7 PM.", "Infrastructure", "High", "Open", 10, null, null, "Campus Grounds"],
    [8, 5, "Error in internal assessment marks", "My internal marks for the DBMS paper were entered incorrectly in the portal.", "Academic", "High", "Resolved", 400, 3, 30, "Academic Block"],
    [9, 1, "Ceiling fan not working in room 214", "The fan in hostel room 214 stopped working a week ago.", "Hostel", "Low", "Resolved", 260, 4, 100, "Hostel Block A"],
    [10, 5, "Lab computers need a software update", "Several systems in lab 2 are running outdated compilers.", "Lab", "Low", "Open", 30, null, null, "Lab Complex"],
    [11, 1, "Electric shock hazard in mess kitchen", "An exposed wire near the cooking range gave a mild shock to a worker. Unsafe.", "Mess", "Critical", "In Progress", 5, 4, null, "Mess Hall"],
    [12, 5, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 2.0, null, null, "Hostel Block A"],
    [13, 1, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 1.95, null, null, "Hostel Block A"],
    [14, 5, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 1.9, null, null, "Hostel Block A"],
    [15, 1, "Drinking water cooler broken in Hostel Block C", "The cooler on the ground floor of Block C is leaking and giving warm water.", "Hostel", "High", "Open", 42, 3, null, "Hostel Block C"],
    [16, 5, "Block C ground floor students have no cold drinking water", "Students living in Hostel Block C cannot use the water dispenser since yesterday.", "Hostel", "High", "Open", 18, null, null, "Hostel Block C"],
    [17, 1, "Hostel Block C water dispenser needs urgent repair", "Whole Block C wing faces drinking water shortage after the unit broke down.", "Hostel", "High", "Open", 4, null, null, "Hostel Block C"],
  ];

  const complaints = rows.map(([id, uid, title, description, category, priority, status, ageH, staffId, resH, group]) => {
    const created = t - ageH * H;
    const history = [{ label: "Complaint submitted", at: iso(created), by: nameOf(uid) }];
    const comments = [];
    let resolved_at = null;
    if (staffId) {
      history.push({ label: `Assigned to ${nameOf(staffId)}`, at: iso(created + 0.5 * H), by: "Administrator" });
      if (status !== "Assigned" && status !== "Open") {
        history.push({ label: "Status changed to In Progress", at: iso(created + H), by: nameOf(staffId) });
        comments.push({ id: id * 10 + 1, author_id: staffId, author_name: nameOf(staffId), role: "staff", text: "Acknowledged. We are looking into this and will update you shortly.", internal: false, created_at: iso(created + H) });
      }
    }
    if (resH !== null) {
      resolved_at = iso(created + resH * H);
      history.push({ label: "Status changed to Resolved", at: resolved_at, by: nameOf(staffId) });
      comments.push({ id: id * 10 + 2, author_id: staffId, author_name: nameOf(staffId), role: "staff", text: "The issue has been fixed. Please confirm if everything is working as expected.", internal: false, created_at: resolved_at });
    }
    const text = `${title} ${description}`;
    return {
      id, ref: `QD-${1000 + id}`, user_id: uid, title, description, category, priority, status, group,
      safety_flagged: isSafetyFlagged(text, priority),
      scope_impact: estimateScopeImpact(text, category),
      cluster_id: null, hdps: null, score_override: { active: false },
      assigned_to: staffId || null, created_at: iso(created), updated_at: resolved_at || iso(created + H),
      resolved_at, attachments: [], comments, history,
    };
  });

  const clusters = [
    [1, "Hostel", "Hostel Block C", [1], "confirmed", true],
    [2, "Mess", "Mess Hall", [2], "confirmed", true],
    [3, "Lab", "Lab Complex", [3], "confirmed", true],
    [4, "Transport", "Transport", [4], "confirmed", true],
    [5, "Academic", "Academic Block", [5], "confirmed", true],
    [6, "Infrastructure", "Library", [6], "confirmed", true],
    [7, "Infrastructure", "Campus Grounds", [7], "pending", false],
    [8, "Academic", "Academic Block", [8], "confirmed", true],
    [9, "Hostel", "Hostel Block A", [9], "confirmed", true],
    [10, "Lab", "Lab Complex", [10], "pending", false],
    [11, "Mess", "Mess Hall", [11], "confirmed", true],
    [12, "Infrastructure", "Hostel Block A", [12, 13, 14], "pending", false],
    [13, "Hostel", "Hostel Block C", [15, 16, 17], "pending", false],
  ].map(([id, category, group, memberIds, status, verified]) => ({
    id, ref: `CL-${1000 + id}`, category, group,
    label: complaints.find((c) => c.id === memberIds[0])?.title || "",
    member_complaint_ids: memberIds, status, verified,
    verified_by: verified ? 2 : null, verified_by_name: verified ? "Administrator" : null, verified_at: verified ? iso(t - 4 * H) : null,
    decision_note: "", split_from_cluster_id: null, split_into_cluster_ids: [],
    created_at: iso(t - 10 * H), updated_at: iso(t - 2 * H),
  }));

  const db = {
    nextComplaintId: 18, nextCommentId: 1000, nextBookingId: 2, nextClusterId: 14, nextAuditId: 1,
    complaints, clusters, auditLogs: [],
    resources: [
      { id: 1, name: "Seminar Hall A", type: "Hall", location: "Main Block, 2nd floor" },
      { id: 2, name: "AI Lab", type: "Lab", location: "CSE Block, Room 204" },
      { id: 3, name: "Auditorium", type: "Hall", location: "Admin Block" },
      { id: 4, name: "DSLR Camera Kit", type: "Equipment", location: "Media Room" },
      { id: 5, name: "Portable Projector", type: "Equipment", location: "Store Room" },
    ],
    bookings: [
      { id: 1, resource_id: 2, user_id: 1, start_time: iso(t + 24 * H), end_time: iso(t + 26 * H) },
    ],
  };

  for (const cl of db.clusters) recomputeClusterInDb(db, cl, USERS[1], "seed_init");
  return db;
};

const load = () => {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const fresh = seedDb();
  localStorage.setItem(DB_KEY, JSON.stringify(fresh));
  return fresh;
};

const save = (db) => {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  catch { throw new Error("Browser storage is full. Remove some attachments and try again."); }
};

const readFile = (f) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name, size: f.size, type: f.type, data: r.result });
    r.onerror = () => reject(new Error(`Could not read ${f.name}`));
    r.readAsDataURL(f);
  });

const canView = (user, c) =>
  user.role === "admin" || (user.role === "staff" && c.assigned_to === user.id) || c.user_id === user.id;
const visibleComments = (c, viewer) => c.comments.filter((m) => !m.internal || viewer.role !== "user");

const decorate = (c, viewer) => {
  const isStaff = viewer?.role === "admin" || viewer?.role === "staff";
  const base = {
    ...c,
    requester_name: nameOf(c.user_id),
    assignee_name: c.assigned_to ? nameOf(c.assigned_to) : null,
  };
  // Privacy (Section 6): strip linked cluster/copy score details for regular users
  if (!isStaff) {
    delete base.cluster_id;
    delete base.hdps;
    delete base.score_override;
  }
  return base;
};

const summary = (c, viewer) => ({
  ...decorate(c, viewer),
  attachments: c.attachments.map(({ data, ...a }) => a),
  attachment_count: c.attachments.length,
  comment_count: visibleComments(c, viewer).length,
  comments: undefined,
  history: undefined,
});

const detail = (c, viewer) => ({ ...decorate(c, viewer), comments: visibleComments(c, viewer) });

const find = (db, id, user) => {
  const c = db.complaints.find((x) => x.id === id);
  if (!c || !canView(user, c)) throw new Error("Complaint not found");
  return c;
};

const hydrateCluster = (db, cl, includeAudit = false) => {
  const members = db.complaints.filter((c) => cl.member_complaint_ids.includes(c.id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out = {
    ...cl,
    members: members.map((m) => ({
      id: m.id, ref: m.ref, title: m.title, description: m.description, category: m.category, priority: m.priority,
      status: m.status, group: m.group, user_id: m.user_id, requester_name: nameOf(m.user_id),
      assignee_name: m.assigned_to ? nameOf(m.assigned_to) : null, safety_flagged: Boolean(m.safety_flagged), created_at: m.created_at,
    })),
  };
  if (includeAudit) out.audit_events = db.auditLogs.filter((e) => e.cluster_id === cl.id).slice(0, 50);
  return out;
};

const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

// ---------- API ----------
export const mockApi = {
  async login(email, password) {
    await wait();
    const u = USERS.find((x) => x.email === email && x.password === password);
    if (!u) throw new Error("Invalid email or password");
    const { password: _pw, ...user } = u;
    return { token: `mock-token-${u.id}`, user };
  },
  async register() { throw new Error("Sign-up is not available in demo mode. Connect the backend (VITE_USE_MOCK=false)."); },
  async getUsers() { await wait(); return USERS.map(({ password: _pw, ...u }) => ({ ...u, active: true, created_at: null })); },
  async createUser() { throw new Error("User management is not available in demo mode."); },
  async updateUser() { throw new Error("User management is not available in demo mode."); },

  async getComplaints(user) {
    await wait();
    return load().complaints.filter((c) => canView(user, c)).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => summary(c, user));
  },
  async getComplaint(id, user) {
    await wait(120);
    return detail(find(load(), id, user), user);
  },

  async createComplaint(user, { title, description, category, priority, group, files = [] }) {
    await wait(300);
    const db = load();
    const text = `${title} ${description}`;
    const detected = classify(text);
    const finalCategory = category && category !== "Auto" ? category : detected.category;
    const finalPriority = priority && priority !== "Auto" ? priority : detected.priority;
    const finalGroup = group && group !== "Auto" ? group : detectGroup(text, finalCategory);
    const safety = isSafetyFlagged(text, finalPriority);
    const scope = estimateScopeImpact(text, finalCategory);

    const attachments = [];
    for (const f of files) {
      if (f.size > MOCK_MAX_FILE) throw new Error(`${f.name} is larger than 1 MB (demo mode limit)`);
      attachments.push(await readFile(f));
    }

    const match = db.complaints.find(
      (c) => !isDone(c.status) && c.category === finalCategory && similarity(text, `${c.title} ${c.description}`) >= HDPS_CONFIG.SIM_LINK_THRESHOLD
    );

    const id = db.nextComplaintId++;
    const at = nowIso();
    const c = {
      id, ref: `QD-${1000 + id}`, user_id: user.id, title, description,
      category: finalCategory, priority: finalPriority, status: "Open", group: finalGroup,
      safety_flagged: safety, scope_impact: scope, cluster_id: null, hdps: null, score_override: { active: false },
      assigned_to: null, created_at: at, updated_at: at, resolved_at: null, attachments, comments: [],
      history: [{ label: "Complaint submitted", at, by: user.name }],
    };
    db.complaints.push(c);

    let cluster = match?.cluster_id ? db.clusters.find((x) => x.id === match.cluster_id && x.status !== "split") : null;
    if (cluster) {
      cluster.member_complaint_ids.push(c.id);
    } else {
      const cid = db.nextClusterId++;
      cluster = {
        id: cid, ref: `CL-${1000 + cid}`, category: finalCategory, group: finalGroup, label: c.title,
        member_complaint_ids: match ? [match.id, c.id] : [c.id], status: "pending", verified: false,
        verified_by: null, verified_by_name: null, verified_at: null, decision_note: "",
        split_from_cluster_id: null, split_into_cluster_ids: [], created_at: at, updated_at: at,
      };
      db.clusters.push(cluster);
    }
    recomputeClusterInDb(db, cluster, user, "complaint_created");
    save(db);
    const isStaff = user.role === "admin" || user.role === "staff";
    return {
      ...summary(c, user),
      detected: { ...detected, group: finalGroup, safety_flagged: safety },
      possible_duplicate: Boolean(match),
      similar_complaint: isStaff && match ? { id: match.id, ref: match.ref, title: match.title } : null,
    };
  },

  async updateComplaint(id, user, patch) {
    await wait(180);
    const db = load();
    const c = find(db, id, user);
    if (user.role === "user") throw new Error("You do not have permission to update this complaint");
    const log = (label) => c.history.push({ label, at: nowIso(), by: user.name });
    if (patch.assigned_to !== undefined) {
      if (user.role !== "admin") throw new Error("Only administrators can assign complaints");
      const staffId = patch.assigned_to || null;
      if (staffId !== c.assigned_to) {
        c.assigned_to = staffId;
        log(staffId ? `Assigned to ${nameOf(staffId)}` : "Unassigned");
        if (staffId && c.status === "Open") { c.status = "Assigned"; log("Status changed to Assigned"); }
      }
    }
    if (patch.priority && patch.priority !== c.priority) {
      if (user.role !== "admin") throw new Error("Only administrators can change priority");
      const prev = c.priority;
      c.priority = patch.priority;
      log(`Priority changed to ${patch.priority}`);
      appendAudit(db, { event_type: "override", complaint_id: c.id, cluster_id: c.cluster_id, group: c.group, actor: user, payload: { action: "priority_change", previous_priority: prev, new_priority: c.priority } });
      const cl = db.clusters.find((x) => x.id === c.cluster_id);
      if (cl) recomputeClusterInDb(db, cl, user, "priority_changed");
    }
    if (patch.status && patch.status !== c.status) { c.status = patch.status; log(`Status changed to ${patch.status}`); }
    if (isDone(c.status) && !c.resolved_at) c.resolved_at = nowIso();
    if (!isDone(c.status)) c.resolved_at = null;
    c.updated_at = nowIso();
    save(db);
    return detail(c, user);
  },

  async overrideScore(id, user, { priority, score, reason, clear }) {
    await wait(180);
    const db = load();
    const c = find(db, id, user);
    if (user.role === "user") throw new Error("Forbidden");
    if (clear) {
      c.score_override = { active: false };
      c.history.push({ label: "Score override cleared", at: nowIso(), by: user.name });
      appendAudit(db, { event_type: "override", complaint_id: c.id, cluster_id: c.cluster_id, group: c.group, actor: user, payload: { action: "clear", reason: reason || "" } });
    } else {
      if (!String(reason || "").trim()) throw new Error("A reason is required for every score override");
      const prev = c.priority;
      if (priority) c.priority = priority;
      c.score_override = { active: true, priority: priority || c.priority, score: score !== "" && score !== null && score !== undefined ? Number(score) : null, reason, by_name: user.name, at: nowIso() };
      c.history.push({ label: `Manual override: ${reason}`, at: nowIso(), by: user.name });
      appendAudit(db, { event_type: "override", complaint_id: c.id, cluster_id: c.cluster_id, group: c.group, actor: user, payload: { action: "apply", previous_priority: prev, new_priority: c.priority, override_score: c.score_override.score, reason } });
    }
    const cl = db.clusters.find((x) => x.id === c.cluster_id);
    if (cl) recomputeClusterInDb(db, cl, user, "manual_override");
    save(db);
    return detail(c, user);
  },

  async addComment(id, user, { text, internal = false }) {
    await wait(180);
    const db = load();
    const c = find(db, id, user);
    c.comments.push({ id: db.nextCommentId++, author_id: user.id, author_name: user.name, role: user.role, text, internal: user.role === "user" ? false : Boolean(internal), created_at: nowIso() });
    c.updated_at = nowIso();
    save(db);
    return detail(c, user);
  },

  async getQueue(params = {}) {
    await wait(150);
    const db = load();
    const stats = computePropensityStats(db);
    const now = new Date();
    const list = db.complaints.filter((c) => (params.include_done ? true : !isDone(c.status)))
      .filter((c) => (!params.priority || params.priority === "All" || c.priority === params.priority))
      .filter((c) => (!params.category || params.category === "All" || c.category === params.category))
      .filter((c) => (!params.group || params.group === "All" || c.group === params.group));

    let items = list.map((c) => {
      const cl = db.clusters.find((x) => x.id === c.cluster_id);
      const reps = cl ? db.complaints.filter((x) => cl.member_complaint_ids.includes(x.id)) : [c];
      const s = scoreClusterComplaint(c, reps, stats, now);
      return {
        ...summary(c, USERS[1]),
        score_breakdown: { ...s, reporter_count: cl?.reporter_list?.length ?? s.n, cluster_id: cl?.id ?? null, cluster_ref: cl?.ref ?? null, cluster_status: cl?.status ?? null, cluster_verified: Boolean(cl?.verified) },
        hdps: s,
      };
    });
    if (params.needs_review) items = items.filter((i) => i.score_breakdown.needs_review);
    items.sort((a, b) => {
      if (a.score_breakdown.safety_flagged !== b.score_breakdown.safety_flagged) return a.score_breakdown.safety_flagged ? -1 : 1;
      return b.score_breakdown.aged_score - a.score_breakdown.aged_score;
    });
    items.forEach((it, idx) => { it.rank = idx + 1; it.score_breakdown.rank = idx + 1; });
    return { generated_at: now.toISOString(), count: items.length, propensity_summary: { total_verified_problems: stats.totalVerifiedProblems, campus_mean_y_bar: stats.yBar, prior_k: stats.priorK }, config: { tau_hours: HDPS_CONFIG.TAU_HOURS, prior_k: HDPS_CONFIG.PRIOR_K, confidence_kc: HDPS_CONFIG.CONFIDENCE_KC, d_max: HDPS_CONFIG.D_MAX, aging_lambda: HDPS_CONFIG.AGING_LAMBDA, ahp_weights: HDPS_CONFIG.AHP_WEIGHTS }, items };
  },

  async getClusters(params = {}) {
    await wait(150);
    const db = load();
    return db.clusters
      .filter((cl) => (!params.status || params.status === "all" || cl.status === params.status))
      .filter((cl) => (!params.group || params.group === "all" || params.group === "All" || cl.group === params.group))
      .filter((cl) => (!params.needs_review || cl.needs_review))
      .sort((a, b) => (b.needs_review - a.needs_review) || (b.n - a.n))
      .map((cl) => hydrateCluster(db, cl));
  },
  async getCluster(id) {
    await wait(120);
    const db = load();
    const cl = db.clusters.find((x) => x.id === id);
    if (!cl) throw new Error("Cluster not found");
    return hydrateCluster(db, cl, true);
  },
  async confirmCluster(id, user, { note = "" } = {}) {
    await wait(180);
    const db = load();
    const cl = db.clusters.find((x) => x.id === id);
    if (!cl) throw new Error("Cluster not found");
    cl.status = "confirmed"; cl.verified = true; cl.verified_by = user.id; cl.verified_by_name = user.name; cl.verified_at = nowIso();
    if (note) cl.decision_note = note;
    appendAudit(db, { event_type: "cluster_confirmed", cluster_id: cl.id, group: cl.group, actor: user, payload: { member_complaint_ids: cl.member_complaint_ids, note } });
    for (const c of db.clusters.filter((x) => x.status !== "split")) recomputeClusterInDb(db, c, user, `cluster_${cl.id}_confirmed`);
    save(db);
    return hydrateCluster(db, cl, true);
  },
  async splitCluster(id, user, { complaint_ids = [], mode = "new_cluster", note = "" }) {
    await wait(180);
    const db = load();
    const cl = db.clusters.find((x) => x.id === id);
    if (!cl) throw new Error("Cluster not found");
    const toSplit = complaint_ids.map(Number).filter((cid) => cl.member_complaint_ids.includes(cid));
    if (!toSplit.length) throw new Error("Select at least one complaint to split");
    const remaining = cl.member_complaint_ids.filter((cid) => !toSplit.includes(cid));
    const groups = mode === "individual" || toSplit.length === 1 ? toSplit.map((x) => [x]) : [toSplit];
    const created = [];
    for (const ids of groups) {
      const first = db.complaints.find((x) => x.id === ids[0]);
      const nid = db.nextClusterId++;
      const ncl = {
        id: nid, ref: `CL-${1000 + nid}`, category: first?.category || cl.category, group: first?.group || cl.group,
        label: first?.title || "", member_complaint_ids: ids, status: "pending", verified: false,
        verified_by: null, verified_by_name: null, verified_at: null, decision_note: note,
        split_from_cluster_id: cl.id, split_into_cluster_ids: [], created_at: nowIso(), updated_at: nowIso(),
      };
      db.clusters.push(ncl);
      recomputeClusterInDb(db, ncl, user, `split_from_${cl.id}`);
      created.push(ncl);
    }
    cl.split_into_cluster_ids = [...(cl.split_into_cluster_ids || []), ...created.map((x) => x.id)];
    if (!remaining.length) { cl.status = "split"; cl.verified = false; cl.member_complaint_ids = []; }
    else { cl.member_complaint_ids = remaining; recomputeClusterInDb(db, cl, user, "cluster_member_split"); }
    appendAudit(db, { event_type: "cluster_split", cluster_id: cl.id, group: cl.group, actor: user, payload: { split_complaint_ids: toSplit, remaining_complaint_ids: remaining, new_cluster_ids: created.map((x) => x.id), mode, note } });
    save(db);
    return { original_cluster: hydrateCluster(db, cl, true), new_clusters: created.map((x) => hydrateCluster(db, x)) };
  },

  async getPropensity() {
    await wait(120);
    const db = load();
    const stats = computePropensityStats(db);
    const allGroups = [...new Set([...Object.keys(stats.byGroup), ...db.clusters.filter((c) => c.status !== "split").map((c) => c.group)])].sort();
    return {
      total_verified_problems: stats.totalVerifiedProblems,
      total_verified_reports: stats.totalVerifiedReports,
      y_bar: stats.yBar, prior_k: stats.priorK,
      config: { tau_hours: HDPS_CONFIG.TAU_HOURS, prior_k: HDPS_CONFIG.PRIOR_K, confidence_kc: HDPS_CONFIG.CONFIDENCE_KC, d_max: HDPS_CONFIG.D_MAX, aging_lambda: HDPS_CONFIG.AGING_LAMBDA, sim_link_threshold: HDPS_CONFIG.SIM_LINK_THRESHOLD, review_impact_threshold: HDPS_CONFIG.REVIEW_IMPACT_THRESHOLD, review_confidence_threshold: HDPS_CONFIG.REVIEW_CONFIDENCE_THRESHOLD, ahp_weights: HDPS_CONFIG.AHP_WEIGHTS },
      groups: allGroups.map((g) => {
        const gs = stats.byGroup[g] || { mG: 0, totalReports: 0, yG: null };
        const bG = gs.mG > 0 ? (gs.mG * gs.yG + stats.priorK * stats.yBar) / (gs.mG + stats.priorK) : stats.yBar;
        return { group: g, m_g: gs.mG, total_verified_reports: gs.totalReports, y_g: gs.yG, b_g: round(bG), cold_start: gs.mG === 0 };
      }),
    };
  },

  async getAuditLogs(params = {}) {
    await wait(100);
    const rows = load().auditLogs.filter((e) => !params.event_type || params.event_type === "All" || e.event_type === params.event_type).slice(0, Number(params.limit) || 200);
    return { count: rows.length, items: rows };
  },
  async downloadAuditLogsCsv() {
    const rows = load().auditLogs;
    const header = ["id", "created_at", "event_type", "complaint_id", "cluster_id", "group", "actor_name", "actor_role", "payload"];
    const esc = (v) => `"${(typeof v === "object" && v !== null ? JSON.stringify(v) : String(v ?? "")).replace(/"/g, '""')}"`;
    return [header.join(","), ...rows.map((r) => header.map((k) => esc(r[k])).join(","))].join("\n");
  },

  async getStaff() {
    await wait(100);
    const db = load();
    return USERS.filter((u) => u.role === "staff").map((u) => ({
      id: u.id, name: u.name,
      active: db.complaints.filter((c) => c.assigned_to === u.id && !isDone(c.status)).length,
    }));
  },
  async getAnalytics() {
    await wait();
    const list = load().complaints;
    const done = list.filter((c) => c.resolved_at);
    const hrs = (c) => hoursBetween(c.created_at, c.resolved_at);
    const group = (items) => {
      const resolved = items.filter((c) => c.resolved_at);
      return { count: items.length, resolved: resolved.length, avg_hours: avg(resolved.map(hrs)) };
    };
    const withinSla = done.filter((c) => hrs(c) <= SLA_HOURS[c.priority]).length;
    return {
      total: list.length, resolved: done.length, open: list.length - done.length,
      avg_resolution_hours: avg(done.map(hrs)),
      fastest_hours: done.length ? Math.min(...done.map(hrs)) : null,
      within_sla_pct: done.length ? Math.round((withinSla / done.length) * 100) : null,
      by_category: CATEGORIES.map((name) => ({ name, ...group(list.filter((c) => c.category === name)) })).filter((r) => r.count),
      by_priority: PRIORITIES.map((name) => ({ name, sla_hours: SLA_HOURS[name], ...group(list.filter((c) => c.priority === name)) })).filter((r) => r.count),
      by_staff: USERS.filter((u) => u.role === "staff").map((u) => ({ name: u.name, ...group(list.filter((c) => c.assigned_to === u.id)) })),
    };
  },
  async getResources() { await wait(); return load().resources; },
  async getBookings(resourceId) { await wait(120); return load().bookings.filter((b) => b.resource_id === resourceId).sort((a, b) => a.start_time.localeCompare(b.start_time)); },
  async createBooking(user, { resource_id, start_time, end_time }) {
    await wait(250);
    const db = load();
    const ns = new Date(start_time).getTime();
    const ne = new Date(end_time).getTime();
    if (!(ne > ns)) throw new Error("End time must be after start time");
    if (db.bookings.some((b) => b.resource_id === resource_id && ns < new Date(b.end_time).getTime() && ne > new Date(b.start_time).getTime())) {
      throw new Error("This slot clashes with an existing booking");
    }
    const booking = { id: db.nextBookingId++, resource_id, user_id: user.id, start_time, end_time };
    db.bookings.push(booking);
    save(db);
    return booking;
  },
};
