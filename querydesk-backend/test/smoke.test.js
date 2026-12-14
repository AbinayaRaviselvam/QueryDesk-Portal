// Runs without a MongoDB server: checks routing, auth guards, validation, error format and the NLP rules.
process.env.MONGO_URI = "mongodb://127.0.0.1:1/none";
process.env.JWT_SECRET = "test-secret";
process.env.UPLOAD_DIR = "/tmp/qd-test-uploads";
process.env.NODE_ENV = "production"; // silence morgan
process.env.ROLE_EMAIL_DOMAINS = "student.tce.edu:user,staff.tce.edu:staff,admin.tce.edu:admin";

import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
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

server.close();
mongoose.disconnect();
