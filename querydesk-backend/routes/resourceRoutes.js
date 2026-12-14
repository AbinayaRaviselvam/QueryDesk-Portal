import { Router } from "express";
import { protect } from "../middleware/auth.js";
import { listResources, listBookings, createBooking } from "../controllers/resourceController.js";

const router = Router();
router.get("/resources", protect, listResources);
router.get("/bookings", protect, listBookings);
router.post("/bookings", protect, createBooking);
export default router;
