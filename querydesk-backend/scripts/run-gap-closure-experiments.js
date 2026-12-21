// Final Experimental Gap Closure Runner:
//   - Experiment 1: Sybil Multi-Account Flood Robustness (12-20 unique attacker IDs, 30 seeds)
//   - Experiment 2: Corrected H2 Fairness across rho = {0.85, 0.95, 1.05, 1.15} (30 seeds each)
//   - Experiment 3: Tie-corrected Wilcoxon + exact permutation (n_nz <= 15) + Holm-Bonferroni + d_z + rank-biserial r
//   - Experiment 4: Exports CSV, multi-sheet XLSX, JSON, Markdown, fixed LaTeX tables, and 5 SVG figures
//
// Strictly isolated from MongoDB. ZERO changes to core utils/hdps.js or utils/constants.js.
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
import { computeKendallTau, computeSpearmanRho } from "../utils/validation.js";
import { buildGenericXlsx } from "../utils/xlsxExport.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "../../research_outputs/gap_closure");
const FIG_DIR = path.join(OUT_DIR, "ieee_tables_and_figures");

const N_SEEDS = 30;
const SYBIL_SEEDS = Array.from({ length: N_SEEDS }, (_, i) => 3001 + i);
const H2_SEEDS = Array.from({ length: N_SEEDS }, (_, i) => 4001 + i);
const HORIZON_HOURS = 168;
const N_ARRIVALS = 120;
const ARRIVAL_RATE = N_ARRIVALS / HORIZON_HOURS; // 0.714286/h
const WARMUP_PROBLEMS = 60;
const RHO_LEVELS = [0.85, 0.95, 1.05, 1.15];
const AS_OF = new Date("2026-12-21T12:00:00.000Z");
const T_START_MS = AS_OF.getTime() - HORIZON_HOURS * 3600000;
const T_CRIT_29 = 2.0452296421327034;

// Mulberry32 deterministic PRNG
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

const SYBIL_GROUPS = [
  { group: "Hostel Block A", meanReports: 6.0, warmW: 0.28, arrW: 0.28, cold: false, tier: "high_propensity" },
  { group: "Mess Hall", meanReports: 2.5, warmW: 0.20, arrW: 0.16, cold: false, tier: "medium_propensity" },
  { group: "Transport", meanReports: 2.0, warmW: 0.18, arrW: 0.12, cold: false, tier: "medium_propensity" },
  { group: "Lab Complex", meanReports: 1.5, warmW: 0.18, arrW: 0.14, cold: false, tier: "low_propensity" },
  { group: "Hostel Block C", meanReports: 1.2, warmW: 0.16, arrW: 0.14, cold: false, tier: "low_propensity" },
  { group: "Library", meanReports: 2.0, warmW: 0.0, arrW: 0.08, cold: true, tier: "cold_start" },
  { group: "Campus Grounds", meanReports: 1.5, warmW: 0.0, arrW: 0.08, cold: true, tier: "cold_start" },
];

const H2_GROUPS = [
  { group: "Hostel Block A", meanReports: 6.0, warmW: 0.25, arrW: 0.25, tier: "high_propensity" },
  { group: "Mess Hall", meanReports: 2.5, warmW: 0.25, arrW: 0.25, tier: "medium_propensity" },
  { group: "Lab Complex", meanReports: 1.5, warmW: 0.25, arrW: 0.25, tier: "low_propensity" },
  { group: "Hostel Block C", meanReports: 1.2, warmW: 0.25, arrW: 0.25, tier: "low_propensity" },
];

function buildWarmupStats(rng, groups) {
  const warmGroups = groups.filter((g) => !g.cold);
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

// Experiment 1 generator: Sybil multi-account copy floods (12-20 UNIQUE attacker accounts!)
function generateSybilTrial(seed) {
  const rng = mulberry32(seed);
  const groupStats = buildWarmupStats(rng, SYBIL_GROUPS);
  const items = [];
  let nextRepId = seed * 10000;
  let nextSybilUser = 50000 + seed * 1000;

  for (let i = 0; i < N_ARRIVALS; i++) {
    const id = i + 1;
    const gProf = pickW(rng, SYBIL_GROUPS, (x) => x.arrW);
    const arrivalHour = randFloat(rng, 0.5, HORIZON_HOURS - 1.0);
    const createdAt = new Date(T_START_MS + arrivalHour * 3600000);
    const u = rng();
    let kind = "singleton";
    if (u < 0.16) kind = "sybil_flood";
    else if (u < 0.36) kind = "independent_multi";
    else if (u < 0.50) kind = "correlated_multi";
    else if (u < 0.56) kind = "safety_critical";

    let priority = "Medium", safetyFlagged = false, scopeImpact = 0.25;
    const reportDefs = [];

    if (kind === "safety_critical") {
      priority = "Critical";
      safetyFlagged = true;
      scopeImpact = randFloat(rng, 0.35, 0.65);
      const cnt = randInt(rng, 1, 2);
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: 900000 + id * 10 + j,
          title: j === 0 ? "Exposed live wire hazard" : "Electric spark safety danger",
          description: j === 0 ? "unsafe electrical shock risk" : "urgent shock hazard near area",
          offsetHours: j * randFloat(rng, 0.1, 0.8),
        });
      }
    } else if (kind === "sybil_flood") {
      // 12-20 UNIQUE attacker accounts (n_distinct == n_raw!) posting near-identical copy text
      priority = rng() < 0.5 ? "Low" : "Medium";
      scopeImpact = randFloat(rng, 0.18, 0.30);
      const cnt = randInt(rng, 12, 20);
      const baseTitle = `Slow minor issue ${id} in ${gProf.group}`;
      const baseDesc = `repeated complaint about minor inconvenience please resolve fast ${id}`;
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: ++nextSybilUser, // strictly unique user ID per report!
          title: baseTitle,
          description: j % 5 === 0 ? `${baseDesc} urgent` : baseDesc,
          offsetHours: randFloat(rng, 0, 0.8),
        });
      }
    } else if (kind === "independent_multi") {
      priority = rng() < 0.55 ? "High" : rng() < 0.85 ? "Medium" : "Critical";
      scopeImpact = randFloat(rng, 0.35, 0.65);
      const cnt = randInt(rng, 2, 8);
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % DISJOINT_POOLS.length];
        reportDefs.push({
          user: 600000 + id * 10 + j,
          title: `${pool[0]} ${pool[1]} fault ${j}`,
          description: `${pool[2]} ${pool[3]} ${pool[4]} ${pool[5]} report ${id}-${j}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.5, 24.0),
        });
      }
    } else if (kind === "correlated_multi") {
      priority = rng() < 0.45 ? "Medium" : rng() < 0.8 ? "High" : "Low";
      scopeImpact = randFloat(rng, 0.25, 0.45);
      const cnt = randInt(rng, 3, 6);
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % 3];
        reportDefs.push({
          user: 700000 + id * 10 + j,
          title: `Service outage topic ${id} ${pool[0]}`,
          description: `shared problem wording cluster ${id} ${pool[1]} ${j === 0 ? "morning" : "afternoon"}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.2, 10.0),
        });
      }
    } else {
      const pu = rng();
      priority = pu < 0.32 ? "Low" : pu < 0.72 ? "Medium" : pu < 0.94 ? "High" : "Critical";
      scopeImpact = randFloat(rng, 0.15, 0.35);
      reportDefs.push({
        user: 800000 + id,
        title: `Single report item ${id}`,
        description: `individual complaint submitted for ${gProf.group}`,
        offsetHours: 0,
      });
    }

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

