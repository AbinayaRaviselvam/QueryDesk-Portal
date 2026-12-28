/**
 * Standalone in-memory multi-seed research experiment:
 *   Controlled and Bounded Reliability-Aware Historical Calibration (CB-RAHC-HDPS)
 *
 * - Runs completely in-memory with zero MongoDB connection.
 * - Preserves existing experiments/results/ outputs untouched; writes to experiments/results_controlled/.
 * - Reuses production functions from ../utils/hdps.js directly.
 * - Evaluates 30 deterministic seeds, 18 realistic scenarios (A-H + S09-S18),
 *   6 ablation models (M1-M6), 20 (alpha, lambda) parameter combinations,
 *   historical contamination sweep (0%-100%), and runtime vs cluster size.
 *
 * Research Integrity Disclosures:
 *   - All data are synthetic in-memory JavaScript objects.
 *   - Lexical-temporal overlap is a report-dependence proxy, NOT proof of malicious coordination.
 *   - b_g, b_g*, b_g_controlled are historical calibration proxies, NOT true underreporting probabilities.
 *   - No fairness guarantee, NDCG, accuracy, or underreporting-correction claims are made.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import {
  CONTROLLED_RAHC_ALPHA,
  CONTROLLED_RAHC_MAX_MULTIPLIER,
  HDPS_CONFIG,
  HDPS_MODES,
} from "../utils/constants.js";
import {
  computeHistoricalPropensityStats,
  scoreComplaintInCluster,
  scoreAblationVariant,
} from "../utils/hdps.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUT_DIR = path.join(__dirname, "results_controlled");
const EVALUATION_TIME = new Date("2026-12-28T12:00:00.000Z");

const SEEDS = Array.from({ length: 30 }, (_, i) => 20260101 + i);
const ALPHAS = [0, 0.25, 0.5, 0.75, 1];
const LAMBDAS = [1, 1.5, 2, 3];
const CONTAMINATION_LEVELS = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
const RUNTIME_SIZES = [1, 5, 10, 20, 35, 50];

const ABLATION_VARIANTS = [
  "M1_raw_no_calib",
  "M2_neff_only",
  "M3_raw_propensity_only",
  "M4_baseline_hdps",
  "M5_rahc_hdps",
  "M6_controlled_rahc_hdps",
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

// Vocabulary banks for realistic lexical profiles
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

const PARAPHRASE_REPORTS = [
  ["Zero hydration flowing", "Taps completely arid throughout residential wing"],
  ["Dry plumbing crisis", "No liquid exiting bathroom fixtures upstairs"],
  ["Supply tanks exhausted", "Overhead reservoir emptied causing morning shutdown"],
  ["Bathing impossible today", "Washroom pipes yield solely trapped air"],
  ["Beverage shortage worsening", "Drinking dispensers produce empty silence"],
  ["Municipal line halted", "Distribution pump stalled leaving basins barren"],
  ["No moisture arriving", "Floor cisterns desiccated after midnight"],
  ["Hydro service absent", "Residents unable to rinse utensils anywhere"],
  ["Arid spigots reported", "Basement valve closed blocking entire stack"],
  ["Aqueduct interruption active", "Dry hoses force postponement of laundry"],
  ["Faucets yielding nothing", "Dry spouts affect multiple sleeping quarters"],
  ["Dry morning routine", "Storage cylinders depleted overnight completely"],
];

const SIMILAR_INDEP_TEMPLATES = [
  "Hostel wifi router down third floor corridor slow internet connection",
  "Wifi connection down third floor hostel corridor router blinking",
  "Internet router down hostel third floor corridor weak wifi signal",
  "Third floor hostel wifi router down cannot load internet pages",
  "Slow wifi internet third floor hostel corridor router reset needed",
];

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildIndependentReports({ prefix, group, category, count, rng, baseDate, spreadHours = 220, priority = "Medium", scopeImpact = 0.35 }) {
  const tOrder = shuffle(INDEPENDENT_TITLES, rng);
  const bOrder = shuffle(INDEPENDENT_BODIES, rng);
  const reports = [];
  for (let i = 0; i < count; i++) {
    const ageHours = 4 + i * (spreadHours / Math.max(1, count)) + rng() * 6;
    reports.push({
      _id: `${prefix}_${i + 1}`,
      user: `indep_${prefix}_${i + 1}`,
      title: tOrder[i % tOrder.length],
      description: bOrder[i % bOrder.length],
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
    const tpl = COORD_TEMPLATES[Math.floor(rng() * COORD_TEMPLATES.length)];
    const ageHours = 0.5 + rng() * windowHours;
    reports.push({
      _id: `${prefix}_${i + 1}`,
      user: `coord_${prefix}_${i + 1}`,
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
  const title = "Severe water leakage flooding Hostel Block A corridor floor";
  const desc = "Severe water leakage flooding Hostel Block A corridor floor please send plumber urgently";
  return Array.from({ length: count }, (_, i) => ({
    _id: `${prefix}_${i + 1}`,
    user: `repeat_${prefix}_${(i % 3) + 1}`,
    title,
    description: desc,
    group,
    category,
    priority,
    scopeImpact,
    safetyFlagged: false,
    createdAt: hoursBefore(baseDate, 0.25 + (rng() * windowMinutes) / 60),
  }));
}

function buildParaphrasedReports({ prefix, group, category, count, rng, baseDate, windowHours = 2.0, priority = "Medium", scopeImpact = 0.35 }) {
  const order = shuffle(PARAPHRASE_REPORTS, rng);
  return Array.from({ length: count }, (_, i) => {
    const [title, description] = order[i % order.length];
    return {
      _id: `${prefix}_${i + 1}`,
      user: `para_${prefix}_${i + 1}`,
      title,
      description,
      group,
      category,
      priority,
      scopeImpact,
      safetyFlagged: false,
      createdAt: hoursBefore(baseDate, 0.5 + rng() * windowHours),
    };
  });
}

function buildSimilarIndependentReports({ prefix, group, category, count, rng, baseDate, spreadHours = 120, priority = "Medium", scopeImpact = 0.35 }) {
  return Array.from({ length: count }, (_, i) => {
    const tpl = SIMILAR_INDEP_TEMPLATES[Math.floor(rng() * SIMILAR_INDEP_TEMPLATES.length)];
    return {
      _id: `${prefix}_${i + 1}`,
      user: `sim_indep_${prefix}_${i + 1}`,
      title: tpl,
      description: tpl,
      group,
      category,
      priority,
      scopeImpact,
      safetyFlagged: false,
      createdAt: hoursBefore(baseDate, 2 + i * (spreadHours / Math.max(1, count)) + rng() * 8),
    };
  });
}

/**
 * Generate randomized verified historical clusters for one seed.
 * Groups:
 *   - Hostel Block A: 6 clean clusters
 *   - Lab Complex:    5 clean clusters
 *   - Transport:      4 low-volume clusters
 *   - Mess Hall:      6 contaminated clusters (burst history)
 *   - Library:        2 verified clusters (few historical incidents)
 *   - Academic Block: 0 verified clusters (cold start)
 *   - Control non-eligible: 1 pending, 1 post-cutoff
 */
