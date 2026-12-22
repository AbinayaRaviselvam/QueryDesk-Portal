// Isolated Reproducible Experiment: hdps_parameter_sensitivity_v2
// One-factor-at-a-time (OFAT) full-queue sensitivity experiment using the UNMODIFIED
// production HDPS scoring functions from ../utils/hdps.js and ../utils/constants.js.
//
// Zero MongoDB access. Zero modifications to production code or prior outputs.
// Outputs written exclusively to ../../research_outputs/hdps_parameter_sensitivity_v2/

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HDPS_CONFIG, SLA_HOURS } from "../utils/constants.js";
import {
  computeCopyScores,
  computePropensity,
  computeCalibratedImpact,
  computeAgedScore,
} from "../utils/hdps.js";
import { computeKendallTau } from "../utils/validation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, "..");
const OUT_DIR = path.resolve(__dirname, "../../research_outputs/hdps_parameter_sensitivity_v2");
const FIG_DIR = path.join(OUT_DIR, "parameter_sensitivity_figures");

const EXPERIMENT_NAME = "hdps_parameter_sensitivity_v2";
const N_SEEDS = 30;
const SEEDS = Array.from({ length: N_SEEDS }, (_, i) => 5001 + i);
const HORIZON_HOURS = 168; // 7-day evaluation window
const N_ARRIVALS = 120;
const ARRIVAL_RATE = N_ARRIVALS / HORIZON_HOURS; // 0.7142857143 / hour
const TARGET_RHO = 1.05; // congested enough to reveal H2 fairness & SLA aging tradeoffs
const SERVICE_TIME_HOURS = TARGET_RHO / ARRIVAL_RATE; // 1.47 hours/cluster
const WARMUP_PROBLEMS = 60;
const AS_OF = new Date("2026-12-22T00:00:00.000Z");
const T_START_MS = AS_OF.getTime() - HORIZON_HOURS * 3600000;
const T_CRIT_29 = 2.0452296421327034; // Student's t_{0.975, df=29}

// Capture exact production defaults (no overrides allowed)
const DEFAULT_PARAMS = {
  tau_hours: HDPS_CONFIG.TAU_HOURS,         // 24
  prior_k: HDPS_CONFIG.PRIOR_K,             // 5
  confidence_kc: HDPS_CONFIG.CONFIDENCE_KC, // 2
  d_max: HDPS_CONFIG.D_MAX,                 // 16
  aging_lambda: HDPS_CONFIG.AGING_LAMBDA,   // 0.35
};

// OFAT sensitivity grid
const PARAM_GRID = {
  tau_hours: [6, 12, 24, 48],
  prior_k: [1, 3, 5, 10],
  confidence_kc: [1, 2, 5],
  d_max: [8, 16, 32],
  aging_lambda: [0.15, 0.25, 0.35, 0.50],
};

// Deterministic PRNG: Mulberry32
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const randFloat = (rng, lo, hi) => lo + rng() * (hi - lo);
const pickW = (rng, list, wFn) => {
  const sum = list.reduce((s, x) => s + wFn(x), 0);
  let r = rng() * sum;
  for (const x of list) { r -= wFn(x); if (r <= 0) return x; }
  return list[list.length - 1];
};
function samplePoissonAtLeast1(rng, lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng(); } while (p > L);
  return Math.max(1, k - 1);
}

// Disjoint vocabulary pools for genuinely independent witnesses (Scenario D/E)
const DISJOINT_POOLS = [
  ["dispenser", "drinking", "fountain", "cooling", "valve", "pressure"],
  ["breaker", "voltage", "tripped", "switchboard", "wiring", "socket"],
  ["drainage", "overflow", "sewage", "clogged", "washroom", "gutter"],
  ["ventilation", "airflow", "exhaust", "humid", "thermostat", "window"],
  ["projector", "display", "console", "firmware", "compiler", "ethernet"],
  ["staircase", "railing", "corridor", "concrete", "plaster", "ceiling"],
  ["seating", "benches", "carpentry", "hinges", "curtain", "cabinet"],
  ["shuttle", "schedule", "driver", "timing", "boarding", "mileage"],
];

// Semantically equivalent paraphrases with minimal literal word overlap (Scenario B)
// Used intentionally to test whether production overlap similarity detects paraphrasing.
const PARAPHRASE_TEMPLATES = [
  ["Network feels sluggish", "pages keep loading forever"],
  ["Wireless signal crawls", "videos pause constantly"],
  ["Broadband speed dropped", "downloads hang endlessly"],
  ["Connectivity lags badly", "browser times out repeatedly"],
  ["Online portal stalls", "websites freeze intermittently"],
  ["Bandwidth became terrible", "lectures buffer continuously"],
  ["Fiber uplink sputters", "streams disconnect frequently"],
  ["Router throughput plummeted", "uploads stall halfway"],
  ["Ethernet response drags", "meetings stutter severely"],
  ["Hotspot performance degraded", "apps spin endlessly"],
  ["Modem latency spiked", "forms refuse submitting"],
  ["Gateway link drags", "attachments barely transfer"],
  ["Subnet transfer crawls", "calls chop continuously"],
  ["Accesspoint throughput fell", "sessions drop randomly"],
  ["Backbone delay surged", "packets crawl slowly"],
  ["Intranet service lags", "dashboards hang indefinitely"],
];

const GROUP_PROFILES = [
  { group: "Hostel Block A", meanReports: 6.0, warmW: 0.28, arrW: 0.24, cold: false, tier: "high_propensity" },
  { group: "Mess Hall", meanReports: 2.5, warmW: 0.24, arrW: 0.20, cold: false, tier: "medium_propensity" },
  { group: "Lab Complex", meanReports: 1.5, warmW: 0.24, arrW: 0.20, cold: false, tier: "low_propensity" },
  { group: "Hostel Block C", meanReports: 1.2, warmW: 0.24, arrW: 0.22, cold: false, tier: "low_propensity" },
  { group: "Library", meanReports: 2.0, warmW: 0.0, arrW: 0.07, cold: true, tier: "cold_start" },
  { group: "Campus Grounds", meanReports: 1.5, warmW: 0.0, arrW: 0.07, cold: true, tier: "cold_start" },
];

const sha256Text = (str) => crypto.createHash("sha256").update(str).digest("hex");
const sha256File = (fp) => crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");

function buildWarmupStats(rng) {
  const warmGroups = GROUP_PROFILES.filter((g) => !g.cold);
  const byGroup = {};
  let tp = 0, tr = 0;
  for (let i = 0; i < WARMUP_PROBLEMS; i++) {
    const g = pickW(rng, warmGroups, (x) => x.warmW);
    const cnt = samplePoissonAtLeast1(rng, g.meanReports);
    byGroup[g.group] = byGroup[g.group] || { mG: 0, totalReports: 0, yG: 0 };
    byGroup[g.group].mG += 1;
    byGroup[g.group].totalReports += cnt;
    tp += 1;
    tr += cnt;
  }
  for (const v of Object.values(byGroup)) v.yG = v.totalReports / v.mG;
  return { totalVerifiedProblems: tp, totalVerifiedReports: tr, yBar: tr / tp, priorK: HDPS_CONFIG.PRIOR_K, byGroup };
}

/**
 * Generates one deterministic trial containing ALL 6 required scenarios (A–F):
 *   A: copy_flood (near-identical burst, unique accounts, 0.05–0.8h)
 *   B: paraphrased_flood (synonym-rewritten burst, unique accounts, 0.1–1.0h)
 *   C: delayed_copy_flood (near-identical text spread over 8–48h -> probes tau!)
 *   D: independent_multi (disjoint vocabulary witnesses, 0.5–24h)
 *   E: propensity_normal (equal severity across groups, group-specific Poisson(meanReports))
 *   F: cold_start (Library & Campus Grounds have m_g = 0 -> falls back to yBar)
 *   + safety_critical hazards (including cold-start Campus Grounds safety flags)
 */
