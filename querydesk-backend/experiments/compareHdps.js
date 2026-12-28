/**
 * Standalone in-memory synthetic research experiment:
 *   Reliability-Aware Historical Calibration (RAHC-HDPS) vs BASELINE_HDPS
 *
 * - Runs completely in-memory with zero MongoDB connection.
 * - Deterministic Mulberry32 PRNG with fixed seed.
 * - Reuses production functions from ../utils/hdps.js directly.
 * - Produces CSV, JSON, Markdown summary, and 5 standalone SVG figures.
 *
 * Note:
 *   Lexical-temporal scores are treated strictly as a report-dependence proxy,
 *   and historical means are treated strictly as a calibration proxy — NOT as
 *   true underreporting probabilities or proof of malicious coordination.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { HDPS_CONFIG, HDPS_MODES } from "../utils/constants.js";
import {
  computeHistoricalPropensityStats,
  compareHdpsModes,
  scoreAblationVariant,
} from "../utils/hdps.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUT_DIR = path.join(__dirname, "results");
const SEED = 20261228;
const EVALUATION_TIME = new Date("2026-12-28T12:00:00.000Z");

const ABLATION_VARIANTS = [
  "M1_raw_no_calib",
  "M2_neff_only",
  "M3_raw_propensity_only",
  "M4_baseline_hdps",
  "M5_rahc_hdps",
];

// Deterministic Mulberry32 PRNG
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hoursBefore = (baseDate, hours) => new Date(baseDate.getTime() - hours * 3600000);
const round = (x, d = 6) => (Number.isFinite(x) ? Number(x.toFixed(d)) : 0);

// Vocabulary banks designed to produce genuinely disjoint word sets (length > 3) for independent reports
const INDEPENDENT_TITLES = [
  "Damaged overhead faucet dripping continuously",
  "Broken window latch rattling overnight",
  "Flickering ballast inside corridor ceiling",
  "Choked drainage grate pooling rainwater",
  "Cracked ceramic tile near stairwell",
  "Loose wooden wardrobe hinge swinging",
  "Rusted iron balcony railing flaking",
  "Blocked ventilation exhaust humming loudly",
  "Missing rubber stopper beneath entrance",
  "Unsteady study desk wobble issue",
  "Peeled plaster patch above doorway",
  "Jammed brass padlock seizing locker",
  "Burnt electrical socket smelling acrid",
  "Warped plywood shutter sticking tightly",
  "Torn mosquito netting allowing insects",
  "Clogged sink trap overflowing steadily",
  "Squeaking ceiling blade vibrating harshly",
  "Scratched whiteboard surface smudging ink",
  "Faulty biometric scanner rejecting cards",
  "Shattered acrylic switchplate exposing wiring",
  "Sunken concrete slab collecting sludge",
  "Dimmed halogen tube casting shadows",
  "Snapped curtain pulley dropping drapes",
  "Seeping terrace joint staining wall",
];

const INDEPENDENT_BODIES = [
  "First alcove beside northern stairway requires maintenance crew inspection.",
  "Second section facing eastern courtyard shows visible mechanical fatigue.",
  "Third chamber adjacent southern vestibule needs replacement hardware soon.",
  "Fourth cubicle opposite western landing experiences repeated disturbance.",
  "Fifth compartment near central atrium warrants prompt technical attention.",
  "Sixth annex behind cafeteria passage poses inconvenience for occupants.",
  "Seventh cubicle flanking library walkway deteriorated after recent monsoon.",
  "Eighth gallery overlooking sports ground exhibits structural loosening.",
  "Ninth chamber below rooftop tank remains unusable since yesterday.",
  "Tenth unit along perimeter fence requires durable corrective servicing.",
  "Eleventh bay across parking apron creates persistent operational friction.",
  "Twelfth suite touching laundry porch needs fastener tightening immediately.",
  "Thirteenth zone beside transformer shed exhibits noticeable heat buildup.",
  "Fourteenth recess facing garden pathway shows steady material wear.",
  "Fifteenth alcove adjoining elevator lobby produces harsh metallic rattle.",
  "Sixteenth closet beneath mezzanine deck retains unpleasant dampness.",
  "Seventeenth corner beside vending alcove hampers routine evening access.",
  "Eighteenth niche overlooking cycle stand needs sealant reapplication.",
  "Nineteenth booth near security cabin repeatedly fails startup sequence.",
  "Twentieth station beside lecture foyer lacks protective plastic casing.",
];

const COORD_TEMPLATES = [
  "Urgent water supply outage in Hostel Block A since morning please restore immediately",
  "Urgent water supply outage in Hostel Block A since morning restore water immediately",
  "Water supply outage in Hostel Block A since morning please restore immediately",
  "Urgent water supply outage Hostel Block A since morning please restore now",
  "Urgent water supply outage in Hostel Block A restore water supply immediately",
];

const REPEATED_TEXT = {
  title: "Severe water leakage flooding Hostel Block A corridor floor",
  description: "Severe water leakage flooding Hostel Block A corridor floor please send plumber urgently",
};

function buildIndependentReports({ prefix, group, category, count, rng, baseDate, spreadHours = 220, priority = "Medium", scopeImpact = 0.35 }) {
  const reports = [];
  for (let i = 0; i < count; i++) {
    const title = INDEPENDENT_TITLES[i % INDEPENDENT_TITLES.length];
    const desc = INDEPENDENT_BODIES[i % INDEPENDENT_BODIES.length];
    const ageHours = 6 + i * (spreadHours / Math.max(1, count)) + rng() * 2;
    reports.push({
      _id: `${prefix}_${i + 1}`,
      user: `indep_user_${prefix}_${i + 1}`,
      title,
      description: desc,
      group,
      category,
      priority,
      scopeImpact,
      safetyFlagged: false,
      createdAt: hoursBefore(baseDate, ageHours),
    });
  }
  return reports;
}

function buildCoordinatedReports({ prefix, group, category, count, rng, baseDate, windowHours = 2.0, priority = "Medium", scopeImpact = 0.35 }) {
  const reports = [];
  for (let i = 0; i < count; i++) {
    const tpl = COORD_TEMPLATES[i % COORD_TEMPLATES.length];
    const ageHours = 1.0 + rng() * windowHours;
    reports.push({
      _id: `${prefix}_${i + 1}`,
      user: `coord_user_${prefix}_${i + 1}`,
      title: tpl,
      description: tpl,
      group,
      category,
      priority,
      scopeImpact,
      safetyFlagged: false,
      createdAt: hoursBefore(baseDate, ageHours),
    });
  }
  return reports;
}

function buildRepeatedReports({ prefix, group, category, count, rng, baseDate, windowMinutes = 15, priority = "Medium", scopeImpact = 0.35 }) {
  const reports = [];
  for (let i = 0; i < count; i++) {
    const ageHours = 0.5 + (rng() * windowMinutes) / 60;
    reports.push({
      _id: `${prefix}_${i + 1}`,
      user: `repeat_user_${prefix}_${(i % 3) + 1}`,
      title: REPEATED_TEXT.title,
      description: REPEATED_TEXT.description,
      group,
      category,
      priority,
      scopeImpact,
      safetyFlagged: false,
      createdAt: hoursBefore(baseDate, ageHours),
    });
  }
  return reports;
}

/**
 * Build in-memory verified historical clusters:
 *  - Hostel Block A: 6 clean verified clusters (mostly independent)
 *  - Lab Complex:    5 clean verified clusters (moderate size, low dependence)
 *  - Transport:      4 clean verified clusters (low activity, low dependence)
 *  - Mess Hall:      6 CONTAMINATED verified clusters (high raw counts driven by repetitive/coordinated reports)
 *  - Academic Block: 0 verified clusters (cold-start group)
 *
 * Also includes 1 unverified pending cluster and 1 post-cutoff cluster to demonstrate leakage guards.
 */
