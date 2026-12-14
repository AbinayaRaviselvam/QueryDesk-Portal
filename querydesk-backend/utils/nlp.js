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
  const A = wordSet(a), B = wordSet(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
}
