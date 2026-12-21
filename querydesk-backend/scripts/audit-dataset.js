// Read-only dataset adequacy and novelty activation audit against live MongoDB
// and the previously generated research_outputs/querydesk_calculation_trace.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { similarity, detectGroup, estimateScopeImpact, isSafetyFlagged } from "../utils/nlp.js";
import { hoursBetween } from "../utils/constants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TRACE_PATH = path.resolve(__dirname, "../../research_outputs/querydesk_calculation_trace.json");

async function main() {
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  const comps = await db.collection("complaints").find().sort({ _id: 1 }).toArray();
  const users = await db.collection("users").find({}, { projection: { password: 0 } }).toArray();
  const cols = (await db.listCollections().toArray()).map((c) => c.name);
  const userMap = new Map(users.map((u) => [u._id, u]));

  console.log("=== DATABASE COLLECTIONS ===");
  console.log(cols.join(", "));
  console.log(`Total complaints: ${comps.length}, Total users: ${users.length}`);

  console.log("\n=== COMPLAINT SCHEMA & REPORTER AUDIT ===");
  const uniqueReporters = new Set(comps.map((c) => c.user));
  console.log(`Distinct users who filed >=1 complaint: ${uniqueReporters.size} -> [${[...uniqueReporters].join(", ")}]`);
  const repCounts = {};
  for (const c of comps) {
    const u = userMap.get(c.user);
    const key = `${c.user} (${u ? u.name + ", " + u.role : "MISSING"})`;
    repCounts[key] = (repCounts[key] || 0) + 1;
  }
  console.log("Complaints per reporter:", repCounts);

  console.log("\n=== LEGACY FIELDS VS AUTO-DETECTED VALUES ===");
  for (const c of comps) {
    const txt = `${c.title} ${c.description}`;
    const hasHdpsKeys = ["group", "clusterId", "safetyFlagged", "scopeImpact", "hdps"].filter((k) => c[k] !== undefined);
    console.log(
      `QD-${1000 + c._id} | cat=${c.category} | prio=${c.priority} | status=${c.status} | user=${c.user} | ` +
      `hdpsKeys=[${hasHdpsKeys.join(",")}] | ` +
      `detectGroup=${detectGroup(txt, c.category)} | isSafety=${isSafetyFlagged(txt, c.priority)} | estScope=${estimateScopeImpact(txt, c.category)}`
    );
  }

  console.log("\n=== POTENTIAL UNLINKED TEXT-SIMILAR PAIRS (sim >= 0.30) ===");
  let foundPairs = 0;
  for (let i = 0; i < comps.length; i++) {
    for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      const sim = similarity(`${a.title} ${a.description}`, `${b.title} ${b.description}`);
      if (sim >= 0.30) {
        foundPairs++;
        const dt = Math.abs(hoursBetween(a.createdAt, b.createdAt));
        const sameCat = a.category === b.category;
        const bothOpen = !["Resolved", "Closed"].includes(a.status) && !["Resolved", "Closed"].includes(b.status);
        const autoLinkable = sameCat && bothOpen && sim >= 0.5;
        console.log(
          `QD-${1000 + a._id} (${a.category}, ${a.status}, u${a.user}) <-> QD-${1000 + b._id} (${b.category}, ${b.status}, u${b.user}) | ` +
          `sim=${sim.toFixed(4)} | dt=${dt.toFixed(2)}h | sameCat=${sameCat} | bothOpen=${bothOpen} | autoLinkable=${autoLinkable}\n` +
          `   "${a.title}" <-> "${b.title}"`
        );
      }
    }
  }
  if (!foundPairs) console.log("None found.");

  console.log("\n=== NOVELTY ACTIVATION COUNTS (FROM LIVE TRACE JSON) ===");
  if (fs.existsSync(TRACE_PATH)) {
    const trace = JSON.parse(fs.readFileSync(TRACE_PATH, "utf8"));
    const items = trace.items;
    const counts = {
      total_complaints: items.length,
      multi_reporter_n_gt_1: items.filter((it) => it.metrics.n > 1).length,
      meaningful_correlation_rho_gt_0: items.filter((it) => it.metrics.mean_rho > 0).length,
      effective_reporters_ne_n: items.filter((it) => it.metrics.n_eff !== it.metrics.n).length,
      non_default_propensity_bg_ne_1: items.filter((it) => it.metrics.b_g !== 1).length,
      non_cold_start_mg_gt_0: items.filter((it) => !it.metrics.cold_start).length,
      calibrated_reporters_gt_1: items.filter((it) => it.metrics.n_cal > 1).length,
      non_default_crowd_impact_gt_0: items.filter((it) => it.metrics.i_crowd > 0).length,
      non_default_confidence_ne_one_third: items.filter((it) => Math.abs(it.metrics.evidence_confidence - 0.3333) > 1e-3).length,
      safety_override_active: items.filter((it) => it.metrics.safety_flagged).length,
      collective_impact_changed_base_vs_raw: items.filter((it) => Math.abs(it.metrics.base_score - it.baselines.raw_count.base_score) > 1e-6).length,
      rank_changed_vs_raw_count: items.filter((it) => it.rank !== it.baseline_ranks.raw_count).length,
      rank_changed_vs_distinct: items.filter((it) => it.rank !== it.baseline_ranks.distinct_requesters).length,
      rank_changed_vs_neff_only: items.filter((it) => it.rank !== it.baseline_ranks.n_eff_only).length,
      rank_changed_vs_prop_only: items.filter((it) => it.rank !== it.baseline_ranks.propensity_only).length,
      rank_changed_vs_static_priority: items.filter((it) => it.rank !== it.baseline_ranks.static_priority).length,
      rank_changed_vs_fcfs: items.filter((it) => it.rank !== it.baseline_ranks.fcfs).length,
      rank_changed_vs_earliest_sla: items.filter((it) => it.rank !== it.baseline_ranks.earliest_sla).length,
    };
    console.log(JSON.stringify(counts, null, 2));
  }

  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
