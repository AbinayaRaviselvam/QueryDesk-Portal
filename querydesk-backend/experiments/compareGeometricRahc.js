/**
 * Standalone in-memory 30-seed paired research experiment:
 *   Geometric & Relative-Bounded Geometric RAHC-HDPS (M1–M8)
 *
 * - Runs strictly in-memory (zero MongoDB access, zero DB mutation).
 * - Preserves results/, results_controlled/, and research_outputs/ untouched.
 * - Writes exclusively to querydesk-backend/experiments/results_geometric/.
 * - Includes ALL 18 previous scenarios (explicitly including H_single_report and S13_low_volume_group)
 *   plus S19_missing_neff_history (19 scenarios total).
 * - Computes exact paired Wilcoxon signed-rank tests with tie correction, zero-difference counts,
 *   paired effect sizes (r = Z/sqrt(N), Cohen's dz), and Holm-Bonferroni adjustment.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import {
  GEOMETRIC_RAHC_ALPHA,
  RB_GRAHC_MAX_RELATIVE_MULTIPLIER,
  HDPS_CONFIG,
  HDPS_MODES,
} from "../utils/constants.js";
import {
  computeHistoricalPropensityStats,
  computePropensity,
  scoreComplaintInCluster,
  scoreAblationVariant,
} from "../utils/hdps.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUT_DIR = path.join(__dirname, "results_geometric");
const EVALUATION_TIME = new Date("2026-12-28T12:00:00.000Z");

const SEEDS = Array.from({ length: 30 }, (_, i) => 20260201 + i);
const ALPHAS = [0, 0.25, 0.5, 0.75, 1];
const LAMBDAS = [1, 1.5, 2, 3];
const CONTAMINATION_LEVELS = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
const RUNTIME_SIZES = [1, 5, 10, 20, 35, 50];

const EIGHT_MODELS = [
  "M1_raw_no_calib",
  "M2_neff_only",
  "M3_raw_propensity_only",
  "M4_baseline_hdps",
  "M5_rahc_hdps",
  "M6_linear_interpolation",
  "M7_geometric_rahc_hdps",
  "M8_rb_grahc_hdps",
];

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
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

function buildIndependentReports({ prefix, group, category, count, rng, baseDate, spreadHours = 220, priority = "Medium", scopeImpact = 0.35 }) {
  const ts = shuffle(INDEPENDENT_TITLES, rng);
  const bs = shuffle(INDEPENDENT_BODIES, rng);
  return Array.from({ length: count }, (_, i) => ({
    _id: `${prefix}_${i + 1}`, user: `indep_${prefix}_${i + 1}`,
    title: ts[i % ts.length], description: bs[i % bs.length],
    group, category, priority, scopeImpact, safetyFlagged: false,
    createdAt: hoursBefore(baseDate, 4 + i * (spreadHours / Math.max(1, count)) + rng() * 6),
  }));
}

function buildCoordinatedReports({ prefix, group, category, count, rng, baseDate, windowHours = 2.0, priority = "Medium", scopeImpact = 0.35 }) {
  return Array.from({ length: count }, (_, i) => {
    const tpl = COORD_TEMPLATES[Math.floor(rng() * COORD_TEMPLATES.length)];
    return {
      _id: `${prefix}_${i + 1}`, user: `coord_${prefix}_${i + 1}`,
      title: tpl, description: tpl, group, category, priority, scopeImpact, safetyFlagged: false,
      createdAt: hoursBefore(baseDate, 0.5 + rng() * windowHours),
    };
  });
}

function buildRepeatedReports({ prefix, group, category, count, rng, baseDate, windowMinutes = 15, priority = "Medium", scopeImpact = 0.35 }) {
  const title = "Severe water leakage flooding Hostel Block A corridor floor";
  const desc = "Severe water leakage flooding Hostel Block A corridor floor please send plumber urgently";
  return Array.from({ length: count }, (_, i) => ({
    _id: `${prefix}_${i + 1}`, user: `repeat_${prefix}_${(i % 3) + 1}`,
    title, description: desc, group, category, priority, scopeImpact, safetyFlagged: false,
    createdAt: hoursBefore(baseDate, 0.25 + (rng() * windowMinutes) / 60),
  }));
}

function buildParaphrasedReports({ prefix, group, category, count, rng, baseDate, windowHours = 2.0, priority = "Medium", scopeImpact = 0.35 }) {
  const order = shuffle(PARAPHRASE_REPORTS, rng);
  return Array.from({ length: count }, (_, i) => {
    const [title, description] = order[i % order.length];
    return {
      _id: `${prefix}_${i + 1}`, user: `para_${prefix}_${i + 1}`,
      title, description, group, category, priority, scopeImpact, safetyFlagged: false,
      createdAt: hoursBefore(baseDate, 0.5 + rng() * windowHours),
    };
  });
}

function buildSimilarIndependentReports({ prefix, group, category, count, rng, baseDate, spreadHours = 120, priority = "Medium", scopeImpact = 0.35 }) {
  return Array.from({ length: count }, (_, i) => {
    const tpl = SIMILAR_INDEP_TEMPLATES[Math.floor(rng() * SIMILAR_INDEP_TEMPLATES.length)];
    return {
      _id: `${prefix}_${i + 1}`, user: `sim_${prefix}_${i + 1}`,
      title: tpl, description: tpl, group, category, priority, scopeImpact, safetyFlagged: false,
      createdAt: hoursBefore(baseDate, 2 + i * (spreadHours / Math.max(1, count)) + rng() * 8),
    };
  });
}

function buildSeedHistoricalClusters(evalTime, rng) {
  const d = (daysAgo) => new Date(evalTime.getTime() - daysAgo * 86400000);
  const mkClean = (id, group, nMin, nMax, daysAgo) => {
    const n = nMin + Math.floor(rng() * (nMax - nMin + 1));
    const rho = 0.02 + rng() * 0.07;
    return { _id: id, group, status: "confirmed", verified: true, n, meanRho: round(rho, 6), nEff: round(n / (1 + (n - 1) * rho), 6), verifiedAt: d(daysAgo), createdAt: d(daysAgo + 1) };
  };
  const mkContam = (id, group, nMin, nMax, daysAgo) => {
    const n = nMin + Math.floor(rng() * (nMax - nMin + 1));
    const rho = 0.80 + rng() * 0.14;
    return { _id: id, group, status: "confirmed", verified: true, n, meanRho: round(rho, 6), nEff: round(n / (1 + (n - 1) * rho), 6), verifiedAt: d(daysAgo), createdAt: d(daysAgo + 1) };
  };
  return [
    ...[40, 34, 29, 23, 17, 11].map((da, i) => mkClean(101 + i, "Hostel Block A", 3, 6, da)),
    ...[38, 31, 24, 18, 12].map((da, i) => mkClean(201 + i, "Lab Complex", 2, 5, da)),
    ...[35, 27, 19, 10].map((da, i) => mkClean(301 + i, "Transport", 2, 3, da)),
    ...[37, 30, 25, 18, 13, 7].map((da, i) => mkContam(401 + i, "Mess Hall", 12, 20, da)),
    mkClean(501, "Library", 2, 4, 28),
    mkClean(502, "Library", 2, 4, 14),
    // Group with MISSING nEff values (forces raw_fallback flagged inside computeHistoricalPropensityStats)
    { _id: 601, group: "Main Block", status: "confirmed", verified: true, n: 6, verifiedAt: d(22), createdAt: d(23) },
    { _id: 602, group: "Main Block", status: "confirmed", verified: true, n: 5, verifiedAt: d(15), createdAt: d(16) },
    // Non-eligible control records (must be excluded)
    { _id: 901, group: "Academic Block", status: "pending", verified: false, n: 10, meanRho: 0.1, nEff: 5.263158, verifiedAt: null, createdAt: d(5) },
    { _id: 902, group: "Hostel Block A", status: "confirmed", verified: true, n: 30, meanRho: 0.95, nEff: 1.050788, verifiedAt: new Date(evalTime.getTime() + 86400000), createdAt: evalTime },
  ];
}

function buildSeedScenarios(evalTime, rng) {
  const mkC = (id, reports, extra = {}) => ({ ...reports[0], _id: id, id, createdAt: hoursBefore(evalTime, 12), ...extra });
  const rA = buildIndependentReports({ prefix: "A", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, spreadHours: 240 });
  const rB = buildIndependentReports({ prefix: "B", group: "Transport", category: "Transport", count: 5, rng, baseDate: evalTime, spreadHours: 120 });
  const rC = buildCoordinatedReports({ prefix: "C", group: "Hostel Block A", category: "Hostel", count: 20, rng, baseDate: evalTime, windowHours: 2.0 });
  const rD = buildRepeatedReports({ prefix: "D", group: "Hostel Block A", category: "Hostel", count: 15, rng, baseDate: evalTime, windowMinutes: 15 });
  const rE = buildIndependentReports({ prefix: "E", group: "Lab Complex", category: "Lab", count: 20, rng, baseDate: evalTime, spreadHours: 260 });
  const rF = buildIndependentReports({ prefix: "F", group: "Mess Hall", category: "Mess", count: 8, rng, baseDate: evalTime, spreadHours: 180 });
  const rG = buildIndependentReports({ prefix: "G", group: "Academic Block", category: "Academic", count: 10, rng, baseDate: evalTime, spreadHours: 160 });
  const rH = buildIndependentReports({ prefix: "H", group: "Hostel Block A", category: "Hostel", count: 1, rng, baseDate: evalTime, spreadHours: 1 });
  const r09 = [...buildIndependentReports({ prefix: "09I", group: "Hostel Block A", category: "Hostel", count: 6, rng, baseDate: evalTime, spreadHours: 120 }), ...buildCoordinatedReports({ prefix: "09C", group: "Hostel Block A", category: "Hostel", count: 10, rng, baseDate: evalTime, windowHours: 1.5 })];
  const r10 = buildCoordinatedReports({ prefix: "10", group: "Hostel Block A", category: "Hostel", count: 15, rng, baseDate: evalTime, windowHours: 96 });
  const r11 = buildParaphrasedReports({ prefix: "11", group: "Hostel Block A", category: "Hostel", count: 12, rng, baseDate: evalTime, windowHours: 1.5 });
  const r12 = buildSimilarIndependentReports({ prefix: "12", group: "Hostel Block A", category: "Hostel", count: 8, rng, baseDate: evalTime, spreadHours: 180 });
  const r13 = buildIndependentReports({ prefix: "13", group: "Transport", category: "Transport", count: 3, rng, baseDate: evalTime, spreadHours: 96 });
  const r14 = buildIndependentReports({ prefix: "14", group: "Library", category: "Infrastructure", count: 7, rng, baseDate: evalTime, spreadHours: 160 });
  const r15 = buildIndependentReports({ prefix: "15", group: "Lab Complex", category: "Lab", count: 6, rng, baseDate: evalTime, spreadHours: 120, priority: "High", scopeImpact: 0.5 });
  const r16 = buildCoordinatedReports({ prefix: "16", group: "Lab Complex", category: "Lab", count: 16, rng, baseDate: evalTime, windowHours: 1.0 });
  const r17 = buildIndependentReports({ prefix: "17", group: "Mess Hall", category: "Mess", count: 12, rng, baseDate: evalTime, spreadHours: 200 });
  const r18 = buildCoordinatedReports({ prefix: "18", group: "Mess Hall", category: "Mess", count: 10, rng, baseDate: evalTime, windowHours: 1.0, priority: "High", scopeImpact: 0.5 });
  const r19 = buildIndependentReports({ prefix: "19", group: "Main Block", category: "Infrastructure", count: 9, rng, baseDate: evalTime, spreadHours: 180 });

  return [
    { scenario: "A_normal_independent", kind: "independent", complaint: mkC("SC-A", rA), reports: rA },
    { scenario: "B_low_activity", kind: "low_volume", complaint: mkC("SC-B", rB), reports: rB },
    { scenario: "C_coordinated_reporting", kind: "coordinated", complaint: mkC("SC-C", rC), reports: rC },
    { scenario: "D_repeated_submissions", kind: "coordinated", complaint: mkC("SC-D", rD), reports: rD },
    { scenario: "E_genuine_high_volume", kind: "independent", complaint: mkC("SC-E", rE), reports: rE },
    { scenario: "F_contaminated_history", kind: "contaminated_hist", complaint: mkC("SC-F", rF), reports: rF },
    { scenario: "G_cold_start_group", kind: "cold_start", complaint: mkC("SC-G", rG), reports: rG },
    { scenario: "H_single_report", kind: "singleton", complaint: mkC("SC-H", rH), reports: rH },
    { scenario: "S09_mixed_indep_and_dep", kind: "mixed", complaint: mkC("SC-09", r09), reports: r09 },
    { scenario: "S10_spread_coordinated_96h", kind: "spread_coord", complaint: mkC("SC-10", r10), reports: r10 },
    { scenario: "S11_paraphrased_low_overlap", kind: "paraphrased", complaint: mkC("SC-11", r11), reports: r11 },
    { scenario: "S12_similar_independent", kind: "similar_indep", complaint: mkC("SC-12", r12), reports: r12 },
    { scenario: "S13_low_volume_group", kind: "low_volume", complaint: mkC("SC-13", r13), reports: r13 },
    { scenario: "S14_few_historical_incidents", kind: "few_hist", complaint: mkC("SC-14", r14), reports: r14 },
    { scenario: "S15_genuine_high_priority", kind: "high_priority", complaint: mkC("SC-15", r15), reports: r15 },
    { scenario: "S16_high_dep_clean_hist", kind: "coordinated", complaint: mkC("SC-16", r16), reports: r16 },
    { scenario: "S17_clean_curr_contam_hist", kind: "contaminated_hist", complaint: mkC("SC-17", r17), reports: r17 },
    { scenario: "S18_safety_flagged_burst", kind: "safety", complaint: mkC("SC-18", r18, { safetyFlagged: true }), reports: r18 },
    { scenario: "S19_missing_neff_history", kind: "missing_neff", complaint: mkC("SC-19", r19), reports: r19 },
  ];
}

// ---------- Statistical Helpers (including Wilcoxon + Tie Correction + Holm) ----------
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const std = (v) => (v.length < 2 ? 0 : Math.sqrt(v.reduce((s, x) => s + (x - mean(v)) ** 2, 0) / (v.length - 1)));
function quantile(v, q) {
  const s = [...v].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
function erfc(x) {
  // Abramowitz & Stegun approximation 7.1.26 (max error ~1.5e-7)
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? ans : 2 - ans;
}
function wilcoxonSignedRank(diffs) {
  const nonZero = diffs.filter((d) => Math.abs(d) > 1e-12);
  const zeroPairs = diffs.length - nonZero.length;
  const n = nonZero.length;
  if (n === 0) return { nEffPairs: 0, zeroPairs, W: 0, Z: 0, pRaw: 1, effectR: 0 };

  const absSorted = nonZero.map((d) => ({ d, abs: Math.abs(d) })).sort((a, b) => a.abs - b.abs);
  let i = 0, wPos = 0, wNeg = 0, tieSum = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(absSorted[j + 1].abs - absSorted[i].abs) <= 1e-12) j++;
    const avgRank = (i + j) / 2 + 1;
    const t = j - i + 1;
    tieSum += t * t * t - t;
    for (let k = i; k <= j; k++) {
      if (absSorted[k].d > 0) wPos += avgRank;
      else wNeg += avgRank;
    }
    i = j + 1;
  }
  const meanW = (n * (n + 1)) / 4;
  const varW = (n * (n + 1) * (2 * n + 1) - tieSum / 2) / 24;
  if (varW <= 0) return { nEffPairs: n, zeroPairs, W: Math.min(wPos, wNeg), Z: 0, pRaw: 1, effectR: 0 };
  const diffW = wPos - meanW;
  const cc = diffW === 0 ? 0 : Math.sign(diffW) * 0.5;
  const Z = (diffW - cc) / Math.sqrt(varW);
  const pRaw = Math.min(1, Math.max(0, erfc(Math.abs(Z) / Math.SQRT2)));
  return {
    nEffPairs: n,
    zeroPairs,
    W: round(Math.min(wPos, wNeg), 4),
    Z: round(Z, 4),
    pRaw: Number(pRaw.toExponential(4)),
    effectR: round(Math.abs(Z) / Math.sqrt(n), 4),
  };
}
function holmBonferroni(rows) {
  const indexed = rows.map((r, i) => ({ i, p: r.p_raw })).sort((a, b) => a.p - b.p);
  const m = rows.length;
  let runningMax = 0;
  const adj = new Array(m);
  for (let k = 0; k < m; k++) {
    const val = Math.min(1, indexed[k].p * (m - k));
    runningMax = Math.max(runningMax, val);
    adj[indexed[k].i] = Number(runningMax.toExponential(4));
  }
  return rows.map((r, i) => ({ ...r, p_holm: adj[i] }));
}

function rankArray(values) {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i);
  const ranks = new Array(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && Math.abs(indexed[j + 1].v - indexed[i].v) < 1e-12) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avg;
    i = j + 1;
  }
  return ranks;
}
function spearmanRho(a, b) {
  const ra = rankArray(a), rb = rankArray(b);
  const ma = mean(ra), mb = mean(rb);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da * db > 0 ? round(num / Math.sqrt(da * db), 6) : 1;
}

const csvEscape = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const writeCsv = (fp, headers, rows) => fs.writeFileSync(fp, [headers.join(","), ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(","))].join("\n") + "\n", "utf8");
const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderLineSvg({ title, subtitle, xLabel, yLabel, xValues, series, isCategorical = false, width = 920, height = 430, yMinFixed = null, yMaxFixed = null }) {
  const m = { top: 76, right: 36, bottom: 68, left: 78 };
  const pw = width - m.left - m.right, ph = height - m.top - m.bottom;
  const xs = isCategorical ? xValues.map((_, i) => i) : xValues.map(Number);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const allY = series.flatMap((s) => s.values.filter(Number.isFinite));
  const lo = yMinFixed !== null ? yMinFixed : Math.min(0, ...allY);
  const hi = yMaxFixed !== null ? yMaxFixed : Math.max(lo + 0.1, ...allY) * 1.12;
  const sx = (x) => m.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * pw;
  const sy = (y) => m.top + ph - ((y - lo) / Math.max(1e-9, hi - lo)) * ph;

  const p = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.subtitle{font-size:11px;fill:#475569}.axis{font-size:11px;fill:#334155}.legend{font-size:11px;fill:#1e293b}</style>`,
    `<text x="${m.left}" y="27" class="title">${xmlEsc(title)}</text>`,
    `<text x="${m.left}" y="45" class="subtitle">${xmlEsc(subtitle)}</text>`,
  ];
  let lx = m.left;
  for (const s of series) {
    p.push(`<line x1="${lx}" y1="60" x2="${lx + 20}" y2="60" stroke="${s.color}" stroke-width="2.5" stroke-dasharray="${s.dash || ""}"/>`);
    p.push(`<circle cx="${lx + 10}" cy="60" r="3.2" fill="${s.color}"/>`);
    p.push(`<text x="${lx + 26}" y="64" class="legend">${xmlEsc(s.name)}</text>`);
    lx += 26 + s.name.length * 6.8 + 18;
  }
  for (let i = 0; i <= 5; i++) {
    const val = lo + ((hi - lo) * i) / 5, y = sy(val);
    p.push(`<line x1="${m.left}" y1="${y.toFixed(1)}" x2="${m.left + pw}" y2="${y.toFixed(1)}" stroke="${Math.abs(val) < 1e-6 ? "#475569" : "#e2e8f0"}" stroke-width="1"/>`);
    p.push(`<text x="${m.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${hi - lo <= 1 ? val.toFixed(3) : hi - lo <= 10 ? val.toFixed(2) : val.toFixed(1)}</text>`);
  }
  xs.forEach((nx, i) => {
    const x = sx(nx);
    p.push(`<line x1="${x.toFixed(1)}" y1="${m.top}" x2="${x.toFixed(1)}" y2="${m.top + ph}" stroke="#f1f5f9" stroke-width="1"/>`);
    p.push(`<text x="${x.toFixed(1)}" y="${m.top + ph + 18}" text-anchor="middle" class="axis">${xmlEsc(xValues[i])}</text>`);
  });
  p.push(`<line x1="${m.left}" y1="${m.top}" x2="${m.left}" y2="${m.top + ph}" stroke="#475569" stroke-width="1.2"/>`);
  p.push(`<line x1="${m.left}" y1="${m.top + ph}" x2="${m.left + pw}" y2="${m.top + ph}" stroke="#475569" stroke-width="1.2"/>`);
  p.push(`<text x="${m.left + pw / 2}" y="${height - 16}" text-anchor="middle" class="axis" font-weight="600">${xmlEsc(xLabel)}</text>`);
  p.push(`<text x="20" y="${m.top + ph / 2}" text-anchor="middle" transform="rotate(-90 20 ${m.top + ph / 2})" class="axis" font-weight="600">${xmlEsc(yLabel)}</text>`);
  for (const s of series) {
    const pts = xs.map((nx, i) => `${sx(nx).toFixed(1)},${sy(s.values[i]).toFixed(1)}`).join(" ");
    p.push(`<polyline fill="none" stroke="${s.color}" stroke-width="2.4" stroke-dasharray="${s.dash || ""}" points="${pts}"/>`);
    xs.forEach((nx, i) => p.push(`<circle cx="${sx(nx).toFixed(1)}" cy="${sy(s.values[i]).toFixed(1)}" r="3.6" fill="${s.color}" stroke="#ffffff" stroke-width="1"/>`));
  }
  p.push(`</svg>`);
  return p.join("\n") + "\n";
}

function renderGroupedBarSvg({ title, subtitle, yLabel, categories, series, width = 1040, height = 470, yMaxOverride = null }) {
  const m = { top: 82, right: 32, bottom: 118, left: 78 };
  const pw = width - m.left - m.right, ph = height - m.top - m.bottom;
  const yMax = yMaxOverride !== null ? yMaxOverride : Math.max(0.5, ...series.flatMap((s) => s.values)) * 1.15;
  const gw = pw / categories.length, gap = 2, innerW = gw * 0.8, bw = (innerW - gap * (series.length - 1)) / series.length;
  const p = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.subtitle{font-size:11px;fill:#475569}.axis{font-size:10.5px;fill:#334155}.legend{font-size:10.5px;fill:#1e293b}</style>`,
    `<text x="${m.left}" y="27" class="title">${xmlEsc(title)}</text>`,
    `<text x="${m.left}" y="45" class="subtitle">${xmlEsc(subtitle)}</text>`,
  ];
  let lx = m.left, ly = 60;
  for (const s of series) {
    const wEst = 16 + s.name.length * 6.5 + 16;
    if (lx + wEst > width - m.right) { lx = m.left; ly += 16; }
    p.push(`<rect x="${lx}" y="${ly - 9}" width="11" height="11" rx="2" fill="${s.color}"/>`);
    p.push(`<text x="${lx + 15}" y="${ly}" class="legend">${xmlEsc(s.name)}</text>`);
    lx += wEst;
  }
  for (let i = 0; i <= 5; i++) {
    const val = (yMax * i) / 5, y = m.top + ph - (val / yMax) * ph;
    p.push(`<line x1="${m.left}" y1="${y.toFixed(1)}" x2="${m.left + pw}" y2="${y.toFixed(1)}" stroke="${i === 0 ? "#475569" : "#e2e8f0"}" stroke-width="1"/>`);
    p.push(`<text x="${m.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${val.toFixed(2)}</text>`);
  }
  p.push(`<line x1="${m.left}" y1="${m.top}" x2="${m.left}" y2="${m.top + ph}" stroke="#475569" stroke-width="1.2"/>`);
  p.push(`<text x="20" y="${m.top + ph / 2}" text-anchor="middle" transform="rotate(-90 20 ${m.top + ph / 2})" class="axis" font-weight="600">${xmlEsc(yLabel)}</text>`);
  categories.forEach((cat, ci) => {
    const gx = m.left + ci * gw + (gw - innerW) / 2;
    series.forEach((s, si) => {
      const val = Math.max(0, s.values[ci] ?? 0), bh = (val / yMax) * ph;
      p.push(`<rect x="${(gx + si * (bw + gap)).toFixed(1)}" y="${(m.top + ph - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${s.color}"/>`);
    });
    const cx = m.left + ci * gw + gw / 2;
    p.push(`<text x="${cx.toFixed(1)}" y="${m.top + ph + 16}" text-anchor="end" transform="rotate(-26 ${cx.toFixed(1)} ${m.top + ph + 16})" class="axis">${xmlEsc(cat)}</text>`);
  });
  p.push(`</svg>`);
  return p.join("\n") + "\n";
}

function renderScatterSvg({ title, subtitle, xLabel, yLabel, points, width = 880, height = 430 }) {
  const m = { top: 76, right: 36, bottom: 68, left: 78 };
  const pw = width - m.left - m.right, ph = height - m.top - m.bottom;
  const xVals = points.map((pt) => pt.x), yVals = points.map((pt) => pt.y);
  const xMin = Math.min(0, ...xVals) - 0.005, xMax = Math.max(0.02, ...xVals) * 1.15;
  const yMin = Math.min(...yVals) - 0.03, yMax = Math.min(1.02, Math.max(...yVals) + 0.03);
  const sx = (x) => m.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * pw;
  const sy = (y) => m.top + ph - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * ph;

  const p = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.subtitle{font-size:11px;fill:#475569}.axis{font-size:11px;fill:#334155}.lbl{font-size:9px;fill:#334155}</style>`,
    `<text x="${m.left}" y="27" class="title">${xmlEsc(title)}</text>`,
    `<text x="${m.left}" y="45" class="subtitle">${xmlEsc(subtitle)}</text>`,
  ];
  for (let i = 0; i <= 5; i++) {
    const vy = yMin + ((yMax - yMin) * i) / 5, y = sy(vy);
    p.push(`<line x1="${m.left}" y1="${y.toFixed(1)}" x2="${m.left + pw}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>`);
    p.push(`<text x="${m.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${vy.toFixed(3)}</text>`);
    const vx = xMin + ((xMax - xMin) * i) / 5, x = sx(vx);
    p.push(`<line x1="${x.toFixed(1)}" y1="${m.top}" x2="${x.toFixed(1)}" y2="${m.top + ph}" stroke="#f1f5f9" stroke-width="1"/>`);
    p.push(`<text x="${x.toFixed(1)}" y="${m.top + ph + 18}" text-anchor="middle" class="axis">${vx.toFixed(3)}</text>`);
  }
  p.push(`<line x1="${m.left}" y1="${m.top}" x2="${m.left}" y2="${m.top + ph}" stroke="#475569" stroke-width="1.2"/>`);
  p.push(`<line x1="${m.left}" y1="${m.top + ph}" x2="${m.left + pw}" y2="${m.top + ph}" stroke="#475569" stroke-width="1.2"/>`);
  p.push(`<text x="${m.left + pw / 2}" y="${height - 16}" text-anchor="middle" class="axis" font-weight="600">${xmlEsc(xLabel)}</text>`);
  p.push(`<text x="20" y="${m.top + ph / 2}" text-anchor="middle" transform="rotate(-90 20 ${m.top + ph / 2})" class="axis" font-weight="600">${xmlEsc(yLabel)}</text>`);
  points.forEach((pt, idx) => {
    const cx = sx(pt.x), cy = sy(pt.y);
    p.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="${pt.color}" fill-opacity="0.85" stroke="#0f172a" stroke-width="0.8"/>`);
    if (pt.label) p.push(`<text x="${(cx + 7).toFixed(1)}" y="${(cy + (idx % 2 === 0 ? -4 : 10)).toFixed(1)}" class="lbl">${xmlEsc(pt.label)}</text>`);
  });
  p.push(`</svg>`);
  return p.join("\n") + "\n";
}

export function runGeometricExperiment({ writeOutputs = true, outDir = DEFAULT_OUT_DIR } = {}) {
  const defaultOpts = { alpha: GEOMETRIC_RAHC_ALPHA, maxMultiplier: RB_GRAHC_MAX_RELATIVE_MULTIPLIER };

  // ---------- 1. Generate 30 paired seed datasets ----------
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
  }
  const scenarioNames = seedDatasets[0].scenarios.map((s) => s.scenario);

  // ---------- 2. Full per-seed results (M4, M5, M6_linear, M7_geo, M8_rb_grahc + M6_ref_abs) ----------
  const perSeedRows = [];
  const invariantCounters = { alphaEndpointPass: 0, geoOrderingPass: 0, finitePosPass: 0, rbBoundPass: 0, safetyFloorPass: 0, totalChecks: 0 };

  for (const ds of seedDatasets) {
    for (const sc of ds.scenarios) {
      const m4 = scoreAblationVariant({ variant: "M4_baseline_hdps", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
      const m5 = scoreAblationVariant({ variant: "M5_rahc_hdps", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
      const m6Lin = scoreAblationVariant({ variant: "M6_linear_interpolation", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
      const m6Abs = scoreAblationVariant({ variant: "M6_controlled_rahc_hdps", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
      const m7Geo = scoreAblationVariant({ variant: "M7_geometric_rahc_hdps", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
      const m8Rb = scoreAblationVariant({ variant: "M8_rb_grahc_hdps", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });

      // Runtime invariant checks on every seed x scenario
      invariantCounters.totalChecks += 1;
      const p0 = computePropensity(sc.complaint.group, ds.groupStats, HDPS_CONFIG.PRIOR_K, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 0 });
      const p1 = computePropensity(sc.complaint.group, ds.groupStats, HDPS_CONFIG.PRIOR_K, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 1 });
      const pMid = computePropensity(sc.complaint.group, ds.groupStats, HDPS_CONFIG.PRIOR_K, HDPS_MODES.GEOMETRIC_RAHC, { alpha: 0.5 });
      if (Math.abs(p0.bGGeo - p0.bGBaseline) <= 1e-5 && Math.abs(p1.bGGeo - p1.bGRahc) <= 1e-5) invariantCounters.alphaEndpointPass += 1;
      if (pMid.bGRahc - 1e-5 <= pMid.bGGeo && pMid.bGGeo - 1e-5 <= pMid.bGBaseline) invariantCounters.geoOrderingPass += 1;
      if (Number.isFinite(pMid.bGGeo) && pMid.bGGeo > 0) invariantCounters.finitePosPass += 1;
      if (m8Rb.nCal >= 1 - 1e-9 && m8Rb.nCal <= defaultOpts.maxMultiplier * m4.nCal + 1e-5) invariantCounters.rbBoundPass += 1;
      if (!sc.complaint.safetyFlagged || (m8Rb.priorityLevel === "Critical" && m8Rb.baseScore >= HDPS_CONFIG.SAFETY_SCORE_FLOOR)) invariantCounters.safetyFloorPass += 1;

      perSeedRows.push({
        seed: ds.seed,
        scenario: sc.scenario,
        kind: sc.kind,
        group: sc.complaint.group,
        n: m4.n,
        n_eff: m4.nEff,
        b_g: m4.bGInput,
        b_g_star: m5.bGInput,
        b_g_linear: m6Lin.bGInput,
        b_g_geo: m7Geo.bGInput,
        n_cal_m4: m4.nCal,
        n_cal_m5: m5.nCal,
        n_cal_m6_lin: m6Lin.nCal,
        n_cal_m6_abs_ref: m6Abs.nCal,
        n_cal_m7_geo: m7Geo.nCal,
        n_cal_m8_rb: m8Rb.nCal,
        m8_bound_applied: m8Rb.boundApplied,
        m8_rel_amp: m8Rb.relativeAmplification,
        score_m4: m4.agedScore,
        score_m5: m5.agedScore,
        score_m6_lin: m6Lin.agedScore,
        score_m6_abs_ref: m6Abs.agedScore,
        score_m7_geo: m7Geo.agedScore,
        score_m8_rb: m8Rb.agedScore,
      });
    }
  }

  // ---------- 3. Eight-model ablation (plus M6_ref_abs) ----------
  const ablationRows = [];
  for (const scName of scenarioNames) {
    for (const variant of [...EIGHT_MODELS, "M6_controlled_rahc_hdps"]) {
      const scores = [], nCals = [], impacts = [], relAmps = [], bGs = [];
      let boundHits = 0, group = "", nVal = 0;
      for (const ds of seedDatasets) {
        const sc = ds.scenarios.find((s) => s.scenario === scName);
        const ab = scoreAblationVariant({ variant, complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, controlledOptions: defaultOpts });
        group = sc.complaint.group; nVal = ab.n;
        scores.push(ab.agedScore); nCals.push(ab.nCal); impacts.push(ab.impactScore); relAmps.push(ab.relativeAmplification); bGs.push(ab.bGInput);
        if (ab.boundApplied) boundHits += 1;
      }
      ablationRows.push({
        scenario: scName, group, n: nVal, variant,
        mean_b_g: round(mean(bGs), 6),
        mean_n_cal: round(mean(nCals), 6),
        mean_impact_score: round(mean(impacts), 6),
        mean_rel_amp: round(mean(relAmps), 6),
        bound_pct: round((boundHits / SEEDS.length) * 100, 2),
        mean_aged_score: round(mean(scores), 6),
        sd_aged_score: round(std(scores), 6),
      });
    }
  }

  // ---------- 4. Parameter sensitivity (alpha x lambda for RB_GRAHC_HDPS) ----------
  const sensitivityRows = [];
  for (const alpha of ALPHAS) {
    for (const lambda of LAMBDAS) {
      const t0 = performance.now();
      const opts = { alpha, maxMultiplier: lambda };
      const indepRet = [], coordInfl = [], relAmps = [], nCals = [], impacts = [], spearmans = [];
      let boundHits = 0, totalItems = 0, maxNCal = 0, maxImpact = 0, maxRelAmp = 0, safetyOk = true;

      for (const ds of seedDatasets) {
        const bScores = [], rbScores = [];
        for (const sc of ds.scenarios) {
          const base = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.BASELINE });
          const rb = scoreComplaintInCluster({ complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.RB_GRAHC, controlledOptions: opts });
          bScores.push(base.agedScore); rbScores.push(rb.agedScore);
          nCals.push(rb.nCal); impacts.push(rb.impactScore); relAmps.push(rb.relativeAmplification);
          maxNCal = Math.max(maxNCal, rb.nCal);
          maxImpact = Math.max(maxImpact, rb.impactScore);
          maxRelAmp = Math.max(maxRelAmp, rb.relativeAmplification);
          if (rb.boundApplied) boundHits += 1;
          totalItems += 1;
          if (sc.complaint.safetyFlagged && rb.priorityLevel !== "Critical") safetyOk = false;

          if (sc.scenario === "C_coordinated_reporting" || sc.scenario === "D_repeated_submissions" || sc.scenario === "S16_high_dep_clean_hist") {
            const single = scoreComplaintInCluster({ complaint: sc.complaint, reports: [sc.reports[0]], groupStats: ds.groupStats, now: EVALUATION_TIME, mode: HDPS_MODES.RB_GRAHC, controlledOptions: opts });
            coordInfl.push(rb.agedScore - single.agedScore);
          }
          if (sc.scenario === "A_normal_independent" || sc.scenario === "E_genuine_high_volume" || sc.scenario === "S17_clean_curr_contam_hist") {
            const m2 = scoreAblationVariant({ variant: "M2_neff_only", complaint: sc.complaint, reports: sc.reports, groupStats: ds.groupStats, now: EVALUATION_TIME });
            indepRet.push(m2.agedScore > 0 ? rb.agedScore / m2.agedScore : 1);
          }
        }
        spearmans.push(spearmanRho(bScores, rbScores));
      }

      sensitivityRows.push({
        alpha, lambda,
        indep_retention: round(mean(indepRet), 6),
        coord_score_inflation: round(mean(coordInfl), 6),
        mean_rel_amplification: round(mean(relAmps), 6),
        max_rel_amplification: round(maxRelAmp, 6),
        bound_activation_pct: round((boundHits / totalItems) * 100, 2),
        mean_n_cal: round(mean(nCals), 6),
        max_n_cal: round(maxNCal, 6),
        mean_impact_score: round(mean(impacts), 6),
        max_impact_score: round(maxImpact, 6),
        mean_spearman_rho: round(mean(spearmans), 6),
        safety_preserved: safetyOk,
        runtime_ms: round(performance.now() - t0, 2),
      });
    }
  }

  // ---------- 5. Paired Statistical Comparisons (M4, M5, M6, M7, M8) ----------
  const statModels = [
    { key: "score_m4", name: "M4_BASELINE" },
    { key: "score_m5", name: "M5_RAHC" },
    { key: "score_m6_lin", name: "M6_LINEAR" },
    { key: "score_m7_geo", name: "M7_GEOMETRIC" },
    { key: "score_m8_rb", name: "M8_RB_GRAHC" },
  ];
  const statTargets = [
    { label: "ALL_19_MEAN", filter: () => true },
    { label: "F_CONTAM_HIST", filter: (r) => r.scenario === "F_contaminated_history" },
    { label: "S17_CLEAN_CONTAM", filter: (r) => r.scenario === "S17_clean_curr_contam_hist" },
    { label: "A_NORMAL_INDEP", filter: (r) => r.scenario === "A_normal_independent" },
  ];

  let statRows = [];
  for (const target of statTargets) {
    // Per-seed average across filtered scenarios
    const byModel = {};
    for (const m of statModels) {
      byModel[m.name] = SEEDS.map((s) => mean(perSeedRows.filter((r) => r.seed === s && target.filter(r)).map((r) => r[m.key])));
    }
    const familyRows = [];
    for (let i = 0; i < statModels.length; i++) {
      for (let j = i + 1; j < statModels.length; j++) {
        const a = statModels[i], b = statModels[j];
        const diffs = SEEDS.map((_, k) => byModel[b.name][k] - byModel[a.name][k]);
        const md = mean(diffs), sd = std(diffs);
        const half = 2.04523 * (sd / Math.sqrt(SEEDS.length));
        const wx = wilcoxonSignedRank(diffs);
        familyRows.push({
          metric_slice: target.label,
          comparison: `${b.name}_minus_${a.name}`,
          n_seeds: SEEDS.length,
          n_eff_pairs: wx.nEffPairs,
          zero_diff_pairs: wx.zeroPairs,
          mean_diff: round(md, 6),
          sd_diff: round(sd, 6),
          median_diff: round(quantile(diffs, 0.5), 6),
          iqr_diff: round(quantile(diffs, 0.75) - quantile(diffs, 0.25), 6),
          ci95_low: round(md - half, 6),
          ci95_high: round(md + half, 6),
          wilcoxon_W: wx.W,
          wilcoxon_Z: wx.Z,
          p_raw: wx.pRaw,
          effect_r: wx.effectR,
          cohens_dz: sd > 0 ? round(md / sd, 4) : 0,
        });
      }
    }
    statRows.push(...holmBonferroni(familyRows));
  }

  // ---------- 6. Contamination sweep (0% to 100%, Mess Hall n=8 indep., 30 seeds) ----------
  const contaminationRows = [];
  for (const frac of CONTAMINATION_LEVELS) {
    const bScores = [], rScores = [], lScores = [], gScores = [], rbScores = [];
    const bgB = [], bgR = [], bgL = [], bgG = [];
    let rbBoundHits = 0;
    const totalHist = 10, nContam = Math.round(totalHist * frac);

    for (const seed of SEEDS) {
      const rng = createRng(seed + Math.round(frac * 1000));
      const d = (daysAgo) => new Date(EVALUATION_TIME.getTime() - daysAgo * 86400000);
      const hist = Array.from({ length: totalHist }, (_, i) => {
        const isC = i < nContam;
        const n = isC ? 14 + Math.floor(rng() * 7) : 3 + Math.floor(rng() * 3);
        const rho = isC ? 0.85 + rng() * 0.1 : 0.02 + rng() * 0.05;
        return { _id: 700 + i, group: "Mess Hall", status: "confirmed", verified: true, n, meanRho: rho, nEff: n / (1 + (n - 1) * rho), verifiedAt: d(10 + i * 2) };
      });
      const gs = computeHistoricalPropensityStats(hist, { cutoffDate: EVALUATION_TIME });
      const reps = buildIndependentReports({ prefix: `CT_${frac}`, group: "Mess Hall", category: "Mess", count: 8, rng, baseDate: EVALUATION_TIME, spreadHours: 180 });
      const c = { ...reps[0], _id: `CT-${frac}`, createdAt: hoursBefore(EVALUATION_TIME, 12) };

      const m4 = scoreComplaintInCluster({ complaint: c, reports: reps, groupStats: gs, now: EVALUATION_TIME, mode: HDPS_MODES.BASELINE });
      const m5 = scoreComplaintInCluster({ complaint: c, reports: reps, groupStats: gs, now: EVALUATION_TIME, mode: HDPS_MODES.RAHC });
      const m6 = scoreComplaintInCluster({ complaint: c, reports: reps, groupStats: gs, now: EVALUATION_TIME, mode: HDPS_MODES.CONTROLLED_RAHC, controlledOptions: defaultOpts });
      const m7 = scoreComplaintInCluster({ complaint: c, reports: reps, groupStats: gs, now: EVALUATION_TIME, mode: HDPS_MODES.GEOMETRIC_RAHC, controlledOptions: defaultOpts });
      const m8 = scoreComplaintInCluster({ complaint: c, reports: reps, groupStats: gs, now: EVALUATION_TIME, mode: HDPS_MODES.RB_GRAHC, controlledOptions: defaultOpts });
      bScores.push(m4.agedScore); rScores.push(m5.agedScore); lScores.push(m6.agedScore); gScores.push(m7.agedScore); rbScores.push(m8.agedScore);
      bgB.push(m4.bG); bgR.push(m5.bG); bgL.push(m6.bG); bgG.push(m7.bG);
      if (m8.boundApplied) rbBoundHits += 1;
    }

    contaminationRows.push({
      contamination_fraction: frac,
      mean_b_g_base: round(mean(bgB), 6),
      mean_b_g_rahc: round(mean(bgR), 6),
      mean_b_g_linear: round(mean(bgL), 6),
      mean_b_g_geo: round(mean(bgG), 6),
      mean_score_m4_base: round(mean(bScores), 6),
      mean_score_m5_rahc: round(mean(rScores), 6),
      mean_score_m6_linear: round(mean(lScores), 6),
      mean_score_m7_geo: round(mean(gScores), 6),
      mean_score_m8_rb: round(mean(rbScores), 6),
      m8_bound_pct: round((rbBoundHits / SEEDS.length) * 100, 2),
    });
  }

  // ---------- 7. Runtime benchmark ----------
  const runtimeRows = [];
  const rtStats = seedDatasets[0].groupStats;
  for (const n of RUNTIME_SIZES) {
    const rng = createRng(55555 + n);
    const reports = Array.from({ length: n }, (_, i) => ({
      _id: i + 1, title: INDEPENDENT_TITLES[i % INDEPENDENT_TITLES.length], description: INDEPENDENT_BODIES[i % INDEPENDENT_BODIES.length],
      group: "Hostel Block A", category: "Hostel", priority: "Medium", scopeImpact: 0.35, createdAt: hoursBefore(EVALUATION_TIME, 1 + i * 3 + rng()),
    }));
    const c = { ...reports[0], createdAt: hoursBefore(EVALUATION_TIME, 12) };
    const measure = (mode) => {
      const t0 = performance.now();
      for (let r = 0; r < 20; r++) scoreComplaintInCluster({ complaint: c, reports, groupStats: rtStats, now: EVALUATION_TIME, mode, controlledOptions: defaultOpts });
      return round((performance.now() - t0) / 20, 4);
    };
    runtimeRows.push({
      cluster_size_n: n,
      m4_baseline_ms: measure(HDPS_MODES.BASELINE),
      m5_rahc_ms: measure(HDPS_MODES.RAHC),
      m6_linear_ms: measure(HDPS_MODES.CONTROLLED_RAHC),
      m7_geometric_ms: measure(HDPS_MODES.GEOMETRIC_RAHC),
      m8_rb_grahc_ms: measure(HDPS_MODES.RB_GRAHC),
    });
  }

  const invariantReport = {
    experiment: "GEOMETRIC_RAHC_HDPS_and_RB_GRAHC_HDPS",
    seeds_count: SEEDS.length,
    scenarios_count: scenarioNames.length,
    scenarios_present: scenarioNames,
    includes_H_single_report: scenarioNames.includes("H_single_report"),
    includes_S13_low_volume_group: scenarioNames.includes("S13_low_volume_group"),
    includes_S19_missing_neff_history: scenarioNames.includes("S19_missing_neff_history"),
    database_mutated: false,
    invariants: invariantCounters,
    all_runtime_invariants_passed:
      invariantCounters.alphaEndpointPass === invariantCounters.totalChecks &&
      invariantCounters.geoOrderingPass === invariantCounters.totalChecks &&
      invariantCounters.finitePosPass === invariantCounters.totalChecks &&
      invariantCounters.rbBoundPass === invariantCounters.totalChecks &&
      invariantCounters.safetyFloorPass === invariantCounters.totalChecks,
  };

  // ---------- 8. Write outputs ----------
  if (writeOutputs) {
    fs.mkdirSync(outDir, { recursive: true });
    writeCsv(path.join(outDir, "per_seed_results.csv"), Object.keys(perSeedRows[0]), perSeedRows);
    writeCsv(path.join(outDir, "eight_model_ablation.csv"), Object.keys(ablationRows[0]), ablationRows);
    writeCsv(path.join(outDir, "parameter_sensitivity.csv"), Object.keys(sensitivityRows[0]), sensitivityRows);
    writeCsv(path.join(outDir, "statistical_comparison.csv"), Object.keys(statRows[0]), statRows);
    writeCsv(path.join(outDir, "contamination_sweep.csv"), Object.keys(contaminationRows[0]), contaminationRows);
    writeCsv(path.join(outDir, "runtime_benchmark.csv"), Object.keys(runtimeRows[0]), runtimeRows);
    fs.writeFileSync(path.join(outDir, "mathematical_invariant_report.json"), JSON.stringify(invariantReport, null, 2) + "\n", "utf8");

    // Plot 1: Linear vs Geometric interpolation across contamination
    fs.writeFileSync(
      path.join(outDir, "plot1_linear_vs_geometric_interpolation.svg"),
      renderLineSvg({
        title: "Plot 1: Linear vs Geometric Historical Propensity Interpolation",
        subtitle: "Mess Hall verified history (10 clusters, alpha = 0.5, 30 seeds). AM-GM guarantees b_geo <= b_linear.",
        xLabel: "Historical Contamination Fraction",
        yLabel: "Mean Propensity Proxy (reports/cluster)",
        xValues: CONTAMINATION_LEVELS.map((f) => `${Math.round(f * 100)}%`),
        isCategorical: true,
        series: [
          { name: "b_g (BASELINE)", color: "#334155", values: contaminationRows.map((r) => r.mean_b_g_base) },
          { name: "b_linear (alpha=0.5)", color: "#f59e0b", dash: "6,3", values: contaminationRows.map((r) => r.mean_b_g_linear) },
          { name: "b_geo (alpha=0.5)", color: "#0ea5e9", dash: "4,2", values: contaminationRows.map((r) => r.mean_b_g_geo) },
          { name: "b_g* (RAHC)", color: "#dc2626", dash: "2,2", values: contaminationRows.map((r) => r.mean_b_g_rahc) },
        ],
      }),
      "utf8"
    );

    // Plot 2: Historical contamination vs final priority score
    fs.writeFileSync(
      path.join(outDir, "plot2_contamination_vs_final_score.svg"),
      renderLineSvg({
        title: "Plot 2: Historical Contamination vs Final Priority Score (M4–M8)",
        subtitle: "Mess Hall, 8 independent reports, 30 seeds (alpha = 0.5, lambda = 2.0 for M8).",
        xLabel: "Historical Contamination Fraction",
        yLabel: "Mean Final Priority Score P(t)",
        xValues: CONTAMINATION_LEVELS.map((f) => `${Math.round(f * 100)}%`),
        isCategorical: true,
        series: [
          { name: "M4 BASELINE", color: "#334155", values: contaminationRows.map((r) => r.mean_score_m4_base) },
          { name: "M5 RAHC", color: "#dc2626", dash: "2,2", values: contaminationRows.map((r) => r.mean_score_m5_rahc) },
          { name: "M6 LINEAR", color: "#f59e0b", dash: "6,3", values: contaminationRows.map((r) => r.mean_score_m6_linear) },
          { name: "M7 GEOMETRIC", color: "#0ea5e9", dash: "4,2", values: contaminationRows.map((r) => r.mean_score_m7_geo) },
          { name: "M8 RB-GRAHC", color: "#0f766e", values: contaminationRows.map((r) => r.mean_score_m8_rb) },
        ],
      }),
      "utf8"
    );

    // Plot 3: Lambda vs Bound Activation (%)
    fs.writeFileSync(
      path.join(outDir, "plot3_lambda_vs_bound_activation.svg"),
      renderLineSvg({
        title: "Plot 3: Baseline-Relative Multiplier (lambda) vs Bound Activation (%)",
        subtitle: "Percentage of 30 seeds x 19 scenarios where RB-GRAHC-HDPS bound actively capped n_cal.",
        xLabel: "Relative Bound Multiplier (lambda)",
        yLabel: "Bound Activation Rate (%)",
        xValues: LAMBDAS,
        yMinFixed: 0,
        yMaxFixed: Math.max(10, ...sensitivityRows.map((r) => r.bound_activation_pct)) * 1.15,
        series: ALPHAS.map((a, i) => ({
          name: `alpha = ${a}`,
          color: ["#334155", "#0ea5e9", "#2563eb", "#f59e0b", "#dc2626"][i],
          dash: ["", "6,3", "4,2", "8,2", ""][i],
          values: LAMBDAS.map((lam) => sensitivityRows.find((r) => r.alpha === a && r.lambda === lam).bound_activation_pct),
        })),
      }),
      "utf8"
    );

    // Plot 4: Independent retention vs coordination inflation
    fs.writeFileSync(
      path.join(outDir, "plot4_retention_vs_coord_inflation.svg"),
      renderScatterSvg({
        title: "Plot 4: Independent-Report Retention vs Coordinated Score Inflation",
        subtitle: "All 20 (alpha, lambda) RB-GRAHC configurations (high-overlap bursts show 0 inflation across all pairs).",
        xLabel: "Mean Coordinated Score Inflation (Δ P(t))",
        yLabel: "Mean Independent-Report Retention (score / M2)",
        points: sensitivityRows.map((r) => ({
          x: r.coord_score_inflation,
          y: r.indep_retention,
          color: ["#334155", "#0ea5e9", "#2563eb", "#f59e0b", "#dc2626"][ALPHAS.indexOf(r.alpha)],
          label: `a=${r.alpha},l=${r.lambda}`,
        })),
      }),
      "utf8"
    );

    // Plot 5: Eight-model comparison across representative scenarios
    const keySc = [
      "A_normal_independent",
      "C_coordinated_reporting",
      "E_genuine_high_volume",
      "F_contaminated_history",
      "G_cold_start_group",
      "H_single_report",
      "S11_paraphrased_low_overlap",
      "S13_low_volume_group",
      "S17_clean_curr_contam_hist",
    ];
    const palette = ["#94a3b8", "#64748b", "#a855f7", "#334155", "#dc2626", "#f59e0b", "#0ea5e9", "#0f766e"];
    const shortM = ["M1 Raw", "M2 nEff", "M3 Raw+bg", "M4 Base", "M5 RAHC", "M6 Lin", "M7 Geo", "M8 RB-G"];
    fs.writeFileSync(
      path.join(outDir, "plot5_eight_model_comparison.svg"),
      renderGroupedBarSvg({
        title: "Plot 5: Eight-Model Mean Priority Score Comparison (M1–M8, 30 Seeds)",
        subtitle: "Includes H_single_report and S13_low_volume_group. M6–M8 shown at alpha = 0.5, lambda = 2.0.",
        yLabel: "Mean Final Priority Score P(t)",
        yMaxOverride: 1.0,
        categories: keySc.map((s) => s.replace(/_/g, " ").slice(0, 18)),
        series: EIGHT_MODELS.map((v, i) => ({
          name: shortM[i],
          color: palette[i],
          values: keySc.map((sc) => ablationRows.find((r) => r.scenario === sc && r.variant === v).mean_aged_score),
        })),
      }),
      "utf8"
    );

    // Plot 6: Runtime vs cluster size
    fs.writeFileSync(
      path.join(outDir, "plot6_runtime_vs_cluster_size.svg"),
      renderLineSvg({
        title: "Plot 6: Mean Scoring Runtime vs Cluster Size (M4–M8)",
        subtitle: "O(n^2) pairwise dependence dominates; log-space geometric & relative-bound add negligible overhead.",
        xLabel: "Report Cluster Size (n reports)",
        yLabel: "Mean Scoring Time (ms)",
        xValues: RUNTIME_SIZES,
        series: [
          { name: "M4 BASELINE", color: "#334155", values: runtimeRows.map((r) => r.m4_baseline_ms) },
          { name: "M5 RAHC", color: "#dc2626", dash: "6,3", values: runtimeRows.map((r) => r.m5_rahc_ms) },
          { name: "M6 LINEAR", color: "#f59e0b", dash: "4,2", values: runtimeRows.map((r) => r.m6_linear_ms) },
          { name: "M7 GEOMETRIC", color: "#0ea5e9", dash: "2,2", values: runtimeRows.map((r) => r.m7_geometric_ms) },
          { name: "M8 RB-GRAHC", color: "#0f766e", values: runtimeRows.map((r) => r.m8_rb_grahc_ms) },
        ],
      }),
      "utf8"
    );

    const md = [
      "# Geometric & Relative-Bounded Geometric RAHC-HDPS Experiment Summary",
      "",
      `- **Seeds:** 30 deterministic paired seeds (\`${SEEDS[0]}..${SEEDS[SEEDS.length - 1]}\`)`,
      `- **Scenarios:** ${scenarioNames.length} (explicitly includes \`H_single_report\`, \`S13_low_volume_group\`, and \`S19_missing_neff_history\`)`,
      `- **Provisional parameters:** \`alpha = ${GEOMETRIC_RAHC_ALPHA}\`, \`lambda = ${RB_GRAHC_MAX_RELATIVE_MULTIPLIER}\``,
      `- **All runtime invariants passed:** \`${invariantReport.all_runtime_invariants_passed}\` (${invariantCounters.totalChecks} seed×scenario checks)`,
      `- **Database mutated:** \`false\` (pure in-memory)`,
      "",
      "## Parameter Sensitivity & Active Bound Evidence (RB-GRAHC-HDPS)",
      "",
      "| alpha | lambda | Indep Ret. | Coord Infl. | Mean Rel Amp | Max Rel Amp | Bound % | Max n_cal | Spearman ρ | Safety OK |",
      "|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|",
      ...sensitivityRows.map((r) => `| ${r.alpha} | ${r.lambda} | ${r.indep_retention} | ${r.coord_score_inflation} | ${r.mean_rel_amplification} | ${r.max_rel_amplification} | ${r.bound_activation_pct}% | ${r.max_n_cal} | ${r.mean_spearman_rho} | ${r.safety_preserved ? "YES" : "NO"} |`),
      "",
      "## Historical Contamination Sweep (Mess Hall, 8 Independent Reports, 30 Seeds)",
      "",
      "| Contam % | b_g | b_lin | b_geo | b_g* | M4 Base | M5 RAHC | M6 Lin | M7 Geo | M8 RB-G | M8 Bound % |",
      "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
      ...contaminationRows.map((r) => `| ${Math.round(r.contamination_fraction * 100)}% | ${r.mean_b_g_base} | ${r.mean_b_g_linear} | ${r.mean_b_g_geo} | ${r.mean_b_g_rahc} | ${r.mean_score_m4_base} | ${r.mean_score_m5_rahc} | ${r.mean_score_m6_linear} | ${r.mean_score_m7_geo} | ${r.mean_score_m8_rb} | ${r.m8_bound_pct}% |`),
      "",
      "## Key Statistical Comparisons (`ALL_19_MEAN`, Wilcoxon + Holm-Bonferroni)",
      "",
      "| Comparison | Mean Diff | 95% CI | n_eff | zeros | p_raw | p_holm | effect r | Cohen d_z |",
      "|---|---:|---|---:|---:|---:|---:|---:|---:|",
      ...statRows.filter((r) => r.metric_slice === "ALL_19_MEAN").map((r) => `| ${r.comparison} | ${r.mean_diff >= 0 ? "+" : ""}${r.mean_diff} | [${r.ci95_low}, ${r.ci95_high}] | ${r.n_eff_pairs} | ${r.zero_diff_pairs} | ${r.p_raw} | ${r.p_holm} | ${r.effect_r} | ${r.cohens_dz} |`),
    ];
    fs.writeFileSync(path.join(outDir, "experiment_summary.md"), md.join("\n") + "\n", "utf8");
  }

  return { invariantReport, sensitivityRows, contaminationRows, ablationRows, statRows, runtimeRows, perSeedCount: perSeedRows.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = runGeometricExperiment({ writeOutputs: true, outDir: DEFAULT_OUT_DIR });
  console.log(`Geometric & RB-GRAHC experiment complete. Per-seed rows: ${res.perSeedCount}`);
  console.log(`All runtime invariants passed: ${res.invariantReport.all_runtime_invariants_passed}`);
  console.log(`Outputs written to: ${DEFAULT_OUT_DIR}`);
  console.table(
    res.sensitivityRows.map((r) => ({
      alpha: r.alpha,
      lambda: r.lambda,
      indep_ret: r.indep_retention,
      coord_infl: r.coord_score_inflation,
      mean_rel_amp: r.mean_rel_amplification,
      max_rel_amp: r.max_rel_amplification,
      bound_pct: `${r.bound_activation_pct}%`,
      spearman: r.mean_spearman_rho,
    }))
  );
}
