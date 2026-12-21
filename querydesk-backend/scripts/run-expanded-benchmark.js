// Expanded 30-seed controlled SYNTHETIC benchmark runner for HDPS.
// Strictly isolated from MongoDB. Reuses existing utils/hdps.js & utils/validation.js directly.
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
import {
  buildComplaintTrace,
  finalizeResearchDataset,
  traceDatasetToCsv,
  computeKendallTau,
  computeSpearmanRho,
} from "../utils/validation.js";
import { buildResearchXlsx } from "../utils/xlsxExport.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "../../research_outputs/expanded_benchmark");
const FIG_DIR = path.join(OUT_DIR, "ieee_tables_and_figures");

const N_TRIALS = 30;
const SEEDS = Array.from({ length: N_TRIALS }, (_, i) => 1001 + i);
const HORIZON_HOURS = 168; // 7-day queue window
const AS_OF = new Date("2026-12-21T12:00:00.000Z");
const T_START_MS = AS_OF.getTime() - HORIZON_HOURS * 3600000;
const WARMUP_PROBLEMS = 60;
const SERVICE_TIME_HOURS = 1.15; // fixed single-team service cadence for discrete-event queue replay
const T_CRIT_29 = 2.04523; // Student's t_{0.975, df=29}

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
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

// Disjoint word pools so independent reports genuinely have low text similarity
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

const GROUP_PROFILES = [
  { group: "Hostel Block A", category: "Hostel", meanReports: 6.0, warmWeight: 0.28, arrivalWeight: 0.28, coldStart: false, tier: "high_propensity" },
  { group: "Mess Hall", category: "Mess", meanReports: 2.5, warmWeight: 0.20, arrivalWeight: 0.16, coldStart: false, tier: "medium_propensity" },
  { group: "Transport", category: "Transport", meanReports: 2.0, warmWeight: 0.18, arrivalWeight: 0.12, coldStart: false, tier: "medium_propensity" },
  { group: "Lab Complex", category: "Lab", meanReports: 1.5, warmWeight: 0.18, arrivalWeight: 0.14, coldStart: false, tier: "low_propensity" },
  { group: "Hostel Block C", category: "Hostel", meanReports: 1.2, warmWeight: 0.16, arrivalWeight: 0.14, coldStart: false, tier: "low_propensity" },
  { group: "Library", category: "Infrastructure", meanReports: 2.0, warmWeight: 0.0, arrivalWeight: 0.08, coldStart: true, tier: "cold_start" },
  { group: "Campus Grounds", category: "Infrastructure", meanReports: 1.5, warmWeight: 0.0, arrivalWeight: 0.08, coldStart: true, tier: "cold_start" },
];

const GROUP_BY_NAME = new Map(GROUP_PROFILES.map((g) => [g.group, g]));

function pickWeighted(rng, list, weightFn) {
  const sum = list.reduce((s, x) => s + weightFn(x), 0);
  let r = rng() * sum;
  for (const x of list) {
    r -= weightFn(x);
    if (r <= 0) return x;
  }
  return list[list.length - 1];
}

// Knuth Poisson sampler for realistic discrete report counts (>=1)
function samplePoissonAtLeast1(rng, lambda) {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > L);
  return Math.max(1, k - 1);
}

