// Usage: npm run seed   (WIPES the database in MONGO_URI and loads demo data)
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Complaint } from "../models/Complaint.js";
import { DuplicateCluster } from "../models/DuplicateCluster.js";
import { AuditLog } from "../models/AuditLog.js";
import { Resource } from "../models/Resource.js";
import { Booking } from "../models/Booking.js";
import { Counter } from "../models/Counter.js";
import { detectGroup, estimateScopeImpact, isSafetyFlagged } from "../utils/nlp.js";
import { recomputeCluster, logAudit } from "../services/clusterService.js";

if (env.isProd) {
  console.error("Refusing to seed while NODE_ENV=production.");
  process.exit(1);
}

const H = 3600000;
const t = Date.now();

const USERS = [
  { _id: 1, name: "Demo User", email: "user@querydesk.com", password: "user123", role: "user" },
  { _id: 2, name: "Administrator", email: "admin@querydesk.com", password: "admin123", role: "admin" },
  { _id: 3, name: "Ravi Shankar", email: "staff@querydesk.com", password: "staff123", role: "staff" },
  { _id: 4, name: "Meena Iyer", email: "meena@querydesk.com", password: "staff123", role: "staff" },
  { _id: 5, name: "Karthik Raja", email: "karthik@querydesk.com", password: "user123", role: "user" },
];
const nameOf = (id) => USERS.find((u) => u._id === id)?.name;
const adminActor = USERS.find((u) => u._id === 2);

// [id, userId, title, description, category, priority, status, ageHours, staffId, resolvedAfterHours, group]
const ROWS = [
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
  // Coordinated flood example (near-identical texts submitted minutes apart -> n_eff shrinks!)
  [12, 5, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 2.0, null, null, "Hostel Block A"],
  [13, 1, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 1.95, null, null, "Hostel Block A"],
  [14, 5, "Wi-Fi slow in Hostel Block A third floor", "The hostel block A Wi-Fi is very slow on the third floor since tonight.", "Infrastructure", "Low", "Open", 1.9, null, null, "Hostel Block A"],
  // Genuine independent multi-reporter cluster (different phrasing, spread over time -> high n_eff!)
  [15, 1, "Drinking water cooler broken in Hostel Block C", "The cooler on the ground floor of Block C is leaking and giving warm water.", "Hostel", "High", "Open", 42, 3, null, "Hostel Block C"],
  [16, 5, "Block C ground floor students have no cold drinking water", "Students living in Hostel Block C cannot use the water dispenser since yesterday.", "Hostel", "High", "Open", 18, null, null, "Hostel Block C"],
  [17, 1, "Hostel Block C water dispenser needs urgent repair", "Whole Block C wing faces drinking water shortage after the unit broke down.", "Hostel", "High", "Open", 4, null, null, "Hostel Block C"],
];

await mongoose.connect(env.MONGO_URI);
// Clear data but keep indexes (a dropDatabase would remove the unique email index).
await Promise.all([User, Complaint, DuplicateCluster, AuditLog, Resource, Booking, Counter].map((m) => m.deleteMany({})));

for (const u of USERS) await User.create(u); // create() so passwords get hashed

let commentId = 0;
for (const [id, uid, title, description, category, priority, status, ageH, staffId, resH, explicitGroup] of ROWS) {
  const created = t - ageH * H;
  const history = [{ label: "Complaint submitted", at: new Date(created), by: nameOf(uid) }];
  const comments = [];
  let resolvedAt = null;

  if (staffId) {
    history.push({ label: `Assigned to ${nameOf(staffId)}`, at: new Date(created + 0.5 * H), by: "Administrator" });
    if (status !== "Assigned" && status !== "Open") {
      history.push({ label: "Status changed to In Progress", at: new Date(created + H), by: nameOf(staffId) });
      comments.push({ _id: ++commentId, author: staffId, authorName: nameOf(staffId), role: "staff", text: "Acknowledged. We are looking into this and will update you shortly.", createdAt: new Date(created + H) });
    }
  }
  if (resH !== null) {
    resolvedAt = new Date(created + resH * H);
    history.push({ label: "Status changed to Resolved", at: resolvedAt, by: nameOf(staffId) });
    comments.push({ _id: ++commentId, author: staffId, authorName: nameOf(staffId), role: "staff", text: "The issue has been fixed. Please confirm if everything is working as expected.", createdAt: resolvedAt });
  }

  const combinedText = `${title} ${description}`;
  const group = explicitGroup || detectGroup(combinedText, category);
  const safetyFlagged = isSafetyFlagged(combinedText, priority);
  const scopeImpact = estimateScopeImpact(combinedText, category);

  await Complaint.create({
    _id: id, title, description, category, priority, status, group, safetyFlagged, scopeImpact,
    user: uid, assignedTo: staffId, history, comments, resolvedAt, createdAt: new Date(created),
  });
}

