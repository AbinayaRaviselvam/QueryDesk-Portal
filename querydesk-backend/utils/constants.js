// Keep in sync with src/utils/helpers.js in the frontend.
export const ROLES = ["user", "staff", "admin"];
export const STATUSES = ["Open", "Assigned", "In Progress", "Resolved", "Closed"];
export const PRIORITIES = ["Low", "Medium", "High", "Critical"];
export const CATEGORIES = ["Hostel", "Mess", "Lab", "Transport", "Academic", "Infrastructure", "Other"];
export const SLA_HOURS = { Critical: 8, High: 24, Medium: 72, Low: 120 };

export const isDone = (status) => status === "Resolved" || status === "Closed";
export const DONE_STATUSES = ["Resolved", "Closed"];
export const hoursBetween = (a, b) => (new Date(b) - new Date(a)) / 3600000;
