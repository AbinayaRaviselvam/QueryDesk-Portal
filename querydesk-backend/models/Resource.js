import mongoose from "mongoose";

const resourceSchema = new mongoose.Schema({
  _id: Number,
  name: { type: String, required: true, trim: true },
  type: { type: String, required: true, trim: true },
  location: { type: String, trim: true },
});

export const Resource = mongoose.model("Resource", resourceSchema);
