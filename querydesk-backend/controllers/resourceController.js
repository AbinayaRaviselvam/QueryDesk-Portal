import { Resource } from "../models/Resource.js";
import { Booking } from "../models/Booking.js";
import { nextId } from "../models/Counter.js";
import { AppError } from "../middleware/error.js";
import { withLock } from "../utils/lock.js";

const bookingOut = (b) => ({
  id: b._id,
  resource_id: b.resource,
  user_id: b.user,
  start_time: b.startTime.toISOString(),
  end_time: b.endTime.toISOString(),
});

// GET /resources
export async function listResources(_req, res) {
  const list = await Resource.find().sort({ _id: 1 }).lean();
  res.json(list.map((r) => ({ id: r._id, name: r.name, type: r.type, location: r.location })));
}

// GET /bookings?resource_id=ID
export async function listBookings(req, res) {
  const resourceId = Number(req.query.resource_id);
  if (!Number.isInteger(resourceId)) throw new AppError(400, "resource_id is required");
  const list = await Booking.find({ resource: resourceId }).sort({ startTime: 1 }).lean();
  res.json(list.map(bookingOut));
}

// POST /bookings  { resource_id, start_time, end_time }
export async function createBooking(req, res) {
  const { resource_id, start_time, end_time } = req.body ?? {};
  const resourceId = Number(resource_id);
  const start = new Date(start_time);
  const end = new Date(end_time);

  if (!Number.isInteger(resourceId)) throw new AppError(400, "resource_id is required");
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new AppError(400, "Start and end time must be valid dates");
  if (!(end > start)) throw new AppError(400, "End time must be after start time");
  if (!(await Resource.exists({ _id: resourceId }))) throw new AppError(404, "Resource not found");

  // Check + insert must happen together, otherwise two people booking the same slot at the same
  // moment can both pass the clash check. The lock makes bookings for one resource run one at a time.
  const booking = await withLock(`resource:${resourceId}`, async () => {
    // Overlap rule: new_start < existing_end AND new_end > existing_start
    const clash = await Booking.exists({ resource: resourceId, startTime: { $lt: end }, endTime: { $gt: start } });
    if (clash) throw new AppError(409, "This slot clashes with an existing booking");

    return Booking.create({
      _id: await nextId("bookings"),
      resource: resourceId,
      user: req.user._id,
      startTime: start,
      endTime: end,
    });
  });
  res.status(201).json(bookingOut(booking));
}
