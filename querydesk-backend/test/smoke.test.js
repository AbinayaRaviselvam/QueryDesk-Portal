// Runs without a MongoDB server: checks routing, auth guards, validation, error format and the NLP rules.
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

process.env.MONGO_URI = "mongodb://127.0.0.1:1/none";
process.env.JWT_SECRET = "test-secret";
process.env.UPLOAD_DIR = path.join(os.tmpdir(), "qd-test-uploads");
process.env.NODE_ENV = "production"; // silence morgan
process.env.ROLE_EMAIL_DOMAINS = "student.tce.edu:user,staff.tce.edu:staff,admin.tce.edu:admin";

mongoose.set("bufferCommands", false); // DB calls fail immediately instead of hanging

const { default: app } = await import("../app.js");
const { classify, similarity } = await import("../utils/nlp.js");
const { serializeComplaint } = await import("../utils/serialize.js");

const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;
const call = async (path, opts = {}) => {
  const res = await fetch(base + path, opts);
  return { status: res.status, body: await res.json().catch(() => null) };
};
const json = (method, body, extra = {}) => ({ method, headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify(body) });

let n = 0;
const check = (name, fn) => fn().then(() => console.log(`  ok  ${name}`), (e) => { console.error(`FAIL  ${name}\n`, e.message); process.exitCode = 1; });

await check("health", async () => assert.equal((await call("/health")).status, 200));
await check("unknown route -> 404 with detail", async () => { const r = await call("/nope"); assert.equal(r.status, 404); assert.ok(r.body.detail); });
await check("protected route without token -> 401", async () => { const r = await call("/complaints"); assert.equal(r.status, 401); assert.ok(r.body.detail); });
await check("bad token -> 401", async () => assert.equal((await call("/complaints", { headers: { Authorization: "Bearer junk" } })).status, 401));
await check("login without body -> 400", async () => { const r = await call("/auth/login", json("POST", {})); assert.equal(r.status, 400); assert.match(r.body.detail, /required/i); });
await check("register short password -> 400", async () => assert.equal((await call("/auth/register", json("POST", { name: "A", email: "a@b.c", password: "123" }))).status, 400));
await check("DB failure inside async handler -> 500 JSON (not a hang)", async () => { const r = await call("/auth/login", json("POST", { email: "a@b.c", password: "x" })); assert.equal(r.status, 500); assert.ok(r.body.detail); });
await check("admin user list without token -> 401", async () => assert.equal((await call("/admin/users")).status, 401));
await check("admin create user without token -> 401", async () => assert.equal((await call("/admin/users", json("POST", {}))).status, 401));
await check("register with invalid email -> 400", async () => assert.equal((await call("/auth/register", json("POST", { name: "A", email: "not-an-email", password: "secret1" }))).status, 400));
await check("withLock runs same-key tasks one at a time", async () => {
  const { withLock } = await import("../utils/lock.js");
  const order = [];
  await Promise.all([1, 2, 3].map((i) => withLock("k", async () => { order.push(`s${i}`); await new Promise((r) => setTimeout(r, 10)); order.push(`e${i}`); })));
  assert.deepEqual(order, ["s1", "e1", "s2", "e2", "s3", "e3"]);
});
await check("register with a non-college email -> 400 naming allowed domains", async () => {
  const r = await call("/auth/register", json("POST", { name: "A", email: "a@gmail.com", password: "secret1" }));
  assert.equal(r.status, 400);
  assert.match(r.body.detail, /@student\.tce\.edu/);
});
await check("attachment with bad token -> 401", async () => assert.equal((await call("/attachments/1/abc?t=bad")).status, 401));
await check("attachment token for other file -> 403", async () => {
  const t = jwt.sign({ cid: 1, f: "other" }, "test-secret");
  assert.equal((await call(`/attachments/1/abc?t=${t}`)).status, 403);
});

await check("classify: critical hostel", async () => {
  assert.deepEqual(classify("Fire in hostel room"), { category: "Hostel", priority: "Critical" });
  assert.deepEqual(classify("Wi-Fi outage in library"), { category: "Infrastructure", priority: "High" });
  assert.deepEqual(classify("Suggestion for the bus route"), { category: "Transport", priority: "Low" });
});
await check("similarity", async () => {
  assert.ok(similarity("No water supply in Block C", "Water supply failure Block C no water") >= 0.5);
  assert.ok(similarity("Projector broken", "Bus route late") < 0.5);
});