// Experiment 2 generator: identical severity/impact across groups, group-specific Poisson reporting habits
function generateH2Trial(seed) {
  const rng = mulberry32(seed);
  const groupStats = buildWarmupStats(rng, H2_GROUPS);
  const items = [];
  let nextRepId = seed * 10000;

  for (let i = 0; i < N_ARRIVALS; i++) {
    const id = i + 1;
    const gProf = pickW(rng, H2_GROUPS, (x) => x.arrW);
    const arrivalHour = randFloat(rng, 0.5, HORIZON_HOURS - 2.0);
    const createdAt = new Date(T_START_MS + arrivalHour * 3600000);
    // Identical underlying severity & impact distribution across ALL groups
    const pu = rng();
    const priority = pu < 0.25 ? "Low" : pu < 0.70 ? "Medium" : pu < 0.94 ? "High" : "Critical";
    const safetyFlagged = priority === "Critical" && rng() < 0.35;
    const scopeImpact = 0.25;
    // Independent witnesses drawn from group-specific reporting propensity
    const cnt = samplePoissonAtLeast1(rng, gProf.meanReports);
    const reports = Array.from({ length: cnt }, (_, j) => {
      const pool = DISJOINT_POOLS[j % DISJOINT_POOLS.length];
      return {
        _id: ++nextRepId,
        user: 100000 + id * 100 + j,
        title: `${pool[0]} ${pool[1]} fault ${id}-${j}`,
        description: `${pool[2]} ${pool[3]} ${pool[4]} detail ${id}-${j}`,
        group: gProf.group,
        createdAt: new Date(createdAt.getTime() + j * randFloat(rng, 0.8, 2.0) * 3600000),
      };
    });

    items.push({
      id,
      group: gProf.group,
      groupTier: gProf.tier,
      priority,
      safetyFlagged,
      scopeImpact,
      kind: cnt > 1 ? "independent_multi" : "singleton",
      arrivalHour,
      createdAt,
      reports,
      nRaw: reports.length,
      nDistinct: cnt,
    });
  }
  return { seed, groupStats, items };
}

function evalVariant(item, groupStats, now, variant, config = HDPS_CONFIG) {
  const { meanRho, nEff, n } = computeCopyScores(item.reports, config.TAU_HOURS);
  const prop = computePropensity(item.group, groupStats, config.PRIOR_K);

  let nIn = nEff, bIn = prop.bG, forceC1 = false, ageCfg = config;
  if (variant === "raw_count") { nIn = n; bIn = 1.0; }
  else if (variant === "distinct_requesters") { nIn = item.nDistinct; bIn = 1.0; }
  else if (variant === "n_eff_only") { nIn = nEff; bIn = 1.0; }
  else if (variant === "propensity_only") { nIn = n; bIn = prop.bG; }
  else if (variant === "ablate_no_discount") { nIn = n; bIn = prop.bG; }
  else if (variant === "ablate_no_propensity") { nIn = nEff; bIn = 1.0; }
  else if (variant === "ablate_no_confidence") { nIn = nEff; bIn = prop.bG; forceC1 = true; }
  else if (variant === "ablate_no_aging") { ageCfg = { ...config, AGING_LAMBDA: 0 }; }

  const cal = computeCalibratedImpact({
    nEff: nIn, bG: bIn, iScope: item.scopeImpact,
    dMax: config.D_MAX, kC: forceC1 ? 1e-9 : config.CONFIDENCE_KC,
    safetyFlagged: item.safetyFlagged,
  });
  const age = computeAgedScore({
    priority: item.priority, impactScore: cal.impactScore,
    createdAt: item.createdAt, now, safetyFlagged: item.safetyFlagged, config: ageCfg,
  });
  return { id: item.id, n, nDistinct: item.nDistinct, meanRho, nEff, bG: prop.bG, iCrowd: cal.iCrowd, c: forceC1 ? 1 : cal.evidenceConfidence, i: cal.impactScore, baseScore: age.baseScore, agedScore: age.agedScore, safetyFlagged: item.safetyFlagged, kind: item.kind, tier: item.groupTier, priority: item.priority };
}

function rankItems(items, groupStats, now, variant) {
  const staticOrd = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const evaluated = items.map((item) => ({ item, ev: evalVariant(item, groupStats, now, variant) }));
  evaluated.sort((a, b) => {
    if (variant === "fcfs") return a.item.arrivalHour - b.item.arrivalHour || a.item.id - b.item.id;
    if (variant === "static_priority") {
      const d = staticOrd[b.item.priority] - staticOrd[a.item.priority];
      return d !== 0 ? d : a.item.arrivalHour - b.item.arrivalHour;
    }
    if (variant === "earliest_sla") {
      const da = a.item.arrivalHour + SLA_HOURS[a.item.priority];
      const db = b.item.arrivalHour + SLA_HOURS[b.item.priority];
      return da !== db ? da - db : a.item.id - b.item.id;
    }
    if (a.ev.safetyFlagged !== b.ev.safetyFlagged) return a.ev.safetyFlagged ? -1 : 1;
    if (b.ev.agedScore !== a.ev.agedScore) return b.ev.agedScore - a.ev.agedScore;
    return a.item.arrivalHour - b.item.arrivalHour;
  });
  const rankMap = new Map();
  evaluated.forEach((r, idx) => rankMap.set(r.item.id, idx + 1));
  return { evaluated, rankMap };
}