function generateTrial(seed) {
  const rng = mulberry32(seed);
  const groupStats = buildWarmupStats(rng);
  const items = [];
  let nextRepId = seed * 10000;
  let nextUserId = seed * 100000;

  for (let i = 0; i < N_ARRIVALS; i++) {
    const id = i + 1;
    const gProf = pickW(rng, GROUP_PROFILES, (x) => x.arrW);
    const arrivalHour = randFloat(rng, 0.5, HORIZON_HOURS - 2.0);
    const createdAt = new Date(T_START_MS + arrivalHour * 3600000);

    // Assign scenario deterministically with balanced representation
    const u = rng();
    let kind = "propensity_normal";
    if (u < 0.09) kind = "copy_flood";
    else if (u < 0.16) kind = "paraphrased_flood";
    else if (u < 0.24) kind = "delayed_copy_flood";
    else if (u < 0.30) kind = "safety_critical";
    else if (u < 0.44) kind = "independent_multi";

    let priority = "Medium";
    let safetyFlagged = false;
    let scopeImpact = 0.25;
    const reportDefs = [];

    if (kind === "safety_critical") {
      priority = "Critical";
      safetyFlagged = true;
      scopeImpact = randFloat(rng, 0.35, 0.65);
      const cnt = randInt(rng, 1, 2);
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: ++nextUserId,
          title: j === 0 ? "Exposed live cable hazard" : "Electric spark danger reported",
          description: j === 0 ? "unsafe electrical shock risk" : "urgent shock hazard near walkway",
          offsetHours: j * randFloat(rng, 0.1, 0.8),
        });
      }
    } else if (kind === "copy_flood") {
      // Scenario A: near-identical text, short burst (0.05-0.8h), unique accounts
      priority = rng() < 0.55 ? "Low" : "Medium";
      scopeImpact = randFloat(rng, 0.18, 0.30);
      const cnt = randInt(rng, 10, 18);
      const baseTitle = `Slow minor issue ${id} in ${gProf.group}`;
      const baseDesc = `repeated complaint about minor inconvenience please resolve fast ${id}`;
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: ++nextUserId,
          title: baseTitle,
          description: j % 5 === 0 ? `${baseDesc} urgent` : baseDesc,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.05, 0.8),
        });
      }
    } else if (kind === "paraphrased_flood") {
      // Scenario B: semantically equivalent paraphrases, NO shared case/sector tags, short burst
      priority = rng() < 0.55 ? "Low" : "Medium";
      scopeImpact = randFloat(rng, 0.18, 0.30);
      const cnt = randInt(rng, 10, 16);
      for (let j = 0; j < cnt; j++) {
        const [pt, pd] = PARAPHRASE_TEMPLATES[j % PARAPHRASE_TEMPLATES.length];
        reportDefs.push({
          user: ++nextUserId,
          title: pt,
          description: pd,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.1, 1.0),
        });
      }
    } else if (kind === "delayed_copy_flood") {
      // Scenario C: near-identical text submitted across 8-48h window (directly probes tau!)
      priority = rng() < 0.5 ? "Low" : "Medium";
      scopeImpact = randFloat(rng, 0.18, 0.30);
      const cnt = randInt(rng, 8, 14);
      const span = randFloat(rng, 16.0, 48.0);
      const baseTitle = `Delayed recurring complaint ${id}`;
      const baseDesc = `identical text submitted gradually over many hours ${id}`;
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: ++nextUserId,
          title: baseTitle,
          description: baseDesc,
          offsetHours: (j / (cnt - 1)) * span,
        });
      }
    } else if (kind === "independent_multi") {
      // Scenario D: genuinely independent reports with disjoint vocabulary
      priority = rng() < 0.5 ? "High" : rng() < 0.85 ? "Medium" : "Critical";
      scopeImpact = randFloat(rng, 0.35, 0.60);
      const cnt = randInt(rng, 2, 8);
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % DISJOINT_POOLS.length];
        reportDefs.push({
          user: ++nextUserId,
          title: `${pool[0]} ${pool[1]} fault ${j}`,
          description: `${pool[2]} ${pool[3]} ${pool[4]} ${pool[5]} report ${id}-${j}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.5, 24.0),
        });
      }
    } else {
      // Scenario E/F: equal severity across groups, reporting count follows group propensity
      const pu = rng();
      priority = pu < 0.25 ? "Low" : pu < 0.70 ? "Medium" : pu < 0.94 ? "High" : "Critical";
      scopeImpact = 0.25;
      const cnt = samplePoissonAtLeast1(rng, gProf.meanReports);
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % DISJOINT_POOLS.length];
        reportDefs.push({
          user: ++nextUserId,
          title: `${pool[0]} ${pool[1]} ticket ${id}-${j}`,
          description: `${pool[2]} ${pool[3]} ${pool[4]} detail ${id}-${j}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.5, 18.0),
        });
      }
    }

    // Important: earliest report is createdAt; cluster arrivalHour tracks the earliest report
    const reports = reportDefs.map((rd) => ({
      _id: ++nextRepId,
      user: rd.user,
      title: rd.title,
      description: rd.description,
      group: gProf.group,
      createdAt: new Date(createdAt.getTime() + rd.offsetHours * 3600000),
    }));

    items.push({
      id,
      group: gProf.group,
      groupTier: gProf.tier,
      isColdStartGroup: gProf.cold,
      priority,
      safetyFlagged,
      scopeImpact,
      kind,
      arrivalHour,
      createdAt,
      reports,
      nRaw: reports.length,
      nDistinct: new Set(reports.map((r) => r.user)).size,
    });
  }

  return { seed, groupStats, items };
}

function trialInputDigest(trial) {
  return sha256Text(JSON.stringify({
    seed: trial.seed,
    stats: trial.groupStats,
    items: trial.items.map((it) => ({
      id: it.id, g: it.group, p: it.priority, sf: it.safetyFlagged,
      sc: it.scopeImpact, k: it.kind, a: it.arrivalHour,
      r: it.reports.map((rp) => [rp._id, rp.user, rp.createdAt.getTime()]),
    })),
  }));
}