await check("serializer: hides internal comments from users, matches README shape", async () => {
  const c = {
    _id: 7, title: "t", description: "d", category: "Lab", priority: "Low", status: "Open",
    user: { _id: 1, name: "Demo User" }, assignedTo: null,
    createdAt: new Date(), updatedAt: new Date(), resolvedAt: null,
    attachments: [{ filename: "f.png", name: "photo.png", size: 10, type: "image/png" }],
    comments: [
      { _id: 1, author: 3, authorName: "Staff", role: "staff", text: "public", internal: false, createdAt: new Date() },
      { _id: 2, author: 3, authorName: "Staff", role: "staff", text: "secret", internal: true, createdAt: new Date() },
    ],
    history: [{ label: "Complaint submitted", by: "Demo User", at: new Date() }],
  };
  const asUser = serializeComplaint(c, { role: "user", _id: 1 }, { detail: true });
  const asStaff = serializeComplaint(c, { role: "staff", _id: 3 }, { detail: true });
  assert.equal(asUser.ref, "QD-1007");
  assert.equal(asUser.comments.length, 1);
  assert.equal(asUser.comment_count, 1);
  assert.equal(asStaff.comments.length, 2);
  assert.equal(asUser.user_id, 1);
  assert.equal(asUser.requester_name, "Demo User");
  assert.equal(asUser.assigned_to, null);
  assert.match(asUser.attachments[0].url, /^\/attachments\/7\/f\.png\?t=/);
  assert.equal(serializeComplaint(c, { role: "user", _id: 1 }).comments, undefined);
});

await check("HDPS routes require auth", async () => {
  assert.equal((await call("/complaints/queue")).status, 401);
  assert.equal((await call("/clusters")).status, 401);
  assert.equal((await call("/hdps/propensity")).status, 401);
  assert.equal((await call("/hdps/audit-logs")).status, 401);
  assert.equal((await call("/complaints/1/override", json("POST", { priority: "High", reason: "test" }))).status, 401);
});

await check("HDPS copy discount: identical simultaneous reports -> n_eff = 1, independent -> n_eff = n", async () => {
  const { computeCopyScores } = await import("../utils/hdps.js");
  const now = new Date("2026-01-01T10:00:00Z");
  const flood = [
    { _id: 1, title: "WiFi slow in block A", description: "internet very slow third floor", createdAt: now },
    { _id: 2, title: "WiFi slow in block A", description: "internet very slow third floor", createdAt: now },
    { _id: 3, title: "WiFi slow in block A", description: "internet very slow third floor", createdAt: now },
  ];
  const rFlood = computeCopyScores(flood, 24);
  assert.equal(rFlood.meanRho, 1);
  assert.equal(rFlood.nEff, 1);

  const indep = [
    { _id: 1, title: "Projector broken", description: "hdmi cable missing classroom", createdAt: now },
    { _id: 2, title: "Water leakage", description: "bathroom ceiling dripping hostel", createdAt: now },
    { _id: 3, title: "Bus delay", description: "route twelve late morning", createdAt: now },
  ];
  const rIndep = computeCopyScores(indep, 24);
  assert.equal(rIndep.meanRho, 0);
  assert.equal(rIndep.nEff, 3);
});

await check("HDPS propensity calibration: cold start, shrinkage, and high-propensity normalization", async () => {
  const { computePropensity, computeCalibratedImpact } = await import("../utils/hdps.js");
  const stats = { yBar: 2.0, byGroup: { "Hostel Block A": { mG: 5, yG: 6.0 } } };

  const cold = computePropensity("Library", stats, 5);
  assert.equal(cold.coldStart, true);
  assert.equal(cold.bG, 2.0);

  const shrunk = computePropensity("Hostel Block A", stats, 5);
  assert.equal(shrunk.coldStart, false);
  assert.equal(shrunk.bG, 4.0); // (5*6 + 5*2) / 10

  // Normal cluster for high-propensity group -> n_cal = 1, i_crowd = 0
  const normal = computeCalibratedImpact({ nEff: 4.0, bG: 4.0, iScope: 0.2, dMax: 16, kC: 2 });
  assert.equal(normal.nCal, 1);
  assert.equal(normal.iCrowd, 0);

  // Unusually large cluster -> high i_crowd
  const large = computeCalibratedImpact({ nEff: 16.0, bG: 2.0, iScope: 0.2, dMax: 16, kC: 2 });
  assert.equal(large.nCal, 8);
  assert.equal(large.iCrowd, 0.75); // log2(8)/log2(16)
});

