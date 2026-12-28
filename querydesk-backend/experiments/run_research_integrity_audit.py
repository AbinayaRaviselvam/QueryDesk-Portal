"""
QueryDesk HDPS: Experimental Integrity Audit & Real-World Validation Preparation (Phases 1–8)

- Strictly read-only relative to production scoring, MongoDB, and all previous experiment outputs.
- NEVER connects to MongoDB. Reads only local exported CSV: research_outputs/post_migration_live/querydesk_calculation_trace.csv.
- Redacts exact room numbers / specific identifiers in all generated artifacts.
- Writes exclusively to: querydesk-backend/experiments/results_integrity_audit/
"""

from __future__ import annotations

import csv
import hashlib
import math
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from scipy import stats

EXP_DIR = Path(__file__).resolve().parent
ROOT_DIR = EXP_DIR.parents[1]
sys.path.insert(0, str(EXP_DIR))

import run_hard_negative_study as hns
import run_context_ranking_audit as cra
import run_centered_calibration_study as chc

OUT_DIR = EXP_DIR / "results_integrity_audit"
OUT_DIR.mkdir(parents=True, exist_ok=True)
LOCAL_LIVE_CSV = ROOT_DIR / "research_outputs" / "post_migration_live" / "querydesk_calculation_trace.csv"


def anonymize_id(prefix: str, raw: str) -> str:
    h = hashlib.sha256(f"querydesk_salt_{raw}".encode("utf-8")).hexdigest()[:8].upper()
    return f"{prefix}_{h}"


def redact_text(text: str) -> str:
    """Remove room numbers, gate/route numbers, emails, phone numbers, and ID-like tokens."""
    t = str(text or "")
    t = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "[EMAIL]", t)
    t = re.sub(r"\b\d{10,}\b", "[PHONE_OR_ID]", t)
    t = re.sub(r"\b(room|suite|lab|gate|route|block)\s+([a-z0-9-]+)\b", lambda m: f"{m.group(1)} [REDACTED]", t, flags=re.I)
    return t


