import mongoose from "mongoose";
import { CATEGORIES, CLUSTER_STATUSES } from "../utils/constants.js";

const { Schema } = mongoose;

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

const reporterEntrySchema = new Schema(
  {
    complaintId: Number,
    userId: { type: Number, ref: "User" },
    submittedAt: Date,
  },
  { _id: false }
);

const duplicateClusterSchema = new Schema(
  {
    _id: Number,
    category: { type: String, enum: CATEGORIES, required: true, index: true },
    group: { type: String, default: "General", index: true },
    label: { type: String, trim: true, maxlength: 200, default: "" },
    memberComplaintIds: [{ type: Number, ref: "Complaint" }],
    reporterList: [reporterEntrySchema],
    copyScores: [copyScoreSchema],
    n: { type: Number, default: 1 },
    meanRho: { type: Number, default: 0 },
    nEff: { type: Number, default: 1 },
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
    needsReview: { type: Boolean, default: false, index: true },
    reviewReason: { type: String, default: null },
    explanation: { type: String, default: "" },
    // Staff verification status: confirmed clusters supply verified data for estimating y_g
    status: { type: String, enum: CLUSTER_STATUSES, default: "pending", index: true },
    verified: { type: Boolean, default: false, index: true },
    verifiedBy: { type: Number, ref: "User", default: null },
    verifiedByName: { type: String, default: null },
    verifiedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 1000, default: "" },
    splitFromClusterId: { type: Number, default: null },
    splitIntoClusterIds: [{ type: Number }],
  },
  { timestamps: true }
);

duplicateClusterSchema.index({ status: 1, group: 1 });
duplicateClusterSchema.index({ category: 1, group: 1, status: 1 });

export const DuplicateCluster = mongoose.model("DuplicateCluster", duplicateClusterSchema);
