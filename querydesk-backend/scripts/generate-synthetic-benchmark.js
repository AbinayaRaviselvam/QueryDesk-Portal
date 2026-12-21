// Controlled SYNTHETIC BENCHMARK generator for mechanism verification ONLY.
// NEVER writes to MongoDB and NEVER mixes with actual application records.
// Outputs are isolated under ../../research_outputs/synthetic_benchmark/ and
// evaluated through the EXACT SAME utils/hdps.js and utils/validation.js functions.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HDPS_CONFIG } from "../utils/constants.js";
import {
  buildComplaintTrace,
  finalizeResearchDataset,
  traceDatasetToCsv,
} from "../utils/validation.js";
import {
  buildResearchXlsx,
  buildBaselineComparisonXlsx,
} from "../utils/xlsxExport.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "../../research_outputs/synthetic_benchmark");
const AS_OF = new Date("2026-12-21T12:00:00.000Z");
const H = 3600000;
const tAt = (hoursAgo) => new Date(AS_OF.getTime() - hoursAgo * H);

// Documented historical group reporting-propensity parameters (controlled simulation)
// Simulates staff-verified DuplicateCluster counts (m_g) and mean reports/problem (y_g).
const HISTORICAL_VERIFIED_GROUPS = {
  "Hostel Block A": { mG: 12, totalReports: 72, yG: 6.0 }, // High-propensity group
  "Mess Hall": { mG: 8, totalReports: 16, yG: 2.0 },       // Medium-propensity group
  "Lab Complex": { mG: 6, totalReports: 7, yG: 1.1667 },   // Low-propensity group
  "Hostel Block C": { mG: 5, totalReports: 6, yG: 1.2 },   // Low-propensity group
  // "Library" intentionally omitted (m_g = 0) -> COLD-START test case!
  // "Campus Grounds" intentionally omitted (m_g = 0) -> COLD-START safety case!
};

const totalVerifiedProblems = Object.values(HISTORICAL_VERIFIED_GROUPS).reduce((s, g) => s + g.mG, 0);
const totalVerifiedReports = Object.values(HISTORICAL_VERIFIED_GROUPS).reduce((s, g) => s + g.totalReports, 0);
const yBar = Number((totalVerifiedReports / totalVerifiedProblems).toFixed(4));

const GROUP_STATS = {
  totalVerifiedProblems,
  totalVerifiedReports,
  yBar,
  priorK: HDPS_CONFIG.PRIOR_K,
  byGroup: HISTORICAL_VERIFIED_GROUPS,
};

const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function buildBaselineCsv(dataset) {
  const rows = dataset.items.map((it) => ({
    complaint_id: it.id,
    complaint_ref: it.ref,
    scenario: it.scenario || "",
    category: it.category,
    group: it.group,
    priority: it.priority,
    safety_flagged: it.metrics.safety_flagged,
    n_raw: it.metrics.n,
    n_distinct: it.metrics.n_distinct,
    mean_rho: it.metrics.mean_rho,
    n_eff: it.metrics.n_eff,
    b_g: it.metrics.b_g,
    n_cal: it.metrics.n_cal,
    proposed_hdps_score: it.metrics.aged_score,
    proposed_hdps_rank: it.rank,
    raw_count_score: it.baselines.raw_count.aged_score,
    raw_count_rank: it.baseline_ranks.raw_count,
    rank_delta_vs_raw: it.rank_deltas.vs_raw_count,
    distinct_score: it.baselines.distinct_requesters.aged_score,
    distinct_rank: it.baseline_ranks.distinct_requesters,
    neff_only_score: it.baselines.n_eff_only.aged_score,
    neff_only_rank: it.baseline_ranks.n_eff_only,
    propensity_only_score: it.baselines.propensity_only.aged_score,
    propensity_only_rank: it.baseline_ranks.propensity_only,
    static_priority_rank: it.baseline_ranks.static_priority,
    fcfs_rank: it.baseline_ranks.fcfs,
    earliest_sla_rank: it.baseline_ranks.earliest_sla,
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
  }));
  const headers = Object.keys(rows[0]);
  return [headers.join(","), ...rows.map((r) => headers.map((h) => csvEsc(r[h])).join(","))].join("\n");
}

