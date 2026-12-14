import { Router } from "express";
import { protect, authorize } from "../middleware/auth.js";
import { listStaff, getAnalytics } from "../controllers/adminController.js";
import { listUsers, createUser, updateUser } from "../controllers/userController.js";

const router = Router();
router.get("/staff", protect, authorize("admin", "staff"), listStaff);
router.get("/analytics", protect, authorize("admin"), getAnalytics);

// User management (admin only)
router.get("/admin/users", protect, authorize("admin"), listUsers);
router.post("/admin/users", protect, authorize("admin"), createUser);
router.patch("/admin/users/:id", protect, authorize("admin"), updateUser);
export default router;
