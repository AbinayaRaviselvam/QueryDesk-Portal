import path from "path";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { Complaint } from "../models/Complaint.js";
import { User } from "../models/User.js";
import { nextId } from "../models/Counter.js";
import { AppError } from "../middleware/error.js";
import { removeFiles } from "../config/upload.js";
import { classify, detectGroup, estimateScopeImpact, isSafetyFlagged } from "../utils/nlp.js";
import { serializeComplaint, visibilityFilter } from "../utils/serialize.js";
import { STATUSES, PRIORITIES, CATEGORIES, GROUPS, isDone } from "../utils/constants.js";
import { assignComplaintToCluster, logAudit, recomputeCluster } from "../services/clusterService.js";

const POPULATE = [
  { path: "user", select: "name" },
  { path: "assignedTo", select: "name" },
];

const parseId = (raw) => {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(404, "Complaint not found");
  return id;
};

async function findVisible(rawId, viewer) {
  const id = parseId(rawId);
  const c = await Complaint.findOne({ $and: [{ _id: id }, visibilityFilter(viewer)] });
  if (!c) throw new AppError(404, "Complaint not found");
  return c;
}

const detail = async (c, viewer) => {
  await c.populate(POPULATE);
  return serializeComplaint(c, viewer, { detail: true });
};

// GET /complaints  (user: own, staff: assigned + own, admin: all)
export async function listComplaints(req, res) {
  const list = await Complaint.find(visibilityFilter(req.user))
    .select("-history")
    .sort({ createdAt: -1 })
    .populate(POPULATE)
    .lean();
  res.json(list.map((c) => serializeComplaint(c, req.user)));
}

// GET /complaints/:id
export async function getComplaint(req, res) {
  res.json(await detail(await findVisible(req.params.id, req.user), req.user));
}

// POST /complaints  (multipart: title, description, category, priority, group, files[])
export async function createComplaint(req, res) {
  const files = req.files || [];
  try {
    const body = req.body ?? {};
    const title = String(body.title ?? "").trim();
    const description = String(body.description ?? "").trim();
    if (!title || !description) throw new AppError(400, "Title and description are required");
    if (title.length > 200) throw new AppError(400, "Title must be 200 characters or fewer");
    if (description.length > 5000) throw new AppError(400, "Description must be 5000 characters or fewer");
    if (body.category && body.category !== "Auto" && !CATEGORIES.includes(body.category)) throw new AppError(400, "Invalid category");
    if (body.priority && body.priority !== "Auto" && !PRIORITIES.includes(body.priority)) throw new AppError(400, "Invalid priority");
    if (body.group && body.group !== "Auto" && !GROUPS.includes(body.group)) throw new AppError(400, "Invalid group");

    const combinedText = `${title} ${description}`;
    const detected = classify(combinedText);
    const category = body.category && body.category !== "Auto" ? body.category : detected.category;
    const priority = body.priority && body.priority !== "Auto" ? body.priority : detected.priority;
    const detectedGroup = detectGroup(combinedText, category);
    const group = body.group && body.group !== "Auto" ? body.group : detectedGroup;
    const safetyFlagged = isSafetyFlagged(combinedText, priority);
    const scopeImpact = estimateScopeImpact(combinedText, category);

    const id = await nextId("complaints");
    const complaint = await Complaint.create({
      _id: id,
      title,
      description,
      category,
      priority,
      group,
      safetyFlagged,
      scopeImpact,
      user: req.user._id,
      attachments: files.map((f) => ({ filename: f.filename, name: f.originalname, size: f.size, type: f.mimetype })),
      history: [{ label: "Complaint submitted", by: req.user.name }],
    });

    // Link into duplicate cluster (or create a new one) & compute propensity-calibrated HDPS score
    const { matchedComplaint } = await assignComplaintToCluster(complaint, req.user);
    const fresh = await Complaint.findById(complaint._id).populate(POPULATE);
    const isStaffView = req.user.role === "admin" || req.user.role === "staff";

    res.status(201).json({
      ...serializeComplaint(fresh, req.user),
      detected: { ...detected, group: detectedGroup, safety_flagged: safetyFlagged },
      // Privacy (Section 6): do not expose another requester's complaint ref/title to regular users.
      possible_duplicate: Boolean(matchedComplaint),
      similar_complaint:
        isStaffView && matchedComplaint
          ? { id: matchedComplaint._id, ref: `QD-${1000 + matchedComplaint._id}`, title: matchedComplaint.title }
          : null,
    });
  } catch (err) {
    await removeFiles(files); // don't keep uploads for a complaint that wasn't saved
    throw err;
  }
}