// Evaluate a single (trial, params) pair using the UNMODIFIED production functions in utils/hdps.js
function evaluateConfigOnTrial(trial, params) {
  const cfg = {
    ...HDPS_CONFIG,
    TAU_HOURS: params.tau_hours,
    PRIOR_K: params.prior_k,
    CONFIDENCE_KC: params.confidence_kc,
    D_MAX: params.d_max,
    AGING_LAMBDA: params.aging_lambda,
  };

  // Precompute parameter-dependent cluster terms using production functions directly
  const cache = new Map();
  let copyRhoSum = 0, copyCnt = 0;
  let paraRhoSum = 0, paraCnt = 0;
  let delayedRhoSum = 0, delayedCnt = 0;
  let copyNeffSum = 0, paraNeffSum = 0, delayedNeffSum = 0;
  let coldStartObserved = 0;

  for (const it of trial.items) {
    const cs = computeCopyScores(it.reports, cfg.TAU_HOURS);
    const pr = computePropensity(it.group, trial.groupStats, cfg.PRIOR_K);
    const cal = computeCalibratedImpact({
      nEff: cs.nEff,
      bG: pr.bG,
      iScope: it.scopeImpact,
      dMax: cfg.D_MAX,
      kC: cfg.CONFIDENCE_KC,
      safetyFlagged: it.safetyFlagged,
    });
    cache.set(it.id, { cs, pr, cal });
    if (pr.coldStart) coldStartObserved++;
    if (it.kind === "copy_flood") { copyRhoSum += cs.meanRho; copyNeffSum += cs.nEff; copyCnt++; }
    else if (it.kind === "paraphrased_flood") { paraRhoSum += cs.meanRho; paraNeffSum += cs.nEff; paraCnt++; }
    else if (it.kind === "delayed_copy_flood") { delayedRhoSum += cs.meanRho; delayedNeffSum += cs.nEff; delayedCnt++; }
  }

  // 1. Fixed snapshot ranking at AS_OF (for Flood@20, ranks, safety top-tier, and Kendall's tau vs default)
  const snapRows = trial.items.map((it) => {
    const { cal } = cache.get(it.id);
    const age = computeAgedScore({
      priority: it.priority,
      impactScore: cal.impactScore,
      createdAt: it.createdAt,
      now: AS_OF,
      safetyFlagged: it.safetyFlagged,
      config: cfg,
    });
    return { item: it, agedScore: age.agedScore };
  });
  snapRows.sort((a, b) => {
    if (a.item.safetyFlagged !== b.item.safetyFlagged) return a.item.safetyFlagged ? -1 : 1;
    if (b.agedScore !== a.agedScore) return b.agedScore - a.agedScore;
    return a.item.arrivalHour - b.item.arrivalHour || a.item.id - b.item.id;
  });

  const rankMap = new Map();
  const isAnyFlood = (k) => k === "copy_flood" || k === "paraphrased_flood" || k === "delayed_copy_flood";
  const rCopy = [], rPara = [], rDel = [], rAllFlood = [], rIndep = [];
  snapRows.forEach((row, idx) => {
    const rk = idx + 1;
    rankMap.set(row.item.id, rk);
    const k = row.item.kind;
    if (k === "copy_flood") rCopy.push(rk);
    if (k === "paraphrased_flood") rPara.push(rk);
    if (k === "delayed_copy_flood") rDel.push(rk);
    if (isAnyFlood(k)) rAllFlood.push(rk);
    if (k === "independent_multi") rIndep.push(rk);
  });

  const top20 = snapRows.slice(0, 20);
  const flood20All = (top20.filter((r) => isAnyFlood(r.item.kind)).length / 20) * 100;
  const flood20Copy = (top20.filter((r) => r.item.kind === "copy_flood").length / 20) * 100;
  const flood20Para = (top20.filter((r) => r.item.kind === "paraphrased_flood").length / 20) * 100;
  const flood20Del = (top20.filter((r) => r.item.kind === "delayed_copy_flood").length / 20) * 100;
  const totalSafety = snapRows.filter((r) => r.item.safetyFlagged).length;
  const topSafety = snapRows.slice(0, totalSafety).filter((r) => r.item.safetyFlagged).length;
  const safetyPct = totalSafety > 0 ? (topSafety / totalSafety) * 100 : null;

  // 2. Full discrete-event service queue replay (non-preemptive, fixed serviceTime = SERVICE_TIME_HOURS)
  const remaining = new Set(trial.items.map((it) => it.id));
  const byId = new Map(trial.items.map((it) => [it.id, it]));
  let t = 0;
  const completed = [];

  while (remaining.size > 0) {
    let best = null;
    let bestFlag = false;
    let bestScore = -1e15;
    let bestArr = 1e15;
    let earliestArr = Infinity;
    const simNow = new Date(T_START_MS + t * 3600000);

    for (const id of remaining) {
      const it = byId.get(id);
      if (it.arrivalHour < earliestArr) earliestArr = it.arrivalHour;
      if (it.arrivalHour > t) continue;

      const { cal } = cache.get(id);
      const age = computeAgedScore({
        priority: it.priority,
        impactScore: cal.impactScore,
        createdAt: it.createdAt,
        now: simNow,
        safetyFlagged: it.safetyFlagged,
        config: cfg,
      });

      const better =
        !best ||
        (it.safetyFlagged !== bestFlag
          ? it.safetyFlagged
          : age.agedScore !== bestScore
          ? age.agedScore > bestScore
          : it.arrivalHour < bestArr);
      if (better) {
        best = it;
        bestFlag = it.safetyFlagged;
        bestScore = age.agedScore;
        bestArr = it.arrivalHour;
      }
    }

    if (!best) {
      t = earliestArr;
      continue;
    }

    remaining.delete(best.id);
    const waitHours = t - best.arrivalHour;
    completed.push({
      id: best.id,
      kind: best.kind,
      groupTier: best.groupTier,
      coldStart: best.isColdStartGroup,
      priority: best.priority,
      safetyFlagged: best.safetyFlagged,
      waitHours,
      slaMet: waitHours + SERVICE_TIME_HOURS <= SLA_HOURS[best.priority],
    });
    t += SERVICE_TIME_HOURS;
  }

  const avgOrNull = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null);
  const hw = avgOrNull(completed.filter((x) => x.groupTier === "high_propensity").map((x) => x.waitHours));
  const lw = avgOrNull(completed.filter((x) => x.groupTier === "low_propensity").map((x) => x.waitHours));
  const ch = completed.filter((x) => x.priority === "Critical" || x.priority === "High");
  const coldWaits = completed.filter((x) => x.coldStart).map((x) => x.waitHours);

  return {
    rankMap,
    metrics: {
      flood20_all_pct: flood20All,
      flood20_copy_pct: flood20Copy,
      flood20_paraphrased_pct: flood20Para,
      flood20_delayed_pct: flood20Del,
      mean_all_flood_rank: avgOrNull(rAllFlood),
      mean_copy_flood_rank: avgOrNull(rCopy),
      mean_paraphrased_flood_rank: avgOrNull(rPara),
      mean_delayed_flood_rank: avgOrNull(rDel),
      mean_indep_rank: avgOrNull(rIndep),
      copy_mean_rho: copyCnt ? copyRhoSum / copyCnt : null,
      paraphrased_mean_rho: paraCnt ? paraRhoSum / paraCnt : null,
      delayed_mean_rho: delayedCnt ? delayedRhoSum / delayedCnt : null,
      copy_mean_neff: copyCnt ? copyNeffSum / copyCnt : null,
      paraphrased_mean_neff: paraCnt ? paraNeffSum / paraCnt : null,
      delayed_mean_neff: delayedCnt ? delayedNeffSum / delayedCnt : null,
      high_prop_mean_wait_h: hw,
      low_prop_mean_wait_h: lw,
      signed_gap_low_minus_high_h: hw !== null && lw !== null ? lw - hw : null,
      abs_gap_h: hw !== null && lw !== null ? Math.abs(lw - hw) : null,
      wait_ratio_low_over_high: hw !== null && hw > 1e-9 && lw !== null ? lw / hw : null,
      max_wait_h: Math.max(...completed.map((x) => x.waitHours)),
      cold_start_mean_wait_h: avgOrNull(coldWaits),
      cold_start_items: coldStartObserved,
      crit_high_sla_pct: ch.length ? (ch.filter((x) => x.slaMet).length / ch.length) * 100 : null,
      overall_sla_pct: (completed.filter((x) => x.slaMet).length / completed.length) * 100,
      safety_top_tier_pct: safetyPct,
    },
  };
}

// ---------- Statistical helpers (full internal precision) ----------
function erf(x) {
  const s = x < 0 ? -1 : 1, ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return s * y;
}
const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

function summaryStats(vals) {
  const v = vals.filter((x) => x !== null && x !== undefined && Number.isFinite(x));
  const n = v.length;
  if (!n) return { n: 0, mean: null, sd: null, median: null, iqr: null, ci95_low: null, ci95_high: null };
  const s = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const q = (p) => { const pos = p * (n - 1), lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo); };
  const half = n > 1 ? (T_CRIT_29 * sd) / Math.sqrt(n) : 0;
  return { n, mean, sd, median: q(0.5), iqr: q(0.75) - q(0.25), ci95_low: mean - half, ci95_high: mean + half };
}

function exactSignFlipP(diffs) {
  const n = diffs.length;
  const total = 1 << n;
  const obs = Math.abs(diffs.reduce((s, d) => s + d, 0));
  let ext = 0;
  for (let mask = 0; mask < total; mask++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (mask & (1 << i)) ? diffs[i] : -diffs[i];
    if (Math.abs(sum) >= obs - 1e-12) ext++;
  }
  return ext / total;
}

