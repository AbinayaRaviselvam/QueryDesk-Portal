// Demo backend stored in localStorage so the UI works without FastAPI.
// It imitates the NLP layer (category, priority, duplicate check) with simple keyword rules.

import { CATEGORIES, PRIORITIES, SLA_HOURS, isDone, hoursBetween } from "../utils/helpers.js";

const DB_KEY = "querydesk_mock_db_v1";
const H = 3600000;
const MOCK_MAX_FILE = 1024 * 1024; // 1 MB per file in demo mode (browser storage is small)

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

const userById = (id) => USERS.find((u) => u.id === id);
const nameOf = (id) => userById(id)?.name ?? null;
const iso = (ms) => new Date(ms).toISOString();
const now = () => new Date().toISOString();
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));

// ---------- seed data ----------
const seedDb = () => {
  const t = Date.now();
  // [id, userId, title, description, category, priority, status, ageHours, staffId, resolvedAfterHours]
  const rows = [
    [1, 1, "Water supply failure in Hostel Block C", "There has been no water supply in Block C since early morning. Around 80 students are affected.", "Hostel", "Critical", "Resolved", 120, 3, 6],
    [2, 5, "Mess food quality below standard", "Dinner served yesterday was undercooked and the hygiene of the serving area needs attention.", "Mess", "Medium", "Resolved", 200, 4, 40],
    [3, 1, "Projector not working in Lab 3", "The projector in computer lab 3 does not turn on, which disrupts practical sessions.", "Lab", "Medium", "Resolved", 150, 3, 90],
    [4, 5, "Bus route 12 consistently late", "Route 12 reaches campus about 20 minutes late every day this week.", "Transport", "Low", "In Progress", 90, 4, null],
    [5, 1, "Timetable clash on Wednesday afternoon", "Two core subjects are scheduled in the same slot for the third-year section.", "Academic", "Medium", "Assigned", 50, 3, null],
    [6, 5, "Wi-Fi outage in the central library", "Internet has been down on the first floor of the library since Monday.", "Infrastructure", "High", "Resolved", 300, 4, 20],
    [7, 1, "Streetlight not working near Gate 2", "The streetlight near Gate 2 is broken, and the road is dark after 7 PM.", "Infrastructure", "High", "Open", 10, null, null],
    [8, 5, "Error in internal assessment marks", "My internal marks for the DBMS paper were entered incorrectly in the portal.", "Academic", "High", "Resolved", 400, 3, 30],
    [9, 1, "Ceiling fan not working in room 214", "The fan in hostel room 214 stopped working a week ago.", "Hostel", "Low", "Resolved", 260, 4, 100],
    [10, 5, "Lab computers need a software update", "Several systems in lab 2 are running outdated compilers.", "Lab", "Low", "Open", 30, null, null],
    [11, 1, "Electric shock hazard in mess kitchen", "An exposed wire near the cooking range gave a mild shock to a worker. Unsafe.", "Mess", "Critical", "In Progress", 5, 4, null],
  ];

  const complaints = rows.map(([id, uid, title, description, category, priority, status, ageH, staffId, resH]) => {
    const created = t - ageH * H;
    const history = [{ label: "Complaint submitted", at: iso(created), by: nameOf(uid) }];
    const comments = [];
    let resolved_at = null;
    if (staffId) {
      history.push({ label: `Assigned to ${nameOf(staffId)}`, at: iso(created + 0.5 * H), by: "Administrator" });
      if (status !== "Assigned") {
        history.push({ label: "Status changed to In Progress", at: iso(created + H), by: nameOf(staffId) });
        comments.push({ id: id * 10 + 1, author_id: staffId, author_name: nameOf(staffId), role: "staff", text: "Acknowledged. We are looking into this and will update you shortly.", internal: false, created_at: iso(created + H) });
      }
    }
    if (resH !== null) {
      resolved_at = iso(created + resH * H);
      history.push({ label: "Status changed to Resolved", at: resolved_at, by: nameOf(staffId) });
      comments.push({ id: id * 10 + 2, author_id: staffId, author_name: nameOf(staffId), role: "staff", text: "The issue has been fixed. Please confirm if everything is working as expected.", internal: false, created_at: resolved_at });
    }
    return {
      id, ref: `QD-${1000 + id}`, user_id: uid, title, description, category, priority, status,
      assigned_to: staffId || null, created_at: iso(created), updated_at: resolved_at || iso(created + H),
      resolved_at, attachments: [], comments, history,
    };
  });

  return {
    nextComplaintId: 12, nextCommentId: 1000, nextBookingId: 2, complaints,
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
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    throw new Error("Browser storage is full. Remove some attachments and try again.");
  }
};

// ---------- helpers ----------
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