function buildHistoricalClusters(evalTime) {
  const makeDate = (daysAgo) => new Date(evalTime.getTime() - daysAgo * 86400000);
  return [
    // Hostel Block A (clean, low dependence)
    { _id: 101, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, meanRho: 0.06, nEff: 3.389831, verifiedAt: makeDate(40), createdAt: makeDate(41) },
    { _id: 102, group: "Hostel Block A", status: "confirmed", verified: true, n: 5, meanRho: 0.08, nEff: 3.787879, verifiedAt: makeDate(35), createdAt: makeDate(36) },
    { _id: 103, group: "Hostel Block A", status: "confirmed", verified: true, n: 3, meanRho: 0.04, nEff: 2.777778, verifiedAt: makeDate(30), createdAt: makeDate(31) },
    { _id: 104, group: "Hostel Block A", status: "confirmed", verified: true, n: 6, meanRho: 0.07, nEff: 4.444444, verifiedAt: makeDate(25), createdAt: makeDate(26) },
    { _id: 105, group: "Hostel Block A", status: "confirmed", verified: true, n: 4, meanRho: 0.05, nEff: 3.478261, verifiedAt: makeDate(20), createdAt: makeDate(21) },
    { _id: 106, group: "Hostel Block A", status: "confirmed", verified: true, n: 5, meanRho: 0.06, nEff: 4.032258, verifiedAt: makeDate(15), createdAt: makeDate(16) },

    // Lab Complex (clean, moderate)
    { _id: 201, group: "Lab Complex", status: "confirmed", verified: true, n: 3, meanRho: 0.05, nEff: 2.727273, verifiedAt: makeDate(38), createdAt: makeDate(39) },
    { _id: 202, group: "Lab Complex", status: "confirmed", verified: true, n: 4, meanRho: 0.06, nEff: 3.389831, verifiedAt: makeDate(32), createdAt: makeDate(33) },
    { _id: 203, group: "Lab Complex", status: "confirmed", verified: true, n: 2, meanRho: 0.03, nEff: 1.941748, verifiedAt: makeDate(26), createdAt: makeDate(27) },
    { _id: 204, group: "Lab Complex", status: "confirmed", verified: true, n: 4, meanRho: 0.04, nEff: 3.571429, verifiedAt: makeDate(19), createdAt: makeDate(20) },
    { _id: 205, group: "Lab Complex", status: "confirmed", verified: true, n: 3, meanRho: 0.07, nEff: 2.631579, verifiedAt: makeDate(12), createdAt: makeDate(13) },

    // Transport (clean, low reporting)
    { _id: 301, group: "Transport", status: "confirmed", verified: true, n: 2, meanRho: 0.02, nEff: 1.960784, verifiedAt: makeDate(34), createdAt: makeDate(35) },
    { _id: 302, group: "Transport", status: "confirmed", verified: true, n: 3, meanRho: 0.04, nEff: 2.777778, verifiedAt: makeDate(27), createdAt: makeDate(28) },
    { _id: 303, group: "Transport", status: "confirmed", verified: true, n: 2, meanRho: 0.05, nEff: 1.904762, verifiedAt: makeDate(18), createdAt: makeDate(19) },
    { _id: 304, group: "Transport", status: "confirmed", verified: true, n: 3, meanRho: 0.03, nEff: 2.830189, verifiedAt: makeDate(10), createdAt: makeDate(11) },

    // Mess Hall (CONTAMINATED history: coordinated / repetitive bursts inflated raw n)
    { _id: 401, group: "Mess Hall", status: "confirmed", verified: true, n: 16, meanRho: 0.88, nEff: 1.126761, verifiedAt: makeDate(37), createdAt: makeDate(38) },
    { _id: 402, group: "Mess Hall", status: "confirmed", verified: true, n: 18, meanRho: 0.91, nEff: 1.092896, verifiedAt: makeDate(31), createdAt: makeDate(32) },
    { _id: 403, group: "Mess Hall", status: "confirmed", verified: true, n: 14, meanRho: 0.85, nEff: 1.161826, verifiedAt: makeDate(24), createdAt: makeDate(25) },
    { _id: 404, group: "Mess Hall", status: "confirmed", verified: true, n: 15, meanRho: 0.89, nEff: 1.114413, verifiedAt: makeDate(17), createdAt: makeDate(18) },
    { _id: 405, group: "Mess Hall", status: "confirmed", verified: true, n: 12, meanRho: 0.82, nEff: 1.197605, verifiedAt: makeDate(11), createdAt: makeDate(12) },
    { _id: 406, group: "Mess Hall", status: "confirmed", verified: true, n: 15, meanRho: 0.90, nEff: 1.102941, verifiedAt: makeDate(6), createdAt: makeDate(7) },

    // Non-eligible control records (must be ignored by computeHistoricalPropensityStats)
    { _id: 901, group: "Academic Block", status: "pending", verified: false, n: 9, meanRho: 0.1, nEff: 5.0, verifiedAt: null, createdAt: makeDate(5) },
    { _id: 902, group: "Hostel Block A", status: "confirmed", verified: true, n: 30, meanRho: 0.95, nEff: 1.050788, verifiedAt: new Date(evalTime.getTime() + 86400000), createdAt: evalTime },
  ];
}

