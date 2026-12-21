// Safe, non-destructive, idempotent migration script for legacy pre-HDPS complaints.
// Usage:
//   node scripts/migrate-legacy-hdps.js --dry-run   (default; no DB writes)
//   node scripts/migrate-legacy-hdps.js --apply     (backs up complaints first, then migrates)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { Complaint } from "../models/Complaint.js";
import { DuplicateCluster } from "../models/DuplicateCluster.js";
import { nextId } from "../models/Counter.js";
import { detectGroup, estimateScopeImpact, isSafetyFlagged } from "../utils/nlp.js";
import { recomputeCluster, logAudit } from "../services/clusterService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = path.resolve(__dirname, "../../research_outputs/backups");
const APPLY = process.argv.includes("--apply");
const MIGRATION_VERSION = "hdps-legacy-v1";
const ACTOR = { _id: null, name: "legacy-migration", role: "system" };

async function main() {
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  const rawDocs = await mongoose.connection.db.collection("complaints").find().sort({ _id: 1 }).toArray();
  console.log(`Mode: ${APPLY ? "APPLY (writes enabled)" : "DRY-RUN (read-only)"} | Complaints found: ${rawDocs.length}`);

  const plan = [];
  for (const doc of rawDocs) {
    const txt = `${doc.title || ""} ${doc.description || ""}`;
    const reconstructedFields = [];
    const updates = {};

    if (!doc.group) {
      updates.group = detectGroup(txt, doc.category);
      reconstructedFields.push("group");
    }
    if (typeof doc.safetyFlagged !== "boolean") {
      updates.safetyFlagged = isSafetyFlagged(txt, doc.priority);
      reconstructedFields.push("safetyFlagged");
    }
    if (typeof doc.scopeImpact !== "number") {
      updates.scopeImpact = estimateScopeImpact(txt, doc.category);
      reconstructedFields.push("scopeImpact");
    }
    const needsCluster = doc.clusterId == null;
    if (needsCluster) reconstructedFields.push("clusterId(singleton_pending)");

    if (reconstructedFields.length > 0) {
      plan.push({ doc, updates, needsCluster, reconstructedFields });
    }
  }

  if (plan.length === 0) {
    console.log("Nothing to migrate: all complaints already carry HDPS fields and cluster links (idempotent).");
    await mongoose.disconnect();
    return;
  }

  console.log(`Complaints requiring migration: ${plan.length}`);
  for (const item of plan) {
    console.log(
      `  QD-${1000 + item.doc._id} | cat=${item.doc.category} | prio=${item.doc.priority} | status=${item.doc.status} | ` +
      `group=${item.updates.group ?? item.doc.group} | safety=${item.updates.safetyFlagged ?? item.doc.safetyFlagged} | ` +
      `scope=${item.updates.scopeImpact ?? item.doc.scopeImpact} | fields=[${item.reconstructedFields.join(", ")}]`
    );
  }

  if (!APPLY) {
    console.log("\nDRY-RUN complete. Re-run with --apply to create backup and execute migration.");
    await mongoose.disconnect();
    return;
  }

  // 1. Save untouched pre-migration backup snapshot
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(BACKUP_DIR, `complaints_pre_migration_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({ backedUpAt: new Date().toISOString(), count: rawDocs.length, complaints: rawDocs }, null, 2), "utf8");
  console.log(`\nBackup saved: ${backupPath}`);

  // 2. Apply non-destructive updates (original fields untouched)
  const migratedAt = new Date().toISOString();
  for (const item of plan) {
    const { doc, updates, needsCluster, reconstructedFields } = item;
    const setPayload = {
      ...updates,
      migrationMeta: {
        version: MIGRATION_VERSION,
        migratedAt,
        reconstructedFields,
        source: "deterministic_nlp_rules",
        historicalCorrelationsFabricated: false,
        historicalPropensityFabricated: false,
        note: doc._id === 13
          ? "Unlinked text-similar resolved complaint QD-1001 exists (sim=0.9231, dt=124.08h); not auto-linked because QD-1001 is Resolved. Staff may inspect manually."
          : null,
      },
    };
    await Complaint.updateOne({ _id: doc._id }, { $set: setPayload });

    if (needsCluster) {
      const cid = await nextId("clusters");
      await DuplicateCluster.create({
        _id: cid,
        category: doc.category,
        group: updates.group ?? doc.group ?? "General",
        label: doc.title,
        memberComplaintIds: [doc._id],
        status: "pending",
        verified: false,
        decisionNote: `Singleton cluster created by ${MIGRATION_VERSION}; no historical correlation or propensity fabricated.`,
      });
      await recomputeCluster(cid, { actor: ACTOR, reason: MIGRATION_VERSION, writeAudit: true });
      await logAudit({
        eventType: "cluster_created",
        complaintId: doc._id,
        clusterId: cid,
        group: updates.group ?? doc.group ?? "General",
        actor: ACTOR,
        payload: {
          migration_version: MIGRATION_VERSION,
          singleton: true,
          reconstructed_fields: reconstructedFields,
          verified: false,
        },
      });
    }
  }

  console.log(`\nSUCCESS: Migrated ${plan.length} complaint(s) non-destructively.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("MIGRATION ERROR:", err);
  process.exit(1);
});