function makeCluster(clusterId, scenario, meta, reportDefs) {
  const reports = reportDefs.map((rd, idx) => ({
    _id: clusterId * 100 + idx + 1,
    user: rd.user,
    title: rd.title,
    description: rd.description,
    category: meta.category,
    priority: meta.priority,
    status: "Open",
    group: meta.group,
    clusterId,
    safetyFlagged: Boolean(meta.safetyFlagged),
    scopeImpact: meta.scopeImpact,
    createdAt: tAt(rd.hoursAgo),
  }));
  return {
    cluster: { _id: clusterId, status: "pending", verified: false },
    scenario,
    lead: reports[0],
    reports,
  };
}

// 8 carefully controlled clusters spanning every required scenario
const SCENARIOS = [
  // S1: Coordinated flood attack (12 near-identical copied reports, 3 distinct users, 0.5h burst, high-propensity Hostel Block A, Low severity, 30h open)
  makeCluster(
    1,
    "S1_coordinated_flood_high_propensity",
    { category: "Infrastructure", priority: "Low", group: "Hostel Block A", safetyFlagged: false, scopeImpact: 0.2 },
    Array.from({ length: 12 }, (_, i) => ({
      user: 901 + (i % 3),
      title: "Hostel WiFi is slightly slow tonight",
      description: "Hostel block A internet speed feels slow right now please fix immediately",
      hoursAgo: 30.0 - i * 0.04,
    }))
  ),

  // S2: Genuine independent multi-witness fault (6 completely distinct descriptions, 6 distinct users, spread 4h–42h, low-propensity Hostel Block C, High severity)
  makeCluster(
    2,
    "S2_independent_witnesses_low_propensity",
    { category: "Hostel", priority: "High", group: "Hostel Block C", safetyFlagged: false, scopeImpact: 0.45 },
    [
      { user: 911, title: "Drinking fountain stopped working", description: "ground floor dispenser gives zero flow since morning", hoursAgo: 40 },
      { user: 912, title: "Empty storage tank upstairs", description: "taps dry across second wing washrooms today", hoursAgo: 32 },
      { user: 913, title: "Pump tripped after midnight", description: "motor breaker keeps shutting off automatically", hoursAgo: 24 },
      { user: 914, title: "No bathing supply available", description: "residents struggling before classes begin", hoursAgo: 16 },
      { user: 915, title: "Pipeline pressure completely gone", description: "plumber inspection required immediately upstairs", hoursAgo: 10 },
      { user: 916, title: "Utility valve leaking heavily", description: "basement junction flooding concrete staircase", hoursAgo: 4 },
    ]
  ),

  // S3: Moderately correlated reports (5 distinct users, partial keyword overlap, 2h–14h, normal-propensity Mess Hall, Medium severity)
  makeCluster(
    3,
    "S3_correlated_reports_normal_propensity",
    { category: "Mess", priority: "Medium", group: "Mess Hall", safetyFlagged: false, scopeImpact: 0.35 },
    [
      { user: 921, title: "Dinner rice undercooked in mess", description: "dining hall served undercooked food tonight hygiene concern", hoursAgo: 14 },
      { user: 922, title: "Undercooked dinner quality in mess", description: "rice served tonight was undercooked bad meal quality", hoursAgo: 11 },
      { user: 923, title: "Mess hygiene poor during dinner", description: "plates greasy and undercooked food in serving area", hoursAgo: 8 },
      { user: 924, title: "Cold undercooked dinner mess hall", description: "mess food quality dropped again tonight", hoursAgo: 5 },
      { user: 925, title: "Stale dinner served at canteen", description: "serving counter needs cleaning urgently", hoursAgo: 2 },
    ]
  ),

  // S4: Cold-start multi-reporter cluster (4 independent users, Library m_g=0 -> uses campus mean y_bar, Medium severity, SLA approaching)
  makeCluster(
    4,
    "S4_cold_start_approaching_sla",
    { category: "Infrastructure", priority: "Medium", group: "Library", safetyFlagged: false, scopeImpact: 0.4 },
    [
      { user: 931, title: "Air conditioning failed reading zone", description: "humid heat making study impossible upstairs", hoursAgo: 65 },
      { user: 932, title: "Ceiling vents silent second floor", description: "ventilation stopped working all afternoon", hoursAgo: 52 },
      { user: 933, title: "Thermostat stuck hot central desk", description: "no cool airflow near reference stacks", hoursAgo: 38 },
      { user: 934, title: "Windows jammed without cooling", description: "students leaving hall due suffocating temperature", hoursAgo: 20 },
    ]
  ),

  // S5: Low-propensity SLA-breached lab complaint (3 independent users, Lab Complex, High severity, 36h > 24h SLA -> breached!)
  makeCluster(
    5,
    "S5_low_propensity_sla_breached",
    { category: "Lab", priority: "High", group: "Lab Complex", safetyFlagged: false, scopeImpact: 0.4 },
    [
      { user: 941, title: "Compiler server unreachable during exam", description: "workstations cannot authenticate practical portal", hoursAgo: 36 },
      { user: 942, title: "Network switch blinking red rack", description: "ethernet drops every minute inside lab", hoursAgo: 28 },
      { user: 943, title: "Evaluation software crashing constantly", description: "submissions timing out before deadline", hoursAgo: 18 },
    ]
  ),

  // S6: Safety override with single reporter (low confidence c=0.333, cold-start group, MUST still rank #1!)
  makeCluster(
    6,
    "S6_safety_override_low_confidence",
    { category: "Infrastructure", priority: "Critical", group: "Campus Grounds", safetyFlagged: true, scopeImpact: 0.35 },
    [
      { user: 951, title: "Exposed live cable near gate", description: "electric spark shock hazard unsafe for pedestrians", hoursAgo: 0.5 },
    ]
  ),

  // S7: High-propensity habitual single complaint (Hostel Block A, fresh, Low severity)
  makeCluster(
    7,
    "S7_high_propensity_single_low_fresh",
    { category: "Hostel", priority: "Low", group: "Hostel Block A", safetyFlagged: false, scopeImpact: 0.15 },
    [
      { user: 961, title: "Curtain rod loose in room 108", description: "minor bracket adjustment request when free", hoursAgo: 6 },
    ]
  ),

  // S8: Normal-propensity single complaint, SLA heavily breached (Medium severity, 108h > 72h SLA -> 150% SLA!)
  makeCluster(
    8,
    "S8_single_sla_breached_medium",
    { category: "Mess", priority: "Medium", group: "Mess Hall", safetyFlagged: false, scopeImpact: 0.25 },
    [
      { user: 971, title: "Broken bench in dining corner", description: "wooden seating wobble needs carpentry weld", hoursAgo: 108 },
    ]
  ),

  // S9: Fresh genuine Medium-severity complaint (boundary probe against aged Low flood S1 for H3!)
  makeCluster(
    9,
    "S9_fresh_genuine_medium_boundary_probe",
    { category: "Lab", priority: "Medium", group: "Lab Complex", safetyFlagged: false, scopeImpact: 0.3 },
    [
      { user: 981, title: "Oscilloscope calibration drifting", description: "measurement offset affects afternoon lab batch", hoursAgo: 1 },
      { user: 982, title: "Voltage probe reading noisy", description: "channel two trace flickers during testing", hoursAgo: 0.5 },
    ]
  ),
];

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const traces = SCENARIOS.map((sc) => {
    const tr = buildComplaintTrace({
      complaint: sc.lead,
      reports: sc.reports,
      groupStats: GROUP_STATS,
      cluster: sc.cluster,
      asOf: AS_OF,
      config: HDPS_CONFIG,
    });
    return { ...tr, scenario: sc.scenario };
  });

  const dataset = finalizeResearchDataset({
    traces,
    groupStats: GROUP_STATS,
    asOf: AS_OF,
    config: HDPS_CONFIG,
  });

  // Preserve scenario label through finalizeResearchDataset
  const scenById = new Map(SCENARIOS.map((s) => [s.lead._id, s.scenario]));
  dataset.items.forEach((it) => { it.scenario = scenById.get(it.id) || ""; });

  const groups = Object.entries(HISTORICAL_VERIFIED_GROUPS).map(([g, v]) => ({
    group: g,
    m_g: v.mG,
    total_verified_reports: v.totalReports,
    y_g: v.yG,
    b_g: Number(((v.mG * v.yG + HDPS_CONFIG.PRIOR_K * yBar) / (v.mG + HDPS_CONFIG.PRIOR_K)).toFixed(4)),
    cold_start: false,
  }));
  groups.push({ group: "Library", m_g: 0, total_verified_reports: 0, y_g: null, b_g: yBar, cold_start: true });
  groups.push({ group: "Campus Grounds", m_g: 0, total_verified_reports: 0, y_g: null, b_g: yBar, cold_start: true });

  const metadata = {
    data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
    warning: "Controlled synthetic benchmark ONLY. Tests HDPS mechanisms (H2/H3/ablation/safety/cold-start). NOT real-world campus evidence.",
    generator_script: "querydesk-backend/scripts/generate-synthetic-benchmark.js",
    deterministic: true,
    as_of: AS_OF.toISOString(),
    historical_verified_groups: HISTORICAL_VERIFIED_GROUPS,
    total_verified_problems: totalVerifiedProblems,
    total_verified_reports: totalVerifiedReports,
    campus_mean_y_bar: yBar,
    scenarios: SCENARIOS.map((s) => ({
      cluster_id: s.cluster._id,
      lead_complaint_id: s.lead._id,
      scenario: s.scenario,
      group: s.lead.group,
      priority: s.lead.priority,
      safety_flagged: s.lead.safetyFlagged,
      n_reports: s.reports.length,
      n_distinct_users: new Set(s.reports.map((r) => r.user)).size,
    })),
  };

  // Write isolated synthetic benchmark outputs
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_benchmark_input.json"), JSON.stringify({ metadata, scenarios: SCENARIOS }, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_calculation_trace.json"), JSON.stringify({ metadata, ...dataset, groups }, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_calculation_trace.csv"), traceDatasetToCsv(dataset), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_calculation_trace.xlsx"), buildResearchXlsx(dataset, groups));
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_baseline_comparison.csv"), buildBaselineCsv(dataset), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "SYNTHETIC_baseline_comparison.xlsx"), buildBaselineComparisonXlsx(dataset));

  // Activation counts for synthetic benchmark
  const items = dataset.items;
  const activation = {
    total_clusters_evaluated: items.length,
    multi_reporter_n_gt_1: items.filter((it) => it.metrics.n > 1).length,
    meaningful_correlation_rho_gt_0: items.filter((it) => it.metrics.mean_rho > 0).length,
    effective_reporters_ne_n: items.filter((it) => it.metrics.n_eff !== it.metrics.n).length,
    non_default_propensity_bg_ne_1: items.filter((it) => it.metrics.b_g !== 1).length,
    non_cold_start_mg_gt_0: items.filter((it) => !it.metrics.cold_start).length,
    cold_start_mg_eq_0: items.filter((it) => it.metrics.cold_start).length,
    calibrated_reporters_gt_1: items.filter((it) => it.metrics.n_cal > 1).length,
    non_default_crowd_impact_gt_0: items.filter((it) => it.metrics.i_crowd > 0).length,
    non_default_confidence_ne_one_third: items.filter((it) => Math.abs(it.metrics.evidence_confidence - 0.3333) > 1e-3).length,
    safety_override_active: items.filter((it) => it.metrics.safety_flagged).length,
    collective_impact_changed_base_vs_raw: items.filter((it) => Math.abs(it.metrics.base_score - it.baselines.raw_count.base_score) > 1e-6).length,
    rank_changed_vs_raw_count: items.filter((it) => it.rank !== it.baseline_ranks.raw_count).length,
    rank_changed_vs_distinct: items.filter((it) => it.rank !== it.baseline_ranks.distinct_requesters).length,
    rank_changed_vs_neff_only: items.filter((it) => it.rank !== it.baseline_ranks.n_eff_only).length,
    rank_changed_vs_prop_only: items.filter((it) => it.rank !== it.baseline_ranks.propensity_only).length,
  };

  console.log("=== SYNTHETIC BENCHMARK GENERATED (ISOLATED FROM MONGODB) ===");
  console.log("reproducibility_hash:", dataset.reproducibility_hash);
  console.log("y_bar:", yBar, "from", totalVerifiedProblems, "verified problems");
  console.log("validation:", dataset.validation_summary);
  console.log("activation:", JSON.stringify(activation, null, 2));
  console.log("\nRANKED SCENARIOS:");
  for (const it of items) {
    const m = it.metrics;
    console.log(
      `  #${it.rank} (raw=#${it.baseline_ranks.raw_count}, Δ=${it.rank_deltas.vs_raw_count}) | ${it.scenario} | ` +
      `n=${m.n}, dist=${m.n_distinct}, ρ̄=${m.mean_rho}, n_eff=${m.n_eff}, b_g=${m.b_g}, n_cal=${m.n_cal}, ` +
      `i_crowd=${m.i_crowd}, c=${m.evidence_confidence}, i=${m.impact_score}, B=${m.base_score}, ag=${m.aging_term}, P=${m.aged_score}, safe=${m.safety_flagged}`
    );
  }
  console.log("\nBASELINE CORRELATIONS:");
  console.log(JSON.stringify(dataset.baseline_comparison, null, 2));
}

main();
