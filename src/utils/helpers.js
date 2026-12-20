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

// Target resolution time in hours for each priority (used for SLA tracking)
export const SLA_HOURS = { Critical: 8, High: 24, Medium: 72, Low: 120 };

export const isDone = (status) => status === "Resolved" || status === "Closed";
export const slug = (s) => s.toLowerCase().replace(/\s+/g, "-");

export const hoursBetween = (a, b) => (new Date(b) - new Date(a)) / 3600000;

export const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });

export const fmtDateTime = (iso) =>
  new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export const fmtDuration = (hours) => {
  if (hours === null || hours === undefined || Number.isNaN(hours)) return "-";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) {
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  return `${(hours / 24).toFixed(1)} days`;
};

export const fmtSize = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
};

export const initials = (name = "") =>
  name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

export const firstName = (name = "") => name.split(" ")[0];