function buildSeedHistoricalClusters(evalTime, rng) {
  const d = (daysAgo) => new Date(evalTime.getTime() - daysAgo * 86400000);
  const mkClean = (id, group, nMin, nMax, daysAgo) => {
    const n = nMin + Math.floor(rng() * (nMax - nMin + 1));
    const rho = 0.02 + rng() * 0.07;
    return {
      _id: id, group, status: "confirmed", verified: true, n, meanRho: round(rho, 6),
      nEff: round(n / (1 + (n - 1) * rho), 6), verifiedAt: d(daysAgo), createdAt: d(daysAgo + 1),
    };
  };
  const mkContam = (id, group, nMin, nMax, daysAgo) => {
    const n = nMin + Math.floor(rng() * (nMax - nMin + 1));
    const rho = 0.80 + rng() * 0.14;
    return {
      _id: id, group, status: "confirmed", verified: true, n, meanRho: round(rho, 6),
      nEff: round(n / (1 + (n - 1) * rho), 6), verifiedAt: d(daysAgo), createdAt: d(daysAgo + 1),
    };
  };

  return [
    // Hostel Block A (6 clean)
    ...[40, 34, 29, 23, 17, 11].map((da, i) => mkClean(101 + i, "Hostel Block A", 3, 6, da)),
    // Lab Complex (5 clean)
    ...[38, 31, 24, 18, 12].map((da, i) => mkClean(201 + i, "Lab Complex", 2, 5, da)),
    // Transport (4 low-volume)
    ...[35, 27, 19, 10].map((da, i) => mkClean(301 + i, "Transport", 2, 3, da)),
    // Mess Hall (6 contaminated bursts)
    ...[37, 30, 25, 18, 13, 7].map((da, i) => mkContam(401 + i, "Mess Hall", 12, 20, da)),
    // Library (only 2 verified historical incidents)
    mkClean(501, "Library", 2, 4, 28),
    mkClean(502, "Library", 2, 4, 14),
    // Non-eligible control records (must be excluded)
    { _id: 901, group: "Academic Block", status: "pending", verified: false, n: 10, meanRho: 0.1, nEff: 5.263158, verifiedAt: null, createdAt: d(5) },
    { _id: 902, group: "Hostel Block A", status: "confirmed", verified: true, n: 30, meanRho: 0.95, nEff: 1.050788, verifiedAt: new Date(evalTime.getTime() + 86400000), createdAt: evalTime },
  ];
}

function buildSeedScenarios(evalTime, rng) {
  const mkC = (id, reports, extra = {}) => ({
    ...reports[0],
    _id: id,
    id,
    createdAt: hoursBefore(evalTime, 12),
    ...extra,
  });

  // Original A–H scenarios
  const repA = buildIndependentReports({ prefix: "A", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, spreadHours: 240 });
  const repB = buildIndependentReports({ prefix: "B", group: "Transport", category: "Transport", count: 5, rng, baseDate: evalTime, spreadHours: 120 });
  const repC = buildCoordinatedReports({ prefix: "C", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, windowHours: 2.0 });
  const repD = buildRepeatedReports({ prefix: "D", group: "Hostel Block A", category: "Hostel", count: 15, rng, baseDate: evalTime, windowMinutes: 15 });
  const repE = buildIndependentReports({ prefix: "E", group: "Lab Complex", category: "Lab", count: 20, rng, baseDate: evalTime, spreadHours: 260 });
  const repF = buildIndependentReports({ prefix: "F", group: "Mess Hall", category: "Mess", count: 8, rng, baseDate: evalTime, spreadHours: 180 });
  const repG = buildIndependentReports({ prefix: "G", group: "Academic Block", category: "Academic", count: 10, rng, baseDate: evalTime, spreadHours: 160 });
  const repH = buildIndependentReports({ prefix: "H", group: "Hostel Block A", category: "Hostel", count: 1, rng, baseDate: evalTime, spreadHours: 1 });

  // Extended realistic scenarios S09–S18
  const repMixed = [
    ...buildIndependentReports({ prefix: "S09I", group: "Hostel Block A", category: "Hostel", count: 6, rng, baseDate: evalTime, spreadHours: 120 }),
    ...buildCoordinatedReports({ prefix: "S09C", group: "Hostel Block A", category: "Hostel", count: 10, rng, baseDate: evalTime, windowHours: 1.5 }),
  ];
  const repSlowCoord = buildCoordinatedReports({ prefix: "S10", group: "Hostel Block A", category: "Hostel", count: 15, rng, baseDate: evalTime, windowHours: 96 });
  const repParaphrase = buildParaphrasedReports({ prefix: "S11", group: "Hostel Block A", category: "Hostel", count: 12, rng, baseDate: evalTime, windowHours: 1.5 });
  const repSimIndep = buildSimilarIndependentReports({ prefix: "S12", group: "Hostel Block A", category: "Hostel", count: 8, rng, baseDate: evalTime, spreadHours: 180 });
  const repLowVol = buildIndependentReports({ prefix: "S13", group: "Transport", category: "Transport", count: 3, rng, baseDate: evalTime, spreadHours: 96 });
  const repFewHist = buildIndependentReports({ prefix: "S14", group: "Library", category: "Infrastructure", count: 7, rng, baseDate: evalTime, spreadHours: 160 });
  const repHighPrio = buildIndependentReports({ prefix: "S15", group: "Lab Complex", category: "Lab", count: 6, rng, baseDate: evalTime, spreadHours: 120, priority: "High", scopeImpact: 0.5 });
  const repHighDepCleanHist = buildCoordinatedReports({ prefix: "S16", group: "Lab Complex", category: "Lab", count: 16, rng, baseDate: evalTime, windowHours: 1.0 });
  const repCleanContamHist = buildIndependentReports({ prefix: "S17", group: "Mess Hall", category: "Mess", count: 12, rng, baseDate: evalTime, spreadHours: 200 });
  const repSafetyBurst = buildCoordinatedReports({ prefix: "S18", group: "Mess Hall", category: "Mess", count: 10, rng, baseDate: evalTime, windowHours: 1.0, priority: "High", scopeImpact: 0.5 });

  return [
    { scenario: "A_normal_independent", kind: "independent", complaint: mkC("SC-A", repA), reports: repA },
    { scenario: "B_low_activity", kind: "low_volume", complaint: mkC("SC-B", repB), reports: repB },
    { scenario: "C_coordinated_reporting", kind: "coordinated", complaint: mkC("SC-C", repC), reports: repC },
    { scenario: "D_repeated_submissions", kind: "coordinated", complaint: mkC("SC-D", repD), reports: repD },
    { scenario: "E_genuine_high_volume", kind: "independent", complaint: mkC("SC-E", repE), reports: repE },
    { scenario: "F_contaminated_history", kind: "contaminated_hist", complaint: mkC("SC-F", repF), reports: repF },
    { scenario: "G_cold_start_group", kind: "cold_start", complaint: mkC("SC-G", repG), reports: repG },
    { scenario: "H_single_report", kind: "singleton", complaint: mkC("SC-H", repH), reports: repH },
    { scenario: "S09_mixed_indep_and_dep", kind: "mixed", complaint: mkC("SC-09", repMixed), reports: repMixed },
    { scenario: "S10_spread_coordinated_96h", kind: "spread_coord", complaint: mkC("SC-10", repSlowCoord), reports: repSlowCoord },
    { scenario: "S11_paraphrased_low_overlap", kind: "paraphrased", complaint: mkC("SC-11", repParaphrase), reports: repParaphrase },
    { scenario: "S12_similar_independent", kind: "similar_indep", complaint: mkC("SC-12", repSimIndep), reports: repSimIndep },
    { scenario: "S13_low_volume_group", kind: "low_volume", complaint: mkC("SC-13", repLowVol), reports: repLowVol },
    { scenario: "S14_few_historical_incidents", kind: "few_hist", complaint: mkC("SC-14", repFewHist), reports: repFewHist },
    { scenario: "S15_genuine_high_priority", kind: "high_priority", complaint: mkC("SC-15", repHighPrio), reports: repHighPrio },
    { scenario: "S16_high_dep_clean_hist", kind: "coordinated", complaint: mkC("SC-16", repHighDepCleanHist), reports: repHighDepCleanHist },
    { scenario: "S17_clean_curr_contam_hist", kind: "contaminated_hist", complaint: mkC("SC-17", repCleanContamHist), reports: repCleanContamHist },
    { scenario: "S18_safety_flagged_burst", kind: "safety", complaint: mkC("SC-18", repSafetyBurst, { safetyFlagged: true }), reports: repSafetyBurst },
  ];
}

