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

const complaintSchema = new Schema(
  {
    _id: Number,
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    category: { type: String, enum: CATEGORIES, required: true },
    priority: { type: String, enum: PRIORITIES, required: true },
    status: { type: String, enum: STATUSES, default: "Open" },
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

export const Complaint = mongoose.model("Complaint", complaintSchema);