const wordSet = (s) => new Set(s.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
const similarity = (a, b) => {
  const A = wordSet(a), B = wordSet(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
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

const decorate = (c) => ({ ...c, requester_name: nameOf(c.user_id), assignee_name: c.assigned_to ? nameOf(c.assigned_to) : null });
const visibleComments = (c, viewer) => c.comments.filter((m) => !m.internal || viewer.role !== "user");

const summary = (c, viewer) => ({
  ...decorate(c),
  attachments: c.attachments.map(({ data, ...a }) => a),
  attachment_count: c.attachments.length,
  comment_count: visibleComments(c, viewer).length,
  comments: undefined,
  history: undefined,
});

const detail = (c, viewer) => ({ ...decorate(c), comments: visibleComments(c, viewer) });

const find = (db, id, user) => {
  const c = db.complaints.find((x) => x.id === id);
  if (!c || !canView(user, c)) throw new Error("Complaint not found");
  return c;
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

  // Demo mode has a fixed set of accounts. Real sign-up and user management need the backend (VITE_USE_MOCK=false).
  async register() {
    throw new Error("Sign-up is not available in demo mode. Connect the backend (VITE_USE_MOCK=false).");
  },
  async getUsers() {
    await wait();
    return USERS.map(({ password: _pw, ...u }) => ({ ...u, active: true, created_at: null }));
  },
  async createUser() {
    throw new Error("User management is not available in demo mode. Connect the backend (VITE_USE_MOCK=false).");
  },
  async updateUser() {
    throw new Error("User management is not available in demo mode. Connect the backend (VITE_USE_MOCK=false).");
  },

  async getComplaints(user) {
    await wait();
    const db = load();
    return db.complaints
      .filter((c) => canView(user, c))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((c) => summary(c, user));
  },

  async getComplaint(id, user) {
    await wait(150);
    return detail(find(load(), id, user), user);
  },

  async createComplaint(user, { title, description, category, priority, files = [] }) {
    await wait(400);
    const db = load();
    const detected = classify(`${title} ${description}`);
    const finalCategory = category && category !== "Auto" ? category : detected.category;
    const finalPriority = priority && priority !== "Auto" ? priority : detected.priority;

    const attachments = [];
    for (const f of files) {
      if (f.size > MOCK_MAX_FILE) throw new Error(`${f.name} is larger than 1 MB (demo mode limit)`);
      attachments.push(await readFile(f));
    }

    const similar = db.complaints.find(
      (c) => !isDone(c.status) && c.category === finalCategory &&
        similarity(`${title} ${description}`, `${c.title} ${c.description}`) >= 0.5
    );

    const id = db.nextComplaintId++;
    const at = now();
    const c = {
      id, ref: `QD-${1000 + id}`, user_id: user.id, title, description,
      category: finalCategory, priority: finalPriority, status: "Open", assigned_to: null,
      created_at: at, updated_at: at, resolved_at: null, attachments, comments: [],
      history: [{ label: "Complaint submitted", at, by: user.name }],
    };
    db.complaints.push(c);
    save(db);
    return {
      ...summary(c, user),
      detected,
      similar_complaint: similar ? { id: similar.id, ref: similar.ref, title: similar.title } : null,
    };
  },

  async updateComplaint(id, user, patch) {
    await wait(200);
    const db = load();
    const c = find(db, id, user);
    if (user.role === "user") throw new Error("You do not have permission to update this complaint");
    const log = (label) => c.history.push({ label, at: now(), by: user.name });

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
      c.priority = patch.priority;
      log(`Priority changed to ${patch.priority}`);
    }
    if (patch.status && patch.status !== c.status) {
      c.status = patch.status;
      log(`Status changed to ${patch.status}`);
    }

    if (isDone(c.status) && !c.resolved_at) c.resolved_at = now();
    if (!isDone(c.status)) c.resolved_at = null;
    c.updated_at = now();
    save(db);
    return detail(c, user);
  },

  async addComment(id, user, { text, internal = false }) {
    await wait(200);
    const db = load();
    const c = find(db, id, user);
    c.comments.push({
      id: db.nextCommentId++, author_id: user.id, author_name: user.name, role: user.role,
      text, internal: user.role === "user" ? false : Boolean(internal), created_at: now(),
    });
    c.updated_at = now();
    save(db);
    return detail(c, user);
  },

  async getStaff() {
    await wait(100);
    const db = load();
    return USERS.filter((u) => u.role === "staff").map((u) => ({
      id: u.id,
      name: u.name,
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
      total: list.length,
      resolved: done.length,
      open: list.length - done.length,
      avg_resolution_hours: avg(done.map(hrs)),
      fastest_hours: done.length ? Math.min(...done.map(hrs)) : null,
      within_sla_pct: done.length ? Math.round((withinSla / done.length) * 100) : null,
      by_category: CATEGORIES.map((name) => ({ name, ...group(list.filter((c) => c.category === name)) })).filter((r) => r.count),
      by_priority: PRIORITIES.map((name) => ({ name, sla_hours: SLA_HOURS[name], ...group(list.filter((c) => c.priority === name)) })).filter((r) => r.count),
      by_staff: USERS.filter((u) => u.role === "staff").map((u) => ({ name: u.name, ...group(list.filter((c) => c.assigned_to === u.id)) })),
    };
  },

  async getResources() {
    await wait();
    return load().resources;
  },

  async getBookings(resourceId) {
    await wait(150);
    return load().bookings.filter((b) => b.resource_id === resourceId).sort((a, b) => a.start_time.localeCompare(b.start_time));
  },

  async createBooking(user, { resource_id, start_time, end_time }) {
    await wait(300);
    const db = load();
    const ns = new Date(start_time).getTime();
    const ne = new Date(end_time).getTime();
    if (!(ne > ns)) throw new Error("End time must be after start time");
    // clash check: new_start < existing_end AND new_end > existing_start
    const clash = db.bookings.find(
      (b) => b.resource_id === resource_id && ns < new Date(b.end_time).getTime() && ne > new Date(b.start_time).getTime()
    );
    if (clash) throw new Error("This slot clashes with an existing booking");
    const booking = { id: db.nextBookingId++, resource_id, user_id: user.id, start_time, end_time };
    db.bookings.push(booking);
    save(db);
    return booking;
  },
};