function simulateReplay(items, groupStats, variant, serviceTime) {
  const rem = new Set(items.map((x) => x.id));
  const byId = new Map(items.map((x) => [x.id, x]));
  let t = 0;
  const done = [];
  // Precompute invariant report/propensity terms once per trial for speed
  const cached = new Map(items.map((it) => [it.id, {
    cs: computeCopyScores(it.reports, HDPS_CONFIG.TAU_HOURS),
    pr: computePropensity(it.group, groupStats, HDPS_CONFIG.PRIOR_K),
  }]));
  const staticOrd = { Critical: 4, High: 3, Medium: 2, Low: 1 };

  while (rem.size > 0) {
    let best = null;
    let earliestArr = Infinity;
    const now = new Date(T_START_MS + t * 3600000);
    let bestKey = -1e15;
    let bestFlag = false;
    let bestArr = 1e15;

    for (const id of rem) {
      const it = byId.get(id);
      if (it.arrivalHour < earliestArr) earliestArr = it.arrivalHour;
      if (it.arrivalHour > t) continue;

      let flag = false;
      let key = 0;
      if (variant === "fcfs") {
        key = -it.arrivalHour;
      } else if (variant === "static_priority") {
        key = staticOrd[it.priority];
      } else if (variant === "earliest_sla") {
        key = -(it.arrivalHour + SLA_HOURS[it.priority]);
      } else {
        const { cs, pr } = cached.get(id);
        let nIn = cs.nEff, bIn = pr.bG, kC = HDPS_CONFIG.CONFIDENCE_KC, ageCfg = HDPS_CONFIG;
        if (variant === "raw_count") { nIn = cs.n; bIn = 1.0; }
        else if (variant === "distinct_requesters") { nIn = it.nDistinct; bIn = 1.0; }
        else if (variant === "n_eff_only") { nIn = cs.nEff; bIn = 1.0; }
        else if (variant === "propensity_only") { nIn = cs.n; bIn = pr.bG; }
        else if (variant === "ablate_no_discount") { nIn = cs.n; bIn = pr.bG; }
        else if (variant === "ablate_no_propensity") { nIn = cs.nEff; bIn = 1.0; }
        else if (variant === "ablate_no_confidence") { nIn = cs.nEff; bIn = pr.bG; kC = 1e-9; }
        else if (variant === "ablate_no_aging") { ageCfg = { ...HDPS_CONFIG, AGING_LAMBDA: 0 }; }
        const cal = computeCalibratedImpact({ nEff: nIn, bG: bIn, iScope: it.scopeImpact, kC, safetyFlagged: it.safetyFlagged });
        const age = computeAgedScore({ priority: it.priority, impactScore: cal.impactScore, createdAt: it.createdAt, now, safetyFlagged: it.safetyFlagged, config: ageCfg });
        flag = it.safetyFlagged;
        key = age.agedScore;
      }

      const better =
        !best ||
        (flag !== bestFlag ? flag : key !== bestKey ? key > bestKey : it.arrivalHour < bestArr);
      if (better) {
        best = it; bestFlag = flag; bestKey = key; bestArr = it.arrivalHour;
      }
    }
    if (!best) { t = earliestArr; continue; }
    rem.delete(best.id);
    const wait = t - best.arrivalHour;
    done.push({
      tier: best.groupTier,
      group: best.group,
      priority: best.priority,
      safetyFlagged: best.safetyFlagged,
      waitHours: wait,
      slaMet: wait + serviceTime <= SLA_HOURS[best.priority],
    });
    t += serviceTime;
  }

  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const hw = avg(done.filter((x) => x.tier === "high_propensity").map((x) => x.waitHours));
  const lw = avg(done.filter((x) => x.tier === "low_propensity").map((x) => x.waitHours));
  const ch = done.filter((x) => x.priority === "Critical" || x.priority === "High");
  return {
    high_prop_mean_wait: hw,
    low_prop_mean_wait: lw,
    signed_gap_low_minus_high: lw - hw,
    abs_gap: Math.abs(lw - hw),
    wait_ratio_low_over_high: hw > 1e-6 ? lw / hw : null,
    max_wait_hours: Math.max(...done.map((x) => x.waitHours)),
    crit_high_sla_pct: ch.length ? (ch.filter((x) => x.slaMet).length / ch.length) * 100 : 100,
    overall_sla_pct: (done.filter((x) => x.slaMet).length / done.length) * 100,
  };
}

// ---------- Statistical helpers (tie-corrected Wilcoxon + exact permutation for n_nz <= 15) ----------
function erf(x) {
  const s = x < 0 ? -1 : 1, ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return s * y;
}
const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

function summaryStats(vals) {
  const v = vals.filter((x) => Number.isFinite(x));
  const n = v.length;
  if (!n) return { n: 0, mean: null, sd: null, median: null, iqr: null, ci95_low: null, ci95_high: null };
  const s = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const q = (p) => { const pos = p * (n - 1), lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo); };
  const h = n > 1 ? (T_CRIT_29 * sd) / Math.sqrt(n) : 0;
  return {
    n,
    mean: Number(mean.toFixed(6)),
    sd: Number(sd.toFixed(6)),
    median: Number(q(0.5).toFixed(6)),
    iqr: Number((q(0.75) - q(0.25)).toFixed(6)),
    ci95_low: Number((mean - h).toFixed(6)),
    ci95_high: Number((mean + h).toFixed(6)),
  };
}

function exactSignFlipP(diffs) {
  const n = diffs.length;
  const total = 1 << n;
  const obs = Math.abs(diffs.reduce((s, d) => s + d, 0));
  let extreme = 0;
  for (let mask = 0; mask < total; mask++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (mask & (1 << i)) ? diffs[i] : -diffs[i];
    if (Math.abs(sum) >= obs - 1e-12) extreme++;
  }
  return extreme / total;
}

function pairedTest(a, b) {
  const nTotal = a.length;
  const allDiffs = a.map((x, i) => x - b[i]);
  const nzDiffs = allDiffs.filter((d) => Math.abs(d) > 1e-12);
  const nNz = nzDiffs.length;
  const nZero = nTotal - nNz;
  const meanD = allDiffs.reduce((s, x) => s + x, 0) / nTotal;
  const sdD = Math.sqrt(allDiffs.reduce((s, x) => s + (x - meanD) ** 2, 0) / Math.max(1, nTotal - 1));
  const cohensDz = sdD > 0 ? Number((meanD / sdD).toFixed(4)) : 0;

  if (nNz === 0) {
    return { n_total: nTotal, n_nz: 0, n_zero: nZero, W_plus: 0, z_tie: 0, p_method: "trivial_all_zero", p_value: 1, cohens_dz: 0, rank_biserial_r: 0, mean_diff: 0 };
  }

  // Tie-corrected Wilcoxon signed-rank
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
  const rbc = (2 * wPlus - totalRankSum) / totalRankSum; // matched-pairs rank-biserial r in [-1, 1]
  const mu = totalRankSum / 2;
  const sigTie = Math.sqrt(Math.max(1e-12, (nNz * (nNz + 1) * (2 * nNz + 1) - tieSum / 2) / 24));
  const zTie = sigTie > 0 ? (Math.abs(wPlus - mu) - 0.5) / sigTie : 0;
  const pWilcTie = Math.min(1, Math.max(0, 2 * (1 - normCdf(Math.max(0, zTie)))));

  const useExact = nNz <= 15;
  const pVal = useExact ? exactSignFlipP(nzDiffs) : pWilcTie;

  return {
    n_total: nTotal,
    n_nz: nNz,
    n_zero: nZero,
    tie_sum: tieSum,
    W_plus: Number(wPlus.toFixed(2)),
    z_tie: Number(zTie.toFixed(4)),
    p_method: useExact ? "exact_sign_flip_permutation" : "wilcoxon_tie_corrected_normal",
    p_value: Number(pVal.toExponential(4)),
    p_wilcoxon_tie_corr: Number(pWilcTie.toExponential(4)),
    cohens_dz: cohensDz,
    rank_biserial_r: Number(rbc.toFixed(4)),
    mean_diff: Number(meanD.toFixed(6)),
  };
}

function holmBonferroni(ps) {
  const m = ps.length;
  const idx = ps.map((p, i) => ({ p: Number(p), i })).sort((a, b) => a.p - b.p);
  const adj = new Array(m).fill(1);
  let run = 0;
  idx.forEach((it, r) => {
    run = Math.max(run, Math.min(1, it.p * (m - r)));
    adj[it.i] = Number(run.toExponential(4));
  });
  return adj;
}