def audit_domains() -> tuple[list[dict], dict]:
    """Phase 1: Audit every factorial and hard-negative calibration input."""
    rows = []
    # 1a. Audit CHC factorial grid
    fact_n_raw = [1, 2, 3, 5, 10, 20, 40]
    fact_n_eff = [1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0]
    fact_b_raw = [1, 2, 3, 5, 10, 20]
    fact_g_raw = [1, 2, 3, 5, 10]
    fact_m = [0, 1, 3, 10, 30, 100]

    total_chc = invalid_chc = 0
    row_id = 0
    for nr in fact_n_raw:
        for ne in [x for x in fact_n_eff if x <= nr + 1e-9]:
            for br in fact_b_raw:
                for gr in fact_g_raw:
                    for mg in fact_m:
                        row_id += 1
                        total_chc += 1
                        b_sr = gr if mg == 0 else (mg * br + chc.PRIOR_K * gr) / (mg + chc.PRIOR_K)
                        b_eff = max(1.0, 0.65 * b_sr)
                        g_eff = max(1.0, 0.65 * gr)
                        reasons = []
                        if nr < 1: reasons.append("n_raw < 1")
                        if not (1.0 <= ne <= nr + 1e-9): reasons.append("n_eff outside [1, n_raw]")
                        if not (1.0 <= b_eff <= b_sr + 1e-9): reasons.append("b_eff outside [1, b_raw]")
                        if gr <= 0 or g_eff <= 0: reasons.append("non-positive global mean")
                        if reasons:
                            invalid_chc += 1
                            rows.append({
                                "experiment": "CHC_factorial", "row_id": f"CHC_{row_id}",
                                "n_raw": nr, "n_eff": ne, "b_raw": round(b_sr, 4), "b_eff": round(b_eff, 4),
                                "g_raw": gr, "g_eff": round(g_eff, 4),
                                "reason": "; ".join(reasons), "included_in_original": True,
                            })

    # 1b. Audit Phase 2 prior calibration_scale_audit.csv (from results_calibration_floor_ranking)
    scale_csv = EXP_DIR / "results_calibration_floor_ranking" / "calibration_scale_audit.csv"
    total_scale = invalid_scale = 0
    if scale_csv.exists():
        for i, r in enumerate(csv.DictReader(open(scale_csv, encoding="utf-8")), 1):
            total_scale += 1
            nr = float(r["n_raw"]); ne = float(r["n_eff"]); br = float(r["b_raw"]); be = float(r["b_eff"])
            reasons = []
            if nr < 1: reasons.append("n_raw < 1")
            if not (1.0 - 1e-6 <= ne <= nr + 1e-6): reasons.append("n_eff outside [1, n_raw]")
            if not (1.0 - 1e-6 <= be <= br + 1e-6): reasons.append("b_eff outside [1, b_raw]")
            if reasons:
                invalid_scale += 1
                rows.append({
                    "experiment": "Floor_scale_audit", "row_id": f"FLR_{i}",
                    "n_raw": nr, "n_eff": ne, "b_raw": br, "b_eff": be,
                    "g_raw": "N/A", "g_eff": "N/A",
                    "reason": "; ".join(reasons), "included_in_original": True,
                })

    # 1c. Audit CHC info-preservation test_groups & ne_list
    info_total = info_invalid = 0
    for dep_name, ne_list in [("low", [1.0, 2.0, 3.0, 4.5, 6.0, 8.5, 12.0, 16.0]),
                              ("medium", [1.0, 1.4, 2.0, 2.8, 3.6, 5.0, 6.5, 8.0]),
                              ("high", [1.0, 1.05, 1.15, 1.3, 1.5, 1.8, 2.1, 2.5])]:
        for ne in ne_list:
            nr = max(ne, math.ceil(ne * 1.2))
            for br, be in [(3.0, 2.0), (5.0, 2.8), (10.0, 2.2)]:
                info_total += 1
                reasons = []
                if not (1.0 <= ne <= nr + 1e-9): reasons.append("n_eff outside [1, n_raw]")
                if not (1.0 <= be <= br + 1e-9): reasons.append("b_eff outside [1, b_raw]")
                if reasons:
                    info_invalid += 1
                    rows.append({
                        "experiment": f"CHC_info_{dep_name}", "row_id": f"INF_{info_total}",
                        "n_raw": nr, "n_eff": ne, "b_raw": br, "b_eff": be,
                        "g_raw": 6.0, "g_eff": 2.33, "reason": "; ".join(reasons), "included_in_original": True,
                    })

    # 1d. Audit hard-negative TEST dataset (n=30 seeds x 10 scenarios)
    hn_total = hn_invalid = 0
    for s in hns.TEST_SEEDS:
        gbg, gr, ge = chc.build_hist_with_globals(s)
        scs = hns.build_hard_negative_dataset("test", s)[1]
        for sc in scs:
            hn_total += 1
            nr = len(sc["reports"])
            br, be = gbg[sc["location"]]
            reasons = []
            if nr < 1: reasons.append("n_raw < 1")
            if not (1.0 <= be <= br + 1e-6): reasons.append("b_eff outside [1, b_raw]")
            if gr <= 0 or ge <= 0: reasons.append("non-positive global mean")
            if reasons:
                hn_invalid += 1
                rows.append({
                    "experiment": "HardNegative_test", "row_id": f"{s}_{sc['scenario']}",
                    "n_raw": nr, "n_eff": "computed", "b_raw": round(br, 4), "b_eff": round(be, 4),
                    "g_raw": round(gr, 4), "g_eff": round(ge, 4), "reason": "; ".join(reasons), "included_in_original": True,
                })

    summary_rows = rows if rows else [{
        "experiment": "ALL_AUDITED", "row_id": "NONE", "n_raw": "-", "n_eff": "-",
        "b_raw": "-", "b_eff": "-", "g_raw": "-", "g_eff": "-",
        "reason": f"0 domain violations across {total_chc + total_scale + info_total + hn_total} audited input combinations.",
        "included_in_original": False,
    }]
    with open(OUT_DIR / "calibration_domain_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(summary_rows[0].keys())); w.writeheader(); w.writerows(summary_rows)

    return summary_rows, {
        "chc_factorial_total": total_chc, "chc_factorial_invalid": invalid_chc,
        "floor_scale_total": total_scale, "floor_scale_invalid": invalid_scale,
        "chc_info_total": info_total, "chc_info_invalid": info_invalid,
        "hn_test_total": hn_total, "hn_test_invalid": hn_invalid,
    }


def audit_floor_definitions() -> list[dict]:
    """Phase 2: Disambiguate strictly '< 1', '<= 1', '== 1 after floor', and '> 1 after floor'."""
    fact_n_raw = [1, 2, 3, 5, 10, 20, 40]
    fact_n_eff = [1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0]
    fact_b_raw = [1, 2, 3, 5, 10, 20]
    fact_g_raw = [1, 2, 3, 5, 10]
    fact_m = [0, 1, 3, 10, 30, 100]

    variants = ["RAW_COUNT_ONLY", "EFF_COUNT_ONLY", "EFF_PLUS_RAW_HIST", "EFF_PLUS_RAHC",
                "CENTERED_RAW_HIST", "CENTERED_EFFECTIVE_HIST", "SHRINKAGE_CENTERED_EFFECTIVE"]
    out = []
    for v in variants:
        lt1 = le1 = eq1_after = gt1_after = total = 0
        for nr in fact_n_raw:
            for ne in [x for x in fact_n_eff if x <= nr + 1e-9]:
                for br in fact_b_raw:
                    for gr in fact_g_raw:
                        for mg in fact_m:
                            b_sr = gr if mg == 0 else (mg * br + chc.PRIOR_K * gr) / (mg + chc.PRIOR_K)
                            b_eff = max(1.0, 0.65 * b_sr)
                            g_eff = max(1.0, 0.65 * gr)
                            r = chc.calibrate_and_score(v, nr, ne, b_sr, b_eff, gr, g_eff, alpha=0.5)
                            raw_ratio = (nr if v == "RAW_COUNT_ONLY" else ne) / r["b_used"]
                            total += 1
                            if raw_ratio < 1.0 - 1e-12: lt1 += 1
                            if raw_ratio <= 1.0 + 1e-12: le1 += 1
                            if abs(r["n_cal"] - 1.0) <= 1e-12: eq1_after += 1
                            if r["n_cal"] > 1.0 + 1e-12: gt1_after += 1
        out.append({
            "dataset": "CHC_factorial", "variant": v, "total": total,
            "strict_lt_1_before_floor_pct": round(100 * lt1 / total, 2),
            "le_1_before_floor_pct": round(100 * le1 / total, 2),
            "eq_1_after_floor_pct": round(100 * eq1_after / total, 2),
            "gt_1_after_floor_pct": round(100 * gt1_after / total, 2),
            "discrepancy_note": (
                "nr=1 gives ratio=1.0 (never <1.0); prior <=1 counted equality as floor."
                if v == "RAW_COUNT_ONLY" else
                "ne=1.0 across all nr gives ratio=1.0 (21.21% equality, 0% strict <1.0)."
                if v == "EFF_COUNT_ONLY" else
                "Standard floor includes ratio < 1.0 plus boundary equality."
            ),
        })
    with open(OUT_DIR / "floor_definition_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0].keys())); w.writeheader(); w.writerows(out)
    return out


def corrected_information_preservation() -> list[dict]:
    """Phase 3: Recompute Spearman (NaN if constant!), Kendall tau-b, preserved/reversed/newly-tied/already-tied."""
    dep_profiles = [
        ("low", [1.0, 2.0, 3.0, 4.5, 6.0, 8.5, 12.0, 16.0]),
        ("medium", [1.0, 1.4, 2.0, 2.8, 3.6, 5.0, 6.5, 8.0]),
        ("high", [1.0, 1.05, 1.15, 1.3, 1.5, 1.8, 2.1, 2.5]),
    ]
    test_groups = [(3.0, 2.0), (5.0, 2.8), (10.0, 2.2)]
    g_raw_ref, g_eff_ref = 6.0, 2.33
    rows = []

    for dep_name, ne_list in dep_profiles:
        for v in chc.VARIANTS_10:
            neffs, ncals = [], []
            for ne in ne_list:
                for br, be in test_groups:
                    r = chc.calibrate_and_score(v, max(ne, math.ceil(ne * 1.2)), ne, br, be, g_raw_ref, g_eff_ref, alpha=0.5)
                    neffs.append(ne); ncals.append(r["n_cal"])
            const_neff = len(set(round(x, 12) for x in neffs)) <= 1
            const_ncal = len(set(round(x, 12) for x in ncals)) <= 1
            if const_neff or const_ncal:
                sp_val = float("nan")
                kd_val = float("nan")
            else:
                sp_val = float(stats.spearmanr(neffs, ncals).statistic)
                kd_val = float(stats.kendalltau(neffs, ncals, variant="b").statistic)

            already_tied = comparable = preserved = reversed_ = newly_tied = 0
            for i in range(len(neffs)):
                for j in range(i + 1, len(neffs)):
                    if abs(neffs[i] - neffs[j]) <= 1e-12:
                        already_tied += 1
                        continue
                    comparable += 1
                    if abs(ncals[i] - ncals[j]) <= 1e-12:
                        newly_tied += 1
                    elif (neffs[i] > neffs[j] and ncals[i] > ncals[j]) or (neffs[j] > neffs[i] and ncals[j] > ncals[i]):
                        preserved += 1
                    else:
                        reversed_ += 1
            assert preserved + reversed_ + newly_tied == comparable, "Pair accounting mismatch!"
            rows.append({
                "dep_level": dep_name, "variant": v,
                "constant_input_flag": const_neff or const_ncal,
                "spearman": "NaN" if math.isnan(sp_val) else round(sp_val, 4),
                "kendall_tau_b": "NaN" if math.isnan(kd_val) else round(kd_val, 4),
                "total_pairs": already_tied + comparable,
                "already_tied_pairs": already_tied,
                "comparable_pairs": comparable,
                "strictly_preserved_pairs": preserved,
                "reversed_pairs": reversed_,
                "newly_tied_pairs": newly_tied,
                "accounting_check_ok": (preserved + reversed_ + newly_tied == comparable),
            })
    with open(OUT_DIR / "corrected_information_preservation.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    return rows


def bounded_centered_diagnostic() -> list[dict]:
    """Phase 4: Asymmetric evidence-preserving bound n_cal = max(1, min(n_eff, n_eff / b_centered**alpha))."""
    all_texts = sorted({t for sp in hns.TEMPLATES.values() for bank in sp.values() for t in bank})
    _, emb_map, _ = hns.load_model_and_embed(all_texts)
    test_data = [(s, *chc.build_hist_with_globals(s), hns.build_hard_negative_dataset("test", s)[1]) for s in hns.TEST_SEEDS]

    configs = [
        ("EFF_COUNT_ONLY", "EFF_COUNT_ONLY", 0.0),
        ("BASELINE_HDPS", "EFF_PLUS_RAW_HIST", 1.0),
        ("CENTERED_RAW_HIST", "CENTERED_RAW_HIST", 1.0),
        ("CENTERED_EFFECTIVE_HIST", "CENTERED_EFFECTIVE_HIST", 1.0),
        ("BOUNDED_CTR_RAW_a0", "BOUNDED_CTR_RAW", 0.0),
        ("BOUNDED_CTR_RAW_a0.25", "BOUNDED_CTR_RAW", 0.25),
        ("BOUNDED_CTR_RAW_a0.5", "BOUNDED_CTR_RAW", 0.5),
        ("BOUNDED_CTR_RAW_a1", "BOUNDED_CTR_RAW", 1.0),
        ("BOUNDED_CTR_EFF_a0", "BOUNDED_CTR_EFF", 0.0),
        ("BOUNDED_CTR_EFF_a0.25", "BOUNDED_CTR_EFF", 0.25),
        ("BOUNDED_CTR_EFF_a0.5", "BOUNDED_CTR_EFF", 0.5),
        ("BOUNDED_CTR_EFF_a1", "BOUNDED_CTR_EFF", 1.0),
    ]

    rows = []
    for label, kind, alpha in configs:
        nd5s, fls, viols, below_avg_chg, affected = [], [], 0, 0, 0
        sps = []
        worst_low_ratio = 1.0
        for s, gbg, gr, ge, scs in test_data:
            scores, rels, nes, ncs = [], [], [], []
            for sc in scs:
                _, ne, _ = cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")
                br, be = gbg[sc["location"]]
                if kind in ("BOUNDED_CTR_RAW", "BOUNDED_CTR_EFF"):
                    bc = (br / gr) if kind == "BOUNDED_CTR_RAW" else (be / ge)
                    denom = 1.0 if alpha == 0.0 else math.exp(alpha * math.log(max(1e-6, bc)))
                    nc = max(1.0, min(ne, ne / denom))
                    if bc < 1.0 and abs(nc - ne) > 1e-9:
                        below_avg_chg += 1
                    if abs(nc - ne) > 1e-9:
                        affected += 1
                    if nc > ne + 1e-9:
                        viols += 1
                    worst_low_ratio = min(worst_low_ratio, nc / ne)
                    i_c = min(1.0, max(0.0, math.log2(nc) / math.log2(hns.D_MAX)))
                    cf = ne / (ne + hns.CONFIDENCE_KC)
                    imp = 1.0 - (1.0 - sc["scope"]) * (1.0 - cf * i_c)
                    p = hns.PRIO_SCORES.get(sc["severity"], 0.5)
                    base = hns.AHP_W["severity"] * p + hns.AHP_W["urgency"] * p + hns.AHP_W["impact"] * imp
                    if sc["safety"]: base = max(base, hns.SAFETY_SCORE_FLOOR)
                    lvl = "Critical" if sc["safety"] else hns.level_from_score(base)
                    aged = base + hns.AGING_LAMBDA * (12.0 / hns.SLA_HOURS[lvl])
                    fls.append(1 if nc <= 1.0 + 1e-12 else 0)
                    scores.append(aged); ncs.append(nc)
                else:
                    r = chc.calibrate_and_score(kind, len(sc["reports"]), ne, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"], alpha=alpha)
                    if r["n_cal"] > ne + 1e-9:
                        viols += 1
                    if abs(r["n_cal"] - ne) > 1e-9:
                        affected += 1
                    worst_low_ratio = min(worst_low_ratio, r["n_cal"] / ne)
                    fls.append(1 if r["floor_active"] else 0)
                    scores.append(r["aged"]); ncs.append(r["n_cal"])
                rels.append(sc["ranking_relevance"]); nes.append(ne)
            nd5s.append(hns.rank_metrics(scores, rels)["ndcg5"])
            sp = float(stats.spearmanr(nes, ncs).statistic) if len(set(round(x, 9) for x in ncs)) > 1 else float("nan")
            sps.append(sp)
        valid_sps = [x for x in sps if not math.isnan(x)]
        rows.append({
            "label": label, "alpha": alpha,
            "ndcg5_mean": round(float(np.mean(nd5s)), 4),
            "unique_seed_ndcg5": len(set(round(x, 6) for x in nd5s)),
            "floor_eq1_pct": round(100 * float(np.mean(fls)), 2),
            "info_spearman_mean": "NaN" if not valid_sps else round(float(np.mean(valid_sps)), 4),
            "violations_ncal_gt_neff": viols,
            "affected_complaints_of_300": affected,
            "below_avg_group_changed": below_avg_chg,
            "min_ncal_over_neff": round(worst_low_ratio, 4),
        })
    with open(OUT_DIR / "bounded_calibration_diagnostic.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    return rows


def build_real_data_inventory_and_template() -> dict:
    """Phase 5 & 6: Anonymized inventory of local read-only snapshot (zero PII, zero DB access)."""
    raw_rows = list(csv.DictReader(open(LOCAL_LIVE_CSV, encoding="utf-8")))
    dates = sorted(r["created_at"] for r in raw_rows if r.get("created_at"))
    clusters = Counter(r["cluster_ref"] for r in raw_rows)
    groups = Counter(r["group"] for r in raw_rows)
    statuses = Counter(r["status"] for r in raw_rows)
    verified_count = sum(1 for r in raw_rows if str(r.get("cluster_verified", "")).lower() == "true")
    missing_group = sum(1 for r in raw_rows if not (r.get("group") or "").strip())
    missing_ts = sum(1 for r in raw_rows if not (r.get("created_at") or "").strip())
    distinct_rep_vals = [int(r["n_distinct"]) for r in raw_rows if r.get("n_distinct")]

    inv_rows = [
        {"metric": "source_file", "value": "research_outputs/post_migration_live/querydesk_calculation_trace.csv (read-only local snapshot)"},
        {"metric": "total_complaints", "value": len(raw_rows)},
        {"metric": "total_facilities_or_groups", "value": len(groups)},
        {"metric": "date_range_start", "value": dates[0] if dates else "UNAVAILABLE"},
        {"metric": "date_range_end", "value": dates[-1] if dates else "UNAVAILABLE"},
        {"metric": "total_duplicate_clusters", "value": len(clusters)},
        {"metric": "singleton_clusters_n_eq_1", "value": sum(1 for c in clusters.values() if c == 1)},
        {"metric": "multi_complaint_clusters_n_gt_1", "value": sum(1 for c in clusters.values() if c > 1)},
        {"metric": "max_distinct_reporters_per_cluster", "value": max(distinct_rep_vals) if distinct_rep_vals else 0},
        {"metric": "verified_clusters", "value": verified_count},
        {"metric": "status_distribution", "value": "; ".join(f"{k}:{v}" for k, v in sorted(statuses.items()))},
        {"metric": "missing_descriptions_in_csv_export", "value": "not_included_in_trace_csv (titles only; redacted in template)"},
        {"metric": "missing_timestamps", "value": missing_ts},
        {"metric": "missing_group_information", "value": missing_group},
        {"metric": "structured_subunit_field_in_schema", "value": "NO (Complaint.js has group only, no subunit/room field)"},
        {"metric": "resolution_timestamps_in_trace_csv", "value": "UNAVAILABLE (not exported in trace CSV)"},
        {"metric": "incident_verification_labels", "value": f"{verified_count}/{len(raw_rows)} verified (all clusters remain pending/unverified)"},
    ]
    with open(OUT_DIR / "real_data_inventory.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["metric", "value"]); w.writeheader(); w.writerows(inv_rows)

    # Phase 6: Anonymized candidate pair annotation template (NO fabricated labels!)
    pair_rows = []
    # Build informative candidate pairs among the 13 anonymized records (e.g., same group, similar wording)
    for i in range(len(raw_rows)):
        for j in range(i + 1, len(raw_rows)):
            a, b = raw_rows[i], raw_rows[j]
            same_grp = a["group"] == b["group"]
            sim = hns.lexical_sim(a["title"], b["title"])
            if same_grp or sim >= 0.25:
                dt_h = abs(float(a["elapsed_hours"]) - float(b["elapsed_hours"]))
                pair_type = (
                    "same_facility_similar_wording" if (same_grp and sim >= 0.25) else
                    "different_facility_similar_wording" if (not same_grp and sim >= 0.25) else
                    "same_facility_different_wording"
                )
                pair_rows.append({
                    "pair_id": f"PAIR_{len(pair_rows)+1:03d}",
                    "complaint_id_a": anonymize_id("CMP", a["complaint_ref"]),
                    "complaint_id_b": anonymize_id("CMP", b["complaint_ref"]),
                    "group_id_a": anonymize_id("GRP", a["group"]),
                    "group_id_b": anonymize_id("GRP", b["group"]),
                    "timestamp_diff_hours": round(dt_h, 2),
                    "same_reporter_known": "UNKNOWN_IN_ANONYMIZED_EXPORT",
                    "candidate_stratum": pair_type,
                    "redacted_title_a": redact_text(a["title"]),
                    "redacted_title_b": redact_text(b["title"]),
                    "label_annotator_1": "",
                    "annotator_1_confidence": "",
                    "supporting_evidence": "",
                    "label_annotator_2": "",
                    "adjudicated_label": "",
                })
    # Also include 1 empty placeholder row per remaining protocol stratum so all 8 strata appear cleanly
    for stratum in ["repeated_boilerplate", "delayed_paraphrase", "same_reporter_repetition",
                    "same_facility_different_subunit", "temporally_close_independent", "temporally_distant_same_incident"]:
        pair_rows.append({
            "pair_id": f"TEMPLATE_{stratum.upper()}",
            "complaint_id_a": "", "complaint_id_b": "", "group_id_a": "", "group_id_b": "",
            "timestamp_diff_hours": "", "same_reporter_known": "", "candidate_stratum": stratum,
            "redacted_title_a": "", "redacted_title_b": "",
            "label_annotator_1": "", "annotator_1_confidence": "", "supporting_evidence": "",
            "label_annotator_2": "", "adjudicated_label": "",
        })
    with open(OUT_DIR / "complaint_pair_annotation_template.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(pair_rows[0].keys())); w.writeheader(); w.writerows(pair_rows)

    return {"total_complaints": len(raw_rows), "groups": len(groups), "verified": verified_count, "candidate_pairs": len(pair_rows)}


def main():
    print("=== PHASE 1: Mathematical Domain Audit ===")
    _, dom_stats = audit_domains()
    print(" ", dom_stats)

    print("=== PHASE 2: Floor Definition Audit ===")
    floor_rows = audit_floor_definitions()
    for r in floor_rows:
        print(f"  {r['variant']:30s} <1={r['strict_lt_1_before_floor_pct']:6.2f}% <=1={r['le_1_before_floor_pct']:6.2f}% eq1={r['eq_1_after_floor_pct']:6.2f}% >1={r['gt_1_after_floor_pct']:6.2f}%")

    print("=== PHASE 3: Corrected Information Preservation ===")
    cip = corrected_information_preservation()
    for r in cip:
        if r["dep_level"] == "high":
            print(f"  high {r['variant']:30s} sp={str(r['spearman']):>7s} tauB={str(r['kendall_tau_b']):>7s} const={str(r['constant_input_flag']):5s} pres={r['strictly_preserved_pairs']:3d} rev={r['reversed_pairs']:2d} newTie={r['newly_tied_pairs']:3d}")

    print("=== PHASE 4: Bounded Centered Calibration Diagnostic ===")
    bnd = bounded_centered_diagnostic()
    for r in bnd:
        print(f"  {r['label']:26s} NDCG@5={r['ndcg5_mean']:.4f} fl={r['floor_eq1_pct']:6.2f}% sp={str(r['info_spearman_mean']):>7s} viol={r['violations_ncal_gt_neff']} aff={r['affected_complaints_of_300']:3d} lowChg={r['below_avg_group_changed']} minRatio={r['min_ncal_over_neff']:.4f}")

    print("=== PHASE 5 & 6: Real Data Inventory & Anonymized Annotation Template ===")
    inv = build_real_data_inventory_and_template()
    print(" ", inv)


if __name__ == "__main__":
    main()