// PATCH /complaints/:id  (admin: status + priority + assigned_to, staff: status only)
export async function updateComplaint(req, res) {
  // Two people (e.g. admin + staff) may edit the same complaint at once. Mongoose throws a VersionError if the
  // document changed between our read and save, so reload and re-apply the change a couple of times.
  for (let attempt = 0; ; attempt++) {
    try {
      return await applyUpdate(req, res);
    } catch (err) {
      if (err.name === "VersionError" && attempt < 2) continue;
      throw err;
    }
  }
}

async function applyUpdate(req, res) {
  const c = await findVisible(req.params.id, req.user);
  const { status, priority, assigned_to } = req.body ?? {};
  const role = req.user.role;

  if (role === "user") throw new AppError(403, "You do not have permission to update this complaint");
  if (status !== undefined && !STATUSES.includes(status)) throw new AppError(400, "Invalid status");
  if (priority !== undefined && !PRIORITIES.includes(priority)) throw new AppError(400, "Invalid priority");

  const log = (label) => c.history.push({ label, by: req.user.name, at: new Date() });

  if (assigned_to !== undefined) {
    const staffId = assigned_to ? Number(assigned_to) : null;
    if (staffId !== c.assignedTo) {
      if (role !== "admin") throw new AppError(403, "Only administrators can assign complaints");
      let staffName = null;
      if (staffId !== null) {
        const staff = await User.findOne({ _id: staffId, role: "staff", active: { $ne: false } }).select("name");
        if (!staff) throw new AppError(400, "Selected staff member does not exist");
        staffName = staff.name;
      }
      c.assignedTo = staffId;
      log(staffId ? `Assigned to ${staffName}` : "Unassigned");
      if (staffId && c.status === "Open") {
        c.status = "Assigned";
        log("Status changed to Assigned");
      }
    }
  }

  let priorityChanged = null;
  if (priority !== undefined && priority !== c.priority) {
    if (role !== "admin") throw new AppError(403, "Only administrators can change priority");
    priorityChanged = { from: c.priority, to: priority };
    c.priority = priority;
    log(`Priority changed to ${priority}`);
  }

  if (status !== undefined && status !== c.status) {
    c.status = status;
    log(`Status changed to ${status}`);
  }

  if (isDone(c.status) && !c.resolvedAt) c.resolvedAt = new Date();
  if (!isDone(c.status)) c.resolvedAt = null;

  await c.save();

  if (priorityChanged) {
    await logAudit({
      eventType: "override",
      complaintId: c._id,
      clusterId: c.clusterId ?? null,
      group: c.group || "General",
      actor: req.user,
      payload: {
        action: "priority_change",
        previous_priority: priorityChanged.from,
        new_priority: priorityChanged.to,
        reason: String(req.body?.reason || "Updated via complaint management").trim(),
        safety_flagged: Boolean(c.safetyFlagged),
      },
    });
    if (c.clusterId) {
      await recomputeCluster(c.clusterId, { actor: req.user, reason: "priority_changed", writeAudit: true });
    }
  }

  res.json(await detail(await Complaint.findById(c._id), req.user));
}

// POST /complaints/:id/comments  { text, internal }
export async function addComment(req, res) {
  const c = await findVisible(req.params.id, req.user);
  const text = String(req.body?.text ?? "").trim();
  if (!text) throw new AppError(400, "Comment cannot be empty");
  if (text.length > 2000) throw new AppError(400, "Comment must be 2000 characters or fewer");

  // $push is atomic, so simultaneous comments from different people are never lost or rejected.
  await Complaint.updateOne(
    { _id: c._id },
    {
      $push: {
        comments: {
          _id: await nextId("comments"),
          author: req.user._id,
          authorName: req.user.name,
          role: req.user.role,
          text,
          internal: req.user.role === "user" ? false : Boolean(req.body?.internal), // requesters can't post internal notes
          createdAt: new Date(),
        },
      },
    }
  );
  res.status(201).json(await detail(await findVisible(c._id, req.user), req.user));
}

// GET /attachments/:cid/:filename?t=<signed token>   (token issued by serializeComplaint)
export async function downloadAttachment(req, res) {
  let payload;
  try {
    payload = jwt.verify(String(req.query.t || ""), env.JWT_SECRET);
  } catch {
    throw new AppError(401, "This download link has expired. Reload the complaint and try again.");
  }
  const { cid, filename } = req.params;
  if (String(payload.cid) !== cid || payload.f !== filename) throw new AppError(403, "Invalid download link");

  const c = await Complaint.findById(Number(cid)).select("attachments");
  const file = c?.attachments.find((a) => a.filename === filename);
  if (!file) throw new AppError(404, "Attachment not found");

  // Path comes from the database record, never from the request.
  res.download(path.join(env.UPLOAD_DIR, file.filename), file.name);
}
