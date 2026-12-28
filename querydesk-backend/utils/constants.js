// Keep in sync with src/utils/helpers.js in the frontend.
export const ROLES = ["user", "staff", "admin"];
export const STATUSES = ["Open", "Assigned", "In Progress", "Resolved", "Closed"];
export const PRIORITIES = ["Low", "Medium", "High", "Critical"];
export const CATEGORIES = ["Hostel", "Mess", "Lab", "Transport", "Academic", "Infrastructure", "Other"];
export const GROUPS = [
  "Hostel Block A",
  "Hostel Block B",
  "Hostel Block C",
  "Mess Hall",
  "Lab Complex",
  "Library",
  "Main Block",
  "Academic Block",
  "Transport",
  "Campus Grounds",
  "General",
];
export const CLUSTER_STATUSES = ["pending", "confirmed", "split"];
export const SLA_HOURS = { Critical: 8, High: 24, Medium: 72, Low: 120 };

// Selectable HDPS historical calibration modes (RAHC / CB-RAHC research extensions)
export const HDPS_MODES = {
  BASELINE: "BASELINE_HDPS",
  RAHC: "RAHC_HDPS",
  CONTROLLED_RAHC: "CONTROLLED_RAHC_HDPS",
};

// Provisional experimental defaults for Controlled & Bounded RAHC-HDPS (CB-RAHC-HDPS).
// These are NOT scientifically optimized parameters; BASELINE_HDPS remains the production default.
export const CONTROLLED_RAHC_ALPHA = 0.5;
export const CONTROLLED_RAHC_MAX_MULTIPLIER = 2;

export const CONTROLLED_RAHC_CONFIG = {
  alpha:
    process.env.CONTROLLED_RAHC_ALPHA !== undefined && process.env.CONTROLLED_RAHC_ALPHA !== ""
      ? Number(process.env.CONTROLLED_RAHC_ALPHA)
      : CONTROLLED_RAHC_ALPHA,
  maxMultiplier:
    process.env.CONTROLLED_RAHC_MAX_MULTIPLIER !== undefined && process.env.CONTROLLED_RAHC_MAX_MULTIPLIER !== ""
      ? Number(process.env.CONTROLLED_RAHC_MAX_MULTIPLIER)
      : CONTROLLED_RAHC_MAX_MULTIPLIER,
};

// HDPS Propensity-Calibrated Collective Impact defaults (Section 3 of proposal)
export const HDPS_CONFIG = {
  DEFAULT_MODE:
    process.env.HDPS_MODE === HDPS_MODES.RAHC
      ? HDPS_MODES.RAHC
      : process.env.HDPS_MODE === HDPS_MODES.CONTROLLED_RAHC
      ? HDPS_MODES.CONTROLLED_RAHC
      : HDPS_MODES.BASELINE,
  CONTROLLED_RAHC: { ...CONTROLLED_RAHC_CONFIG },
  TAU_HOURS: Number(process.env.HDPS_TAU_HOURS) || 24,
  PRIOR_K: Number(process.env.HDPS_PRIOR_K) || 5,
  CONFIDENCE_KC: Number(process.env.HDPS_CONFIDENCE_KC) || 2,
  D_MAX: Number(process.env.HDPS_D_MAX) || 16,
  AGING_LAMBDA: Number(process.env.HDPS_AGING_LAMBDA) || 0.35,
  SIM_LINK_THRESHOLD: Number(process.env.HDPS_SIM_THRESHOLD) || 0.5,
  REVIEW_IMPACT_THRESHOLD: Number(process.env.HDPS_REVIEW_IMPACT) || 0.45,
  REVIEW_CONFIDENCE_THRESHOLD: Number(process.env.HDPS_REVIEW_CONFIDENCE) || 0.65,
  MIN_GROUP_PRIORITY_FLOOR: "Low",
  SAFETY_PRIORITY_FLOOR: "Critical",
  SAFETY_SCORE_FLOOR: 0.85,
  AHP_WEIGHTS: {
    severity: 0.45,
    urgency: 0.25,
    impact: 0.30,
  },
  PRIORITY_SCORES: { Low: 0.2, Medium: 0.5, High: 0.78, Critical: 1.0 },
  LEVEL_THRESHOLDS: { Critical: 0.8, High: 0.55, Medium: 0.3, Low: 0 },
};

export const isDone = (status) => status === "Resolved" || status === "Closed";
export const DONE_STATUSES = ["Resolved", "Closed"];
export const hoursBetween = (a, b) => (new Date(b) - new Date(a)) / 3600000;
