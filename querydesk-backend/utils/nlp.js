// Keyword-based category / priority detection and duplicate check (same rules as the frontend demo).
const CATEGORY_KEYWORDS = {
  Hostel: ["hostel", "room", "warden", "bed", "water", "bathroom", "fan"],
  Mess: ["mess", "food", "canteen", "meal", "dinner", "lunch", "breakfast", "hygiene", "kitchen"],
  Lab: ["lab", "computer", "system", "projector", "equipment", "software"],
  Transport: ["bus", "transport", "route", "driver", "van"],
  Academic: ["exam", "class", "faculty", "timetable", "marks", "syllabus", "attendance", "assessment"],
  Infrastructure: ["wifi", "wi-fi", "internet", "light", "streetlight", "road", "building", "lift", "roof", "ceiling", "gate"],
};
const CRITICAL_WORDS = ["fire", "shock", "danger", "harass", "injury", "unsafe", "gas leak"];
const HIGH_WORDS = ["leak", "no water", "urgent", "outage", "power cut", "broken", "exam"];
const LOW_WORDS = ["suggestion", "request", "improve", "minor", "slow"];

export function classify(text) {
  const t = text.toLowerCase();
  let category = "Other";
  let best = 0;
  for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS)) {
    const score = words.filter((w) => t.includes(w)).length;
    if (score > best) { category = cat; best = score; }
  }
  let priority = "Medium";
  if (CRITICAL_WORDS.some((w) => t.includes(w))) priority = "Critical";
  else if (HIGH_WORDS.some((w) => t.includes(w))) priority = "High";
  else if (LOW_WORDS.some((w) => t.includes(w))) priority = "Low";
  return { category, priority };
}

const wordSet = (s) => new Set(s.toLowerCase().split(/\W+/).filter((w) => w.length > 3));

export function similarity(a, b) {
  const na = String(a || "").trim().toLowerCase();
  const nb = String(b || "").trim().toLowerCase();
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const A = wordSet(na), B = wordSet(nb);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
}

export function isSafetyFlagged(text, priority) {
  const t = String(text || "").toLowerCase();
  return priority === "Critical" || CRITICAL_WORDS.some((w) => t.includes(w));
}

export function detectGroup(text, category) {
  const t = String(text || "").toLowerCase();
  // 1. Specific buildings & facilities first
  if (/block\s*a\b/.test(t)) return "Hostel Block A";
  if (/block\s*b\b/.test(t)) return "Hostel Block B";
  if (/block\s*c\b/.test(t)) return "Hostel Block C";
  if (t.includes("mess") || t.includes("canteen") || t.includes("kitchen")) return "Mess Hall";
  if (t.includes("library")) return "Library";
  if (t.includes("lab")) return "Lab Complex";
  if (t.includes("main block") || t.includes("seminar hall") || t.includes("auditorium")) return "Main Block";
  // 2. Specific operational services before generic words like "campus"
  if (/\b(bus|route|transport|van|driver)\b/.test(t)) return "Transport";
  if (/\b(exam|timetable|marks|class|syllabus|assessment)\b/.test(t)) return "Academic Block";
  // 3. Generic outdoor / campus-wide terms last
  if (/\b(gate|road|streetlight|campus)\b/.test(t)) return "Campus Grounds";

  const FALLBACK_BY_CATEGORY = {
    Hostel: "Hostel Block A",
    Mess: "Mess Hall",
    Lab: "Lab Complex",
    Transport: "Transport",
    Academic: "Academic Block",
    Infrastructure: "Campus Grounds",
    Other: "General",
  };
  return FALLBACK_BY_CATEGORY[category] || "General";
}

// Baseline single-report scope impact i_scope in [0, 1] from scope keywords.
export function estimateScopeImpact(text, category) {
  const t = String(text || "").toLowerCase();
  if (/\b(campus|entire|all students|all blocks|whole|everyone)\b/.test(t)) return 0.7;
  if (/\b(block|floor|hall|section|library|mess|kitchen|hostel|route|lab)\b/.test(t)) return 0.4;
  if (/\b(\d{2,})\s*(students|people|residents|users)\b/.test(t)) return 0.6;
  if (/\b(room\s*\d+|my |single)\b/.test(t)) return 0.15;
  if (category === "Infrastructure" || category === "Mess" || category === "Transport") return 0.35;
  return 0.25;
}
