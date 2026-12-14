// Usage: npm run seed   (WIPES the database in MONGO_URI and loads demo data)
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Complaint } from "../models/Complaint.js";
import { Resource } from "../models/Resource.js";
import { Booking } from "../models/Booking.js";
import { Counter } from "../models/Counter.js";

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

// [id, userId, title, description, category, priority, status, ageHours, staffId, resolvedAfterHours]
const ROWS = [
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

await mongoose.connect(env.MONGO_URI);
// Clear data but keep indexes (a dropDatabase would remove the unique email index).
await Promise.all([User, Complaint, Resource, Booking, Counter].map((m) => m.deleteMany({})));

for (const u of USERS) await User.create(u); // create() so passwords get hashed

let commentId = 0;
for (const [id, uid, title, description, category, priority, status, ageH, staffId, resH] of ROWS) {
  const created = t - ageH * H;
  const history = [{ label: "Complaint submitted", at: new Date(created), by: nameOf(uid) }];
  const comments = [];
  let resolvedAt = null;

  if (staffId) {
    history.push({ label: `Assigned to ${nameOf(staffId)}`, at: new Date(created + 0.5 * H), by: "Administrator" });
    if (status !== "Assigned") {
      history.push({ label: "Status changed to In Progress", at: new Date(created + H), by: nameOf(staffId) });
      comments.push({ _id: ++commentId, author: staffId, authorName: nameOf(staffId), role: "staff", text: "Acknowledged. We are looking into this and will update you shortly.", createdAt: new Date(created + H) });
    }
  }
  if (resH !== null) {
    resolvedAt = new Date(created + resH * H);
    history.push({ label: "Status changed to Resolved", at: resolvedAt, by: nameOf(staffId) });
    comments.push({ _id: ++commentId, author: staffId, authorName: nameOf(staffId), role: "staff", text: "The issue has been fixed. Please confirm if everything is working as expected.", createdAt: resolvedAt });
  }

  await Complaint.create({
    _id: id, title, description, category, priority, status,
    user: uid, assignedTo: staffId, history, comments, resolvedAt, createdAt: new Date(created),
  });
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
  { _id: "comments", seq: commentId },
  { _id: "bookings", seq: 1 },
]);

console.log("Seeded. Demo logins:\n  user@querydesk.com / user123\n  staff@querydesk.com / staff123\n  admin@querydesk.com / admin123");
await mongoose.disconnect();