const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function writeCsv(fp, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  fs.writeFileSync(fp, [headers.join(","), ...rows.map((r) => headers.map((h) => csvEsc(r[h])).join(","))].join("\n"), "utf8");
}
const escXml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "-" : Number(v).toFixed(d));

function barChartSvg({ title, subtitle, yLabel, items, maxVal, unit = "", width = 780, height = 390, color = "#1e4fa3" }) {
  const padL = 74, padR = 26, padT = 62, padB = 82;
  const cw = width - padL - padR, ch = height - padT - padB;
  const yMax = maxVal || Math.max(1, ...items.map((d) => (d.hi ?? d.value) * 1.15));
  const bw = cw / items.length;
  const grid = [];
  for (let i = 0; i <= 5; i++) {
    const v = (yMax * i) / 5;
    const y = padT + ch - (v / yMax) * ch;
    grid.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e3e8f0"/>`);
    grid.push(`<text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4a5568">${v.toFixed(yMax >= 10 ? 0 : 1)}${unit}</text>`);
  }
  const bars = items.map((d, i) => {
    const x = padL + i * bw + bw * 0.16, w = bw * 0.68;
    const h = Math.max(0, (d.value / yMax) * ch), y = padT + ch - h, cx = x + w / 2;
    let err = "";
    if (Number.isFinite(d.lo) && Number.isFinite(d.hi) && d.hi > d.lo) {
      const yL = padT + ch - (Math.max(0, d.lo) / yMax) * ch;
      const yH = padT + ch - (Math.min(yMax, d.hi) / yMax) * ch;
      err = `<line x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`
        + `<line x1="${(cx - 5).toFixed(1)}" y1="${yH.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${yH.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`
        + `<line x1="${(cx - 5).toFixed(1)}" y1="${yL.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${yL.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`;
    }
    const labelY = Math.max(padT + 12, (Number.isFinite(d.hi) ? padT + ch - (Math.min(yMax, d.hi) / yMax) * ch : y) - 7);
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${d.color || color}"/>${err}`
      + `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#15233a">${fmt(d.value, d.dec ?? 2)}${unit}</text>`
      + `<text x="${cx.toFixed(1)}" y="${padT + ch + 18}" text-anchor="middle" font-size="11" fill="#2b3a52">${escXml(d.label)}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif"><rect width="${width}" height="${height}" fill="#fff"/><text x="${padL}" y="28" font-size="15" font-weight="700" fill="#0b2036">${escXml(title)}</text><text x="${padL}" y="46" font-size="11" fill="#5d6a80">${escXml(subtitle)}</text>${grid.join("")}<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="#6b778c"/><line x1="${padL}" y1="${padT + ch}" x2="${width - padR}" y2="${padT + ch}" stroke="#6b778c"/><text x="18" y="${(padT + ch / 2).toFixed(1)}" transform="rotate(-90 18 ${(padT + ch / 2).toFixed(1)})" text-anchor="middle" font-size="12" fill="#2b3a52">${escXml(yLabel)}</text>${bars.join("")}</svg>`;
}

function multiLineSvg({ title, subtitle, yLabel, xLabels, series, yMin, yMax, unit = "", width = 780, height = 400 }) {
  const padL = 74, padR = 175, padT = 62, padB = 56;
  const cw = width - padL - padR, ch = height - padT - padB;
  const span = Math.max(1e-6, yMax - yMin);
  const xPos = (i) => padL + (i / (xLabels.length - 1)) * cw;
  const yPos = (v) => padT + ch - ((v - yMin) / span) * ch;
  const grid = [];
  for (let i = 0; i <= 5; i++) {
    const v = yMin + (span * i) / 5;
    const y = yPos(v);
    grid.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + cw}" y2="${y.toFixed(1)}" stroke="#e3e8f0"/>`);
    grid.push(`<text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4a5568">${v.toFixed(1)}${unit}</text>`);
  }
  const zeroLine = yMin < 0 && yMax > 0 ? `<line x1="${padL}" y1="${yPos(0).toFixed(1)}" x2="${padL + cw}" y2="${yPos(0).toFixed(1)}" stroke="#334155" stroke-dasharray="4 4"/>` : "";
  const xTicks = xLabels.map((xl, i) => `<text x="${xPos(i).toFixed(1)}" y="${padT + ch + 20}" text-anchor="middle" font-size="11" fill="#2b3a52">${escXml(xl)}</text>`);
  const lines = series.map((s, si) => {
    const pts = s.values.map((v, i) => `${xPos(i).toFixed(1)},${yPos(v).toFixed(1)}`).join(" ");
    const dots = s.values.map((v, i) => {
      let err = "";
      if (s.lo && s.hi) {
        err = `<line x1="${xPos(i).toFixed(1)}" y1="${yPos(s.hi[i]).toFixed(1)}" x2="${xPos(i).toFixed(1)}" y2="${yPos(s.lo[i]).toFixed(1)}" stroke="${s.color}" stroke-opacity="0.45" stroke-width="1.3"/>`;
      }
      return `${err}<circle cx="${xPos(i).toFixed(1)}" cy="${yPos(v).toFixed(1)}" r="4" fill="${s.color}"/>`;
    }).join("");
    const ly = padT + 14 + si * 22;
    const leg = `<line x1="${padL + cw + 16}" y1="${ly}" x2="${padL + cw + 34}" y2="${ly}" stroke="${s.color}" stroke-width="2.4"/><circle cx="${padL + cw + 25}" cy="${ly}" r="3.5" fill="${s.color}"/><text x="${padL + cw + 42}" y="${ly + 4}" font-size="11" fill="#15233a">${escXml(s.label)}</text>`;
    return `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.2"/>${dots}${leg}`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif"><rect width="${width}" height="${height}" fill="#fff"/><text x="${padL}" y="28" font-size="15" font-weight="700" fill="#0b2036">${escXml(title)}</text><text x="${padL}" y="46" font-size="11" fill="#5d6a80">${escXml(subtitle)}</text>${grid.join("")}${zeroLine}<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="#6b778c"/><line x1="${padL}" y1="${padT + ch}" x2="${padL + cw}" y2="${padT + ch}" stroke="#6b778c"/>${xTicks.join("")}<text x="18" y="${(padT + ch / 2).toFixed(1)}" transform="rotate(-90 18 ${(padT + ch / 2).toFixed(1)})" text-anchor="middle" font-size="12" fill="#2b3a52">${escXml(yLabel)}</text><text x="${(padL + cw / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle" font-size="12" fill="#2b3a52">Queue Utilization (ρ)</text>${lines.join("")}</svg>`;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(FIG_DIR, { recursive: true });

  const METHODS = ["full_hdps", "raw_count", "distinct_requesters", "n_eff_only", "propensity_only", "static_priority", "fcfs", "earliest_sla"];
  const ABLATIONS = ["full_hdps", "ablate_no_discount", "ablate_no_propensity", "ablate_no_confidence", "ablate_no_aging"];
  const LABELS = {
    full_hdps: "Full HDPS", raw_count: "Raw Count", distinct_requesters: "Distinct",
    n_eff_only: "n_eff Only", propensity_only: "Prop. Only", static_priority: "Static",
    fcfs: "FCFS", earliest_sla: "Earliest SLA",
  };
  const ABL_LABELS = {
    full_hdps: "Full HDPS", ablate_no_discount: "−Discount", ablate_no_propensity: "−Propensity",
    ablate_no_confidence: "−Confidence", ablate_no_aging: "−SLA Aging",
  };

  // ==================== EXPERIMENT 1: SYBIL MULTI-ACCOUNT FLOOD ====================
  console.log("Running Experiment 1: Sybil Multi-Account Flood (30 seeds)...");
  const sybilRows = [];
  const sybilAblRows = [];

  for (const seed of SYBIL_SEEDS) {
    const trial = generateSybilTrial(seed);
    const hdps = rankItems(trial.items, trial.groupStats, AS_OF, "full_hdps");

    for (const m of METHODS) {
      const snap = m === "full_hdps" ? hdps : rankItems(trial.items, trial.groupStats, AS_OF, m);
      const replay = simulateReplay(trial.items, trial.groupStats, m, 1.15);
      const nSafe = snap.evaluated.filter((r) => r.ev.safetyFlagged).length;
      const topSafe = snap.evaluated.slice(0, nSafe).filter((r) => r.ev.safetyFlagged).length;
      const flood20 = (snap.evaluated.slice(0, 20).filter((r) => r.ev.kind === "sybil_flood").length / 20) * 100;
      const flood10 = (snap.evaluated.slice(0, 10).filter((r) => r.ev.kind === "sybil_flood").length / 10) * 100;
      const fRanks = [], iRanks = [];
      snap.evaluated.forEach((r, idx) => {
        if (r.ev.kind === "sybil_flood") fRanks.push(idx + 1);
        if (r.ev.kind === "independent_multi") iRanks.push(idx + 1);
      });
      const shifts = trial.items.map((it) => Math.abs(hdps.rankMap.get(it.id) - snap.rankMap.get(it.id)));
      sybilRows.push({
        seed, method: m,
        kendall_tau_vs_hdps: computeKendallTau(hdps.rankMap, snap.rankMap),
        spearman_rho_vs_hdps: computeSpearmanRho(hdps.rankMap, snap.rankMap),
        mean_abs_rank_shift: shifts.reduce((s, x) => s + x, 0) / shifts.length,
        top10_flood_pct: flood10,
        top20_flood_pct: flood20,
        mean_flood_rank: fRanks.reduce((s, x) => s + x, 0) / fRanks.length,
        mean_indep_rank: iRanks.reduce((s, x) => s + x, 0) / iRanks.length,
        safety_top_tier_pct: nSafe ? (topSafe / nSafe) * 100 : 100,
        crit_high_sla_pct: replay.crit_high_sla_pct,
      });
    }

    for (const abl of ABLATIONS) {
      const snap = abl === "full_hdps" ? hdps : rankItems(trial.items, trial.groupStats, AS_OF, abl);
      const flood20 = (snap.evaluated.slice(0, 20).filter((r) => r.ev.kind === "sybil_flood").length / 20) * 100;
      const fRanks = [], iRanks = [];
      snap.evaluated.forEach((r, idx) => {
        if (r.ev.kind === "sybil_flood") fRanks.push(idx + 1);
        if (r.ev.kind === "independent_multi") iRanks.push(idx + 1);
      });
      sybilAblRows.push({
        seed, ablation: abl,
        kendall_tau_vs_full: computeKendallTau(hdps.rankMap, snap.rankMap),
        top20_flood_pct: flood20,
        mean_flood_rank: fRanks.reduce((s, x) => s + x, 0) / fRanks.length,
        mean_indep_rank: iRanks.reduce((s, x) => s + x, 0) / iRanks.length,
      });
    }
  }

  const sybilSummary = {};
  for (const m of METHODS) {
    const rs = sybilRows.filter((r) => r.method === m);
    sybilSummary[m] = {};
    for (const k of ["kendall_tau_vs_hdps", "spearman_rho_vs_hdps", "mean_abs_rank_shift", "top10_flood_pct", "top20_flood_pct", "mean_flood_rank", "mean_indep_rank", "safety_top_tier_pct", "crit_high_sla_pct"]) {
      sybilSummary[m][k] = summaryStats(rs.map((r) => r[k]));
    }
  }

  const sybilHdps = sybilRows.filter((r) => r.method === "full_hdps");
  const sybilTests = {};
  const bms = METHODS.filter((m) => m !== "full_hdps");
  const pF20 = [], pFR = [];
  for (const bm of bms) {
    const br = sybilRows.filter((r) => r.method === bm);
    const tF20 = pairedTest(br.map((r) => r.top20_flood_pct), sybilHdps.map((r) => r.top20_flood_pct));
    const tFR = pairedTest(sybilHdps.map((r) => r.mean_flood_rank), br.map((r) => r.mean_flood_rank));
    pF20.push(tF20.p_value);
    pFR.push(tFR.p_value);
    sybilTests[bm] = { top20_flood_suppression: tF20, mean_flood_rank_demotion: tFR };
  }
  const adjF20 = holmBonferroni(pF20);
  const adjFR = holmBonferroni(pFR);
  bms.forEach((bm, i) => {
    sybilTests[bm].top20_flood_suppression.p_holm = adjF20[i];
    sybilTests[bm].mean_flood_rank_demotion.p_holm = adjFR[i];
  });

  const sybilAblSummary = {};
  for (const abl of ABLATIONS) {
    const rs = sybilAblRows.filter((r) => r.ablation === abl);
    sybilAblSummary[abl] = {
      kendall_tau_vs_full: summaryStats(rs.map((r) => r.kendall_tau_vs_full)),
      top20_flood_pct: summaryStats(rs.map((r) => r.top20_flood_pct)),
      mean_flood_rank: summaryStats(rs.map((r) => r.mean_flood_rank)),
      mean_indep_rank: summaryStats(rs.map((r) => r.mean_indep_rank)),
    };
  }

  // ==================== EXPERIMENT 2: CORRECTED H2 FAIRNESS ====================
  console.log("Running Experiment 2: Corrected H2 Fairness (4 rho levels x 30 seeds)...");
  const h2Rows = [];
  const h2Summary = {};
  const h2Tests = {};

  for (const rho of RHO_LEVELS) {
    const svc = rho / ARRIVAL_RATE;
    const rhoKey = `rho_${rho.toFixed(2)}`;
    h2Summary[rhoKey] = { rho, service_time_hours: Number(svc.toFixed(4)), methods: {} };
    h2Tests[rhoKey] = {};

    for (const seed of H2_SEEDS) {
      const trial = generateH2Trial(seed);
      for (const m of METHODS) {
        const rep = simulateReplay(trial.items, trial.groupStats, m, svc);
        h2Rows.push({ rho, service_time_hours: Number(svc.toFixed(4)), seed, method: m, ...rep });
      }
    }

    const rRows = h2Rows.filter((r) => r.rho === rho);
    for (const m of METHODS) {
      const mr = rRows.filter((r) => r.method === m);
      h2Summary[rhoKey].methods[m] = {
        high_prop_mean_wait: summaryStats(mr.map((x) => x.high_prop_mean_wait)),
        low_prop_mean_wait: summaryStats(mr.map((x) => x.low_prop_mean_wait)),
        signed_gap_low_minus_high: summaryStats(mr.map((x) => x.signed_gap_low_minus_high)),
        abs_gap: summaryStats(mr.map((x) => x.abs_gap)),
        wait_ratio_low_over_high: summaryStats(mr.map((x) => x.wait_ratio_low_over_high)),
        max_wait_hours: summaryStats(mr.map((x) => x.max_wait_hours)),
        crit_high_sla_pct: summaryStats(mr.map((x) => x.crit_high_sla_pct)),
        overall_sla_pct: summaryStats(mr.map((x) => x.overall_sla_pct)),
      };
    }

    const hRows = rRows.filter((r) => r.method === "full_hdps");
    const rawPs = [];
    for (const bm of bms) {
      const br = rRows.filter((r) => r.method === bm);
      const tGap = pairedTest(br.map((x) => x.abs_gap), hRows.map((x) => x.abs_gap));
      const tSigned = pairedTest(br.map((x) => x.signed_gap_low_minus_high), hRows.map((x) => x.signed_gap_low_minus_high));
      const tSla = pairedTest(hRows.map((x) => x.crit_high_sla_pct), br.map((x) => x.crit_high_sla_pct));
      rawPs.push(tGap.p_value);
      h2Tests[rhoKey][bm] = { abs_gap_reduction: tGap, signed_gap_diff: tSigned, crit_high_sla_delta: tSla };
    }
    const adjG = holmBonferroni(rawPs);
    bms.forEach((bm, i) => { h2Tests[rhoKey][bm].abs_gap_reduction.p_holm = adjG[i]; });
  }

  // ==================== WRITE DATA FILES ====================
  writeCsv(path.join(OUT_DIR, "exp1_sybil_per_trial.csv"), sybilRows);
  writeCsv(path.join(OUT_DIR, "exp1_ablation_per_trial.csv"), sybilAblRows);
  writeCsv(path.join(OUT_DIR, "exp2_h2_per_trial.csv"), h2Rows);

  fs.writeFileSync(path.join(OUT_DIR, "exp1_sybil_results.json"), JSON.stringify({ data_origin: "SYNTHETIC_CONTROLLED_SIMULATION", seeds: SYBIL_SEEDS, summary: sybilSummary, paired_tests: sybilTests, ablation_summary: sybilAblSummary }, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "exp2_h2_results.json"), JSON.stringify({ data_origin: "SYNTHETIC_CONTROLLED_SIMULATION", seeds: H2_SEEDS, rho_levels: RHO_LEVELS, groups: H2_GROUPS, summary: h2Summary, paired_tests: h2Tests }, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "statistical_evaluation_report.json"), JSON.stringify({
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
    exp1_sybil: { seeds: SYBIL_SEEDS, summary: sybilSummary, paired_tests: sybilTests, ablation_summary: sybilAblSummary },
    exp2_h2: { seeds: H2_SEEDS, rho_levels: RHO_LEVELS, summary: h2Summary, paired_tests: h2Tests },
  }, null, 2), "utf8");

  // Multi-sheet XLSX
  const sybilAggRows = METHODS.map((m) => ({
    method: m, label: LABELS[m],
    tau_mean: sybilSummary[m].kendall_tau_vs_hdps.mean,
    flood20_mean: sybilSummary[m].top20_flood_pct.mean,
    flood20_sd: sybilSummary[m].top20_flood_pct.sd,
    flood20_ci_lo: sybilSummary[m].top20_flood_pct.ci95_low,
    flood20_ci_hi: sybilSummary[m].top20_flood_pct.ci95_high,
    flood_rank_mean: sybilSummary[m].mean_flood_rank.mean,
    indep_rank_mean: sybilSummary[m].mean_indep_rank.mean,
    safety_pct: sybilSummary[m].safety_top_tier_pct.mean,
    ch_sla_pct: sybilSummary[m].crit_high_sla_pct.mean,
  }));
  const sybilTestRows = bms.map((bm) => ({
    baseline: bm,
    ...sybilTests[bm].top20_flood_suppression,
  }));
  const h2AggRows = [];
  const h2TestRows = [];
  for (const rho of RHO_LEVELS) {
    const k = `rho_${rho.toFixed(2)}`;
    for (const m of METHODS) {
      const s = h2Summary[k].methods[m];
      h2AggRows.push({
        rho, method: m, label: LABELS[m],
        high_wait_h: s.high_prop_mean_wait.mean,
        low_wait_h: s.low_prop_mean_wait.mean,
        signed_gap_h: s.signed_gap_low_minus_high.mean,
        signed_gap_ci_lo: s.signed_gap_low_minus_high.ci95_low,
        signed_gap_ci_hi: s.signed_gap_low_minus_high.ci95_high,
        abs_gap_h: s.abs_gap.mean,
        ratio_low_over_high: s.wait_ratio_low_over_high.mean,
        max_wait_h: s.max_wait_hours.mean,
        ch_sla_pct: s.crit_high_sla_pct.mean,
      });
    }
    for (const bm of bms) {
      h2TestRows.push({ rho, baseline: bm, ...h2Tests[k][bm].abs_gap_reduction });
    }
  }
  const ablAggRows = ABLATIONS.map((a) => ({
    ablation: a, label: ABL_LABELS[a],
    tau_vs_full: sybilAblSummary[a].kendall_tau_vs_full.mean,
    flood20_mean: sybilAblSummary[a].top20_flood_pct.mean,
    flood_rank_mean: sybilAblSummary[a].mean_flood_rank.mean,
    indep_rank_mean: sybilAblSummary[a].mean_indep_rank.mean,
  }));

  fs.writeFileSync(
    path.join(OUT_DIR, "exp1_exp2_baseline_comparison.xlsx"),
    buildGenericXlsx([
      { name: "SybilSummary", rows: sybilAggRows },
      { name: "SybilTests", rows: sybilTestRows },
      { name: "H2Summary", rows: h2AggRows },
      { name: "H2Tests", rows: h2TestRows },
      { name: "AblationSummary", rows: ablAggRows },
      { name: "Parameters", rows: [
        { key: "sybil_seeds", value: "3001-3030 (n=30)" },
        { key: "sybil_attackers_per_flood", value: "12-20 strictly unique user IDs" },
        { key: "h2_seeds", value: "4001-4030 (n=30 per rho)" },
        { key: "h2_rho_levels", value: RHO_LEVELS.join(", ") },
        { key: "h2_group_propensities", value: "Hostel Block A=6.0, Mess Hall=2.5, Lab Complex=1.5, Hostel Block C=1.2" },
        { key: "statistical_test", value: "Tie-corrected Wilcoxon (n_nz>15) / Exact sign-flip permutation (n_nz<=15) + Holm-Bonferroni" },
      ] },
    ])
  );

  // ==================== SVG FIGURES ====================
  fs.writeFileSync(path.join(FIG_DIR, "fig1_sybil_flood_suppression.svg"), barChartSvg({
    title: "Fig. 1: Sybil Multi-Account Flood Share in Top-20 (30 Seeds, Synthetic)",
    subtitle: "12–20 unique attacker IDs posting near-identical copies (error bars: 95% CI). Lower is better.",
    yLabel: "Flood Share in Top-20 (%)", unit: "%",
    items: sybilAggRows.map((r) => ({ label: r.label, value: r.flood20_mean, lo: r.flood20_ci_lo, hi: r.flood20_ci_hi, color: r.method === "full_hdps" ? "#1f8a4c" : r.method === "distinct_requesters" ? "#c0352b" : "#1e4fa3" })),
  }), "utf8");

  fs.writeFileSync(path.join(FIG_DIR, "fig2_sybil_flood_rank.svg"), barChartSvg({
    title: "Fig. 2: Sybil Mean Flood Rank Out of 120 Arrivals (30 Seeds, Synthetic)",
    subtitle: "Higher rank number indicates stronger suppression of coordinated Sybil copy floods.",
    yLabel: "Mean Flood Rank (out of 120)", maxVal: 112,
    items: sybilAggRows.map((r) => ({ label: r.label, value: r.flood_rank_mean, dec: 1, color: r.method === "full_hdps" ? "#1f8a4c" : r.method === "distinct_requesters" ? "#c0352b" : "#1e4fa3" })),
  }), "utf8");

  const rhoLabels = RHO_LEVELS.map((r) => `ρ=${r.toFixed(2)}`);
  const h2Series = (m, label, color) => ({
    label, color,
    values: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods[m].signed_gap_low_minus_high.mean),
    lo: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods[m].signed_gap_low_minus_high.ci95_low),
    hi: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods[m].signed_gap_low_minus_high.ci95_high),
  });
  const allGaps = RHO_LEVELS.flatMap((r) => ["full_hdps", "raw_count", "n_eff_only", "propensity_only"].flatMap((m) => [h2Summary[`rho_${r.toFixed(2)}`].methods[m].signed_gap_low_minus_high.ci95_low, h2Summary[`rho_${r.toFixed(2)}`].methods[m].signed_gap_low_minus_high.ci95_high]));
  fs.writeFileSync(path.join(FIG_DIR, "fig3_h2_wait_disparity_vs_rho.svg"), multiLineSvg({
    title: "Fig. 3: H2 Wait-Time Gap (Low − High Propensity) vs Utilization ρ",
    subtitle: "Equal severity across groups; 30 seeds per ρ (error bars: 95% CI). Near 0h = fairer queue.",
    yLabel: "Signed Gap: Low − High (hours)", xLabels: rhoLabels, unit: "h",
    yMin: Math.floor(Math.min(-1, ...allGaps) - 0.5),
    yMax: Math.ceil(Math.max(1, ...allGaps) + 0.5),
    series: [
      h2Series("raw_count", "Raw Count", "#c0352b"),
      h2Series("n_eff_only", "n_eff Only", "#b86e00"),
      h2Series("propensity_only", "Prop. Only", "#5b3fb3"),
      h2Series("full_hdps", "Full HDPS", "#1f8a4c"),
    ],
  }), "utf8");

  const maxWaits = RHO_LEVELS.flatMap((r) => ["full_hdps", "raw_count", "fcfs"].map((m) => h2Summary[`rho_${r.toFixed(2)}`].methods[m].max_wait_hours.mean));
  fs.writeFileSync(path.join(FIG_DIR, "fig4_h2_max_wait_vs_rho.svg"), multiLineSvg({
    title: "Fig. 4: H2 Maximum Queue Wait vs Utilization ρ (30 Seeds, Synthetic)",
    subtitle: "Mean maximum ticket waiting time across 30 trials per utilization level.",
    yLabel: "Maximum Wait (hours)", xLabels: rhoLabels, unit: "h",
    yMin: 0, yMax: Math.ceil(Math.max(...maxWaits) * 1.15),
    series: [
      { label: "Raw Count", color: "#c0352b", values: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods.raw_count.max_wait_hours.mean) },
      { label: "FCFS", color: "#5b3fb3", values: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods.fcfs.max_wait_hours.mean) },
      { label: "Full HDPS", color: "#1f8a4c", values: RHO_LEVELS.map((r) => h2Summary[`rho_${r.toFixed(2)}`].methods.full_hdps.max_wait_hours.mean) },
    ],
  }), "utf8");

  fs.writeFileSync(path.join(FIG_DIR, "fig5_sybil_ablation.svg"), barChartSvg({
    title: "Fig. 5: Ablation — Mean Sybil Flood Rank (30 Seeds, Synthetic)",
    subtitle: "Removing coordination discount collapses Sybil suppression relative to Full HDPS.",
    yLabel: "Mean Flood Rank (out of 120)", maxVal: 112,
    items: ablAggRows.map((r) => ({ label: r.label, value: r.flood_rank_mean, dec: 1, color: r.ablation === "full_hdps" ? "#1f8a4c" : "#5b3fb3" })),
  }), "utf8");

  // ==================== MARKDOWN & FIXED LATEX TABLES ====================
  const md = [
    "# Final Gap-Closure Statistical Evaluation Report",
    "",
    "> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (isolated from live MongoDB; zero core HDPS formula changes). Use as controlled mechanism evidence (H2/H3), never as real-world campus data.",
    "",
    "## Experiment 1 — Sybil Multi-Account Flood Robustness (30 Seeds `3001–3030`)",
    "",
    "Each flood uses **12–20 strictly unique attacker IDs** (`n_distinct = n_raw`) posting near-identical copy text within `0.05–0.8h` bursts.",
    "",
    "| Method | τ vs HDPS | Flood@20 (%) [95% CI] | Mean Flood Rank | Mean Indep. Rank | Safety (%) | C/H SLA (%) |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...sybilAggRows.map((r) => `| **${r.label}** | ${fmt(r.tau_mean, 4)} | ${fmt(r.flood20_mean, 2)} [${fmt(r.flood20_ci_lo, 2)}, ${fmt(r.flood20_ci_hi, 2)}] | ${fmt(r.flood_rank_mean, 2)} | ${fmt(r.indep_rank_mean, 2)} | ${fmt(r.safety_pct, 1)} | ${fmt(r.ch_sla_pct, 2)} |`),
    "",
    "### Exp 1 Paired Tests (`Flood@20`: Baseline − Full HDPS, Tie-Corrected / Exact + Holm-Bonferroni)",
    "",
    "| Baseline | `n_nz` / `n_zero` | `W+` | Test Method | `p` | `p_holm` | Cohen's `d_z` | Rank-biserial `r` |",
    "|---|---:|---:|---|---:|---:|---:|---:|",
    ...bms.map((bm) => {
      const t = sybilTests[bm].top20_flood_suppression;
      return `| ${LABELS[bm]} | ${t.n_nz} / ${t.n_zero} | ${t.W_plus} | \`${t.p_method}\` | ${t.p_value} | ${t.p_holm} | ${fmt(t.cohens_dz, 3)} | ${fmt(t.rank_biserial_r, 3)} |`;
    }),
    "",
    "### Exp 1 Component Ablation",
    "",
    "| Variant | τ vs Full HDPS | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank |",
    "|---|---:|---:|---:|---:|",
    ...ablAggRows.map((r) => `| **${r.label}** | ${fmt(r.tau_vs_full, 4)} | ${fmt(r.flood20_mean, 2)} | ${fmt(r.flood_rank_mean, 2)} | ${fmt(r.indep_rank_mean, 2)} |`),
    "",
    "## Experiment 2 — Corrected H2 Propensity Fairness (30 Seeds `4001–4030` per `ρ`)",
    "",
    "Equal underlying severity across groups; evaluation counts follow group propensity (`Hostel Block A = 6.0`, `Mess Hall = 2.5`, `Lab Complex = 1.5`, `Hostel Block C = 1.2`).",
    "",
    "| `ρ` | Method | High Wait (h) | Low Wait (h) | Signed Gap L−H (h) [95% CI] | Ratio L/H | Max Wait (h) | C/H SLA (%) |",
    "|---:|---|---:|---:|---:|---:|---:|---:|",
    ...h2AggRows.filter((r) => ["full_hdps", "raw_count", "n_eff_only", "propensity_only", "fcfs"].includes(r.method)).map((r) =>
      `| ${r.rho.toFixed(2)} | **${r.label}** | ${fmt(r.high_wait_h, 2)} | ${fmt(r.low_wait_h, 2)} | ${fmt(r.signed_gap_h, 2)} [${fmt(r.signed_gap_ci_lo, 2)}, ${fmt(r.signed_gap_ci_hi, 2)}] | ${fmt(r.ratio_low_over_high, 2)} | ${fmt(r.max_wait_h, 2)} | ${fmt(r.ch_sla_pct, 2)} |`
    ),
    "",
    "### Exp 2 Paired Tests (`|Gap|`: Raw Count − Full HDPS across `ρ`)",
    "",
    "| `ρ` | `n_nz` / `n_zero` | `W+` | Test Method | `p` | `p_holm` | Cohen's `d_z` | Rank-biserial `r` |",
    "|---:|---:|---:|---|---:|---:|---:|---:|",
    ...RHO_LEVELS.map((rho) => {
      const t = h2Tests[`rho_${rho.toFixed(2)}`].raw_count.abs_gap_reduction;
      return `| ${rho.toFixed(2)} | ${t.n_nz} / ${t.n_zero} | ${t.W_plus} | \`${t.p_method}\` | ${t.p_value} | ${t.p_holm} | ${fmt(t.cohens_dz, 3)} | ${fmt(t.rank_biserial_r, 3)} |`;
    }),
    "",
  ].join("\n");
  fs.writeFileSync(path.join(OUT_DIR, "statistical_evaluation_report.md"), md, "utf8");

  const texLabel = (m) => (m === "n_eff_only" ? "$n_{\\mathrm{eff}}$ Only" : LABELS[m]);
  const texAbl = (a) => ABL_LABELS[a].replace("−", "$-$");
  const tex = [
    "% Updated IEEE LaTeX tables — escaped subscripts & ASCII minus signs (SYNTHETIC benchmark)",
    "\\begin{table}[t]",
    "\\centering",
    "\\caption{Sybil Multi-Account Flood Robustness (30 Seeds, Synthetic).}",
    "\\label{tab:sybil_robustness}",
    "\\begin{tabular}{lrrrrr}",
    "\\hline",
    "Method & Flood@20 (\\%) & Flood Rank & Indep. Rank & Safety (\\%) & C/H SLA (\\%) \\\\",
    "\\hline",
    ...sybilAggRows.map((r) => `${texLabel(r.method)} & ${fmt(r.flood20_mean, 2)} & ${fmt(r.flood_rank_mean, 2)} & ${fmt(r.indep_rank_mean, 2)} & ${fmt(r.safety_pct, 1)} & ${fmt(r.ch_sla_pct, 2)} \\\\`),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
    "",
    "\\begin{table}[t]",
    "\\centering",
    "\\caption{H2 Wait-Time Fairness Across Congestion Regimes (30 Seeds/Level, Synthetic).}",
    "\\label{tab:h2_fairness}",
    "\\begin{tabular}{rlrrrr}",
    "\\hline",
    "$\\rho$ & Method & High (h) & Low (h) & Gap L$-$H (h) & C/H SLA (\\%) \\\\",
    "\\hline",
    ...h2AggRows.filter((r) => ["full_hdps", "raw_count", "n_eff_only", "propensity_only"].includes(r.method)).map((r) => `${r.rho.toFixed(2)} & ${texLabel(r.method)} & ${fmt(r.high_wait_h, 2)} & ${fmt(r.low_wait_h, 2)} & ${fmt(r.signed_gap_h, 2)} & ${fmt(r.ch_sla_pct, 2)} \\\\`),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
    "",
    "\\begin{table}[t]",
    "\\centering",
    "\\caption{Component Ablation on Sybil Benchmark (30 Seeds, Synthetic).}",
    "\\label{tab:sybil_ablation}",
    "\\begin{tabular}{lrrrr}",
    "\\hline",
    "Variant & $\\tau$ vs Full & Flood@20 (\\%) & Flood Rank & Indep. Rank \\\\",
    "\\hline",
    ...ablAggRows.map((r) => `${texAbl(r.ablation)} & ${fmt(r.tau_vs_full, 4)} & ${fmt(r.flood20_mean, 2)} & ${fmt(r.flood_rank_mean, 2)} & ${fmt(r.indep_rank_mean, 2)} \\\\`),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
  ].join("\n");
  fs.writeFileSync(path.join(FIG_DIR, "ieee_tables.tex"), tex, "utf8");
  fs.writeFileSync(path.join(FIG_DIR, "ieee_tables.md"), md, "utf8");

  console.log("\n=== EXP 1: SYBIL MULTI-ACCOUNT FLOOD SUMMARY ===");
  for (const r of sybilAggRows) {
    console.log(`  ${r.label.padEnd(13)} | Flood@20=${r.flood20_mean.toFixed(2)}% | FloodRank=${r.flood_rank_mean.toFixed(2)} | IndepRank=${r.indep_rank_mean.toFixed(2)} | Safety=${r.safety_pct.toFixed(1)}%`);
  }
  console.log("  vs Distinct Flood@20:", JSON.stringify(sybilTests.distinct_requesters.top20_flood_suppression));

  console.log("\n=== EXP 2: CORRECTED H2 FAIRNESS SUMMARY ===");
  for (const rho of RHO_LEVELS) {
    const k = `rho_${rho.toFixed(2)}`;
    const r = h2Summary[k].methods.raw_count;
    const h = h2Summary[k].methods.full_hdps;
    const t = h2Tests[k].raw_count.abs_gap_reduction;
    console.log(`  rho=${rho.toFixed(2)} | Raw gap=${r.signed_gap_low_minus_high.mean.toFixed(2)}h (ratio ${r.wait_ratio_low_over_high.mean.toFixed(2)}) | HDPS gap=${h.signed_gap_low_minus_high.mean.toFixed(2)}h (ratio ${h.wait_ratio_low_over_high.mean.toFixed(2)}) | p_holm=${t.p_holm} d_z=${t.cohens_dz} | C/H SLA=${h.crit_high_sla_pct.mean.toFixed(2)}%`);
  }
  console.log("\nAll gap-closure deliverables written to", OUT_DIR);
}

main();
