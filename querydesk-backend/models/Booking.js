import mongoose from "mongoose";

const bookingSchema = new mongoose.Schema(
  {
    _id: Number,
    resource: { type: Number, ref: "Resource", required: true },
    user: { type: Number, ref: "User", required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
  },
  { timestamps: true }
);

bookingSchema.index({ resource: 1, startTime: 1, endTime: 1 });

export const Booking = mongoose.model("Booking", bookingSchema);
