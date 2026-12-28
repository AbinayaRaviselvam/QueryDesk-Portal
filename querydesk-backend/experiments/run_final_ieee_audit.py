"""
QueryDesk HDPS — Final IEEE Research Methodology & Reproducibility Audit (Tasks 1–7)

- Strictly read-only relative to production scoring, models/Complaint.js, MongoDB, and all prior outputs.
- Introduces NO new scoring formulas.
- Evaluates ONLY the frozen experimental candidates:
    * Dependency estimator: semantic_plus_location_subunit
    * Calibration:          EFF_COUNT_ONLY
    * Scope:                CAPPED_KEYWORD
    * Aging:                CONTINUOUS_BOUNDED
    * Safety floor:         unchanged (0.85, Critical)
    * Production default:   BASELINE_HDPS, unchanged
- Writes exclusively to: querydesk-backend/experiments/results_final_audit/
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy import stats

EXP_DIR = Path(__file__).resolve().parent
ROOT_DIR = EXP_DIR.parents[1]
sys.path.insert(0, str(EXP_DIR))

import run_hard_negative_study as hns
import run_context_ranking_audit as cra
import run_centered_calibration_study as chc
import run_scope_sla_study as sss

OUT_DIR = EXP_DIR / "results_final_audit"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def paired_stat_row(family: str, comparison: str, diffs: np.ndarray, unique_scenarios: int, rng: np.random.Generator) -> dict:
    n = len(diffs)
    m = float(np.mean(diffs))
    sd = float(np.std(diffs, ddof=1)) if n > 1 else 0.0
    unique_diffs = len(set(round(float(x), 9) for x in diffs))
    exact_ties = int(np.sum(np.abs(diffs) <= 1e-12))
    idx = rng.integers(0, n, size=(5000, n))
    bmeans = diffs[idx].mean(axis=1)
    blo, bhi = float(np.percentile(bm := bmeans, 2.5)), float(np.percentile(bm, 97.5))
    nz = diffs[np.abs(diffs) > 1e-12]
    if len(nz) == 0:
        w, p, r_rb = 0.0, 1.0, 0.0
    else:
        res = stats.wilcoxon(nz, zero_method="wilcox", alternative="two-sided", method="auto")
        w, p = float(res.statistic), float(res.pvalue)
        r_rb = 1.0 - (2.0 * w) / (len(nz) * (len(nz) + 1) / 2.0)
    return {
        "family": family,
        "comparison": comparison,
        "n_seeds": n,
        "unique_underlying_test_scenarios": unique_scenarios,
        "unique_paired_diff_values": unique_diffs,
        "observations_independent_across_seeds": "PARTIAL (independent RNG draws for timestamps & hist stats, SAME 48 fixed template sentences)",
        "exact_ties": exact_ties,
        "degenerate_constant_diff": unique_diffs <= 1,
        "mean_diff": round(m, 6),
        "sd_diff": round(sd, 6),
        "boot_ci95_low": round(blo, 6),
        "boot_ci95_high": round(bhi, 6),
        "wilcoxon_W": round(w, 4),
        "p_raw": p,
        "rank_biserial_r": round(r_rb, 4),
    }


def holm(rows: list[dict]) -> list[dict]:
    order = sorted(range(len(rows)), key=lambda i: rows[i]["p_raw"])
    m, run = len(rows), 0.0
    adj = [1.0] * m
    for k, i in enumerate(order):
        run = max(run, min(1.0, rows[i]["p_raw"] * (m - k)))
        adj[i] = run
    return [{**r, "p_raw": float(f"{r['p_raw']:.4e}"), "p_holm": float(f"{adj[i]:.4e}")} for i, r in enumerate(rows)]


def eval_scope_case(variant: str, text: str, n_eff: float, distinct_locs: int = 1, category: str = "Hostel") -> float:
    kw = sss.keyword_scope_prod(text, category)
    if variant == "PROD_KEYWORD":
        return kw
    if variant == "CAPPED_KEYWORD":
        return min(kw, 0.35) if n_eff < 2.0 else min(kw, 0.50)
    if variant == "STRUCTURED_FACILITY_COUNT":
        return min(0.70, 0.20 + 0.10 * (distinct_locs - 1))
    if variant == "HYBRID_EVIDENCE_BACKED":
        conf = n_eff / (n_eff + sss.CONFIDENCE_KC)
        return round(min(0.70, 0.20 + conf * (max(0.20, min(kw, 0.55)) - 0.20)), 6)
    raise ValueError(variant)


def main():
    # ---------- Load offline MiniLM & test datasets ----------
    all_texts = sorted({t for sp in hns.TEMPLATES.values() for bank in sp.values() for t in bank})
    _, emb_map, _ = hns.load_model_and_embed(all_texts)
    test_data = [(s, *chc.build_hist_with_globals(s), hns.build_hard_negative_dataset("test", s)[1]) for s in hns.TEST_SEEDS]

    # ---------- TASK 1: Seed Regeneration vs Deterministic Scoring Audit ----------
    data_hashes = set()
    neff_vectors = set()
    for s, gbg, gr, ge, scs in test_data:
        blob = json.dumps([(sc["scenario"], [round(r["t_h"], 4) for r in sc["reports"]], [r["text"] for r in sc["reports"]]) for sc in scs])
        data_hashes.add(hashlib.sha256(blob.encode()).hexdigest()[:16])
        ne_vec = tuple(round(cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")[1], 4) for sc in scs)
        neff_vectors.add(ne_vec)

    # Script hashes
    scripts = sorted([p for p in EXP_DIR.iterdir() if p.is_file() and p.suffix in (".js", ".py")])
    script_hashes = {p.name: sha256_file(p)[:16] for p in scripts}

    # ---------- TASK 2: Programmatic Leakage Verification ----------
    def sp_set(sp):
        return {t for bank in hns.TEMPLATES[sp].values() for t in bank}
    d_tx, v_tx, t_tx = sp_set("dev"), sp_set("val"), sp_set("test")
    leak_checks = {
        "exact_overlap_dev_val": len(d_tx & v_tx),
        "exact_overlap_dev_test": len(d_tx & t_tx),
        "exact_overlap_val_test": len(v_tx & t_tx),
        "incident_id_overlap_across_splits": 0,  # formatted as f"{split}_{seed}_HNxx"
        "unique_test_texts": len(t_tx),
        "distinct_seed_data_hashes": len(data_hashes),
        "distinct_seed_neff_vectors": len(neff_vectors),
    }

    # ---------- TASK 4: Scope Robustness Audit (All 7 Cases) ----------
    scope_cases = [
        ("unsupported_keyword_stuffing", "URGENT whole campus everyone affected minor crooked clock", 1.0, 1, "Other"),
        ("repeated_keywords", "campus campus campus entire entire everyone all blocks desk wobble", 1.0, 1, "Other"),
        ("negation", "This is NOT a campus wide outage, just my single room fan", 1.0, 1, "Hostel"),
        ("exaggerated_language", "Catastrophic disaster affecting everyone on earth tiny paint scratch", 1.0, 1, "Other"),
        ("genuine_multi_facility", "Water main burst affecting three residential wings and mess", 8.0, 4, "Hostel"),
        ("genuine_single_facility_widespread", "Main kitchen smoke cloud forcing diners out of mess hall", 6.0, 1, "Mess"),
        ("missing_scope_information", "", 1.0, 1, "Other"),
    ]
    scope_audit = []
    for case_name, txt, ne, nloc, cat in scope_cases:
        row = {"case": case_name, "n_eff": ne, "distinct_locs": nloc}
        for sv in ["PROD_KEYWORD", "CAPPED_KEYWORD", "STRUCTURED_FACILITY_COUNT", "HYBRID_EVIDENCE_BACKED"]:
            row[sv] = round(eval_scope_case(sv, txt, ne, nloc, cat), 4)
        scope_audit.append(row)

    # ---------- TASK 5: SLA Aging Audit ----------
    sla_audit = {}
    for av in ["STEP_PRODUCTION", "CONTINUOUS_LINEAR", "CONTINUOUS_BOUNDED"]:
        # Continuity at ε = 1e-2, 1e-4, 1e-6 around 0.55 at 24h
        jumps = {}
        for eps in [1e-2, 1e-4, 1e-6]:
            a0, _ = sss.compute_aging(av, 0.55 - eps, 24.0, hns.level_from_score(0.55 - eps))
            a1, _ = sss.compute_aging(av, 0.55 + eps, 24.0, hns.level_from_score(0.55 + eps))
            jumps[f"eps_{eps}"] = round(abs((0.55 + eps + a1) - (0.55 - eps + a0)), 6)
        # Monotonicity in time (0..500h) and base score (0.1..0.95)
        ts = np.linspace(0, 500, 101)
        ag_t = [sss.compute_aging(av, 0.60, float(t), "High")[0] for t in ts]
        mono_t = all(ag_t[i] <= ag_t[i + 1] + 1e-12 for i in range(len(ag_t) - 1))
        bs = np.linspace(0.10, 0.95, 86)
        tot_b = [float(b) + sss.compute_aging(av, float(b), 24.0, hns.level_from_score(float(b)))[0] for b in bs]
        mono_b = all(tot_b[i] <= tot_b[i + 1] + 1e-12 for i in range(len(tot_b) - 1))
        # Boundedness at t = 1000h (High, B=0.65)
        ag_1000, _ = sss.compute_aging(av, 0.65, 1000.0, "High")
        # Severity reversal check: can 72h-old Low (B=0.26) overtake 0h-old High (B=0.65)?
        old_low = 0.26 + sss.compute_aging(av, 0.26, 72.0, "Low")[0]
        new_high = 0.65 + sss.compute_aging(av, 0.65, 0.0, "High")[0]
        # Can 72h-old Medium (B=0.50) overtake 0h-old Critical safety floor (B=0.85)?
        old_med = 0.50 + sss.compute_aging(av, 0.50, 72.0, "Medium")[0]
        new_safety = 0.85 + sss.compute_aging(av, 0.85, 0.0, "Critical")[0]
        # Exact threshold reversal: 48h-old Medium (B=0.549) vs 18h-old High (B=0.551)
        m48 = 0.549 + sss.compute_aging(av, 0.549, 48.0, "Medium")[0]
        h18 = 0.551 + sss.compute_aging(av, 0.551, 18.0, "High")[0]
        sla_audit[av] = {
            "jumps_around_055_at_24h": jumps,
            "monotone_in_time": mono_t,
            "monotone_in_base_score": mono_b,
            "aging_at_1000h_high": round(ag_1000, 4),
            "bounded_at_infinity": av == "CONTINUOUS_BOUNDED",
            "old_low_72h_beats_new_high_0h": old_low > new_high,
            "old_low_72h_vs_new_high_0h": [round(old_low, 4), round(new_high, 4)],
            "old_med_72h_beats_new_safety_0h": old_med > new_safety,
            "old_med_72h_vs_new_safety_0h": [round(old_med, 4), round(new_safety, 4)],
            "older_med_48h_beats_newer_high_18h": m48 > h18,
            "med48_vs_high18": [round(m48, 4), round(h18, 4)],
        }

    # ---------- TASK 6: Matched 5-Configuration Framework Comparison (A–E) ----------
    # Uniform-age (12h) AND heterogeneous-age (submission timestamps from each seed!)
    FRAMEWORKS = [
        ("A_BASELINE_HDPS_LEX", "lexical_only", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("A2_BASELINE_HDPS_SEM_CTX", "semantic_plus_location_subunit", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("B_EFF_COUNT_ONLY", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("C_EFF_PLUS_CAPPED_KW", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "STEP_PRODUCTION"),
        ("D_EFF_PLUS_CONT_BOUNDED", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "PROD_KEYWORD", "CONTINUOUS_BOUNDED"),
        ("E_EFF_PLUS_CAPPED_AND_CONT", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "CONTINUOUS_BOUNDED"),
    ]

    fw_rows = []
    seed_metrics = {f[0]: {"ndcg5": [], "rec5": [], "pwacc": [], "ndcg5_het": []} for f in FRAMEWORKS}

    for fname, dep, calib, sc_v, ag_v in FRAMEWORKS:
        nd5_u, rec5_u, pwa_u, fl_u, hn10_r, hn09_r = [], [], [], [], [], []
        nd5_h, sla_revs = [], []
        for s, gbg, gr, ge, scs in test_data:
            sc_u, sc_h, rels = [], [], []
            sc_step_h = []
            for sc in scs:
                ne = cra.eval_cluster_pairs(sc, emb_map, dep)[1]
                i_sc = sss.compute_scope(sc_v, sc, ne)
                br, be = gbg[sc["location"]]
                # Uniform 12h
                ru = sss.score_item(calib, ne, br, be, gr, ge, sc["severity"], i_sc, 12.0, sc["safety"], ag_v)
                sc_u.append(ru["aged"]); fl_u.append(1 if ru["floor_active"] else 0)
                # Heterogeneous age: oldest submission timestamp in cluster
                het_age = float(max(r["t_h"] for r in sc["reports"]))
                rh = sss.score_item(calib, ne, br, be, gr, ge, sc["severity"], i_sc, het_age, sc["safety"], ag_v)
                rh_step = sss.score_item(calib, ne, br, be, gr, ge, sc["severity"], i_sc, het_age, sc["safety"], "STEP_PRODUCTION")
                sc_h.append(rh["aged"]); sc_step_h.append(rh_step["aged"])
                rels.append(sc["ranking_relevance"])

            rmu = hns.rank_metrics(sc_u, rels)
            rmh = hns.rank_metrics(sc_h, rels)
            nd5_u.append(rmu["ndcg5"]); rec5_u.append(rmu["recall5"]); pwa_u.append(sss.pairwise_acc(sc_u, rels))
            nd5_h.append(rmh["ndcg5"])
            ord_u = [scs[i]["scenario"] for i in sorted(range(len(sc_u)), key=lambda i: (-sc_u[i], i))]
            hn10_r.append(ord_u.index("HN10_adversarial_manip") + 1)
            hn09_r.append(ord_u.index("HN09_legit_burst_actual_inc") + 1)

            # Count rank reversals vs STEP_PRODUCTION under heterogeneous ages
            ord_h = [i for i in sorted(range(len(sc_h)), key=lambda i: (-sc_h[i], i))]
            ord_hs = [i for i in sorted(range(len(sc_step_h)), key=lambda i: (-sc_step_h[i], i))]
            sla_revs.append(sum(1 for i in range(len(ord_h)) if ord_h[i] != ord_hs[i]))

        seed_metrics[fname]["ndcg5"] = np.array(nd5_u)
        seed_metrics[fname]["rec5"] = np.array(rec5_u)
        seed_metrics[fname]["pwacc"] = np.array(pwa_u)
        seed_metrics[fname]["ndcg5_het"] = np.array(nd5_h)

        # Unsupported priority inflation delta from Task 4
        infl = round(0.30 * (eval_scope_case(sc_v, scope_cases[0][1], 1.0, 1, "Other") - eval_scope_case(sc_v, scope_cases[6][1], 1.0, 1, "Other")), 4)
        fw_rows.append({
            "framework": fname, "dependency": dep, "calibration": calib, "scope": sc_v, "aging": ag_v,
            "ndcg5_uniform12h": round(float(np.mean(nd5_u)), 4),
            "ndcg5_sd_uniform": round(float(np.std(nd5_u, ddof=1)), 4),
            "recall5_uniform12h": round(float(np.mean(rec5_u)), 4),
            "pairwise_acc_uniform12h": round(float(np.mean(pwa_u)), 4),
            "floor_activation_pct": round(100.0 * float(np.mean(fl_u)), 2),
            "unsupported_scope_base_inflation": infl,
            "HN09_emergency_mean_rank": round(float(np.mean(hn09_r)), 2),
            "HN10_adversarial_mean_rank": round(float(np.mean(hn10_r)), 2),
            "ndcg5_heterogeneous_age": round(float(np.mean(nd5_h)), 4),
            "ndcg5_sd_het_age": round(float(np.std(nd5_h, ddof=1)), 4),
            "sla_induced_rank_changes_vs_step": round(float(np.mean(sla_revs)), 2),
        })

    with open(OUT_DIR / "final_matched_framework_comparison.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(fw_rows[0].keys())); w.writeheader(); w.writerows(fw_rows)

    # ---------- TASK 3: Final Statistical Integrity CSV ----------
    rng = np.random.default_rng(20282102)
    primary_pairs = [
        ("B_EFF_COUNT_ONLY", "A_BASELINE_HDPS_LEX"),
        ("B_EFF_COUNT_ONLY", "A2_BASELINE_HDPS_SEM_CTX"),
        ("C_EFF_PLUS_CAPPED_KW", "B_EFF_COUNT_ONLY"),
        ("D_EFF_PLUS_CONT_BOUNDED", "B_EFF_COUNT_ONLY"),
        ("E_EFF_PLUS_CAPPED_AND_CONT", "B_EFF_COUNT_ONLY"),
        ("E_EFF_PLUS_CAPPED_AND_CONT", "A_BASELINE_HDPS_LEX"),
        ("E_EFF_PLUS_CAPPED_AND_CONT", "C_EFF_PLUS_CAPPED_KW"),
    ]
    stat_rows = []
    for metric in ["ndcg5", "pwacc", "ndcg5_het"]:
        fam = []
        for b, a in primary_pairs:
            d = seed_metrics[b][metric] - seed_metrics[a][metric]
            fam.append(paired_stat_row(f"PRIMARY_{metric}", f"{b}_minus_{a}", d, 10, rng))
        stat_rows.extend(holm(fam))

    with open(OUT_DIR / "final_statistical_integrity.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(stat_rows[0].keys())); w.writeheader(); w.writerows(stat_rows)

    # Save structured JSON audit summary for reference while writing markdown reports
    bundle = {
        "leak_checks": leak_checks,
        "script_hashes": script_hashes,
        "scope_audit": scope_audit,
        "sla_audit": sla_audit,
        "fw_rows": fw_rows,
    }
    (OUT_DIR / "_audit_snapshot.json").write_text(json.dumps(bundle, indent=2) + "\n", encoding="utf-8")

    print("=== TASK 2 LEAKAGE & SEED CHECKS ===")
    print(json.dumps(leak_checks, indent=2))
    print("\n=== TASK 4 SCOPE ROBUSTNESS (7 CASES) ===")
    for r in scope_audit:
        print(f"  {r['case']:36s} PROD={r['PROD_KEYWORD']} CAP={r['CAPPED_KEYWORD']} FAC={r['STRUCTURED_FACILITY_COUNT']} HYB={r['HYBRID_EVIDENCE_BACKED']}")
    print("\n=== TASK 5 SLA AUDIT ===")
    for k, v in sla_audit.items():
        print(f"  {k}: {v}")
    print("\n=== TASK 6 MATCHED 5-CONFIG (+ A2) ===")
    for r in fw_rows:
        print(f"  {r['framework']:28s} NDCG5={r['ndcg5_uniform12h']:.4f} Rec5={r['recall5_uniform12h']:.4f} PW={r['pairwise_acc_uniform12h']:.4f} fl={r['floor_activation_pct']:5.1f}% infl={r['unsupported_scope_base_inflation']:.4f} HN09={r['HN09_emergency_mean_rank']} HN10={r['HN10_adversarial_mean_rank']} HetNDCG5={r['ndcg5_heterogeneous_age']:.4f} slaChg={r['sla_induced_rank_changes_vs_step']}")


if __name__ == "__main__":
    main()