function buildScenarios(rng, evalTime) {
  const mkComplaint = (id, reports, extra = {}) => ({
    ...reports[0],
    _id: id,
    id,
    createdAt: hoursBefore(evalTime, 12), // Fixed complaint age across scenarios for clean comparability
    ...extra,
  });

  const repA = buildIndependentReports({ prefix: "A", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, spreadHours: 240 });
  const repB = buildIndependentReports({ prefix: "B", group: "Transport", category: "Transport", count: 5, rng, baseDate: evalTime, spreadHours: 120 });
  const repC = buildCoordinatedReports({ prefix: "C", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, windowHours: 2.0 });
  const repD = buildRepeatedReports({ prefix: "D", group: "Hostel Block A", category: "Hostel", count: 15, rng, baseDate: evalTime, windowMinutes: 15 });
  const repE = buildIndependentReports({ prefix: "E", group: "Lab Complex", category: "Lab", count: 20, rng, baseDate: evalTime, spreadHours: 260 });
  const repF = buildIndependentReports({ prefix: "F", group: "Mess Hall", category: "Mess", count: 8, rng, baseDate: evalTime, spreadHours: 180 });
  const repG = buildIndependentReports({ prefix: "G", group: "Academic Block", category: "Academic", count: 10, rng, baseDate: evalTime, spreadHours: 160 });
  const repH = buildIndependentReports({ prefix: "H", group: "Hostel Block A", category: "Hostel", count: 1, rng, baseDate: evalTime, spreadHours: 1 });

  return [
    { scenario: "A_normal_independent", label: "A: Normal Indep. (n=20)", description: "20 reports in clean Hostel Block A with disjoint text and spread timestamps (low dependence proxy).", complaint: mkComplaint("SC-A", repA), reports: repA },
    { scenario: "B_low_activity", label: "B: Low Activity (n=5)", description: "5 independent reports in low-volume Transport group.", complaint: mkComplaint("SC-B", repB), reports: repB },
    { scenario: "C_coordinated_reporting", label: "C: Coordinated (n=20)", description: "20 reports in Hostel Block A with high lexical overlap submitted within 2 hours.", complaint: mkComplaint("SC-C", repC), reports: repC },
    { scenario: "D_repeated_submissions", label: "D: Repeated Burst (n=15)", description: "15 near-identical verbatim reports submitted within 15 minutes.", complaint: mkComplaint("SC-D", repD), reports: repD },
    { scenario: "E_genuine_high_volume", label: "E: Genuine High-Vol (n=20)", description: "20 genuinely diverse reports from distinct reporters in Lab Complex.", complaint: mkComplaint("SC-E", repE), reports: repE },
    { scenario: "F_contaminated_history", label: "F: Contam. History (n=8)", description: "8 independent reports in Mess Hall whose verified history contains coordinated/repetitive bursts.", complaint: mkComplaint("SC-F", repF), reports: repF },
    { scenario: "G_cold_start_group", label: "G: Cold-Start (n=10)", description: "10 independent reports in Academic Block with m_g = 0 verified historical clusters.", complaint: mkComplaint("SC-G", repG), reports: repG },
    { scenario: "H_single_report", label: "H: Single Report (n=1)", description: "Single report verifying n_cal >= 1 floor and division-by-zero safety.", complaint: mkComplaint("SC-H", repH), reports: repH },
  ];
}

