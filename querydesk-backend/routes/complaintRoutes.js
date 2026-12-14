import { Router } from "express";
import { protect, authorize } from "../middleware/auth.js";
import { upload, MAX_FILES } from "../config/upload.js";
import {
  listComplaints, getComplaint, createComplaint, updateComplaint, addComment,
} from "../controllers/complaintController.js";

const router = Router();
router.use(protect);

router.get("/", listComplaints);
// Staff handle assigned work; they do not raise complaints.
router.post("/", authorize("user", "admin"), upload.array("files", MAX_FILES), createComplaint);
router.get("/:id", getComplaint);
router.patch("/:id", updateComplaint);
router.post("/:id/comments", addComment);

export default router;