// Seed duplicate clusters (mix of staff-confirmed for propensity y_g and pending for staff review!)
const CLUSTERS = [
  // Confirmed verified problems (supply baseline y_g and campus mean y_bar)
  { _id: 1, category: "Hostel", group: "Hostel Block C", label: "Water supply failure in Hostel Block C", memberComplaintIds: [1], status: "confirmed", verified: true, decisionNote: "Verified single major outage." },
  { _id: 2, category: "Mess", group: "Mess Hall", label: "Mess food quality below standard", memberComplaintIds: [2], status: "confirmed", verified: true, decisionNote: "Verified dining quality issue." },
  { _id: 3, category: "Lab", group: "Lab Complex", label: "Projector not working in Lab 3", memberComplaintIds: [3], status: "confirmed", verified: true, decisionNote: "Verified hardware failure." },
  { _id: 4, category: "Transport", group: "Transport", label: "Bus route 12 consistently late", memberComplaintIds: [4], status: "confirmed", verified: true, decisionNote: "Confirmed delay pattern." },
  { _id: 5, category: "Academic", group: "Academic Block", label: "Timetable clash on Wednesday afternoon", memberComplaintIds: [5], status: "confirmed", verified: true, decisionNote: "Confirmed schedule clash." },
  { _id: 6, category: "Infrastructure", group: "Library", label: "Wi-Fi outage in the central library", memberComplaintIds: [6], status: "confirmed", verified: true, decisionNote: "Verified router failure." },
  { _id: 7, category: "Infrastructure", group: "Campus Grounds", label: "Streetlight not working near Gate 2", memberComplaintIds: [7], status: "pending", verified: false },
  { _id: 8, category: "Academic", group: "Academic Block", label: "Error in internal assessment marks", memberComplaintIds: [8], status: "confirmed", verified: true, decisionNote: "Confirmed marks entry error." },
  { _id: 9, category: "Hostel", group: "Hostel Block A", label: "Ceiling fan not working in room 214", memberComplaintIds: [9], status: "confirmed", verified: true, decisionNote: "Single room maintenance." },
  { _id: 10, category: "Lab", group: "Lab Complex", label: "Lab computers need a software update", memberComplaintIds: [10], status: "pending", verified: false },
  { _id: 11, category: "Mess", group: "Mess Hall", label: "Electric shock hazard in mess kitchen", memberComplaintIds: [11], status: "confirmed", verified: true, decisionNote: "Critical safety hazard verified." },
  // Pending multi-report clusters for staff confirm/split demo
  { _id: 12, category: "Infrastructure", group: "Hostel Block A", label: "Wi-Fi slow in Hostel Block A third floor", memberComplaintIds: [12, 13, 14], status: "pending", verified: false },
  { _id: 13, category: "Hostel", group: "Hostel Block C", label: "Drinking water cooler broken in Hostel Block C", memberComplaintIds: [15, 16, 17], status: "pending", verified: false },
];

for (const cl of CLUSTERS) {
  await DuplicateCluster.create({
    ...cl,
    verifiedBy: cl.verified ? adminActor._id : null,
    verifiedByName: cl.verified ? adminActor.name : null,
    verifiedAt: cl.verified ? new Date(t - 4 * H) : null,
  });
}

// Compute HDPS copy scores, propensity calibration, and evidence explanations for every cluster
for (const cl of CLUSTERS) {
  await recomputeCluster(cl._id, { actor: adminActor, reason: "seed_init", writeAudit: true });
  if (cl.verified) {
    await logAudit({
      eventType: "cluster_confirmed",
      clusterId: cl._id,
      group: cl.group,
      actor: adminActor,
      payload: { member_complaint_ids: cl.memberComplaintIds, note: cl.decisionNote || "" },
    });
  }
}

await Resource.insertMany([
  { _id: 1, name: "Seminar Hall A", type: "Hall", location: "Main Block, 2nd floor" },
  { _id: 2, name: "AI Lab", type: "Lab", location: "CSE Block, Room 204" },
  { _id: 3, name: "Auditorium", type: "Hall", location: "Admin Block" },
  { _id: 4, name: "DSLR Camera Kit", type: "Equipment", location: "Media Room" },
  { _id: 5, name: "Portable Projector", type: "Equipment", location: "Store Room" },
]);
await Booking.create({ _id: 1, resource: 2, user: 1, startTime: new Date(t + 24 * H), endTime: new Date(t + 26 * H) });

// Seeded rows used explicit ids, so move the counters past them.
await Counter.insertMany([
  { _id: "users", seq: USERS.length },
  { _id: "complaints", seq: ROWS.length },
  { _id: "clusters", seq: CLUSTERS.length },
  { _id: "comments", seq: commentId },
  { _id: "bookings", seq: 1 },
]);

console.log("Seeded with HDPS clusters & audit logs. Demo logins:\n  user@querydesk.com / user123\n  staff@querydesk.com / staff123\n  admin@querydesk.com / admin123");
await mongoose.disconnect();