function assignRanks(rows, key) {
  const sorted = [...rows].sort((a, b) => b[key] - a[key] || a.scenario.localeCompare(b.scenario));
  const rankMap = new Map();
  sorted.forEach((r, idx) => rankMap.set(r.scenario, idx + 1));
  return rankMap;
}

const csvEscape = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function writeCsv(filePath, headers, rows) {
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(","));
  }
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}

function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderGroupedBarSvg({ title, subtitle, yLabel, yUnit, categories, series, width = 980, height = 460, yMaxOverride = null }) {
  const margin = { top: 76, right: 32, bottom: 112, left: 76 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const allVals = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const rawMax = yMaxOverride !== null ? yMaxOverride : Math.max(1, ...allVals) * 1.15;
  const yMax = rawMax > 0 ? rawMax : 1;
  const yTicks = 5;

  const groupW = plotW / categories.length;
  const barGap = 4;
  const innerW = groupW * 0.72;
  const barW = (innerW - barGap * (series.length - 1)) / series.length;

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:16px;font-weight:700}.subtitle{font-size:11.5px;fill:#475569}.axis{font-size:11px;fill:#334155}.val{font-size:9.5px;fill:#0f172a}.legend{font-size:11.5px;fill:#1e293b}</style>`,
    `<text x="${margin.left}" y="28" class="title">${xmlEscape(title)}</text>`,
    `<text x="${margin.left}" y="47" class="subtitle">${xmlEscape(subtitle)}</text>`,
  ];

  // Legend
  let lx = margin.left;
  for (const s of series) {
    parts.push(`<rect x="${lx}" y="56" width="12" height="12" rx="2" fill="${s.color}"/>`);
    parts.push(`<text x="${lx + 17}" y="66" class="legend">${xmlEscape(s.name)}</text>`);
    lx += 17 + s.name.length * 7.2 + 22;
  }

  // Horizontal grid + Y labels
  for (let i = 0; i <= yTicks; i++) {
    const val = (yMax * i) / yTicks;
    const y = margin.top + plotH - (val / yMax) * plotH;
    parts.push(`<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${margin.left + plotW}" y2="${y.toFixed(1)}" stroke="${i === 0 ? "#475569" : "#e2e8f0"}" stroke-width="${i === 0 ? 1.2 : 1}"/>`);
    const label = yMax <= 2 ? val.toFixed(2) : yMax <= 10 ? val.toFixed(1) : val.toFixed(0);
    parts.push(`<text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${label}</text>`);
  }

  // Y axis label
  const yAxisTitle = yUnit ? `${yLabel} (${yUnit})` : yLabel;
  parts.push(`<text x="20" y="${margin.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 20 ${margin.top + plotH / 2})" class="axis" font-weight="600">${xmlEscape(yAxisTitle)}</text>`);
  parts.push(`<line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);

  // Bars
  categories.forEach((cat, ci) => {
    const gx = margin.left + ci * groupW + (groupW - innerW) / 2;
    series.forEach((s, si) => {
      const val = Math.max(0, s.values[ci] ?? 0);
      const bh = (val / yMax) * plotH;
      const x = gx + si * (barW + barGap);
      const y = margin.top + plotH - bh;
      parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${s.color}"/>`);
      const formatted = yMax <= 2 ? val.toFixed(3) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
      parts.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(margin.top + 10, y - 4).toFixed(1)}" text-anchor="middle" class="val">${formatted}</text>`);
    });
    const cx = margin.left + ci * groupW + groupW / 2;
    parts.push(`<text x="${cx.toFixed(1)}" y="${margin.top + plotH + 18}" text-anchor="end" transform="rotate(-24 ${cx.toFixed(1)} ${margin.top + plotH + 18})" class="axis">${xmlEscape(cat)}</text>`);
  });

  parts.push(`</svg>`);
  return parts.join("\n") + "\n";
}

