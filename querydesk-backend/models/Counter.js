import mongoose from "mongoose";

// Auto-increment counters so ids stay small integers (the frontend calls Number(id)).
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
export const Counter = mongoose.model("Counter", counterSchema);

export const nextId = async (name) =>
  (await Counter.findByIdAndUpdate(name, { $inc: { seq: 1 } }, { new: true, upsert: true })).seq;