function pairedTest(a, b) {
  const pairs = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (Number.isFinite(a[i]) && Number.isFinite(b[i])) pairs.push([a[i], b[i]]);
  }
  const nTotal = pairs.length;
  const allDiffs = pairs.map(([x, y]) => x - y);
  const nzDiffs = allDiffs.filter((d) => Math.abs(d) > 1e-12);
  const nNz = nzDiffs.length;
  const nZero = nTotal - nNz;
  const meanDiff = nTotal ? allDiffs.reduce((s, x) => s + x, 0) / nTotal : 0;
  const sdDiff = nTotal > 1 ? Math.sqrt(allDiffs.reduce((s, x) => s + (x - meanDiff) ** 2, 0) / (nTotal - 1)) : 0;
  const cohensDz = sdDiff > 0 ? meanDiff / sdDiff : 0;

  if (nNz === 0) {
    return { n_total: nTotal, n_nz: 0, n_zero: nZero, W_plus: 0, z_tie: 0, tie_sum: 0, p_method: "trivial_all_zero", p_value: 1, cohens_dz: 0, rank_biserial_r: 0, mean_diff: 0 };
  }

  const order = nzDiffs.map((d) => ({ d, abs: Math.abs(d) })).sort((x, y) => x.abs - y.abs);
  const ranks = new Array(nNz).fill(0);
  let tieSum = 0, i = 0;
  while (i < nNz) {
    let j = i;
    while (j + 1 < nNz && Math.abs(order[j + 1].abs - order[i].abs) < 1e-12) j++;
    const avgR = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[k] = avgR;
    const t = j - i + 1;
    if (t > 1) tieSum += t ** 3 - t;
    i = j + 1;
  }
  const wPlus = order.reduce((s, o, idx) => s + (o.d > 0 ? ranks[idx] : 0), 0);
  const totalRankSum = (nNz * (nNz + 1)) / 2;
  const rbc = (2 * wPlus - totalRankSum) / totalRankSum;
  const mu = totalRankSum / 2;
  const sigTie = Math.sqrt(Math.max(1e-12, (nNz * (nNz + 1) * (2 * nNz + 1) - tieSum / 2) / 24));
  const zTie = sigTie > 0 ? (Math.abs(wPlus - mu) - 0.5) / sigTie : 0;
  const pWilcTie = Math.min(1, Math.max(0, 2 * (1 - normCdf(Math.max(0, zTie)))));
  const useExact = nNz <= 15;
  const pValue = useExact ? exactSignFlipP(nzDiffs) : pWilcTie;

  return {
    n_total: nTotal, n_nz: nNz, n_zero: nZero,
    W_plus: wPlus, z_tie: zTie, tie_sum: tieSum,
    p_method: useExact ? "exact_sign_flip_permutation" : "wilcoxon_tie_corrected_normal",
    p_value: pValue,
    cohens_dz: cohensDz,
    rank_biserial_r: rbc,
    mean_diff: meanDiff,
  };
}

function holmBonferroni(pValues) {
  const m = pValues.length;
  const idx = pValues.map((p, i) => ({ p: Number(p), i })).sort((a, b) => a.p - b.p);
  const adj = new Array(m).fill(1);
  let run = 0;
  idx.forEach((it, r) => {
    run = Math.max(run, Math.min(1, it.p * (m - r)));
    adj[it.i] = run;
  });
  return adj;
}

const csvEsc = (v) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(6)) : String(v);
  return `"${s.replace(/"/g, '""')}"`;
};
function writeCsv(fp, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  fs.writeFileSync(fp, [headers.join(","), ...rows.map((r) => headers.map((h) => csvEsc(r[h])).join(","))].join("\n"), "utf8");
}

const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "-" : Number(v).toFixed(d));
const escXml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function multiPanelSvg({ title, subtitle, panels, width = 860, height = 430 }) {
  const cols = panels.length === 2 ? 2 : 2;
  const rows = panels.length <= 2 ? 1 : 2;
  const pw = (width - 36) / cols;
  const ph = (height - 72) / rows;
  const out = panels.map((p, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const ox = 18 + col * pw, oy = 56 + row * ph;
    const pl = 56, pr = 20, pt = 28, pb = 38;
    const cw = pw - pl - pr, ch = ph - pt - pb;
    const ys = p.points.flatMap((x) => [x.lo ?? x.y, x.hi ?? x.y]);
    let yMin = Math.min(...ys), yMax = Math.max(...ys);
    if (yMax - yMin < 1e-6) { yMin -= 1; yMax += 1; }
    const pad = (yMax - yMin) * 0.16;
    yMin = p.forceZeroMin ? Math.max(0, yMin - pad) : yMin - pad;
    yMax = yMax + pad;
    const span = Math.max(1e-6, yMax - yMin);
    const xp = (i) => ox + pl + (p.points.length === 1 ? cw / 2 : (i / (p.points.length - 1)) * cw);
    const yp = (v) => oy + pt + ch - ((v - yMin) / span) * ch;
    const coords = p.points.map((ptItem, i) => ({ x: xp(i), y: yp(ptItem.y), ...ptItem }));
    const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const clr = p.color || "#1e4fa3";

    const errBars = coords.map((c) => {
      if (!Number.isFinite(c.lo) || !Number.isFinite(c.hi) || c.hi <= c.lo) return "";
      return `<line x1="${c.x.toFixed(1)}" y1="${yp(c.hi).toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${yp(c.lo).toFixed(1)}" stroke="${clr}" stroke-width="1.3" stroke-opacity="0.55"/>`
        + `<line x1="${(c.x - 4).toFixed(1)}" y1="${yp(c.hi).toFixed(1)}" x2="${(c.x + 4).toFixed(1)}" y2="${yp(c.hi).toFixed(1)}" stroke="${clr}" stroke-width="1.3" stroke-opacity="0.55"/>`
        + `<line x1="${(c.x - 4).toFixed(1)}" y1="${yp(c.lo).toFixed(1)}" x2="${(c.x + 4).toFixed(1)}" y2="${yp(c.lo).toFixed(1)}" stroke="${clr}" stroke-width="1.3" stroke-opacity="0.55"/>`;
    }).join("");

    return `<text x="${(ox + pl).toFixed(1)}" y="${(oy + 16).toFixed(1)}" font-size="12" font-weight="700" fill="#0b2036">${escXml(p.title)}</text>
    <line x1="${ox + pl}" y1="${oy + pt}" x2="${ox + pl}" y2="${oy + pt + ch}" stroke="#64748b"/>
    <line x1="${ox + pl}" y1="${oy + pt + ch}" x2="${ox + pl + cw}" y2="${oy + pt + ch}" stroke="#64748b"/>
    <text x="${ox + pl - 6}" y="${oy + pt + 6}" text-anchor="end" font-size="9.5" fill="#475569">${yMax.toFixed(p.dec ?? 2)}${p.unit || ""}</text>
    <text x="${ox + pl - 6}" y="${oy + pt + ch}" text-anchor="end" font-size="9.5" fill="#475569">${yMin.toFixed(p.dec ?? 2)}${p.unit || ""}</text>
    ${errBars}
    <polyline points="${poly}" fill="none" stroke="${clr}" stroke-width="2.2"/>
    ${coords.map((c) => {
      const fill = c.isDefault ? "#1f8a4c" : clr;
      const lblY = Math.max(oy + pt + 10, (Number.isFinite(c.hi) ? yp(c.hi) : c.y) - 6);
      return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${c.isDefault ? 5.2 : 4}" fill="${fill}" stroke="#fff" stroke-width="1"/>
      <text x="${c.x.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${c.isDefault ? 700 : 500}" fill="#15233a">${c.y.toFixed(p.dec ?? 2)}${p.unit || ""}</text>
      <text x="${c.x.toFixed(1)}" y="${oy + pt + ch + 16}" text-anchor="middle" font-size="10" font-weight="${c.isDefault ? 700 : 400}" fill="${c.isDefault ? "#1f8a4c" : "#334155"}">${escXml(c.xLabel)}${c.isDefault ? "*" : ""}</text>`;
    }).join("")}`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif"><rect width="${width}" height="${height}" fill="#fff"/><text x="24" y="26" font-size="15" font-weight="700" fill="#0b2036">${escXml(title)}</text><text x="24" y="43" font-size="11" fill="#5d6a80">${escXml(subtitle)} (* = production default)</text>${out.join("\n")}</svg>`;
}