function renderLineChartSvg({ title, subtitle, xLabel, yLabel, yUnit, xValues, series, width = 940, height = 450 }) {
  const margin = { top: 76, right: 40, bottom: 68, left: 76 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const xMin = Math.min(...xValues);
  const xMax = Math.max(...xValues);
  const allVals = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const yMin = Math.min(0, ...allVals);
  const yMax = Math.max(0.5, ...allVals) * 1.12;
  const yTicks = 5;

  const sx = (x) => margin.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * plotW;
  const sy = (y) => margin.top + plotH - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:16px;font-weight:700}.subtitle{font-size:11.5px;fill:#475569}.axis{font-size:11px;fill:#334155}.val{font-size:9.5px;fill:#0f172a}.legend{font-size:11.5px;fill:#1e293b}</style>`,
    `<text x="${margin.left}" y="28" class="title">${xmlEscape(title)}</text>`,
    `<text x="${margin.left}" y="47" class="subtitle">${xmlEscape(subtitle)}</text>`,
  ];

  // Legend
  let lx = margin.left;
  for (const s of series) {
    parts.push(`<line x1="${lx}" y1="62" x2="${lx + 20}" y2="62" stroke="${s.color}" stroke-width="2.6" stroke-dasharray="${s.dash || ""}"/>`);
    parts.push(`<circle cx="${lx + 10}" cy="62" r="3.5" fill="${s.color}"/>`);
    parts.push(`<text x="${lx + 26}" y="66" class="legend">${xmlEscape(s.name)}</text>`);
    lx += 26 + s.name.length * 7.2 + 24;
  }

  // Y grid
  for (let i = 0; i <= yTicks; i++) {
    const val = yMin + ((yMax - yMin) * i) / yTicks;
    const y = sy(val);
    parts.push(`<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${margin.left + plotW}" y2="${y.toFixed(1)}" stroke="${Math.abs(val) < 1e-6 ? "#475569" : "#e2e8f0"}" stroke-width="1"/>`);
    parts.push(`<text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${val.toFixed(2)}</text>`);
  }

  // X ticks
  for (const xv of xValues) {
    const x = sx(xv);
    parts.push(`<line x1="${x.toFixed(1)}" y1="${margin.top}" x2="${x.toFixed(1)}" y2="${margin.top + plotH}" stroke="#f1f5f9" stroke-width="1"/>`);
    parts.push(`<text x="${x.toFixed(1)}" y="${margin.top + plotH + 18}" text-anchor="middle" class="axis">${xv}</text>`);
  }

  // Axes
  parts.push(`<line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);
  parts.push(`<line x1="${margin.left}" y1="${margin.top + plotH}" x2="${margin.left + plotW}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);
  parts.push(`<text x="${margin.left + plotW / 2}" y="${height - 16}" text-anchor="middle" class="axis" font-weight="600">${xmlEscape(xLabel)}</text>`);
  parts.push(`<text x="20" y="${margin.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 20 ${margin.top + plotH / 2})" class="axis" font-weight="600">${xmlEscape(yUnit ? `${yLabel} (${yUnit})` : yLabel)}</text>`);

  // Series lines + points
  for (const s of series) {
    const pts = xValues.map((xv, i) => `${sx(xv).toFixed(1)},${sy(s.values[i]).toFixed(1)}`).join(" ");
    parts.push(`<polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-dasharray="${s.dash || ""}" points="${pts}"/>`);
    xValues.forEach((xv, i) => {
      const cx = sx(xv);
      const cy = sy(s.values[i]);
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.8" fill="${s.color}" stroke="#ffffff" stroke-width="1"/>`);
    });
  }

  parts.push(`</svg>`);
  return parts.join("\n") + "\n";
}

export function runComparisonExperiment({ writeOutputs = true, outDir = DEFAULT_OUT_DIR, seed = SEED } = {}) {
  const rng = createRng(seed);
  const historicalClusters = buildHistoricalClusters(EVALUATION_TIME);

  // Strict chronological cutoff at EVALUATION_TIME (excludes post-cutoff cluster #902 and pending #901)
  const groupStats = computeHistoricalPropensityStats(historicalClusters, {
    cutoffDate: EVALUATION_TIME,
    priorK: HDPS_CONFIG.PRIOR_K,
    tauHours: HDPS_CONFIG.TAU_HOURS,
  });

  const scenarios = buildScenarios(rng, EVALUATION_TIME);
  const comparisonRows = [];
  const ablationRows = [];

  for (const sc of scenarios) {
    const t0 = performance.now();
    const cmp = compareHdpsModes({
      complaint: sc.complaint,
      reports: sc.reports,
      groupStats,
      now: EVALUATION_TIME,
      config: HDPS_CONFIG,
    });
    const elapsedMs = round(performance.now() - t0, 4);

    comparisonRows.push({
      scenario: sc.scenario,
      label: sc.label,
      description: sc.description,
      complaint_id: cmp.complaint_id,
      group: cmp.group,
      raw_report_count: cmp.raw_report_count,
      mean_dependence_score: cmp.mean_dependence_score,
      effective_report_count: cmp.effective_report_count,
      historical_cluster_count: cmp.historical_cluster_count,
      baseline_group_historical_mean: cmp.baseline_group_historical_mean,
      proposed_effective_historical_mean: cmp.proposed_effective_historical_mean,
      baseline_campus_historical_mean: cmp.baseline_campus_historical_mean,
      proposed_campus_effective_mean: cmp.proposed_campus_effective_mean,
      baseline_propensity: cmp.baseline_propensity,
      proposed_propensity: cmp.proposed_propensity,
      baseline_calibrated_count: cmp.baseline_calibrated_count,
      proposed_calibrated_count: cmp.proposed_calibrated_count,
      baseline_impact_score: cmp.baseline_impact_score,
      proposed_impact_score: cmp.proposed_impact_score,
      baseline_final_priority_score: cmp.baseline_final_priority_score,
      proposed_final_priority_score: cmp.proposed_final_priority_score,
      baseline_priority_level: cmp.baseline_priority_level,
      proposed_priority_level: cmp.proposed_priority_level,
      score_diff: cmp.score_diff,
      pct_change: cmp.pct_change,
      processing_time_ms: elapsedMs,
    });

    for (const variant of ABLATION_VARIANTS) {
      const ab = scoreAblationVariant({
        variant,
        complaint: sc.complaint,
        reports: sc.reports,
        groupStats,
        now: EVALUATION_TIME,
        config: HDPS_CONFIG,
      });
      ablationRows.push({
        scenario: sc.scenario,
        group: cmp.group,
        variant,
        n: ab.n,
        mean_rho: ab.meanRho,
        n_eff: ab.nEff,
        n_input: ab.nInput,
        b_g_input: ab.bGInput,
        n_cal: ab.nCal,
        i_crowd: ab.iCrowd,
        evidence_confidence: ab.evidenceConfidence,
        impact_score: ab.impactScore,
        base_score: ab.baseScore,
        aged_score: ab.agedScore,
        priority_level: ab.priorityLevel,
      });
    }
  }

  // Assign relative priority rankings (1 = highest priority score)
  const baseRanks = assignRanks(comparisonRows, "baseline_final_priority_score");
  const rahcRanks = assignRanks(comparisonRows, "proposed_final_priority_score");
  for (const row of comparisonRows) {
    row.baseline_rank = baseRanks.get(row.scenario);
    row.rahc_rank = rahcRanks.get(row.scenario);
    row.rank_change = row.baseline_rank - row.rahc_rank; // positive = moved up in priority
  }

  // Coordination escalation sweep: adding dependent reports (n = 1..20)
  const sweepCounts = [1, 2, 4, 8, 12, 16, 20];
  const sweepRng = createRng(seed + 77);
  const fullCoordinatedPool = buildCoordinatedReports({
    prefix: "SWEEP",
    group: "Hostel Block A",
    category: "Hostel",
    count: 20,
    rng: sweepRng,
    baseDate: EVALUATION_TIME,
    windowHours: 1.5,
  });
  const sweepRows = [];
  let baseAt1 = null;
  let rahcAt1 = null;
  let m1At1 = null;
  for (const n of sweepCounts) {
    const subset = fullCoordinatedPool.slice(0, n);
    const complaint = { ...subset[0], _id: `SWEEP-${n}`, createdAt: hoursBefore(EVALUATION_TIME, 12) };
    const cmp = compareHdpsModes({ complaint, reports: subset, groupStats, now: EVALUATION_TIME, config: HDPS_CONFIG });
    const m1 = scoreAblationVariant({ variant: "M1_raw_no_calib", complaint, reports: subset, groupStats, now: EVALUATION_TIME, config: HDPS_CONFIG });
    if (n === 1) {
      baseAt1 = cmp.baseline_final_priority_score;
      rahcAt1 = cmp.proposed_final_priority_score;
      m1At1 = m1.agedScore;
    }
    sweepRows.push({
      n_reports: n,
      mean_rho: cmp.mean_dependence_score,
      n_eff: cmp.effective_report_count,
      m1_raw_aged_score: m1.agedScore,
      m1_inflation_from_n1: round(m1.agedScore - m1At1, 6),
      baseline_aged_score: cmp.baseline_final_priority_score,
      baseline_inflation_from_n1: round(cmp.baseline_final_priority_score - baseAt1, 6),
      rahc_aged_score: cmp.proposed_final_priority_score,
      rahc_inflation_from_n1: round(cmp.proposed_final_priority_score - rahcAt1, 6),
      score_diff_rahc_minus_base: cmp.score_diff,
    });
  }

  const output = {
    experiment: "RAHC_HDPS_vs_BASELINE_HDPS_in_memory",
    seed,
    evaluation_time: EVALUATION_TIME.toISOString(),
    config: {
      tau_hours: HDPS_CONFIG.TAU_HOURS,
      prior_k: HDPS_CONFIG.PRIOR_K,
      confidence_kc: HDPS_CONFIG.CONFIDENCE_KC,
      d_max: HDPS_CONFIG.D_MAX,
      aging_lambda: HDPS_CONFIG.AGING_LAMBDA,
      ahp_weights: HDPS_CONFIG.AHP_WEIGHTS,
      safety_score_floor: HDPS_CONFIG.SAFETY_SCORE_FLOOR,
    },
    methodology_disclosure: {
      data_source: "Synthetic in-memory JavaScript objects (no MongoDB connection).",
      dependence_proxy: "mean_rho is a lexical-temporal report-dependence proxy, not proof of malicious coordination.",
      calibration_proxy: "b_g and b_g* are historical calibration proxies, not true reporting or underreporting probabilities.",
      excluded_metrics: "Fairness improvement, NDCG, accuracy, and underreporting correction are intentionally omitted because no ground-truth incident labels exist.",
    },
    historical_summary: groupStats,
    comparison: comparisonRows,
    ablation: ablationRows,
    coordination_escalation_sweep: sweepRows,
  };

  if (writeOutputs) {
    fs.mkdirSync(outDir, { recursive: true });

    fs.writeFileSync(path.join(outDir, "comparison_results.json"), JSON.stringify(output, null, 2) + "\n", "utf8");

    writeCsv(
      path.join(outDir, "comparison_table.csv"),
      [
        "scenario",
        "complaint_id",
        "group",
        "raw_report_count",
        "mean_dependence_score",
        "effective_report_count",
        "historical_cluster_count",
        "baseline_group_historical_mean",
        "proposed_effective_historical_mean",
        "baseline_campus_historical_mean",
        "proposed_campus_effective_mean",
        "baseline_propensity",
        "proposed_propensity",
        "baseline_calibrated_count",
        "proposed_calibrated_count",
        "baseline_impact_score",
        "proposed_impact_score",
        "baseline_final_priority_score",
        "proposed_final_priority_score",
        "baseline_priority_level",
        "proposed_priority_level",
        "score_diff",
        "pct_change",
        "baseline_rank",
        "rahc_rank",
        "rank_change",
        "processing_time_ms",
      ],
      comparisonRows
    );

    writeCsv(
      path.join(outDir, "ablation_table.csv"),
      [
        "scenario",
        "group",
        "variant",
        "n",
        "mean_rho",
        "n_eff",
        "n_input",
        "b_g_input",
        "n_cal",
        "i_crowd",
        "evidence_confidence",
        "impact_score",
        "base_score",
        "aged_score",
        "priority_level",
      ],
      ablationRows
    );

    writeCsv(
      path.join(outDir, "escalation_sweep.csv"),
      [
        "n_reports",
        "mean_rho",
        "n_eff",
        "m1_raw_aged_score",
        "m1_inflation_from_n1",
        "baseline_aged_score",
        "baseline_inflation_from_n1",
        "rahc_aged_score",
        "rahc_inflation_from_n1",
        "score_diff_rahc_minus_base",
      ],
      sweepRows
    );

    const shortLabels = comparisonRows.map((r) => r.label);

    fs.writeFileSync(
      path.join(outDir, "plot1_raw_vs_effective_count.svg"),
      renderGroupedBarSvg({
        title: "Plot 1: Raw Report Count (n) vs Effective Report Count (n_eff)",
        subtitle: `In-memory synthetic scenarios (seed=${seed}, tau=${HDPS_CONFIG.TAU_HOURS}h); dependence proxy discounts rapid similar reports.`,
        yLabel: "Report Count",
        yUnit: "reports",
        categories: shortLabels,
        series: [
          { name: "Raw Count (n)", color: "#64748b", values: comparisonRows.map((r) => r.raw_report_count) },
          { name: "Effective Count (n_eff)", color: "#2563eb", values: comparisonRows.map((r) => r.effective_report_count) },
        ],
      }),
      "utf8"
    );

    fs.writeFileSync(
      path.join(outDir, "plot2_baseline_vs_rahc_propensity.svg"),
      renderGroupedBarSvg({
        title: "Plot 2: Baseline (b_g) vs RAHC Historical Calibration Proxy (b_g*)",
        subtitle: `Empirical Bayes shrinkage k=${HDPS_CONFIG.PRIOR_K}; contaminated Mess Hall history drops sharply under effective-count aggregation.`,
        yLabel: "Historical Propensity Proxy",
        yUnit: "reports/cluster",
        categories: shortLabels,
        series: [
          { name: "BASELINE_HDPS (b_g)", color: "#f59e0b", values: comparisonRows.map((r) => r.baseline_propensity) },
          { name: "RAHC_HDPS (b_g*)", color: "#0f766e", values: comparisonRows.map((r) => r.proposed_propensity) },
        ],
      }),
      "utf8"
    );

    fs.writeFileSync(
      path.join(outDir, "plot3_baseline_vs_rahc_calibrated_count.svg"),
      renderGroupedBarSvg({
        title: "Plot 3: Baseline (n_cal) vs RAHC Calibrated Report Count (n_cal*)",
        subtitle: "Lower b_g* raises n_cal* = max(1, n_eff / b_g*), amplifying both genuine and remaining un-discounted volume.",
        yLabel: "Calibrated Count",
        yUnit: "ratio",
        categories: shortLabels,
        series: [
          { name: "BASELINE_HDPS (n_cal)", color: "#6366f1", values: comparisonRows.map((r) => r.baseline_calibrated_count) },
          { name: "RAHC_HDPS (n_cal*)", color: "#dc2626", values: comparisonRows.map((r) => r.proposed_calibrated_count) },
        ],
      }),
      "utf8"
    );

    fs.writeFileSync(
      path.join(outDir, "plot4_baseline_vs_rahc_final_score.svg"),
      renderGroupedBarSvg({
        title: "Plot 4: Baseline vs RAHC Final Priority Score P(t)",
        subtitle: `Age=12h, AHP=(${HDPS_CONFIG.AHP_WEIGHTS.severity}, ${HDPS_CONFIG.AHP_WEIGHTS.urgency}, ${HDPS_CONFIG.AHP_WEIGHTS.impact}), lambda=${HDPS_CONFIG.AGING_LAMBDA}.`,
        yLabel: "Final Priority Score P(t)",
        yUnit: "score",
        categories: shortLabels,
        series: [
          { name: "BASELINE_HDPS P(t)", color: "#334155", values: comparisonRows.map((r) => r.baseline_final_priority_score) },
          { name: "RAHC_HDPS P(t)", color: "#0ea5e9", values: comparisonRows.map((r) => r.proposed_final_priority_score) },
        ],
        yMaxOverride: 1.0,
      }),
      "utf8"
    );

    fs.writeFileSync(
      path.join(outDir, "plot5_score_under_coordinated_reports.svg"),
      renderLineChartSvg({
        title: "Plot 5: Priority Score P(t) Under Increasing Dependent Reports (Hostel Block A)",
        subtitle: "Comparison of M1 (raw, no calibration), BASELINE_HDPS, and RAHC_HDPS as similar reports burst within 1.5h.",
        xLabel: "Number of Linked Dependent Reports (n)",
        yLabel: "Final Priority Score P(t)",
        yUnit: "score",
        xValues: sweepRows.map((r) => r.n_reports),
        series: [
          { name: "M1: Raw (no discount/calib)", color: "#dc2626", dash: "6,4", values: sweepRows.map((r) => r.m1_raw_aged_score) },
          { name: "BASELINE_HDPS (raw hist.)", color: "#334155", dash: "", values: sweepRows.map((r) => r.baseline_aged_score) },
          { name: "RAHC_HDPS (eff. hist.)", color: "#0ea5e9", dash: "4,2", values: sweepRows.map((r) => r.rahc_aged_score) },
        ],
      }),
      "utf8"
    );

    const mdLines = [
      "# RAHC-HDPS vs BASELINE_HDPS Synthetic Experiment Summary",
      "",
      `- **Seed:** \`${seed}\``,
      `- **Evaluation timestamp:** \`${EVALUATION_TIME.toISOString()}\``,
      `- **Data source:** Pure in-memory synthetic JavaScript objects (no MongoDB connection).`,
      `- **Eligible verified clusters:** ${groupStats.totalVerifiedProblems} (excluded pending/future: ${groupStats.excludedAfterCutoff} post-cutoff)`,
      `- **Campus raw historical mean (\`y_bar\`):** ${groupStats.yBar}`,
      `- **Campus effective historical mean (\`y_bar*\`):** ${groupStats.yBarStar}`,
      "",
      "## Comparison Table (Scenarios A–H)",
      "",
      "| Scenario | Group | n | meanRho | n_eff | m_g | b_g | b_g* | n_cal | n_cal* | Impact (Base/RAHC) | Score (Base/RAHC) | Diff (%) | Rank (B→R) | Time (ms) |",
      "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---:|---:|",
      ...comparisonRows.map(
        (r) =>
          `| ${r.scenario} | ${r.group} | ${r.raw_report_count} | ${r.mean_dependence_score} | ${r.effective_report_count} | ${r.historical_cluster_count} | ${r.baseline_propensity} | ${r.proposed_propensity} | ${r.baseline_calibrated_count} | ${r.proposed_calibrated_count} | ${r.baseline_impact_score} / ${r.proposed_impact_score} | ${r.baseline_final_priority_score} / ${r.proposed_final_priority_score} | ${r.score_diff >= 0 ? "+" : ""}${r.score_diff} (${r.pct_change}%) | ${r.baseline_rank}→${r.rahc_rank} | ${r.processing_time_ms} |`
      ),
      "",
      "## Coordination Escalation Sweep (Hostel Block A, 1.5h burst)",
      "",
      "| n | meanRho | n_eff | M1 Raw P(t) | M1 Δ from n=1 | Base P(t) | Base Δ | RAHC P(t) | RAHC Δ | RAHC - Base |",
      "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
      ...sweepRows.map(
        (r) =>
          `| ${r.n_reports} | ${r.mean_rho} | ${r.n_eff} | ${r.m1_raw_aged_score} | +${r.m1_inflation_from_n1} | ${r.baseline_aged_score} | +${r.baseline_inflation_from_n1} | ${r.rahc_aged_score} | +${r.rahc_inflation_from_n1} | ${r.score_diff_rahc_minus_base >= 0 ? "+" : ""}${r.score_diff_rahc_minus_base} |`
      ),
      "",
      "## Honest Interpretation & Limitations",
      "",
      "- Because effective counts `n_eff_i <= n_i`, `y_bar* <= y_bar` and `b_g* <= b_g` in groups with dependent historical bursts.",
      "- A smaller denominator `b_g*` **increases** `n_cal* = max(1, n_eff / b_g*)` whenever `n_eff > b_g*`. This can be beneficial in contaminated histories (Scenario F) but can also raise priority scores of normal or residual coordinated reports if `b_g*` shrinks campus-wide.",
      "- `mean_rho` is a lexical-temporal dependence proxy, not proof of malicious coordination. `b_g` and `b_g*` are historical calibration proxies, not true reporting/underreporting probabilities.",
      "- No fairness improvement, NDCG, accuracy, or underreporting-correction claims are made because no ground-truth incident labels exist.",
    ];
    fs.writeFileSync(path.join(outDir, "experiment_summary.md"), mdLines.join("\n") + "\n", "utf8");
  }

  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const result = runComparisonExperiment({ writeOutputs: true, outDir: DEFAULT_OUT_DIR, seed: SEED });
  console.log(`RAHC comparison experiment completed (seed=${SEED}).`);
  console.log(`Eligible historical clusters: ${result.historical_summary.totalVerifiedProblems}`);
  console.log(`y_bar=${result.historical_summary.yBar}, y_bar*=${result.historical_summary.yBarStar}`);
  console.log(`Outputs written to: ${DEFAULT_OUT_DIR}`);
  console.table(
    result.comparison.map((r) => ({
      scenario: r.scenario,
      group: r.group,
      n: r.raw_report_count,
      n_eff: r.effective_report_count,
      b_g: r.baseline_propensity,
      b_g_star: r.proposed_propensity,
      n_cal: r.baseline_calibrated_count,
      n_cal_star: r.proposed_calibrated_count,
      base_score: r.baseline_final_priority_score,
      rahc_score: r.proposed_final_priority_score,
      diff: r.score_diff,
      rank: `${r.baseline_rank}->${r.rahc_rank}`,
    }))
  );
}
