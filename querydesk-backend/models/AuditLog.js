import mongoose from "mongoose";

const { Schema } = mongoose;

export const AUDIT_EVENT_TYPES = [
  "score_computed",
  "override",
  "cluster_created",
  "cluster_updated",
  "cluster_confirmed",
  "cluster_split",
];

// Immutable append-only log for offline replay in H1/H2/H3 experiments (Section 7 bullet 4).
const auditLogSchema = new Schema(
  {
    eventType: { type: String, enum: AUDIT_EVENT_TYPES, required: true, index: true },
    complaintId: { type: Number, ref: "Complaint", default: null, index: true },
    clusterId: { type: Number, ref: "DuplicateCluster", default: null, index: true },
    group: { type: String, default: null, index: true },
    actorId: { type: Number, ref: "User", default: null },
    actorName: { type: String, default: "system" },
    actorRole: { type: String, default: "system" },
    payload: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ eventType: 1, createdAt: -1 });

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
