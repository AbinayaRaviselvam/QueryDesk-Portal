import mongoose from "mongoose";
import { STATUSES, PRIORITIES, CATEGORIES } from "../utils/constants.js";

const { Schema } = mongoose;

const attachmentSchema = new Schema(
  { filename: String, name: String, size: Number, type: String },
  { _id: false }
);

const commentSchema = new Schema({
  _id: Number,
  author: { type: Number, ref: "User", required: true },
  authorName: String,
  role: String,
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  internal: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

const historySchema = new Schema(
  { label: String, by: String, at: { type: Date, default: Date.now } },
  { _id: false }
);

const copyScoreSchema = new Schema(
  {
    a: Number,
    b: Number,
    sim: Number,
    timeDiffHours: Number,
    score: Number,
  },
  { _id: false }
);

const hdpsSnapshotSchema = new Schema(
  {
    n: { type: Number, default: 1 },
    meanRho: { type: Number, default: 0 },
    nEff: { type: Number, default: 1 },
    group: { type: String, default: "General" },
    bG: { type: Number, default: 1 },
    yG: { type: Number, default: null },
    mG: { type: Number, default: 0 },
    yBar: { type: Number, default: 1 },
    coldStart: { type: Boolean, default: true },
    nCal: { type: Number, default: 1 },
    iCrowd: { type: Number, default: 0 },
    iScope: { type: Number, default: 0.25 },
    evidenceConfidence: { type: Number, default: 0.3333 },
    impactScore: { type: Number, default: 0.25 },
    impactContribution: { type: Number, default: 0.075 },
    baseScore: { type: Number, default: 0.5 },
    agedScore: { type: Number, default: 0.5 },
    priorityLevel: { type: String, enum: PRIORITIES, default: "Medium" },
    slaHours: { type: Number, default: 72 },
    safetyFlagged: { type: Boolean, default: false },
    needsReview: { type: Boolean, default: false },
    reviewReason: { type: String, default: null },
    explanation: { type: String, default: "" },
    copyScores: [copyScoreSchema],
    scoredAt: { type: Date, default: null },
  },
  { _id: false }
);

const scoreOverrideSchema = new Schema(
  {
    active: { type: Boolean, default: false },
    priority: { type: String, enum: [...PRIORITIES, null], default: null },
    score: { type: Number, default: null },
    reason: { type: String, trim: true, maxlength: 1000, default: "" },
    byId: { type: Number, ref: "User", default: null },
    byName: { type: String, default: null },
    at: { type: Date, default: null },
  },
  { _id: false }
);

const complaintSchema = new Schema(
  {
    _id: Number,
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    category: { type: String, enum: CATEGORIES, required: true },
    priority: { type: String, enum: PRIORITIES, required: true },
    status: { type: String, enum: STATUSES, default: "Open" },
    group: { type: String, default: "General", index: true },
    clusterId: { type: Number, ref: "DuplicateCluster", default: null, index: true },
    safetyFlagged: { type: Boolean, default: false, index: true },
    scopeImpact: { type: Number, default: 0.25, min: 0, max: 1 },
    hdps: { type: hdpsSnapshotSchema, default: () => ({}) },
    scoreOverride: { type: scoreOverrideSchema, default: () => ({ active: false }) },
    migrationMeta: { type: Schema.Types.Mixed, default: null },
    user: { type: Number, ref: "User", required: true, index: true },
    assignedTo: { type: Number, ref: "User", default: null, index: true },
    attachments: [attachmentSchema],
    comments: [commentSchema],
    history: [historySchema],
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

complaintSchema.index({ createdAt: -1 });
complaintSchema.index({ category: 1, status: 1 });
complaintSchema.index({ group: 1, status: 1 });

export const Complaint = mongoose.model("Complaint", complaintSchema);