// ---------- Statistical helpers ----------
function mean(vals) {
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
}
function std(vals) {
  if (vals.length < 2) return 0;
  const m = mean(vals);
  return Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / (vals.length - 1));
}
function quantile(vals, q) {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
function summaryStats(vals) {
  const m = mean(vals);
  const sd = std(vals);
  const n = vals.length;
  // t_{0.975, df=29} = 2.04523; fall back to 1.96 for larger n
  const tCrit = n === 30 ? 2.04523 : 1.96;
  const half = n > 1 ? tCrit * (sd / Math.sqrt(n)) : 0;
  return {
    n,
    mean: round(m, 6),
    std: round(sd, 6),
    median: round(quantile(vals, 0.5), 6),
    q1: round(quantile(vals, 0.25), 6),
    q3: round(quantile(vals, 0.75), 6),
    iqr: round(quantile(vals, 0.75) - quantile(vals, 0.25), 6),
    ci95_low: round(m - half, 6),
    ci95_high: round(m + half, 6),
  };
}

function rankArray(values) {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i);
  const ranks = new Array(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && Math.abs(indexed[j + 1].v - indexed[i].v) < 1e-12) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

function spearmanRho(a, b) {
  if (a.length < 3 || a.length !== b.length) return 1;
  const ra = rankArray(a);
  const rb = rankArray(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < ra.length; i++) {
    const xa = ra[i] - ma;
    const xb = rb[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const denom = Math.sqrt(da * db);
  return denom > 0 ? round(num / denom, 6) : 1;
}

const csvEscape = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function writeCsv(filePath, headers, rows) {
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(","))];
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}

function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------- SVG Chart Renderers ----------
function renderLineSvg({ title, subtitle, xLabel, yLabel, xValues, series, isCategorical = false, width = 920, height = 430, yMinFixed = null, yMaxFixed = null }) {
  const margin = { top: 76, right: 36, bottom: 68, left: 78 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const numXs = isCategorical ? xValues.map((_, i) => i) : xValues.map(Number);
  const xMin = Math.min(...numXs);
  const xMax = Math.max(...numXs);
  const allVals = series.flatMap((s) => s.values.filter(Number.isFinite));
  const lo = yMinFixed !== null ? yMinFixed : Math.min(0, ...allVals);
  const hi = yMaxFixed !== null ? yMaxFixed : Math.max(lo + 0.1, ...allVals) * 1.12;
  const sx = (x) => margin.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * plotW;
  const sy = (y) => margin.top + plotH - ((y - lo) / Math.max(1e-9, hi - lo)) * plotH;

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.subtitle{font-size:11px;fill:#475569}.axis{font-size:11px;fill:#334155}.legend{font-size:11px;fill:#1e293b}</style>`,
    `<text x="${margin.left}" y="27" class="title">${xmlEscape(title)}</text>`,
    `<text x="${margin.left}" y="45" class="subtitle">${xmlEscape(subtitle)}</text>`,
  ];

  let lx = margin.left;
  for (const s of series) {
    parts.push(`<line x1="${lx}" y1="60" x2="${lx + 20}" y2="60" stroke="${s.color}" stroke-width="2.5" stroke-dasharray="${s.dash || ""}"/>`);
    parts.push(`<circle cx="${lx + 10}" cy="60" r="3.2" fill="${s.color}"/>`);
    parts.push(`<text x="${lx + 26}" y="64" class="legend">${xmlEscape(s.name)}</text>`);
    lx += 26 + s.name.length * 6.8 + 20;
  }

  for (let i = 0; i <= 5; i++) {
    const val = lo + ((hi - lo) * i) / 5;
    const y = sy(val);
    parts.push(`<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${margin.left + plotW}" y2="${y.toFixed(1)}" stroke="${Math.abs(val) < 1e-6 ? "#475569" : "#e2e8f0"}" stroke-width="1"/>`);
    const fmt = hi - lo <= 1 ? val.toFixed(3) : hi - lo <= 10 ? val.toFixed(2) : val.toFixed(1);
    parts.push(`<text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${fmt}</text>`);
  }

  numXs.forEach((nx, i) => {
    const x = sx(nx);
    parts.push(`<line x1="${x.toFixed(1)}" y1="${margin.top}" x2="${x.toFixed(1)}" y2="${margin.top + plotH}" stroke="#f1f5f9" stroke-width="1"/>`);
    parts.push(`<text x="${x.toFixed(1)}" y="${margin.top + plotH + 18}" text-anchor="middle" class="axis">${xmlEscape(xValues[i])}</text>`);
  });

  parts.push(`<line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);
  parts.push(`<line x1="${margin.left}" y1="${margin.top + plotH}" x2="${margin.left + plotW}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);
  parts.push(`<text x="${margin.left + plotW / 2}" y="${height - 16}" text-anchor="middle" class="axis" font-weight="600">${xmlEscape(xLabel)}</text>`);
  parts.push(`<text x="20" y="${margin.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 20 ${margin.top + plotH / 2})" class="axis" font-weight="600">${xmlEscape(yLabel)}</text>`);

  for (const s of series) {
    const pts = numXs.map((nx, i) => `${sx(nx).toFixed(1)},${sy(s.values[i]).toFixed(1)}`).join(" ");
    parts.push(`<polyline fill="none" stroke="${s.color}" stroke-width="2.4" stroke-dasharray="${s.dash || ""}" points="${pts}"/>`);
    numXs.forEach((nx, i) => {
      parts.push(`<circle cx="${sx(nx).toFixed(1)}" cy="${sy(s.values[i]).toFixed(1)}" r="3.6" fill="${s.color}" stroke="#ffffff" stroke-width="1"/>`);
    });
  }
  parts.push(`</svg>`);
  return parts.join("\n") + "\n";
}

function renderGroupedBarSvg({ title, subtitle, yLabel, categories, series, errorBars = null, width = 1040, height = 470, yMaxOverride = null }) {
  const margin = { top: 76, right: 32, bottom: 120, left: 78 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const allVals = series.flatMap((s) => s.values);
  const allErrs = errorBars ? errorBars.flatMap((e) => e.hi) : allVals;
  const yMax = yMaxOverride !== null ? yMaxOverride : Math.max(0.5, ...allVals, ...allErrs) * 1.15;

  const groupW = plotW / categories.length;
  const barGap = 3;
  const innerW = groupW * 0.76;
  const barW = (innerW - barGap * (series.length - 1)) / series.length;

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.subtitle{font-size:11px;fill:#475569}.axis{font-size:10.5px;fill:#334155}.val{font-size:9px;fill:#0f172a}.legend{font-size:11px;fill:#1e293b}</style>`,
    `<text x="${margin.left}" y="27" class="title">${xmlEscape(title)}</text>`,
    `<text x="${margin.left}" y="45" class="subtitle">${xmlEscape(subtitle)}</text>`,
  ];

  let lx = margin.left;
  for (const s of series) {
    parts.push(`<rect x="${lx}" y="55" width="12" height="12" rx="2" fill="${s.color}"/>`);
    parts.push(`<text x="${lx + 17}" y="65" class="legend">${xmlEscape(s.name)}</text>`);
    lx += 17 + s.name.length * 6.8 + 20;
  }

  for (let i = 0; i <= 5; i++) {
    const val = (yMax * i) / 5;
    const y = margin.top + plotH - (val / yMax) * plotH;
    parts.push(`<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${margin.left + plotW}" y2="${y.toFixed(1)}" stroke="${i === 0 ? "#475569" : "#e2e8f0"}" stroke-width="1"/>`);
    const fmt = yMax <= 2 ? val.toFixed(2) : val.toFixed(1);
    parts.push(`<text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${fmt}</text>`);
  }

  parts.push(`<line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + plotH}" stroke="#475569" stroke-width="1.2"/>`);
  parts.push(`<text x="20" y="${margin.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 20 ${margin.top + plotH / 2})" class="axis" font-weight="600">${xmlEscape(yLabel)}</text>`);

  categories.forEach((cat, ci) => {
    const gx = margin.left + ci * groupW + (groupW - innerW) / 2;
    series.forEach((s, si) => {
      const val = Math.max(0, s.values[ci] ?? 0);
      const bh = (val / yMax) * plotH;
      const x = gx + si * (barW + barGap);
      const y = margin.top + plotH - bh;
      parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${s.color}"/>`);
      if (errorBars && errorBars[si]) {
        const yLo = margin.top + plotH - (Math.max(0, errorBars[si].lo[ci]) / yMax) * plotH;
        const yHi = margin.top + plotH - (Math.min(yMax, errorBars[si].hi[ci]) / yMax) * plotH;
        const cx = x + barW / 2;
        parts.push(`<line x1="${cx.toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#0f172a" stroke-width="1.3"/>`);
        parts.push(`<line x1="${(cx - 4).toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${yLo.toFixed(1)}" stroke="#0f172a" stroke-width="1.3"/>`);
        parts.push(`<line x1="${(cx - 4).toFixed(1)}" y1="${yHi.toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#0f172a" stroke-width="1.3"/>`);
      }
    });
    const cx = margin.left + ci * groupW + groupW / 2;
    parts.push(`<text x="${cx.toFixed(1)}" y="${margin.top + plotH + 16}" text-anchor="end" transform="rotate(-28 ${cx.toFixed(1)} ${margin.top + plotH + 16})" class="axis">${xmlEscape(cat)}</text>`);
  });

  parts.push(`</svg>`);
  return parts.join("\n") + "\n";
}

// Compute Pareto-undominated (alpha, lambda) pairs for:
//   minimize coordInflation, maximize indepRetention, minimize avgCalAmp
function markParetoFrontier(rows) {
  return rows.map((r, i) => {
    const dominated = rows.some(
      (o, j) =>
        j !== i &&
        o.coord_score_inflation <= r.coord_score_inflation + 1e-12 &&
        o.indep_score_retention >= r.indep_score_retention - 1e-12 &&
        o.avg_calibration_multiplier <= r.avg_calibration_multiplier + 1e-12 &&
        (o.coord_score_inflation < r.coord_score_inflation - 1e-12 ||
          o.indep_score_retention > r.indep_score_retention + 1e-12 ||
          o.avg_calibration_multiplier < r.avg_calibration_multiplier - 1e-12)
    );
    return { ...r, pareto_optimal: !dominated };
  });
}

export function runControlledExperiment({ writeOutputs = true, outDir = DEFAULT_OUT_DIR } = {}) {
  const defaultCtrl = { alpha: CONTROLLED_RAHC_ALPHA, maxMultiplier: CONTROLLED_RAHC_MAX_MULTIPLIER };

  // ---------- 1. Multi-seed evaluation (30 seeds, 18 scenarios) ----------
  const multiSeedRows = [];
  const seedDatasets = [];

  for (const seed of SEEDS) {
    const rng = createRng(seed);
    const histClusters = buildSeedHistoricalClusters(EVALUATION_TIME, rng);
    const groupStats = computeHistoricalPropensityStats(histClusters, {
      cutoffDate: EVALUATION_TIME,
      priorK: HDPS_CONFIG.PRIOR_K,
      tauHours: HDPS_CONFIG.TAU_HOURS,
    });
    const scenarios = buildSeedScenarios(EVALUATION_TIME, rng);
    seedDatasets.push({ seed, groupStats, scenarios });

    for (const sc of scenarios) {
      const base = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.BASELINE });
      const rahc = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.RAHC });
      const ctrl = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: defaultCtrl });

      multiSeedRows.push({
        seed,
        scenario: sc.scenario,
        kind: sc.kind,
        group: base.group,
        n: base.n,
        mean_rho: base.meanRho,
        n_eff: base.nEff,
        b_g: base.bG,
        b_g_star: rahc.bG,
        b_g_controlled: ctrl.bG,
        n_cal_base: base.nCal,
        n_cal_rahc: rahc.nCal,
        n_cal_controlled: ctrl.nCal,
        bound_applied: ctrl.boundApplied,
        cal_mult_base: base.calibrationMultiplier,
        cal_mult_rahc: rahc.calibrationMultiplier,
        cal_mult_controlled: ctrl.calibrationMultiplier,
        score_base: base.agedScore,
        score_rahc: rahc.agedScore,
        score_controlled: ctrl.agedScore,
        diff_rahc_minus_base: round(rahc.agedScore - base.agedScore, 6),
        diff_ctrl_minus_base: round(ctrl.agedScore - base.agedScore, 6),
        diff_ctrl_minus_rahc: round(ctrl.agedScore - rahc.agedScore, 6),
        rel_change_ctrl: base.agedScore > 0 ? round((ctrl.agedScore - base.agedScore) / base.agedScore, 6) : 0,
      });
    }
  }

  // ---------- 2. Aggregate statistics across 30 seeds per scenario ----------
  const scenarioNames = seedDatasets[0].scenarios.map((s) => s.scenario);
  const aggregateRows = [];
  const controlledComparisonRows = [];

  for (const scName of scenarioNames) {
    const subset = multiSeedRows.filter((r) => r.scenario === scName);
    const sBase = summaryStats(subset.map((r) => r.score_base));
    const sRahc = summaryStats(subset.map((r) => r.score_rahc));
    const sCtrl = summaryStats(subset.map((r) => r.score_controlled));
    const sDiffRahc = summaryStats(subset.map((r) => r.diff_rahc_minus_base));
    const sDiffCtrl = summaryStats(subset.map((r) => r.diff_ctrl_minus_base));
    const sMultCtrl = summaryStats(subset.map((r) => r.cal_mult_controlled));
    const boundRate = round(subset.filter((r) => r.bound_applied).length / subset.length, 4);

    aggregateRows.push({
      scenario: scName,
      kind: subset[0].kind,
      group: subset[0].group,
      n_seeds: subset.length,
      base_mean: sBase.mean, base_sd: sBase.std, base_median: sBase.median, base_iqr: sBase.iqr,
      rahc_mean: sRahc.mean, rahc_sd: sRahc.std, rahc_median: sRahc.median, rahc_iqr: sRahc.iqr,
      ctrl_mean: sCtrl.mean, ctrl_sd: sCtrl.std, ctrl_median: sCtrl.median, ctrl_iqr: sCtrl.iqr,
      ctrl_ci95_low: sCtrl.ci95_low, ctrl_ci95_high: sCtrl.ci95_high,
      diff_rahc_mean: sDiffRahc.mean, diff_rahc_ci95_low: sDiffRahc.ci95_low, diff_rahc_ci95_high: sDiffRahc.ci95_high,
      diff_ctrl_mean: sDiffCtrl.mean, diff_ctrl_ci95_low: sDiffCtrl.ci95_low, diff_ctrl_ci95_high: sDiffCtrl.ci95_high,
      ctrl_mult_mean: sMultCtrl.mean,
      bound_trigger_rate: boundRate,
    });

    // Reference single-seed controlled comparison (seed 20260101)
    const ref = subset.find((r) => r.seed === SEEDS[0]);
    controlledComparisonRows.push({
      seed: ref.seed,
      scenario: ref.scenario,
      kind: ref.kind,
      group: ref.group,
      n: ref.n,
      mean_rho: ref.mean_rho,
      n_eff: ref.n_eff,
      b_g: ref.b_g,
      b_g_star: ref.b_g_star,
      b_g_controlled: ref.b_g_controlled,
      n_cal_base: ref.n_cal_base,
      n_cal_rahc: ref.n_cal_rahc,
      n_cal_controlled: ref.n_cal_controlled,
      bound_applied: ref.bound_applied,
      score_base: ref.score_base,
      score_rahc: ref.score_rahc,
      score_controlled: ref.score_controlled,
      diff_rahc_minus_base: ref.diff_rahc_minus_base,
      diff_ctrl_minus_base: ref.diff_ctrl_minus_base,
      diff_ctrl_minus_rahc: ref.diff_ctrl_minus_rahc,
    });
  }

  // ---------- 3. Extended ablation M1–M6 (averaged across 30 seeds) ----------
  const ablationRows = [];
  for (const scName of scenarioNames) {
    for (const variant of ABLATION_VARIANTS) {
      const scores = [], nCals = [], mults = [], bGs = [];
      let group = "", nVal = 0;
      for (const ds of seedDatasets) {
        const sc = ds.scenarios.find((s) => s.scenario === scName);
        const ab = scoreAblationVariant({
          variant,
          complaint: sc.complaint,
          reports: sc.reports,
          groupStats: ds.groupStats,
          now: EVALUATION_TIME,
          controlledOptions: defaultCtrl,
        });
        group = sc.complaint.group;
        nVal = ab.n;
        scores.push(ab.agedScore);
        nCals.push(ab.nCal);
        mults.push(ab.calibrationMultiplier);
        bGs.push(ab.bGInput);
      }
      ablationRows.push({
        scenario: scName,
        group,
        n: nVal,
        variant,
        mean_b_g_input: round(mean(bGs), 6),
        mean_n_cal: round(mean(nCals), 6),
        mean_cal_multiplier: round(mean(mults), 6),
        mean_aged_score: round(mean(scores), 6),
        sd_aged_score: round(std(scores), 6),
      });
    }
  }

  // ---------- 4. Parameter sensitivity grid (alpha x lambda, 30 seeds) ----------
  let sensitivityRows = [];
  for (const alpha of ALPHAS) {
    for (const lambda of LAMBDAS) {
      const t0 = performance.now();
      const ctrlOpts = { alpha, maxMultiplier: lambda };
      const allScores = [], allNCals = [], allMults = [], allRelChanges = [];
      const coordInflations = [], indepRetentions = [], seedSpearmans = [];
      let maxNCal = 0, maxScoreAmp = -Infinity, totalRankChanges = 0, boundHits = 0, totalItems = 0;

      for (const ds of seedDatasets) {
        const baseScores = [], ctrlScores = [];
        for (const sc of ds.scenarios) {
          const base = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.BASELINE });
          const ctrl = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: ctrlOpts });

          baseScores.push(base.agedScore);
          ctrlScores.push(ctrl.agedScore);
          allScores.push(ctrl.agedScore);
          allNCals.push(ctrl.nCal);
          allMults.push(ctrl.calibrationMultiplier);
          allRelChanges.push(base.agedScore > 0 ? (ctrl.agedScore - base.agedScore) / base.agedScore : 0);
          maxNCal = Math.max(maxNCal, ctrl.nCal);
          maxScoreAmp = Math.max(maxScoreAmp, ctrl.agedScore - base.agedScore);
          if (ctrl.boundApplied) boundHits += 1;
          totalItems += 1;

          // Coordinated-report score inflation relative to single-report complaint (same group, age, priority)
          if (sc.scenario === "C_coordinated_reporting" || sc.scenario === "D_repeated_submissions" || sc.scenario === "S16_high_dep_clean_hist") {
            const single = scoreComplaintInCluster({ complaint: sc.complaint, reports: [sc.reports[0]], groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: ctrlOpts });
            coordInflations.push(ctrl.agedScore - single.agedScore);
          }

          // Independent-report retention relative to M1_raw_no_calib? Use M2_neff_only (n_eff without propensity dampening) OR baseline
          // Here: retention = score_ctrl / score_M2_neff_only (preserves genuine independent volume)
          if (sc.scenario === "A_normal_independent" || sc.scenario === "E_genuine_high_volume" || sc.scenario === "S17_clean_curr_contam_hist") {
            const m2Ref = scoreAblationVariant({ variant: "M2_neff_only", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME });
            indepRetentions.push(m2Ref.agedScore > 0 ? ctrl.agedScore / m2Ref.agedScore : 1);
          }
        }
        seedSpearmans.push(spearmanRho(baseScores, ctrlScores));
        const rBase = rankArray(baseScores);
        const rCtrl = rankArray(ctrlScores);
        for (let i = 0; i < rBase.length; i++) {
          if (Math.abs(rBase[i] - rCtrl[i]) > 1e-6) totalRankChanges += 1;
        }
      }

      const elapsedMs = round(performance.now() - t0, 2);
      sensitivityRows.push({
        alpha,
        lambda,
        mean_final_score: round(mean(allScores), 6),
        max_calibrated_count: round(maxNCal, 6),
        avg_score_change_from_base: round(mean(allRelChanges), 6),
        avg_calibration_multiplier: round(mean(allMults), 6),
        coord_score_inflation: round(mean(coordInflations), 6),
        indep_score_retention: round(mean(indepRetentions), 6),
        mean_spearman_rho: round(mean(seedSpearmans), 6),
        avg_rank_changes_per_seed: round(totalRankChanges / SEEDS.length, 2),
        max_score_amplification: round(maxScoreAmp, 6),
        bound_trigger_rate: round(boundHits / totalItems, 4),
        processing_time_ms: elapsedMs,
      });
    }
  }
  sensitivityRows = markParetoFrontier(sensitivityRows);

  // ---------- 5. Historical contamination sweep (0% to 100%, 30 seeds) ----------
  const contaminationRows = [];
  for (const frac of CONTAMINATION_LEVELS) {
    const scoresBase = [], scoresRahc = [], scoresCtrl = [], bgsBase = [], bgsRahc = [], bgsCtrl = [];
    const totalHist = 10;
    const nContam = Math.round(totalHist * frac);

    for (const seed of SEEDS) {
      const rng = createRng(seed + Math.round(frac * 1000));
      const d = (daysAgo) => new Date(EVALUATION_TIME.getTime() - daysAgo * 86400000);
      const hist = [];
      for (let i = 0; i < totalHist; i++) {
        if (i < nContam) {
          const n = 14 + Math.floor(rng() * 7);
          const rho = 0.85 + rng() * 0.1;
          hist.push({ _id: 700 + i, group: "Mess Hall", status: "confirmed", verified: true, n, meanRho: rho, nEff: n / (1 + (n - 1) * rho), verifiedAt: d(10 + i * 2) });
        } else {
          const n = 3 + Math.floor(rng() * 3);
          const rho = 0.02 + rng() * 0.05;
          hist.push({ _id: 700 + i, group: "Mess Hall", status: "confirmed", verified: true, n, meanRho: rho, nEff: n / (1 + (n - 1) * rho), verifiedAt: d(10 + i * 2) });
        }
      }
      const gStats = computeHistoricalPropensityStats(hist, { cutoffDate: EVALUATION_TIME });
      const testReports = buildIndependentReports({ prefix: `CT_${frac}`, group: "Mess Hall", category: "Mess", count: 8, rng, baseDate: EVALUATION_TIME, spreadHours: 180 });
      const complaint = { ...testReports[0], _id: `CT-${frac}`, createdAt: hoursBefore(EVALUATION_TIME, 12) };

      const base = scoreComplaintInCluster({ complaint, reports: testReports, groupStats: gStats, now: EVALUATION_TIME, mode: HDPS_MODES.BASELINE });
      const rahc = scoreComplaintInCluster({ complaint, reports: testReports, groupStats: gStats, now: EVALUATION_TIME, mode: HDPS_MODES.RAHC });
      const ctrl = scoreComplaintInCluster({ complaint, reports: testReports, groupStats: gStats, now: EVALUATION_TIME, mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: defaultCtrl });

      scoresBase.push(base.agedScore); scoresRahc.push(rahc.agedScore); scoresCtrl.push(ctrl.agedScore);
      bgsBase.push(base.bG); bgsRahc.push(rahc.bG); bgsCtrl.push(ctrl.bG);
    }

    contaminationRows.push({
      contamination_fraction: frac,
      contaminated_clusters: nContam,
      total_clusters: totalHist,
      mean_b_g_base: round(mean(bgsBase), 6),
      mean_b_g_rahc: round(mean(bgsRahc), 6),
      mean_b_g_ctrl: round(mean(bgsCtrl), 6),
      mean_score_base: round(mean(scoresBase), 6),
      sd_score_base: round(std(scoresBase), 6),
      mean_score_rahc: round(mean(scoresRahc), 6),
      sd_score_rahc: round(std(scoresRahc), 6),
      mean_score_ctrl: round(mean(scoresCtrl), 6),
      sd_score_ctrl: round(std(scoresCtrl), 6),
    });
  }

  // ---------- 6. Processing time vs cluster size ----------
  const runtimeRows = [];
  const rtStats = seedDatasets[0].groupStats;
  for (const n of RUNTIME_SIZES) {
    const rng = createRng(99999 + n);
    const reports = Array.from({ length: n }, (_, i) => ({
      _id: i + 1,
      title: INDEPENDENT_TITLES[i % INDEPENDENT_TITLES.length],
      description: INDEPENDENT_BODIES[i % INDEPENDENT_BODIES.length],
      group: "Hostel Block A",
      category: "Hostel",
      priority: "Medium",
      scopeImpact: 0.35,
      createdAt: hoursBefore(EVALUATION_TIME, 1 + i * 3 + rng()),
    }));
    const complaint = { ...reports[0], createdAt: hoursBefore(EVALUATION_TIME, 12) };
    const reps = 20;
    const measure = (mode) => {
      const t0 = performance.now();
      for (let r = 0; r < reps; r++) {
        scoreComplaintInCluster({ complaint, reports, groupStats: rtStats, now: EVALUATION_TIME, mode, controlledOptions: defaultCtrl });
      }
      return round((performance.now() - t0) / reps, 4);
    };
    runtimeRows.push({
      cluster_size_n: n,
      baseline_ms: measure(HDPS_MODES.BASELINE),
      rahc_ms: measure(HDPS_MODES.RAHC),
      controlled_rahc_ms: measure(HDPS_MODES.CONTROLLED_RAHC),
    });
  }

  // ---------- 7. Write CSVs, JSON, Summary, and 8 SVGs ----------
  if (writeOutputs) {
    fs.mkdirSync(outDir, { recursive: true });

    writeCsv(path.join(outDir, "controlled_comparison_results.csv"), Object.keys(controlledComparisonRows[0]), controlledComparisonRows);
    writeCsv(path.join(outDir, "parameter_sensitivity.csv"), Object.keys(sensitivityRows[0]), sensitivityRows);
    writeCsv(path.join(outDir, "multi_seed_results.csv"), Object.keys(multiSeedRows[0]), multiSeedRows);
    writeCsv(path.join(outDir, "aggregate_statistics.csv"), Object.keys(aggregateRows[0]), aggregateRows);
    writeCsv(path.join(outDir, "contamination_sweep.csv"), Object.keys(contaminationRows[0]), contaminationRows);
    writeCsv(path.join(outDir, "extended_ablation.csv"), Object.keys(ablationRows[0]), ablationRows);
    writeCsv(path.join(outDir, "runtime_benchmark.csv"), Object.keys(runtimeRows[0]), runtimeRows);

    // Graph 1: Alpha vs Average Calibration Amplification (one line per lambda)
    fs.writeFileSync(
      path.join(outDir, "plot1_alpha_vs_cal_amplification.svg"),
      renderLineSvg({
        title: "Plot 1: Alpha vs Average Calibration Multiplier (n_cal / n_eff)",
        subtitle: "30 seeds x 18 synthetic scenarios; lambda caps upward amplification (n_cal <= lambda * n_eff).",
        xLabel: "Historical Correction Strength (alpha)",
        yLabel: "Mean Calibration Multiplier (n_cal / n_eff)",
        xValues: ALPHAS,
        series: LAMBDAS.map((lam, i) => ({
          name: `lambda = ${lam}`,
          color: ["#0f766e", "#2563eb", "#7c3aed", "#dc2626"][i],
          dash: ["", "6,3", "4,2", "2,2"][i],
          values: ALPHAS.map((a) => sensitivityRows.find((r) => r.alpha === a && r.lambda === lam).avg_calibration_multiplier),
        })),
      }),
      "utf8"
    );

    // Graph 2: Alpha vs Coordinated-Report Score Inflation
    fs.writeFileSync(
      path.join(outDir, "plot2_alpha_vs_coord_inflation.svg"),
      renderLineSvg({
        title: "Plot 2: Alpha vs Coordinated-Report Score Inflation (C, D, S16)",
        subtitle: "Score difference relative to single-report complaint under identical group, age, and priority.",
        xLabel: "Historical Correction Strength (alpha)",
        yLabel: "Mean Score Inflation (Δ P(t))",
        xValues: ALPHAS,
        series: LAMBDAS.map((lam, i) => ({
          name: `lambda = ${lam}`,
          color: ["#0f766e", "#2563eb", "#7c3aed", "#dc2626"][i],
          dash: ["", "6,3", "4,2", "2,2"][i],
          values: ALPHAS.map((a) => sensitivityRows.find((r) => r.alpha === a && r.lambda === lam).coord_score_inflation),
        })),
      }),
      "utf8"
    );

    // Graph 3: Alpha vs Independent-Report Retention
    fs.writeFileSync(
      path.join(outDir, "plot3_alpha_vs_indep_retention.svg"),
      renderLineSvg({
        title: "Plot 3: Alpha vs Independent-Report Score Retention (A, E, S17)",
        subtitle: "Ratio of final score to M2_neff_only reference (higher = retains more independent-volume signal).",
        xLabel: "Historical Correction Strength (alpha)",
        yLabel: "Mean Retention Ratio (score / M2)",
        xValues: ALPHAS,
        yMinFixed: 0.5,
        yMaxFixed: 1.08,
        series: LAMBDAS.map((lam, i) => ({
          name: `lambda = ${lam}`,
          color: ["#0f766e", "#2563eb", "#7c3aed", "#dc2626"][i],
          dash: ["", "6,3", "4,2", "2,2"][i],
          values: ALPHAS.map((a) => sensitivityRows.find((r) => r.alpha === a && r.lambda === lam).indep_score_retention),
        })),
      }),
      "utf8"
    );

    // Graph 4: Lambda vs Maximum Calibrated Count
    fs.writeFileSync(
      path.join(outDir, "plot4_lambda_vs_max_ncal.svg"),
      renderLineSvg({
        title: "Plot 4: Bound Parameter (lambda) vs Maximum Calibrated Count (n_cal)",
        subtitle: "Maximum n_cal observed across 30 seeds x 18 scenarios for each historical correction strength alpha.",
        xLabel: "Maximum Calibration Multiplier (lambda)",
        yLabel: "Max Calibrated Count (n_cal)",
        xValues: LAMBDAS,
        series: ALPHAS.map((a, i) => ({
          name: `alpha = ${a}`,
          color: ["#334155", "#0ea5e9", "#2563eb", "#f59e0b", "#dc2626"][i],
          dash: ["", "6,3", "4,2", "8,2", ""][i],
          values: LAMBDAS.map((lam) => sensitivityRows.find((r) => r.alpha === a && r.lambda === lam).max_calibrated_count),
        })),
      }),
      "utf8"
    );

    // Graph 5: Historical Contamination vs Final Priority Score
    fs.writeFileSync(
      path.join(outDir, "plot5_contamination_vs_score.svg"),
      renderLineSvg({
        title: "Plot 5: Historical Contamination vs Final Priority Score (Mess Hall, n=8 indep.)",
        subtitle: "Fraction of 10 verified historical clusters containing coordinated bursts (30 seeds).",
        xLabel: "Historical Contamination Fraction",
        yLabel: "Mean Final Priority Score P(t)",
        xValues: CONTAMINATION_LEVELS.map((f) => `${Math.round(f * 100)}%`),
        isCategorical: true,
        series: [
          { name: "BASELINE_HDPS", color: "#334155", values: contaminationRows.map((r) => r.mean_score_base) },
          { name: "RAHC_HDPS (alpha=1, unbound)", color: "#dc2626", dash: "6,3", values: contaminationRows.map((r) => r.mean_score_rahc) },
          { name: "CB-RAHC (alpha=0.5, lambda=2)", color: "#0ea5e9", dash: "4,2", values: contaminationRows.map((r) => r.mean_score_ctrl) },
        ],
      }),
      "utf8"
    );

    // Graph 6: Baseline vs RAHC vs Controlled RAHC (key scenarios)
    const keySc = [
      "A_normal_independent",
      "B_low_activity",
      "C_coordinated_reporting",
      "E_genuine_high_volume",
      "F_contaminated_history",
      "G_cold_start_group",
      "S09_mixed_indep_and_dep",
      "S11_paraphrased_low_overlap",
      "S12_similar_independent",
      "S17_clean_curr_contam_hist",
    ];
    const keyAgg = keySc.map((k) => aggregateRows.find((r) => r.scenario === k));
    const keyLabels = keySc.map((k) => k.replace(/_/g, " ").replace(/^[A-Z]\d*\s/, (m) => m.trim() + ": ").slice(0, 20));
    fs.writeFileSync(
      path.join(outDir, "plot6_base_vs_rahc_vs_controlled.svg"),
      renderGroupedBarSvg({
        title: "Plot 6: Mean Priority Score P(t) — BASELINE vs RAHC vs CB-RAHC (30 Seeds)",
        subtitle: "Default provisional CB-RAHC parameters: alpha = 0.5, lambda = 2.0.",
        yLabel: "Mean Final Priority Score P(t)",
        categories: keyLabels,
        yMaxOverride: 1.0,
        series: [
          { name: "BASELINE_HDPS", color: "#334155", values: keyAgg.map((r) => r.base_mean) },
          { name: "RAHC_HDPS", color: "#dc2626", values: keyAgg.map((r) => r.rahc_mean) },
          { name: "CB-RAHC (0.5, 2)", color: "#0ea5e9", values: keyAgg.map((r) => r.ctrl_mean) },
        ],
      }),
      "utf8"
    );

    // Graph 7: Multi-seed mean CB-RAHC score with 95% CI error bars
    fs.writeFileSync(
      path.join(outDir, "plot7_multiseed_mean_ci.svg"),
      renderGroupedBarSvg({
        title: "Plot 7: Multi-Seed Mean Score with 95% Confidence Intervals (n=30 Seeds)",
        subtitle: "CB-RAHC-HDPS (alpha=0.5, lambda=2) compared with BASELINE_HDPS across key scenarios.",
        yLabel: "Mean Final Priority Score P(t)",
        categories: keyLabels,
        yMaxOverride: 1.0,
        series: [
          { name: "BASELINE_HDPS (mean)", color: "#64748b", values: keyAgg.map((r) => r.base_mean) },
          { name: "CB-RAHC (mean ± 95% CI)", color: "#0f766e", values: keyAgg.map((r) => r.ctrl_mean) },
        ],
        errorBars: [
          { lo: keyAgg.map((r) => r.base_mean - r.base_sd / Math.sqrt(30) * 2.045), hi: keyAgg.map((r) => r.base_mean + r.base_sd / Math.sqrt(30) * 2.045) },
          { lo: keyAgg.map((r) => r.ctrl_ci95_low), hi: keyAgg.map((r) => r.ctrl_ci95_high) },
        ],
      }),
      "utf8"
    );

    // Graph 8: Processing time vs cluster size
    fs.writeFileSync(
      path.join(outDir, "plot8_runtime_vs_cluster_size.svg"),
      renderLineSvg({
        title: "Plot 8: Mean Per-Cluster Scoring Runtime vs Report Cluster Size (n)",
        subtitle: "O(n^2) pairwise lexical-temporal dependence dominates; CB-RAHC adds negligible overhead over BASELINE.",
        xLabel: "Report Cluster Size (n reports)",
        yLabel: "Mean Scoring Time (ms)",
        xValues: RUNTIME_SIZES,
        series: [
          { name: "BASELINE_HDPS", color: "#334155", values: runtimeRows.map((r) => r.baseline_ms) },
          { name: "RAHC_HDPS", color: "#dc2626", dash: "6,3", values: runtimeRows.map((r) => r.rahc_ms) },
          { name: "CB-RAHC (0.5, 2)", color: "#0ea5e9", dash: "4,2", values: runtimeRows.map((r) => r.controlled_rahc_ms) },
        ],
      }),
      "utf8"
    );

    // Markdown summary
    const md = [
      "# Controlled & Bounded RAHC-HDPS (CB-RAHC-HDPS) Experiment Summary",
      "",
      `- **Seeds:** 30 deterministic seeds (\`${SEEDS[0]}..${SEEDS[SEEDS.length - 1]}\`)`,
      `- **Scenarios:** 18 (A–H + S09–S18)`,
      `- **Provisional default parameters:** \`alpha = ${CONTROLLED_RAHC_ALPHA}\`, \`lambda = ${CONTROLLED_RAHC_MAX_MULTIPLIER}\``,
      `- **Parameter grid:** \`alpha ∈ [${ALPHAS.join(", ")}]\` × \`lambda ∈ [${LAMBDAS.join(", ")}]\` (20 combinations)`,
      `- **Data source:** Pure in-memory synthetic objects (zero MongoDB access).`,
      "",
      "## Aggregate Multi-Seed Comparison (n=30 Seeds)",
      "",
      "| Scenario | Group | Base Mean | RAHC Mean | CB-RAHC Mean (95% CI) | CB-RAHC−Base | Bound Rate |",
      "|---|---|---:|---:|---|---:|---:|",
      ...aggregateRows.map(
        (r) =>
          `| ${r.scenario} | ${r.group} | ${r.base_mean} | ${r.rahc_mean} | ${r.ctrl_mean} [${r.ctrl_ci95_low}, ${r.ctrl_ci95_high}] | ${r.diff_ctrl_mean >= 0 ? "+" : ""}${r.diff_ctrl_mean} | ${(r.bound_trigger_rate * 100).toFixed(1)}% |`
      ),
      "",
      "## Parameter Sensitivity & Pareto Trade-Off Table",
      "",
      "| alpha | lambda | Mean Score | Max n_cal | Avg Mult | Coord Infl. | Indep Ret. | Spearman ρ | Bound Rate | Pareto? |",
      "|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|",
      ...sensitivityRows.map(
        (r) =>
          `| ${r.alpha} | ${r.lambda} | ${r.mean_final_score} | ${r.max_calibrated_count} | ${r.avg_calibration_multiplier} | ${r.coord_score_inflation} | ${r.indep_score_retention} | ${r.mean_spearman_rho} | ${(r.bound_trigger_rate * 100).toFixed(1)}% | ${r.pareto_optimal ? "YES" : "no"} |`
      ),
      "",
      "## Historical Contamination Sweep (Mess Hall, 8 Independent Reports, 30 Seeds)",
      "",
      "| Contam % | b_g (Base) | b_g* (RAHC) | b_g_ctrl (0.5) | Base P(t) | RAHC P(t) | CB-RAHC P(t) |",
      "|---:|---:|---:|---:|---:|---:|---:|",
      ...contaminationRows.map(
        (r) =>
          `| ${Math.round(r.contamination_fraction * 100)}% | ${r.mean_b_g_base} | ${r.mean_b_g_rahc} | ${r.mean_b_g_ctrl} | ${r.mean_score_base} | ${r.mean_score_rahc} | ${r.mean_score_ctrl} |`
      ),
      "",
      "## Limitations & Disclosures",
      "",
      "- Lexical-temporal overlap is a report-dependence proxy, **not** proof of malicious coordination. Paraphrased dependent reports (`S11_paraphrased_low_overlap`) evade lexical discounting and receive high scores under **all** modes.",
      "- Similar independent reports (`S12_similar_independent`) are discounted when lexical similarity is high.",
      "- `b_g`, `b_g*`, and `b_g_controlled` are historical calibration proxies, **not** true underreporting probabilities.",
      "- Even with `0 < alpha < 1`, `b_g_controlled <= b_g` holds whenever `b_g* <= b_g`, so interpolation alone can still amplify calibrated counts.",
      "- No fairness guarantee, NDCG, accuracy, or underreporting-correction claims are made.",
    ];
    fs.writeFileSync(path.join(outDir, "controlled_experiment_summary.md"), md.join("\n") + "\n", "utf8");
  }

  return {
    seeds: SEEDS,
    aggregateRows,
    sensitivityRows,
    contaminationRows,
    ablationRows,
    runtimeRows,
    controlledComparisonRows,
    multiSeedCount: multiSeedRows.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = runControlledExperiment({ writeOutputs: true, outDir: DEFAULT_OUT_DIR });
  console.log(`CB-RAHC-HDPS experiment complete.`);
  console.log(`Seeds: ${res.seeds.length}, Multi-seed rows: ${res.multiSeedCount}, Sensitivity combos: ${res.sensitivityRows.length}`);
  console.log(`Outputs written to: ${DEFAULT_OUT_DIR}`);
  console.table(
    res.sensitivityRows.map((r) => ({
      alpha: r.alpha,
      lambda: r.lambda,
      max_nCal: r.max_calibrated_count,
      avg_mult: r.avg_calibration_multiplier,
      coord_infl: r.coord_score_inflation,
      indep_ret: r.indep_score_retention,
      spearman: r.mean_spearman_rho,
      bound_pct: `${(r.bound_trigger_rate * 100).toFixed(1)}%`,
      pareto: r.pareto_optimal ? "YES" : "no",
    }))
  );
}