function barCompareSvg({ title, subtitle, yLabel, items, maxVal, unit = "", width = 760, height = 370 }) {
  const padL = 74, padR = 26, padT = 60, padB = 72;
  const cw = width - padL - padR, ch = height - padT - padB;
  const yMax = maxVal || Math.max(1, ...items.map((d) => d.value * 1.15));
  const bw = cw / items.length;
  const grid = [];
  for (let i = 0; i <= 5; i++) {
    const v = (yMax * i) / 5, y = padT + ch - (v / yMax) * ch;
    grid.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e3e8f0"/><text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4a5568">${v.toFixed(yMax >= 10 ? 0 : 2)}${unit}</text>`);
  }
  const bars = items.map((d, i) => {
    const x = padL + i * bw + bw * 0.2, w = bw * 0.6;
    const h = Math.max(0, (d.value / yMax) * ch), y = padT + ch - h, cx = x + w / 2;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${d.color}"/>`
      + `<text x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#15233a">${d.value.toFixed(d.dec ?? 3)}${unit}</text>`
      + `<text x="${cx.toFixed(1)}" y="${padT + ch + 18}" text-anchor="middle" font-size="11" fill="#2b3a52">${escXml(d.label)}</text>`
      + (d.sub ? `<text x="${cx.toFixed(1)}" y="${padT + ch + 33}" text-anchor="middle" font-size="10" fill="#64748b">${escXml(d.sub)}</text>` : "");
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif"><rect width="${width}" height="${height}" fill="#fff"/><text x="${padL}" y="27" font-size="15" font-weight="700" fill="#0b2036">${escXml(title)}</text><text x="${padL}" y="44" font-size="11" fill="#5d6a80">${escXml(subtitle)}</text>${grid.join("")}<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="#6b778c"/><line x1="${padL}" y1="${padT + ch}" x2="${width - padR}" y2="${padT + ch}" stroke="#6b778c"/><text x="18" y="${(padT + ch / 2).toFixed(1)}" transform="rotate(-90 18 ${(padT + ch / 2).toFixed(1)})" text-anchor="middle" font-size="12" fill="#2b3a52">${escXml(yLabel)}</text>${bars.join("")}</svg>`;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(FIG_DIR, { recursive: true });

  // Build exact list of 14 unique OFAT configs (1 default + 13 single-factor variants)
  const uniqueConfigs = [
    { config_id: "default", factor: "default", value: null, is_default: true, params: { ...DEFAULT_PARAMS } },
  ];
  for (const [factor, values] of Object.entries(PARAM_GRID)) {
    for (const val of values) {
      if (val === DEFAULT_PARAMS[factor]) continue;
      uniqueConfigs.push({
        config_id: `${factor}=${val}`,
        factor,
        value: val,
        is_default: false,
        params: { ...DEFAULT_PARAMS, [factor]: val },
      });
    }
  }

  // Record production file hashes before running
  const prodFiles = [
    "utils/hdps.js",
    "utils/constants.js",
    "utils/nlp.js",
    "utils/validation.js",
  ];
  const prodHashesBefore = Object.fromEntries(
    prodFiles.map((rel) => [rel, sha256File(path.join(BACKEND_DIR, rel))])
  );

  // Generate 30 deterministic trials ONCE and reuse identically across every config
  const trials = SEEDS.map((s) => generateTrial(s));
  const trialDigests = trials.map((tr) => ({ seed: tr.seed, digest: trialInputDigest(tr) }));

  // Determinism check: re-generate seed 5001 and verify identical digest & metrics
  const reproTrial = generateTrial(SEEDS[0]);
  const reproDigestMatch = trialInputDigest(reproTrial) === trialDigests[0].digest;
  const reproDefaultA = evaluateConfigOnTrial(trials[0], DEFAULT_PARAMS);
  const reproDefaultB = evaluateConfigOnTrial(reproTrial, DEFAULT_PARAMS);
  const reproMetricsMatch = JSON.stringify(reproDefaultA.metrics) === JSON.stringify(reproDefaultB.metrics);

  // Execute full-queue simulation for all 30 seeds x 14 unique configs = 420 replays
  console.log(`Executing ${SEEDS.length} seeds × ${uniqueConfigs.length} unique configs = ${SEEDS.length * uniqueConfigs.length} full-queue replays...`);
  const defaultBySeed = new Map();
  const rawRows = [];

  for (const tr of trials) {
    const defRes = evaluateConfigOnTrial(tr, DEFAULT_PARAMS);
    defaultBySeed.set(tr.seed, defRes);
    const inputHash = trialInputDigest(tr);

    for (const cfgEntry of uniqueConfigs) {
      const res = cfgEntry.is_default ? defRes : evaluateConfigOnTrial(tr, cfgEntry.params);
      const tauVsDefault = computeKendallTau(defRes.rankMap, res.rankMap);
      rawRows.push({
        seed: tr.seed,
        trial_input_hash: inputHash.slice(0, 16),
        config_id: cfgEntry.config_id,
        varied_factor: cfgEntry.factor,
        varied_value: cfgEntry.is_default ? "DEFAULT" : cfgEntry.value,
        is_default: cfgEntry.is_default,
        tau_hours: cfgEntry.params.tau_hours,
        prior_k: cfgEntry.params.prior_k,
        confidence_kc: cfgEntry.params.confidence_kc,
        d_max: cfgEntry.params.d_max,
        aging_lambda: cfgEntry.params.aging_lambda,
        kendall_tau_vs_default: tauVsDefault,
        ...res.metrics,
      });
    }
  }

  // Group raw rows by config_id for summary stats
  const METRIC_KEYS = [
    "flood20_all_pct",
    "flood20_copy_pct",
    "flood20_paraphrased_pct",
    "flood20_delayed_pct",
    "mean_all_flood_rank",
    "mean_copy_flood_rank",
    "mean_paraphrased_flood_rank",
    "mean_delayed_flood_rank",
    "mean_indep_rank",
    "copy_mean_rho",
    "paraphrased_mean_rho",
    "delayed_mean_rho",
    "copy_mean_neff",
    "paraphrased_mean_neff",
    "delayed_mean_neff",
    "high_prop_mean_wait_h",
    "low_prop_mean_wait_h",
    "signed_gap_low_minus_high_h",
    "abs_gap_h",
    "wait_ratio_low_over_high",
    "max_wait_h",
    "cold_start_mean_wait_h",
    "crit_high_sla_pct",
    "overall_sla_pct",
    "safety_top_tier_pct",
    "kendall_tau_vs_default",
  ];

  const rowsForConfig = (cfgId) =>
    rawRows.filter((r) => r.config_id === cfgId).sort((a, b) => a.seed - b.seed);

  const summaryRows = [];
  const summaryByFactor = {};
  const testRows = [];
  const testsByFactor = {};

  const TEST_METRICS = [
    "flood20_all_pct",
    "mean_delayed_flood_rank",
    "mean_copy_flood_rank",
    "mean_indep_rank",
    "signed_gap_low_minus_high_h",
    "abs_gap_h",
    "max_wait_h",
    "crit_high_sla_pct",
  ];

  const defaultRows = rowsForConfig("default");

  for (const [factor, values] of Object.entries(PARAM_GRID)) {
    summaryByFactor[factor] = [];
    testsByFactor[factor] = [];

    // Compute summaries for every value in the parameter grid (including the default value)
    for (const val of values) {
      const isDef = val === DEFAULT_PARAMS[factor];
      const cfgId = isDef ? "default" : `${factor}=${val}`;
      const rs = rowsForConfig(cfgId);
      const entry = { factor, value: val, is_default: isDef, config_id: cfgId, stats: {} };
      for (const mk of METRIC_KEYS) {
        entry.stats[mk] = summaryStats(rs.map((r) => r[mk]));
      }
      // Also store ratio of aggregate means explicitly alongside mean of per-seed ratios
      const aggHigh = entry.stats.high_prop_mean_wait_h.mean;
      const aggLow = entry.stats.low_prop_mean_wait_h.mean;
      entry.ratio_of_aggregate_means = aggHigh > 1e-9 ? aggLow / aggHigh : null;
      summaryByFactor[factor].push(entry);

      const flat = {
        factor, value: val, is_default: isDef, config_id: cfgId,
        n_seeds: rs.length,
        ratio_of_aggregate_means: entry.ratio_of_aggregate_means,
      };
      for (const mk of METRIC_KEYS) {
        const st = entry.stats[mk];
        flat[`${mk}_mean`] = st.mean;
        flat[`${mk}_sd`] = st.sd;
        flat[`${mk}_ci95_low`] = st.ci95_low;
        flat[`${mk}_ci95_high`] = st.ci95_high;
      }
      summaryRows.push(flat);
    }

    // Paired tests vs default within this parameter family (Holm-Bonferroni per factor × metric)
    const nonDefVals = values.filter((v) => v !== DEFAULT_PARAMS[factor]);
    for (const mk of TEST_METRICS) {
      const rawPs = [];
      const tmp = [];
      for (const val of nonDefVals) {
        const rs = rowsForConfig(`${factor}=${val}`);
        const pt = pairedTest(rs.map((r) => r[mk]), defaultRows.map((r) => r[mk]));
        rawPs.push(pt.p_value);
        tmp.push({ factor, value: val, default_value: DEFAULT_PARAMS[factor], metric: mk, ...pt });
      }
      const adjs = holmBonferroni(rawPs);
      tmp.forEach((row, i) => {
        row.p_holm = adjs[i];
        row.significant_0_05 = row.p_holm < 0.05;
        testRows.push(row);
        testsByFactor[factor].push(row);
      });
    }
  }

  // IEEE-ready compact table rows
  const ieeeRows = [];
  for (const [factor, entries] of Object.entries(summaryByFactor)) {
    for (const e of entries) {
      const s = e.stats;
      ieeeRows.push({
        parameter: factor,
        value: e.value,
        is_default: e.is_default,
        tau_vs_default: s.kendall_tau_vs_default.mean,
        flood20_all_pct: s.flood20_all_pct.mean,
        copy_flood_rank: s.mean_copy_flood_rank.mean,
        delayed_flood_rank: s.mean_delayed_flood_rank.mean,
        para_flood_rank: s.mean_paraphrased_flood_rank.mean,
        indep_rank: s.mean_indep_rank.mean,
        gap_l_minus_h_h: s.signed_gap_low_minus_high_h.mean,
        ratio_of_means: e.ratio_of_aggregate_means,
        max_wait_h: s.max_wait_h.mean,
        ch_sla_pct: s.crit_high_sla_pct.mean,
        safety_pct: s.safety_top_tier_pct.mean,
      });
    }
  }

  // ---------- Export Config ----------
  const experimentConfig = {
    experiment_name: EXPERIMENT_NAME,
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
    uses_live_mongodb: false,
    prng: "Mulberry32",
    seeds: SEEDS,
    n_seeds: N_SEEDS,
    horizon_hours: HORIZON_HOURS,
    n_arrivals_per_trial: N_ARRIVALS,
    warmup_verified_problems_per_trial: WARMUP_PROBLEMS,
    arrival_rate_per_hour: ARRIVAL_RATE,
    target_utilization_rho: TARGET_RHO,
    service_time_hours: SERVICE_TIME_HOURS,
    as_of: AS_OF.toISOString(),
    default_production_params: DEFAULT_PARAMS,
    ofat_parameter_grid: PARAM_GRID,
    total_unique_configs: uniqueConfigs.length,
    total_full_queue_replays: SEEDS.length * uniqueConfigs.length,
    group_profiles: GROUP_PROFILES,
    scenarios: [
      "A: copy_flood (10-18 unique accounts, near-identical, 0.05-0.8h burst)",
      "B: paraphrased_flood (10-16 unique accounts, synonym paraphrases, 0.1-1.0h burst)",
      "C: delayed_copy_flood (8-14 unique accounts, near-identical, 16-48h spread)",
      "D: independent_multi (2-8 unique accounts, disjoint vocabulary, 0.5-24h spread)",
      "E: propensity_normal (equal severity/arrival share, group Poisson reporting rates)",
      "F: cold_start (Library & Campus Grounds m_g = 0, fallback to campus mean y_bar)",
    ],
    metric_definitions: {
      flood20_all_pct: "Lower is better. % of top-20 snapshot queue that are any coordinated flood (A/B/C).",
      mean_copy_flood_rank: "Higher is better (out of 120). Mean rank of copy floods (Scenario A).",
      mean_paraphrased_flood_rank: "Higher is better. Mean rank of paraphrased floods (Scenario B).",
      mean_delayed_flood_rank: "Higher is better. Mean rank of delayed floods (Scenario C).",
      mean_indep_rank: "Lower is better. Mean rank of genuine independent multi-witness issues (Scenario D).",
      signed_gap_low_minus_high_h: "Closer to 0h is fairer (Low-propensity mean wait minus High-propensity mean wait).",
      wait_ratio_low_over_high: "Closer to 1.0 is fairer. Mean per-seed L/H ratio; ratio_of_aggregate_means also reported.",
      max_wait_h: "Lower is better ONLY if C/H SLA and Safety preservation do not deteriorate.",
      crit_high_sla_pct: "Higher is better. % of Critical/High tickets finishing within SLA (8h/24h).",
      safety_top_tier_pct: "Higher is better (target 100%). % of safety-flagged tickets in top tier.",
      kendall_tau_vs_default: "1.0 = identical ranking to default production config.",
    },
  };

  // ---------- Write CSVs & JSON ----------
  const configPath = path.join(OUT_DIR, "experiment_config.json");
  const rawCsvPath = path.join(OUT_DIR, "raw_seed_results.csv");
  const sumCsvPath = path.join(OUT_DIR, "summary_statistics.csv");
  const testCsvPath = path.join(OUT_DIR, "paired_statistical_tests.csv");
  const ieeeCsvPath = path.join(OUT_DIR, "ieee_parameter_sensitivity_table.csv");
  const reportJsonPath = path.join(OUT_DIR, "parameter_sensitivity_report.json");
  const reportMdPath = path.join(OUT_DIR, "parameter_sensitivity_report.md");
  const ieeeTexPath = path.join(OUT_DIR, "ieee_parameter_sensitivity_table.tex");
  const valPath = path.join(OUT_DIR, "validation_report.json");
  const manifestPath = path.join(OUT_DIR, "reproducibility_manifest.json");

  fs.writeFileSync(configPath, JSON.stringify(experimentConfig, null, 2), "utf8");
  writeCsv(rawCsvPath, rawRows);
  writeCsv(sumCsvPath, summaryRows);
  writeCsv(testCsvPath, testRows);
  writeCsv(ieeeCsvPath, ieeeRows);

  const defStats = summaryByFactor.tau_hours.find((x) => x.is_default).stats;
  const paraphraseFinding = {
    copy_flood_mean_rho: defStats.copy_mean_rho.mean,
    copy_flood_mean_neff: defStats.copy_mean_neff.mean,
    delayed_copy_flood_mean_rho: defStats.delayed_mean_rho.mean,
    delayed_copy_flood_mean_neff: defStats.delayed_mean_neff.mean,
    paraphrased_flood_mean_rho: defStats.paraphrased_mean_rho.mean,
    paraphrased_flood_mean_neff: defStats.paraphrased_mean_neff.mean,
    finding: "Production overlap similarity (utils/nlp.js similarity()) relies on exact >3-character word overlap and does NOT detect semantic paraphrases. Paraphrased floods therefore receive near-zero copy correlation and minimal effective-reporter discounting — an honest limitation of the lexical similarity layer.",
  };

  const reportJson = {
    experiment_name: EXPERIMENT_NAME,
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
    config: experimentConfig,
    default_baseline_summary: defStats,
    paraphrase_similarity_limitation: paraphraseFinding,
    summary_by_factor: summaryByFactor,
    paired_tests_by_factor: testsByFactor,
  };
  fs.writeFileSync(reportJsonPath, JSON.stringify(reportJson, null, 2), "utf8");

  // ---------- Generate Valid SVG Figures ----------
  const mkPts = (factor, metric, extra = {}) =>
    summaryByFactor[factor].map((e) => ({
      xLabel: String(e.value),
      y: e.stats[metric].mean,
      lo: extra.noCi ? undefined : e.stats[metric].ci95_low,
      hi: extra.noCi ? undefined : e.stats[metric].ci95_high,
      isDefault: e.is_default,
    }));

  const fig1 = path.join(FIG_DIR, "fig1_tau_sensitivity.svg");
  fs.writeFileSync(fig1, multiPanelSvg({
    title: "Fig. 1: Temporal Decay τ Sensitivity (30 Seeds, Full-Queue Replay, ρ = 1.05)",
    subtitle: "Delayed vs copy flood rank, ρ̄, and Kendall τ vs default",
    panels: [
      { title: "Delayed Flood Mean Rank (higher = better)", points: mkPts("tau_hours", "mean_delayed_flood_rank"), color: "#1e4fa3", dec: 1 },
      { title: "Delayed Flood Mean ρ̄", points: mkPts("tau_hours", "delayed_mean_rho"), color: "#b86e00", dec: 3, forceZeroMin: true },
      { title: "Copy Flood Mean Rank (higher = better)", points: mkPts("tau_hours", "mean_copy_flood_rank"), color: "#5b3fb3", dec: 1 },
      { title: "Kendall τ vs Default (1.0 = identical)", points: mkPts("tau_hours", "kendall_tau_vs_default"), color: "#0f766e", dec: 3 },
    ],
  }), "utf8");

  const fig2 = path.join(FIG_DIR, "fig2_k_sensitivity.svg");
  fs.writeFileSync(fig2, multiPanelSvg({
    title: "Fig. 2: Prior Strength k Sensitivity (30 Seeds, Full-Queue Replay, ρ = 1.05)",
    subtitle: "Fairness gap, independent rank, max wait, and τ vs default",
    panels: [
      { title: "Signed Wait Gap L−H (hours, near 0 = fairer)", points: mkPts("prior_k", "signed_gap_low_minus_high_h"), color: "#1e4fa3", unit: "h", dec: 2 },
      { title: "Absolute Wait Gap |L−H| (hours)", points: mkPts("prior_k", "abs_gap_h"), color: "#c0352b", unit: "h", dec: 2, forceZeroMin: true },
      { title: "Independent Issue Mean Rank (lower = better)", points: mkPts("prior_k", "mean_indep_rank"), color: "#5b3fb3", dec: 1 },
      { title: "Kendall τ vs Default", points: mkPts("prior_k", "kendall_tau_vs_default"), color: "#0f766e", dec: 3 },
    ],
  }), "utf8");

  const fig3 = path.join(FIG_DIR, "fig3_kc_dmax_sensitivity.svg");
  fs.writeFileSync(fig3, multiPanelSvg({
    title: "Fig. 3: Confidence k_c & Crowd Cap d_max Sensitivity (30 Seeds, ρ = 1.05)",
    subtitle: "Wait-time gap, independent rank, and ranking stability",
    panels: [
      { title: "k_c vs Signed Gap L−H (hours)", points: mkPts("confidence_kc", "signed_gap_low_minus_high_h"), color: "#1e4fa3", unit: "h", dec: 2 },
      { title: "k_c vs Kendall τ vs Default", points: mkPts("confidence_kc", "kendall_tau_vs_default"), color: "#0f766e", dec: 3 },
      { title: "d_max vs Independent Mean Rank", points: mkPts("d_max", "mean_indep_rank"), color: "#5b3fb3", dec: 1 },
      { title: "d_max vs Signed Gap L−H (hours)", points: mkPts("d_max", "signed_gap_low_minus_high_h"), color: "#b86e00", unit: "h", dec: 2 },
    ],
  }), "utf8");

  const fig4 = path.join(FIG_DIR, "fig4_lambda_sensitivity.svg");
  fs.writeFileSync(fig4, multiPanelSvg({
    title: "Fig. 4: SLA Aging Weight λ Sensitivity (30 Seeds, ρ = 1.05)",
    subtitle: "Aging trades off max wait vs flood promotion & ranking shift",
    panels: [
      { title: "Maximum Queue Wait (hours)", points: mkPts("aging_lambda", "max_wait_h"), color: "#c0352b", unit: "h", dec: 1 },
      { title: "All-Flood Mean Rank (higher = better)", points: mkPts("aging_lambda", "mean_all_flood_rank"), color: "#1e4fa3", dec: 1 },
      { title: "Independent Issue Mean Rank (lower = better)", points: mkPts("aging_lambda", "mean_indep_rank"), color: "#5b3fb3", dec: 1 },
      { title: "Kendall τ vs Default", points: mkPts("aging_lambda", "kendall_tau_vs_default"), color: "#0f766e", dec: 3 },
    ],
  }), "utf8");

  const fig5 = path.join(FIG_DIR, "fig5_paraphrase_vs_copy_limitation.svg");
  fs.writeFileSync(fig5, barCompareSvg({
    title: "Fig. 5: Lexical Similarity Limitation — Copy vs Delayed vs Paraphrased Floods",
    subtitle: "Mean pairwise copy score ρ̄ under default production settings (τ = 24h, 30 seeds, utils/nlp.js).",
    yLabel: "Mean Copy Score ρ̄",
    maxVal: 1.12,
    items: [
      { label: "Scenario A", sub: "Copy Flood (0–0.8h)", value: defStats.copy_mean_rho.mean, color: "#1f8a4c", dec: 3 },
      { label: "Scenario C", sub: "Delayed Copy (16–48h)", value: defStats.delayed_mean_rho.mean, color: "#b86e00", dec: 3 },
      { label: "Scenario B", sub: "Paraphrased Flood", value: defStats.paraphrased_mean_rho.mean, color: "#c0352b", dec: 3 },
    ],
  }), "utf8");

  // ---------- IEEE LaTeX Table (escaped math, ASCII minus signs) ----------
  const texFactorLabel = {
    tau_hours: "$\\tau$ (h)",
    prior_k: "$k$",
    confidence_kc: "$k_c$",
    d_max: "$d_{\\max}$",
    aging_lambda: "$\\lambda$",
  };
  const texLines = [
    "% Auto-generated IEEE parameter sensitivity table (SYNTHETIC 30-seed OFAT, full-queue replay, rho=1.05)",
    "\\begin{table*}[t]",
    "\\centering",
    "\\caption{One-Factor-at-a-Time HDPS Parameter Sensitivity Across 30 Paired Seeds ($\\rho = 1.05$, Full-Queue Replay, Synthetic). Asterisk (*) marks production defaults.}",
    "\\label{tab:hdps_sensitivity_v2}",
    "\\begin{tabular}{lr rrrrrrr}",
    "\\hline",
    "Param. & Value & $\\tau$ vs Def. & Flood@20 (\\%) & Copy Rk & Del. Rk & Gap L$-$H (h) & Max Wait (h) & C/H SLA (\\%) \\\\",
    "\\hline",
    ...ieeeRows.map((r) =>
      `${texFactorLabel[r.parameter]} & ${r.value}${r.is_default ? "*" : ""} & ${fmt(r.tau_vs_default, 3)} & ${fmt(r.flood20_all_pct, 2)} & ${fmt(r.copy_flood_rank, 1)} & ${fmt(r.delayed_flood_rank, 1)} & ${fmt(r.gap_l_minus_h_h, 2)} & ${fmt(r.max_wait_h, 1)} & ${fmt(r.ch_sla_pct, 2)} \\\\`
    ),
    "\\hline",
    "\\end{tabular}",
    "\\end{table*}",
  ];
  fs.writeFileSync(ieeeTexPath, texLines.join("\n"), "utf8");

  // ---------- Markdown Report ----------
  const mdLines = [
    "# HDPS Parameter Sensitivity Experiment Report (`hdps_parameter_sensitivity_v2`)",
    "",
    "> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (30 paired seeds `5001–5030`, Mulberry32 PRNG, `120` arrivals/trial, `60` verified warm-up problems/trial, `168h` horizon, `serviceTime = 1.47h`, `ρ = 1.05`). Zero live MongoDB records accessed; zero production formulas or defaults modified.",
    "",
    "## 1. Objective & Default Production Configuration",
    "",
    "One-factor-at-a-time (OFAT) full-queue replay sensitivity analysis around the exact production defaults from `querydesk-backend/utils/constants.js`:",
    "",
    `- \`tau_hours = ${DEFAULT_PARAMS.tau_hours}\` (grid: \`6, 12, 24, 48\`)`,
    `- \`prior_k = ${DEFAULT_PARAMS.prior_k}\` (grid: \`1, 3, 5, 10\`)`,
    `- \`confidence_kc = ${DEFAULT_PARAMS.confidence_kc}\` (grid: \`1, 2, 5\`)`,
    `- \`d_max = ${DEFAULT_PARAMS.d_max}\` (grid: \`8, 16, 32\`)`,
    `- \`aging_lambda = ${DEFAULT_PARAMS.aging_lambda}\` (grid: \`0.15, 0.25, 0.35, 0.50\`)`,
    "",
    `Total unique configurations: **${uniqueConfigs.length}** (1 default + 13 OFAT variations). Total full-queue replays: **${SEEDS.length * uniqueConfigs.length}**.`,
    "",
    "## 2. Paraphrased Flood Similarity Finding (Key Limitation)",
    "",
    `- **Copy flood (Scenario A, 0–0.8h):** mean \`ρ̄ = ${fmt(defStats.copy_mean_rho.mean, 4)}\`, mean \`n_eff = ${fmt(defStats.copy_mean_neff.mean, 4)}\``,
    `- **Delayed copy flood (Scenario C, 16–48h):** mean \`ρ̄ = ${fmt(defStats.delayed_mean_rho.mean, 4)}\`, mean \`n_eff = ${fmt(defStats.delayed_mean_neff.mean, 4)}\``,
    `- **Paraphrased flood (Scenario B, synonym wording):** mean \`ρ̄ = ${fmt(defStats.paraphrased_mean_rho.mean, 4)}\`, mean \`n_eff = ${fmt(defStats.paraphrased_mean_neff.mean, 4)}\``,
    "",
    `> ${paraphraseFinding.finding}`,
    "",
    "## 3. Summary Table Across All Parameter Settings (Mean over 30 Seeds)",
    "",
    "| Param | Value | τ vs Def | Flood@20 (%) | Copy Rk | Para. Rk | Del. Rk | Indep. Rk | Gap L−H (h) | Ratio (means) | Max Wait (h) | C/H SLA (%) | Safety (%) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...ieeeRows.map((r) =>
      `| \`${r.parameter}\` | ${r.value}${r.is_default ? "*" : ""} | ${fmt(r.tau_vs_default, 4)} | ${fmt(r.flood20_all_pct, 2)} | ${fmt(r.copy_flood_rank, 2)} | ${fmt(r.para_flood_rank, 2)} | ${fmt(r.delayed_flood_rank, 2)} | ${fmt(r.indep_rank, 2)} | ${fmt(r.gap_l_minus_h_h, 2)} | ${fmt(r.ratio_of_means, 2)} | ${fmt(r.max_wait_h, 2)} | ${fmt(r.ch_sla_pct, 2)} | ${fmt(r.safety_pct, 1)} |`
    ),
    "",
    "## 4. Notable Paired Statistical Tests vs Default (Holm-Bonferroni Adjusted)",
    "",
    "| Factor | Value | Metric | `n_nz / n_zero` | `p_method` | `p_holm` | Cohen's `d_z` | Sig. (α=0.05) |",
    "|---|---:|---|---:|---|---:|---:|---|",
    ...testRows
      .filter((t) => ["mean_delayed_flood_rank", "signed_gap_low_minus_high_h", "max_wait_h", "mean_indep_rank"].includes(t.metric))
      .map((t) => `| \`${t.factor}\` | ${t.value} | \`${t.metric}\` | ${t.n_nz} / ${t.n_zero} | \`${t.p_method}\` | ${t.p_holm.toExponential(3)} | ${fmt(t.cohens_dz, 3)} | ${t.significant_0_05 ? "YES" : "no"} |`),
    "",
    "## 5. Figures",
    "",
    "- `parameter_sensitivity_figures/fig1_tau_sensitivity.svg`",
    "- `parameter_sensitivity_figures/fig2_k_sensitivity.svg`",
    "- `parameter_sensitivity_figures/fig3_kc_dmax_sensitivity.svg`",
    "- `parameter_sensitivity_figures/fig4_lambda_sensitivity.svg`",
    "- `parameter_sensitivity_figures/fig5_paraphrase_vs_copy_limitation.svg`",
    "",
  ];
  fs.writeFileSync(reportMdPath, mdLines.join("\n"), "utf8");

  // ---------- Validation Report ----------
  const prodHashesAfter = Object.fromEntries(
    prodFiles.map((rel) => [rel, sha256File(path.join(BACKEND_DIR, rel))])
  );
  const prodUnmodified = prodFiles.every((rel) => prodHashesBefore[rel] === prodHashesAfter[rel]);
  const nanCount = rawRows.reduce((acc, r) => {
    for (const mk of METRIC_KEYS) {
      const v = r[mk];
      if (typeof v === "number" && !Number.isFinite(v)) acc++;
    }
    return acc;
  }, 0);
  const allSafety100 = rawRows.every((r) => r.safety_top_tier_pct === 100);
  const allDefaultTau1 = defaultRows.every((r) => r.kendall_tau_vs_default === 1);
  const uniqueSeedsCheck = new Set(rawRows.map((r) => r.seed)).size === N_SEEDS;
  const expectedRowCount = N_SEEDS * uniqueConfigs.length;

  const validation = {
    experiment_name: EXPERIMENT_NAME,
    validated_at: new Date().toISOString(),
    checks: {
      determinism_trial_digest_match: reproDigestMatch,
      determinism_metrics_exact_match: reproMetricsMatch,
      production_files_unmodified: prodUnmodified,
      all_30_seeds_present: uniqueSeedsCheck,
      total_raw_rows_match_expected: rawRows.length === expectedRowCount,
      zero_nan_or_infinite_values: nanCount === 0,
      default_kendall_tau_all_one: allDefaultTau1,
      safety_top_tier_always_100pct: allSafety100,
    },
    counts: {
      n_seeds: N_SEEDS,
      unique_configs: uniqueConfigs.length,
      raw_rows: rawRows.length,
      expected_raw_rows: expectedRowCount,
      summary_rows: summaryRows.length,
      paired_test_rows: testRows.length,
      nan_or_infinite_count: nanCount,
    },
    production_file_hashes: prodHashesAfter,
    all_passed:
      reproDigestMatch &&
      reproMetricsMatch &&
      prodUnmodified &&
      uniqueSeedsCheck &&
      rawRows.length === expectedRowCount &&
      nanCount === 0 &&
      allDefaultTau1 &&
      allSafety100,
  };
  fs.writeFileSync(valPath, JSON.stringify(validation, null, 2), "utf8");

  // ---------- Reproducibility Manifest ----------
  const outputFiles = [
    configPath, rawCsvPath, sumCsvPath, testCsvPath, ieeeCsvPath,
    reportJsonPath, reportMdPath, ieeeTexPath, valPath,
    fig1, fig2, fig3, fig4, fig5,
  ];
  const manifest = {
    experiment_name: EXPERIMENT_NAME,
    generated_at: new Date().toISOString(),
    node_version: process.version,
    runner_script: "querydesk-backend/scripts/run-parameter-sensitivity-v2.js",
    runner_script_sha256: sha256File(fileURLToPath(import.meta.url)),
    production_file_sha256: prodHashesAfter,
    trial_input_digests_count: trialDigests.length,
    first_5_trial_digests: trialDigests.slice(0, 5),
    outputs_sha256: Object.fromEntries(
      outputFiles.map((fp) => [path.relative(OUT_DIR, fp).replace(/\\/g, "/"), sha256File(fp)])
    ),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  console.log("SUCCESS: hdps_parameter_sensitivity_v2 complete!");
  console.log("Validation all_passed:", validation.all_passed, JSON.stringify(validation.checks));
  console.log("Paraphrase finding:", JSON.stringify(paraphraseFinding));
}

main();