await check("HDPS review routing & safety override never lowered by low confidence", async () => {
  const { scoreComplaintInCluster } = await import("../utils/hdps.js");
  const now = new Date("2026-01-01T12:00:00Z");
  const complaint = {
    _id: 99, title: "Electric shock hazard", description: "Exposed wire near kitchen",
    category: "Mess", priority: "Critical", group: "Mess Hall",
    safetyFlagged: true, scopeImpact: 0.4, createdAt: now,
  };
  // Low nEff with high calibrated impact -> needsReview true, but priority stays Critical!
  const stats = { yBar: 0.25, byGroup: {} };
  const s = scoreComplaintInCluster({ complaint, reports: [complaint], groupStats: stats, now });
  assert.equal(s.safetyFlagged, true);
  assert.equal(s.priorityLevel, "Critical");
  assert.ok(s.baseScore >= 0.85);
  assert.equal(s.needsReview, true);
  assert.match(s.explanation, /1 report/);
  assert.match(s.explanation, /Safety override active/);
});

await check("Privacy: serializer strips cluster/HDPS/copy scores from regular users", async () => {
  const c = {
    _id: 8, title: "t", description: "d", category: "Hostel", priority: "High", status: "Open",
    group: "Hostel Block C", clusterId: 12, safetyFlagged: false, scopeImpact: 0.4,
    hdps: { n: 3, nEff: 2.5, meanRho: 0.1, bG: 1.2, nCal: 2.08, evidenceConfidence: 0.55, explanation: "secret", copyScores: [{ a: 8, b: 9, score: 0.9 }] },
    user: { _id: 1, name: "Demo User" }, assignedTo: null,
    createdAt: new Date(), updatedAt: new Date(), resolvedAt: null,
    attachments: [], comments: [], history: [],
  };
  const asUser = serializeComplaint(c, { role: "user", _id: 1 });
  const asStaff = serializeComplaint(c, { role: "staff", _id: 3 });
  assert.equal(asUser.cluster_id, undefined);
  assert.equal(asUser.hdps, undefined);
  assert.equal(asStaff.cluster_id, 12);
  assert.equal(asStaff.hdps.n, 3);
  assert.equal(asStaff.hdps.copy_scores.length, 1);
});

await check("detectGroup regression tests (QD-1004 & ambiguous precedence)", async () => {
  const { detectGroup } = await import("../utils/nlp.js");
  // QD-1004 exact text: "campus" must NOT override "bus"/"route"
  assert.equal(detectGroup("Bus route 12 consistently late Route 12 reaches campus about 20 minutes late every day this week.", "Transport"), "Transport");
  assert.equal(detectGroup("College bus delayed near Gate 2 on main road", "Transport"), "Transport");
  assert.equal(detectGroup("Streetlight not working near Gate 2, road is dark", "Infrastructure"), "Campus Grounds");
  assert.equal(detectGroup("Wi-Fi outage in central library", "Infrastructure"), "Library");
  assert.equal(detectGroup("Water supply failure in Hostel Block C", "Hostel"), "Hostel Block C");
  assert.equal(detectGroup("Exam timetable clash on Wednesday in campus portal", "Academic"), "Academic Block");
  assert.equal(detectGroup("Electric shock hazard in mess kitchen", "Mess"), "Mess Hall");
  assert.equal(detectGroup("Projector broken in Lab 3", "Lab"), "Lab Complex");
  assert.equal(detectGroup("Seminar hall projector issue in Main Block", "Infrastructure"), "Main Block");
});

server.close();
mongoose.disconnect();