function generateTrial(seed) {
  const rng = mulberry32(seed);

  // 1. Separate warm-up historical verified clusters (NO leakage with evaluation arrivals)
  const warmGroups = GROUP_PROFILES.filter((g) => !g.coldStart);
  const byGroup = {};
  let totalVerifiedProblems = 0;
  let totalVerifiedReports = 0;
  for (let i = 0; i < WARMUP_PROBLEMS; i++) {
    const g = pickWeighted(rng, warmGroups, (x) => x.warmWeight);
    const reports = samplePoissonAtLeast1(rng, g.meanReports);
    byGroup[g.group] = byGroup[g.group] || { mG: 0, totalReports: 0, yG: 0 };
    byGroup[g.group].mG += 1;
    byGroup[g.group].totalReports += reports;
    totalVerifiedProblems += 1;
    totalVerifiedReports += reports;
  }
  for (const [k, v] of Object.entries(byGroup)) {
    v.yG = v.totalReports / v.mG;
  }
  const groupStats = {
    totalVerifiedProblems,
    totalVerifiedReports,
    yBar: totalVerifiedReports / totalVerifiedProblems,
    priorK: HDPS_CONFIG.PRIOR_K,
    byGroup,
  };

  // 2. Evaluation arrival stream (~120 clusters over 168h horizon)
  const nItems = 120;
  const items = [];
  let nextRepId = seed * 10000;

  for (let i = 0; i < nItems; i++) {
    const id = i + 1;
    const gProf = pickWeighted(rng, GROUP_PROFILES, (x) => x.arrivalWeight);
    const arrivalHour = Number(randFloat(rng, 0.5, HORIZON_HOURS - 1.0).toFixed(4));
    const createdAt = new Date(T_START_MS + arrivalHour * 3600000);

    // Scenario draw
    const u = rng();
    let kind = "singleton";
    if (u < 0.14) kind = "coordinated_flood";
    else if (u < 0.34) kind = "independent_multi";
    else if (u < 0.50) kind = "correlated_multi";
    else if (u < 0.56) kind = "safety_critical";

    let priority = "Medium";
    let safetyFlagged = false;
    let scopeImpact = 0.25;
    let reportDefs = [];
    let trueImpactScore = 0.3;

    if (kind === "safety_critical") {
      priority = "Critical";
      safetyFlagged = true;
      scopeImpact = Number(randFloat(rng, 0.35, 0.65).toFixed(3));
      const cnt = randInt(rng, 1, 2);
      trueImpactScore = 0.98;
      for (let j = 0; j < cnt; j++) {
        reportDefs.push({
          user: randInt(rng, 100, 499),
          title: j === 0 ? "Exposed live wire hazard" : "Electric spark safety danger",
          description: j === 0 ? "unsafe electrical shock risk" : "urgent shock hazard near area",
          offsetHours: j * randFloat(rng, 0.1, 0.8),
        });
      }
    } else if (kind === "coordinated_flood") {
      priority = rng() < 0.72 ? "Low" : "Medium";
      scopeImpact = Number(randFloat(rng, 0.15, 0.25).toFixed(3));
      trueImpactScore = priority === "Low" ? 0.18 : 0.36;
      const cnt = randInt(rng, 8, 20);
      const attackers = [randInt(rng, 500, 520), randInt(rng, 521, 540), randInt(rng, 541, 560)];
      const baseTitle = `Slow minor issue ${id} in ${gProf.group}`;
      const baseDesc = `repeated complaint about minor inconvenience please resolve fast ${id}`;
      for (let j = 0; j < cnt; j++) {
        const dt = randFloat(rng, 0, 0.8);
        reportDefs.push({
          user: attackers[j % attackers.length],
          title: baseTitle,
          description: j % 4 === 0 ? baseDesc + " urgent" : baseDesc,
          offsetHours: dt,
        });
      }
    } else if (kind === "independent_multi") {
      priority = rng() < 0.55 ? "High" : rng() < 0.85 ? "Medium" : "Critical";
      scopeImpact = Number(randFloat(rng, 0.35, 0.65).toFixed(3));
      const cnt = randInt(rng, 2, 8);
      trueImpactScore = Math.min(0.95, 0.45 + 0.06 * cnt + (priority === "Critical" ? 0.15 : 0));
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % DISJOINT_POOLS.length];
        reportDefs.push({
          user: 600 + id * 10 + j,
          title: `${pool[0]} ${pool[1]} fault ${j}`,
          description: `${pool[2]} ${pool[3]} ${pool[4]} ${pool[5]} report ${id}-${j}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.5, 24.0),
        });
      }
    } else if (kind === "correlated_multi") {
      priority = rng() < 0.45 ? "Medium" : rng() < 0.8 ? "High" : "Low";
      scopeImpact = Number(randFloat(rng, 0.25, 0.45).toFixed(3));
      const cnt = randInt(rng, 3, 6);
      trueImpactScore = Math.min(0.85, 0.32 + 0.05 * cnt);
      for (let j = 0; j < cnt; j++) {
        const pool = DISJOINT_POOLS[j % 3];
        reportDefs.push({
          user: 800 + id * 10 + j,
          title: `Service outage topic ${id} ${pool[0]}`,
          description: `shared problem wording cluster ${id} ${pool[1]} ${j === 0 ? "morning" : "afternoon"}`,
          offsetHours: j === 0 ? 0 : randFloat(rng, 0.2, 10.0),
        });
      }
    } else {
      const pu = rng();
      priority = pu < 0.32 ? "Low" : pu < 0.72 ? "Medium" : pu < 0.94 ? "High" : "Critical";
      scopeImpact = Number(randFloat(rng, 0.15, 0.35).toFixed(3));
      trueImpactScore = priority === "Critical" ? 0.82 : priority === "High" ? 0.62 : priority === "Medium" ? 0.40 : 0.20;
      reportDefs.push({
        user: 1000 + id,
        title: `Single report item ${id}`,
        description: `individual complaint submitted for ${gProf.group}`,
        offsetHours: 0,
      });
    }

    const reports = reportDefs.map((rd, idx) => ({
      _id: ++nextRepId,
      user: rd.user,
      title: rd.title,
      description: rd.description,
      category: gProf.category,
      priority,
      status: "Open",
      group: gProf.group,
      clusterId: id,
      safetyFlagged,
      scopeImpact,
      createdAt: new Date(createdAt.getTime() + rd.offsetHours * 3600000),
    }));

    items.push({
      id,
      cluster: { _id: id, status: "pending", verified: false },
      group: gProf.group,
      groupTier: gProf.tier,
      category: gProf.category,
      priority,
      safetyFlagged,
      scopeImpact,
      kind,
      trueImpactScore,
      arrivalHour,
      createdAt,
      lead: reports[0],
      reports,
      nRaw: reports.length,
      nDistinct: new Set(reports.map((r) => r.user)).size,
    });
  }

  return { seed, groupStats, items };
}

// Evaluate one item under a specified variant config
function evalItemVariant(item, groupStats, now, variant, config = HDPS_CONFIG) {
  const { copyScores, meanRho, nEff, n } = computeCopyScores(item.reports, config.TAU_HOURS);
  const prop = computePropensity(item.group, groupStats, config.PRIOR_K);

  let nInput = nEff;
  let bGInput = prop.bG;
  let forceC1 = false;
  let ageCfg = config;

  if (variant === "raw_count") { nInput = n; bGInput = 1.0; }
  else if (variant === "distinct_requesters") { nInput = item.nDistinct; bGInput = 1.0; }
  else if (variant === "n_eff_only") { nInput = nEff; bGInput = 1.0; }
  else if (variant === "propensity_only") { nInput = n; bGInput = prop.bG; }
  else if (variant === "ablate_no_discount") { nInput = n; bGInput = prop.bG; }
  else if (variant === "ablate_no_propensity") { nInput = nEff; bGInput = 1.0; }
  else if (variant === "ablate_no_confidence") { nInput = nEff; bGInput = prop.bG; forceC1 = true; }
  else if (variant === "ablate_no_aging") { ageCfg = { ...config, AGING_LAMBDA: 0 }; }

  const cal = computeCalibratedImpact({
    nEff: nInput,
    bG: bGInput,
    iScope: item.scopeImpact,
    dMax: config.D_MAX,
    kC: forceC1 ? 1e-9 : config.CONFIDENCE_KC,
    safetyFlagged: item.safetyFlagged,
    reviewImpactThreshold: config.REVIEW_IMPACT_THRESHOLD,
    reviewConfidenceThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
  });
  const age = computeAgedScore({
    priority: item.priority,
    impactScore: cal.impactScore,
    createdAt: item.createdAt,
    now,
    safetyFlagged: item.safetyFlagged,
    override: null,
    config: ageCfg,
  });

  return {
    id: item.id,
    n,
    nDistinct: item.nDistinct,
    meanRho,
    nEff,
    bG: prop.bG,
    coldStart: prop.coldStart,
    nCal: cal.nCal,
    iCrowd: cal.iCrowd,
    c: forceC1 ? 1 : cal.evidenceConfidence,
    i: cal.impactScore,
    baseScore: age.baseScore,
    agingTerm: age.agingTerm,
    agedScore: age.agedScore,
    priorityLevel: age.priorityLevel,
    slaHours: age.slaHours,
    safetyFlagged: item.safetyFlagged,
    kind: item.kind,
    group: item.group,
    groupTier: item.groupTier,
    priority: item.priority,
  };
}

function rankByVariant(items, groupStats, now, variant, config = HDPS_CONFIG) {
  const staticOrd = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const evaluated = items.map((it) => ({
    item: it,
    ev: evalItemVariant(it, groupStats, now, variant, config),
  }));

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
  evaluated.forEach((row, idx) => rankMap.set(row.item.id, idx + 1));
  return { evaluated, rankMap };
}

// Discrete-event queue replay (single team servicing complaints at SERVICE_TIME_HOURS each)
function simulateQueueReplay(items, groupStats, variant, config = HDPS_CONFIG) {
  const remaining = new Set(items.map((it) => it.id));
  const byId = new Map(items.map((it) => [it.id, it]));
  let t = 0;
  const completed = [];

  while (remaining.size > 0) {
    const arrived = [...remaining].map((id) => byId.get(id)).filter((it) => it.arrivalHour <= t);
    if (arrived.length === 0) {
      t = Math.min(...[...remaining].map((id) => byId.get(id).arrivalHour));
      continue;
    }
    const simNow = new Date(T_START_MS + t * 3600000);
    const { evaluated } = rankByVariant(arrived, groupStats, simNow, variant, config);
    const chosen = evaluated[0].item;
    remaining.delete(chosen.id);
    const waitHours = t - chosen.arrivalHour;
    const responseFinish = waitHours + SERVICE_TIME_HOURS;
    const slaTarget = SLA_HOURS[chosen.priority];
    completed.push({
      id: chosen.id,
      group: chosen.group,
      groupTier: chosen.groupTier,
      priority: chosen.priority,
      kind: chosen.kind,
      safetyFlagged: chosen.safetyFlagged,
      waitHours,
      responseFinish,
      slaMet: responseFinish <= slaTarget,
    });
    t += SERVICE_TIME_HOURS;
  }

  const critHigh = completed.filter((c) => c.priority === "Critical" || c.priority === "High");
  const critHighSla = critHigh.length ? critHigh.filter((c) => c.slaMet).length / critHigh.length : 1;
  const allSla = completed.length ? completed.filter((c) => c.slaMet).length / completed.length : 1;
  const highProp = completed.filter((c) => c.groupTier === "high_propensity");
  const lowProp = completed.filter((c) => c.groupTier === "low_propensity");
  const meanOf = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);
  const highWait = meanOf(highProp.map((c) => c.waitHours));
  const lowWait = meanOf(lowProp.map((c) => c.waitHours));
  const maxWait = completed.length ? Math.max(...completed.map((c) => c.waitHours)) : 0;
  const floodWait = meanOf(completed.filter((c) => c.kind === "coordinated_flood").map((c) => c.waitHours));
  const indWait = meanOf(completed.filter((c) => c.kind === "independent_multi").map((c) => c.waitHours));

  return {
    crit_high_sla_pct: critHighSla * 100,
    overall_sla_pct: allSla * 100,
    high_prop_mean_wait: highWait,
    low_prop_mean_wait: lowWait,
    wait_disparity_abs: Math.abs(lowWait - highWait),
    wait_disparity_signed: lowWait - highWait, // positive = low-propensity waited longer
    max_wait_hours: maxWait,
    flood_mean_wait: floodWait,
    indep_mean_wait: indWait,
  };
}

// Statistical helpers
function summaryStats(arr) {
  const vals = arr.filter((v) => Number.isFinite(v));
  const n = vals.length;
  if (!n) return { n: 0, mean: null, sd: null, median: null, iqr: null, ci95_low: null, ci95_high: null };
  const sorted = [...vals].sort((a, b) => a - b);
  const mean = vals.reduce((s, x) => s + x, 0) / n;
  const variance = n > 1 ? vals.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const q = (p) => {
    const pos = p * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  };
  const halfCi = n > 1 ? (T_CRIT_29 * sd) / Math.sqrt(n) : 0;
  return {
    n,
    mean: Number(mean.toFixed(6)),
    sd: Number(sd.toFixed(6)),
    median: Number(q(0.5).toFixed(6)),
    iqr: Number((q(0.75) - q(0.25)).toFixed(6)),
    ci95_low: Number((mean - halfCi).toFixed(6)),
    ci95_high: Number((mean + halfCi).toFixed(6)),
  };
}

// Error function approximation (Abramowitz & Stegun 7.1.26) for normal tail p-values
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}
const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

// Paired Wilcoxon signed-rank test (normal approximation with tie & continuity correction)
function wilcoxonSignedRank(a, b) {
  const diffs = a.map((v, i) => v - b[i]).filter((d) => Math.abs(d) > 1e-12);
  const n = diffs.length;
  if (n < 3) return { n, W: 0, z: 0, p_value: 1, cohens_d: 0 };
  const absSorted = diffs.map((d, i) => ({ d, abs: Math.abs(d), i })).sort((x, y) => x.abs - y.abs);
  let i = 0;
  const ranks = new Array(n).fill(0);
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(absSorted[j + 1].abs - absSorted[i].abs) < 1e-12) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[absSorted[k].i] = avgRank;
    i = j + 1;
  }
  const wPlus = diffs.reduce((s, d, idx) => s + (d > 0 ? ranks[idx] : 0), 0);
  const mu = (n * (n + 1)) / 4;
  const sigma = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
  const z = sigma > 0 ? (Math.abs(wPlus - mu) - 0.5) / sigma : 0;
  const p = Math.min(1, Math.max(0, 2 * (1 - normCdf(Math.max(0, z)))));
  const allDiffs = a.map((v, idx) => v - b[idx]);
  const meanD = allDiffs.reduce((s, x) => s + x, 0) / allDiffs.length;
  const sdD = Math.sqrt(allDiffs.reduce((s, x) => s + (x - meanD) ** 2, 0) / Math.max(1, allDiffs.length - 1));
  return {
    n,
    W_plus: Number(wPlus.toFixed(2)),
    z: Number(z.toFixed(4)),
    p_value: Number(p.toExponential(4)),
    cohens_d: sdD > 0 ? Number((meanD / sdD).toFixed(4)) : 0,
  };
}

function holmBonferroni(pValues) {
  const m = pValues.length;
  const indexed = pValues.map((p, i) => ({ p: Number(p), i })).sort((a, b) => a.p - b.p);
  const adjusted = new Array(m).fill(1);
  let runningMax = 0;
  indexed.forEach((it, rank) => {
    const val = Math.min(1, it.p * (m - rank));
    runningMax = Math.max(runningMax, val);
    adjusted[it.i] = Number(runningMax.toExponential(4));
  });
  return adjusted;
}

const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function writeCsv(filePath, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const content = [headers.join(","), ...rows.map((r) => headers.map((h) => csvEsc(r[h])).join(","))].join("\n");
  fs.writeFileSync(filePath, content, "utf8");
}

function topKFloodShare(evaluated, k) {
  const top = evaluated.slice(0, k);
  return top.length ? (top.filter((r) => r.ev.kind === "coordinated_flood").length / top.length) * 100 : 0;
}
function meanKindRank(evaluated, kind) {
  const idxs = [];
  evaluated.forEach((r, idx) => { if (r.ev.kind === kind) idxs.push(idx + 1); });
  return idxs.length ? idxs.reduce((s, x) => s + x, 0) / idxs.length : null;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(FIG_DIR, { recursive: true });

  const METHODS = [
    "full_hdps",
    "raw_count",
    "distinct_requesters",
    "n_eff_only",
    "propensity_only",
    "static_priority",
    "fcfs",
    "earliest_sla",
  ];
  const ABLATIONS = [
    "full_hdps",
    "ablate_no_discount",
    "ablate_no_propensity",
    "ablate_no_confidence",
    "ablate_no_aging",
  ];

  const perTrialMethods = [];
  const perTrialAblations = [];
  const sweepRecords = [];
  let sampleTrialDataset = null;
  let sampleTrialGroups = null;

  for (let ti = 0; ti < SEEDS.length; ti++) {
    const seed = SEEDS[ti];
    const trial = generateTrial(seed);

    // Representative trial #1 full trace + validation using existing validation.js
    if (ti === 0) {
      const traces = trial.items.map((it) =>
        buildComplaintTrace({
          complaint: it.lead,
          reports: it.reports,
          groupStats: trial.groupStats,
          cluster: it.cluster,
          asOf: AS_OF,
          config: HDPS_CONFIG,
        })
      );
      sampleTrialDataset = finalizeResearchDataset({
        traces,
        groupStats: trial.groupStats,
        asOf: AS_OF,
        config: HDPS_CONFIG,
      });
      sampleTrialGroups = Object.entries(trial.groupStats.byGroup).map(([g, v]) => ({
        group: g,
        m_g: v.mG,
        total_verified_reports: v.totalReports,
        y_g: Number(v.yG.toFixed(6)),
        b_g: Number(((v.mG * v.yG + HDPS_CONFIG.PRIOR_K * trial.groupStats.yBar) / (v.mG + HDPS_CONFIG.PRIOR_K)).toFixed(6)),
        cold_start: false,
      }));
      sampleTrialGroups.push({ group: "Library", m_g: 0, total_verified_reports: 0, y_g: null, b_g: Number(trial.groupStats.yBar.toFixed(6)), cold_start: true });
      sampleTrialGroups.push({ group: "Campus Grounds", m_g: 0, total_verified_reports: 0, y_g: null, b_g: Number(trial.groupStats.yBar.toFixed(6)), cold_start: true });
    }

    // Evaluate all 8 methods at fixed snapshot AS_OF + discrete-event queue replay
    const hdpsSnap = rankByVariant(trial.items, trial.groupStats, AS_OF, "full_hdps", HDPS_CONFIG);
    const hdpsScoreById = new Map(hdpsSnap.evaluated.map((r) => [r.item.id, r.ev.baseScore]));

    for (const method of METHODS) {
      const snap = method === "full_hdps" ? hdpsSnap : rankByVariant(trial.items, trial.groupStats, AS_OF, method, HDPS_CONFIG);
      const replay = simulateQueueReplay(trial.items, trial.groupStats, method, HDPS_CONFIG);
      const safetyCount = snap.evaluated.filter((r) => r.ev.safetyFlagged).length;
      const topSafety = snap.evaluated.slice(0, safetyCount).filter((r) => r.ev.safetyFlagged).length;
      const rankShifts = trial.items.map((it) => Math.abs(hdpsSnap.rankMap.get(it.id) - snap.rankMap.get(it.id)));
      const scoreDiffs = snap.evaluated.map((r) => Math.abs(hdpsScoreById.get(r.item.id) - r.ev.baseScore));

      perTrialMethods.push({
        seed,
        method,
        kendall_tau_vs_hdps: computeKendallTau(hdpsSnap.rankMap, snap.rankMap),
        spearman_rho_vs_hdps: computeSpearmanRho(hdpsSnap.rankMap, snap.rankMap),
        mean_abs_rank_shift: rankShifts.reduce((s, x) => s + x, 0) / rankShifts.length,
        items_rank_changed: rankShifts.filter((x) => x > 0).length,
        mean_abs_base_score_diff: scoreDiffs.reduce((s, x) => s + x, 0) / scoreDiffs.length,
        top10_flood_pct: topKFloodShare(snap.evaluated, 10),
        top20_flood_pct: topKFloodShare(snap.evaluated, 20),
        mean_flood_rank: meanKindRank(snap.evaluated, "coordinated_flood"),
        mean_indep_rank: meanKindRank(snap.evaluated, "independent_multi"),
        safety_top_tier_pct: safetyCount > 0 ? (topSafety / safetyCount) * 100 : 100,
        ...replay,
      });
    }

    // Ablations
    for (const abl of ABLATIONS) {
      const snap = abl === "full_hdps" ? hdpsSnap : rankByVariant(trial.items, trial.groupStats, AS_OF, abl, HDPS_CONFIG);
      const replay = simulateQueueReplay(trial.items, trial.groupStats, abl, HDPS_CONFIG);
      perTrialAblations.push({
        seed,
        ablation: abl,
        kendall_tau_vs_full: computeKendallTau(hdpsSnap.rankMap, snap.rankMap),
        spearman_rho_vs_full: computeSpearmanRho(hdpsSnap.rankMap, snap.rankMap),
        top20_flood_pct: topKFloodShare(snap.evaluated, 20),
        mean_flood_rank: meanKindRank(snap.evaluated, "coordinated_flood"),
        mean_indep_rank: meanKindRank(snap.evaluated, "independent_multi"),
        ...replay,
      });
    }

    // Sensitivity sweeps (fixed snapshot metrics for speed & determinism)
    const sweeps = [
      { param: "tau_hours", values: [6, 12, 24, 48] },
      { param: "prior_k", values: [1, 5, 10] },
      { param: "confidence_kc", values: [1, 2, 5] },
      { param: "d_max", values: [8, 16, 32] },
    ];
    for (const sw of sweeps) {
      for (const val of sw.values) {
        const cfg = {
          ...HDPS_CONFIG,
          TAU_HOURS: sw.param === "tau_hours" ? val : HDPS_CONFIG.TAU_HOURS,
          PRIOR_K: sw.param === "prior_k" ? val : HDPS_CONFIG.PRIOR_K,
          CONFIDENCE_KC: sw.param === "confidence_kc" ? val : HDPS_CONFIG.CONFIDENCE_KC,
          D_MAX: sw.param === "d_max" ? val : HDPS_CONFIG.D_MAX,
        };
        const snap = rankByVariant(trial.items, trial.groupStats, AS_OF, "full_hdps", cfg);
        sweepRecords.push({
          seed,
          param: sw.param,
          value: val,
          kendall_tau_vs_default: computeKendallTau(hdpsSnap.rankMap, snap.rankMap),
          top20_flood_pct: topKFloodShare(snap.evaluated, 20),
          mean_flood_rank: meanKindRank(snap.evaluated, "coordinated_flood"),
          mean_indep_rank: meanKindRank(snap.evaluated, "independent_multi"),
        });
      }
    }
  }

  // Aggregate method statistics
  const metricKeys = [
    "kendall_tau_vs_hdps",
    "spearman_rho_vs_hdps",
    "mean_abs_rank_shift",
    "items_rank_changed",
    "mean_abs_base_score_diff",
    "top10_flood_pct",
    "top20_flood_pct",
    "mean_flood_rank",
    "mean_indep_rank",
    "safety_top_tier_pct",
    "crit_high_sla_pct",
    "overall_sla_pct",
    "high_prop_mean_wait",
    "low_prop_mean_wait",
    "wait_disparity_abs",
    "wait_disparity_signed",
    "max_wait_hours",
  ];
  const methodSummary = {};
  for (const m of METHODS) {
    const rows = perTrialMethods.filter((r) => r.method === m);
    methodSummary[m] = {};
    for (const k of metricKeys) methodSummary[m][k] = summaryStats(rows.map((r) => r[k]));
  }

  // Paired Wilcoxon tests: Full HDPS vs each baseline on key hypotheses (H2 & H3)
  const hdpsRows = perTrialMethods.filter((r) => r.method === "full_hdps");
  const testBaselines = METHODS.filter((m) => m !== "full_hdps");
  const pairedTests = {};
  const rawPFlood = [];
  const rawPDisp = [];
  for (const bm of testBaselines) {
    const bRows = perTrialMethods.filter((r) => r.method === bm);
    const tFlood = wilcoxonSignedRank(bRows.map((r) => r.top20_flood_pct), hdpsRows.map((r) => r.top20_flood_pct));
    const tDisp = wilcoxonSignedRank(bRows.map((r) => r.wait_disparity_abs), hdpsRows.map((r) => r.wait_disparity_abs));
    const tSla = wilcoxonSignedRank(hdpsRows.map((r) => r.crit_high_sla_pct), bRows.map((r) => r.crit_high_sla_pct));
    const tRank = wilcoxonSignedRank(hdpsRows.map((r) => r.mean_flood_rank), bRows.map((r) => r.mean_flood_rank));
    rawPFlood.push(tFlood.p_value);
    rawPDisp.push(tDisp.p_value);
    pairedTests[bm] = {
      top20_flood_suppression: tFlood,
      mean_flood_rank_demotion: tRank,
      wait_disparity_reduction: tDisp,
      crit_high_sla_delta: tSla,
    };
  }
  const adjFlood = holmBonferroni(rawPFlood);
  const adjDisp = holmBonferroni(rawPDisp);
  testBaselines.forEach((bm, i) => {
    pairedTests[bm].top20_flood_suppression.p_holm = adjFlood[i];
    pairedTests[bm].wait_disparity_reduction.p_holm = adjDisp[i];
  });

  // Aggregate ablation stats
  const ablationSummary = {};
  for (const abl of ABLATIONS) {
    const rows = perTrialAblations.filter((r) => r.ablation === abl);
    ablationSummary[abl] = {
      kendall_tau_vs_full: summaryStats(rows.map((r) => r.kendall_tau_vs_full)),
      top20_flood_pct: summaryStats(rows.map((r) => r.top20_flood_pct)),
      mean_flood_rank: summaryStats(rows.map((r) => r.mean_flood_rank)),
      mean_indep_rank: summaryStats(rows.map((r) => r.mean_indep_rank)),
      crit_high_sla_pct: summaryStats(rows.map((r) => r.crit_high_sla_pct)),
      wait_disparity_abs: summaryStats(rows.map((r) => r.wait_disparity_abs)),
      max_wait_hours: summaryStats(rows.map((r) => r.max_wait_hours)),
    };
  }

  // Aggregate sensitivity sweeps
  const sweepSummary = [];
  const groupedSweeps = new Map();
  for (const rec of sweepRecords) {
    const k = `${rec.param}__${rec.value}`;
    if (!groupedSweeps.has(k)) groupedSweeps.set(k, []);
    groupedSweeps.get(k).push(rec);
  }
  for (const [key, rows] of groupedSweeps.entries()) {
    const [param, valStr] = key.split("__");
    sweepSummary.push({
      param,
      value: Number(valStr),
      tau_mean: summaryStats(rows.map((r) => r.kendall_tau_vs_default)).mean,
      top20_flood_mean: summaryStats(rows.map((r) => r.top20_flood_pct)).mean,
      top20_flood_ci95_low: summaryStats(rows.map((r) => r.top20_flood_pct)).ci95_low,
      top20_flood_ci95_high: summaryStats(rows.map((r) => r.top20_flood_pct)).ci95_high,
      flood_rank_mean: summaryStats(rows.map((r) => r.mean_flood_rank)).mean,
      indep_rank_mean: summaryStats(rows.map((r) => r.mean_indep_rank)).mean,
    });
  }

  // Write deliverables
  writeCsv(path.join(OUT_DIR, "baseline_comparison.csv"), perTrialMethods);
  writeCsv(path.join(OUT_DIR, "ablation_study_results.csv"), perTrialAblations);
  writeCsv(path.join(OUT_DIR, "sensitivity_results.csv"), sweepSummary);
  writeCsv(path.join(OUT_DIR, "calculation_trace_sample.csv"),
    sampleTrialDataset.items.map((it) => ({
      complaint_id: it.id,
      complaint_ref: it.ref,
      category: it.category,
      group: it.group,
      priority: it.priority,
      n_raw: it.metrics.n,
      n_distinct: it.metrics.n_distinct,
      mean_rho: it.metrics.mean_rho,
      n_eff: it.metrics.n_eff,
      m_g: it.metrics.m_g,
      y_g: it.metrics.y_g === null ? "UNAVAILABLE" : it.metrics.y_g,
      b_g: it.metrics.b_g,
      cold_start: it.metrics.cold_start,
      n_cal: it.metrics.n_cal,
      i_crowd: it.metrics.i_crowd,
      i_scope: it.metrics.i_scope,
      c: it.metrics.evidence_confidence,
      i: it.metrics.impact_score,
      base_score_B: it.metrics.base_score,
      safety_flagged: it.metrics.safety_flagged,
      aging_term: it.metrics.aging_term,
      final_score_P_t: it.metrics.aged_score,
      rank_hdps: it.rank,
      rank_raw: it.baseline_ranks.raw_count,
      rank_delta_vs_raw: it.rank_deltas.vs_raw_count,
      validation_status: it.validation.overall,
    }))
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "calculation_trace_sample.xlsx"),
    buildResearchXlsx(sampleTrialDataset, sampleTrialGroups)
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "expanded_synthetic_dataset.json"),
    JSON.stringify({
      data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
      warning: "Controlled 30-seed simulation for mechanism verification (H2/H3/ablation/sensitivity). NOT real-world campus evidence.",
      prng: "Mulberry32",
      seeds: SEEDS,
      warmup_verified_problems_per_trial: WARMUP_PROBLEMS,
      eval_arrivals_per_trial: 120,
      horizon_hours: HORIZON_HOURS,
      service_time_hours: SERVICE_TIME_HOURS,
      as_of: AS_OF.toISOString(),
      group_profiles: GROUP_PROFILES,
      hdps_config: HDPS_CONFIG,
      representative_trial_1001_trace: sampleTrialDataset,
    }, null, 2),
    "utf8"
  );

  // Statistical evaluation JSON
  const statsJson = {
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
    trials: N_TRIALS,
    seeds: SEEDS,
    as_of: AS_OF.toISOString(),
    sample_trial_validation: sampleTrialDataset.validation_summary,
    method_summary: methodSummary,
    paired_wilcoxon_tests: pairedTests,
    ablation_summary: ablationSummary,
    sensitivity_summary: sweepSummary,
  };
  fs.writeFileSync(path.join(OUT_DIR, "statistical_evaluation_report.json"), JSON.stringify(statsJson, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "plot_data.json"), JSON.stringify({ methodSummary, ablationSummary, sweepSummary, pairedTests }, null, 2), "utf8");

  // Concise console report
  console.log("=== EXPANDED 30-SEED SYNTHETIC BENCHMARK COMPLETE ===");
  console.log("Representative Trial #1001 validation:", sampleTrialDataset.validation_summary);
  console.log("\nMETHOD SUMMARY (Mean ± SD [95% CI]):");
  for (const m of METHODS) {
    const s = methodSummary[m];
    console.log(
      `  ${m.padEnd(20)} | Flood@20=${s.top20_flood_pct.mean.toFixed(2)}% | FloodRank=${s.mean_flood_rank.mean.toFixed(2)} | ` +
      `IndepRank=${s.mean_indep_rank.mean.toFixed(2)} | C/H SLA=${s.crit_high_sla_pct.mean.toFixed(2)}% | ` +
      `Disp=${s.wait_disparity_abs.mean.toFixed(2)}h | Safety=${s.safety_top_tier_pct.mean.toFixed(1)}%`
    );
  }
  console.log("\nPAIRED WILCOXON (Full HDPS vs Baselines):");
  for (const bm of testBaselines) {
    const p = pairedTests[bm];
    console.log(
      `  vs ${bm.padEnd(19)} | flood@20 p_holm=${p.top20_flood_suppression.p_holm} (d=${p.top20_flood_suppression.cohens_d}) | ` +
      `disp p_holm=${p.wait_disparity_reduction.p_holm} (d=${p.wait_disparity_reduction.cohens_d})`
    );
  }
}

main();
