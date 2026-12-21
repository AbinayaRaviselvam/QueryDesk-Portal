import { Router } from "express";
import { protect, authorize } from "../middleware/auth.js";
import {
  listClusters,
  getCluster,
  confirmCluster,
  splitCluster,
  getPropensityReport,
  getAuditLogs,
} from "../controllers/clusterController.js";
import {
  getResearchTrace,
  getComplaintResearchTrace,
  runResearchValidation,
} from "../controllers/researchController.js";

const router = Router();
const staffOrAdmin = [protect, authorize("staff", "admin")];

router.get("/clusters", ...staffOrAdmin, listClusters);
router.get("/clusters/:id", ...staffOrAdmin, getCluster);
router.post("/clusters/:id/confirm", ...staffOrAdmin, confirmCluster);
router.post("/clusters/:id/split", ...staffOrAdmin, splitCluster);

router.get("/hdps/propensity", ...staffOrAdmin, getPropensityReport);
router.get("/hdps/audit-logs", ...staffOrAdmin, getAuditLogs);

router.get("/hdps/research/trace", ...staffOrAdmin, getResearchTrace);
router.get("/hdps/research/trace/:id", ...staffOrAdmin, getComplaintResearchTrace);
router.post("/hdps/research/validate", ...staffOrAdmin, runResearchValidation);

export default router;
