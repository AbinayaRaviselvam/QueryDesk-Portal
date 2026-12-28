"""
QueryDesk HDPS: Centered Historical Calibration (CHC) & Information Preservation Study (Phases 1–8)

- Strictly read-only relative to production scoring, MongoDB, prior outputs, and BASELINE_HDPS.
- Writes exclusively to: querydesk-backend/experiments/results_centered_calibration/
- Reuses exact template-disjoint splits & offline all-MiniLM-L6-v2 embeddings from run_hard_negative_study.py.
- Computes global_raw_mean and global_effective_mean strictly from training history (no test leakage).
- Performs statistical tests strictly at the SEED level (n=30 paired seeds).
"""

from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy import stats

EXP_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(EXP_DIR))

import run_hard_negative_study as hns
import run_context_ranking_audit as cra

OUT_DIR = EXP_DIR / "results_centered_calibration"
OUT_DIR.mkdir(parents=True, exist_ok=True)

PRIOR_K = hns.PRIOR_K
CONFIDENCE_KC = hns.CONFIDENCE_KC
D_MAX = hns.D_MAX
AGING_LAMBDA = hns.AGING_LAMBDA
SAFETY_SCORE_FLOOR = hns.SAFETY_SCORE_FLOOR
AHP_W = dict(hns.AHP_W)
PRIO_SCORES = dict(hns.PRIO_SCORES)
SLA_HOURS = dict(hns.SLA_HOURS)

DEV_SEEDS = hns.DEV_SEEDS
VAL_SEEDS = hns.VAL_SEEDS
TEST_SEEDS = hns.TEST_SEEDS

ALPHAS = [0.0, 0.1, 0.25, 0.5, 0.75, 1.0]

VARIANTS_10 = [
    "RAW_COUNT_ONLY",
    "EFF_COUNT_ONLY",
    "EFF_PLUS_RAW_HIST",
    "EFF_PLUS_RAHC",
    "GEOMETRIC_RAHC",
    "RB_GRAHC",
    "CENTERED_RAW_HIST",
    "CENTERED_EFFECTIVE_HIST",
    "SHRINKAGE_CENTERED_RAW",
    "SHRINKAGE_CENTERED_EFFECTIVE",
]


def calibrate_and_score(
    variant: str,
    n_raw: float,
    n_eff: float,
    b_raw: float,
    b_eff: float,
    global_raw_mean: float,
    global_eff_mean: float,
    priority: str = "Medium",
    i_scope: float = 0.35,
    age_hours: float = 12.0,
    safety: bool = False,
    alpha: float = 0.5,
    lam: float = 2.0,
) -> dict:
    """Exact read-only mirror of QueryDesk HDPS formulas + Centered Historical Calibration (CHC)."""
    n_raw = max(1.0, float(n_raw))
    n_eff = max(1.0, float(n_eff))
    b_raw = max(1e-6, float(b_raw))
    b_eff = max(1e-6, float(b_eff))
    g_raw = max(1e-6, float(global_raw_mean))
    g_eff = max(1e-6, float(global_eff_mean))

    b_centered_raw = b_raw / g_raw
    b_centered_eff = b_eff / g_eff
    b_geo = math.exp((1.0 - alpha) * math.log(b_raw) + alpha * math.log(b_eff))
    n_cal_base = max(1.0, n_eff / b_raw)

    # Note: do NOT silently clamp normalized propensities below 1!
    if variant == "RAW_COUNT_ONLY":
        n_in, b_used, n_cal = n_raw, 1.0, n_raw
    elif variant == "EFF_COUNT_ONLY":
        n_in, b_used, n_cal = n_eff, 1.0, n_eff
    elif variant == "EFF_PLUS_RAW_HIST":
        n_in, b_used, n_cal = n_eff, b_raw, n_cal_base
    elif variant == "EFF_PLUS_RAHC":
        n_in, b_used, n_cal = n_eff, b_eff, max(1.0, n_eff / b_eff)
    elif variant == "GEOMETRIC_RAHC":
        n_in, b_used, n_cal = n_eff, b_geo, max(1.0, n_eff / b_geo)
    elif variant == "RB_GRAHC":
        n_in, b_used = n_eff, b_geo
        n_cal = max(1.0, min(max(1.0, n_eff / b_geo), lam * n_cal_base))
    elif variant == "CENTERED_RAW_HIST":
        n_in, b_used, n_cal = n_eff, b_centered_raw, max(1.0, n_eff / b_centered_raw)
    elif variant == "CENTERED_EFFECTIVE_HIST":
        n_in, b_used, n_cal = n_eff, b_centered_eff, max(1.0, n_eff / b_centered_eff)
    elif variant == "SHRINKAGE_CENTERED_RAW":
        b_shrink = 1.0 if alpha == 0.0 else math.exp(alpha * math.log(max(1e-6, b_centered_raw)))
        n_in, b_used, n_cal = n_eff, b_shrink, max(1.0, n_eff / b_shrink)
    elif variant == "SHRINKAGE_CENTERED_EFFECTIVE":
        b_shrink_eff = 1.0 if alpha == 0.0 else math.exp(alpha * math.log(max(1e-6, b_centered_eff)))
        n_in, b_used, n_cal = n_eff, b_shrink_eff, max(1.0, n_eff / b_shrink_eff)
    else:
        raise ValueError(f"Unknown variant: {variant}")

    ratio = n_in / b_used
    floor_active = ratio <= 1.0 + 1e-12
    i_crowd = min(1.0, max(0.0, math.log2(n_cal) / math.log2(D_MAX)))
    conf = n_in / (n_in + CONFIDENCE_KC)
    impact = 1.0 - (1.0 - i_scope) * (1.0 - conf * i_crowd)
    p = PRIO_SCORES.get(priority, 0.5)
    base = AHP_W["severity"] * p + AHP_W["urgency"] * p + AHP_W["impact"] * impact
    if safety:
        base = max(base, SAFETY_SCORE_FLOOR)
    level = "Critical" if safety else hns.level_from_score(base)
    sla = SLA_HOURS[level]
    aging = AGING_LAMBDA * (max(0.0, age_hours) / sla)
    aged = base + aging
    return {
        "n_raw": n_raw, "n_eff": n_eff, "b_used": b_used,
        "b_centered_raw": b_centered_raw, "b_centered_eff": b_centered_eff,
        "b_below_1": b_used < 1.0 - 1e-12,
        "n_cal": n_cal, "amp_ratio": n_cal / n_eff,
        "exceeds_n_raw": n_cal > n_raw + 1e-12,
        "floor_active": floor_active, "i_crowd": i_crowd,
        "conf": conf, "impact": impact, "base": base,
        "level": level, "aging": aging, "aged": aged,
    }


def build_hist_with_globals(seed: int, contam_level: float = 1.0, prior_k: float = PRIOR_K) -> tuple[dict, float, float]:
    """Build strictly training-side historical stats + global means (chronological, no self-inclusion)."""
    rng = np.random.default_rng(seed)

    def mk(n_lo, n_hi, r_lo, r_hi, m):
        ns = rng.integers(n_lo, n_hi + 1, size=m)
        rs = rng.uniform(r_lo, r_hi, size=m)
        return ns, ns / (1.0 + (ns - 1.0) * rs)

    h_n, h_e = mk(3, 6, 0.02, 0.08, 6)   # Hostel Block A clean
    l_n, l_e = mk(2, 5, 0.02, 0.08, 5)   # Lab Complex clean
    t_n, t_e = mk(2, 3, 0.02, 0.06, 4)   # Transport low-volume
    # Mess Hall contaminated scaled by contam_level
    n_c = int(round(6 * contam_level))
    m_ns, m_es = [], []
    for i in range(6):
        if i < n_c:
            n = int(rng.integers(12, 21))
            r = float(rng.uniform(0.80, 0.94))
        else:
            n = int(rng.integers(3, 6))
            r = float(rng.uniform(0.02, 0.08))
        m_ns.append(n)
        m_es.append(n / (1.0 + (n - 1.0) * r))
    m_n, m_e = np.array(m_ns), np.array(m_es)

    all_n = np.concatenate([h_n, l_n, t_n, m_n])
    all_e = np.concatenate([h_e, l_e, t_e, m_e])
    g_raw, g_eff = float(all_n.mean()), float(all_e.mean())

    def shrink(ns, es):
        mg = len(ns)
        return (
            (mg * float(ns.mean()) + prior_k * g_raw) / (mg + prior_k),
            (mg * float(es.mean()) + prior_k * g_eff) / (mg + prior_k),
        )

    group_bg = {
        "Hostel Block A": shrink(h_n, h_e),
        "Lab Complex": shrink(l_n, l_e),
        "Transport": shrink(t_n, t_e),
        "Mess Hall": shrink(m_n, m_e),
        "ColdStart": (g_raw, g_eff),
    }
    return group_bg, g_raw, g_eff


def run_unit_tests() -> None:
    # 1. alpha=0 reproduces EFF_COUNT_ONLY exactly
    r0_raw = calibrate_and_score("SHRINKAGE_CENTERED_RAW", 10, 6.0, 12.0, 2.0, 5.0, 2.5, alpha=0.0)
    r0_eff = calibrate_and_score("SHRINKAGE_CENTERED_EFFECTIVE", 10, 6.0, 12.0, 2.0, 5.0, 2.5, alpha=0.0)
    r_eco = calibrate_and_score("EFF_COUNT_ONLY", 10, 6.0, 12.0, 2.0, 5.0, 2.5)
    assert abs(r0_raw["n_cal"] - r_eco["n_cal"]) < 1e-9, "alpha=0 raw != EFF_COUNT_ONLY"
    assert abs(r0_eff["n_cal"] - r_eco["n_cal"]) < 1e-9, "alpha=0 eff != EFF_COUNT_ONLY"

    # 2. alpha=1 reproduces CENTERED_* exactly
    r1_raw = calibrate_and_score("SHRINKAGE_CENTERED_RAW", 10, 6.0, 12.0, 2.0, 5.0, 2.5, alpha=1.0)
    rc_raw = calibrate_and_score("CENTERED_RAW_HIST", 10, 6.0, 12.0, 2.0, 5.0, 2.5)
    assert abs(r1_raw["n_cal"] - rc_raw["n_cal"]) < 1e-9, "alpha=1 raw != CENTERED_RAW_HIST"

    # 3. Cold-start group (b_g == global_mean) yields b_centered == 1.0 -> n_cal == n_eff!
    rc_cs = calibrate_and_score("CENTERED_RAW_HIST", 8, 5.0, 4.0, 2.0, 4.0, 2.0)
    assert abs(rc_cs["b_used"] - 1.0) < 1e-9 and abs(rc_cs["n_cal"] - 5.0) < 1e-9, "cold-start != n_eff"

    # 4. Monotonicity in n_eff
    prev = 0.0
    for ne in [1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0]:
        r = calibrate_and_score("SHRINKAGE_CENTERED_EFFECTIVE", 20, ne, 6.0, 3.0, 5.0, 2.5, alpha=0.5)
        assert r["n_cal"] >= prev - 1e-12, "monotonicity violated"
        prev = r["n_cal"]

    # 5. Single report never exceeds 1 when b_centered >= 1, CAN exceed 1 when b_centered < 1 (explicitly audited!)
    rs_hi = calibrate_and_score("CENTERED_RAW_HIST", 1, 1.0, 6.0, 3.0, 3.0, 2.0)
    assert rs_hi["n_cal"] == 1.0
    rs_lo = calibrate_and_score("CENTERED_RAW_HIST", 1, 1.0, 1.5, 1.2, 3.0, 2.0)
    assert rs_lo["n_cal"] == 2.0 and rs_lo["exceeds_n_raw"] is True and rs_lo["b_below_1"] is True

    print("Unit tests passed: 5/5 mathematical invariant assertions OK.")


def pairwise_order_stats(neffs: list[float], ncals: list[float]) -> tuple[float, float]:
    preserved = reversed_ = total = 0
    for i in range(len(neffs)):
        for j in range(i + 1, len(neffs)):
            if abs(neffs[i] - neffs[j]) < 1e-9:
                continue
            total += 1
            if (neffs[i] > neffs[j] and ncals[i] > ncals[j]) or (neffs[j] > neffs[i] and ncals[j] > ncals[i]):
                preserved += 1
            elif (neffs[i] > neffs[j] and ncals[i] < ncals[j]) or (neffs[j] > neffs[i] and ncals[j] < ncals[i]):
                reversed_ += 1
    return (preserved / total if total else 1.0), (reversed_ / total if total else 0.0)


def pairwise_acc(scores: list[float], rels: list[int]) -> float:
    c = t = 0
    for i in range(len(scores)):
        for j in range(i + 1, len(scores)):
            if rels[i] == rels[j]:
                continue
            t += 1
            if (rels[i] > rels[j] and scores[i] > scores[j]) or (rels[j] > rels[i] and scores[j] > scores[i]):
                c += 1
            elif abs(scores[i] - scores[j]) <= 1e-12:
                c += 0.5
    return c / t if t else 1.0


def seed_stats(diffs: np.ndarray, rng: np.random.Generator) -> dict:
    n = len(diffs)
    m = float(np.mean(diffs))
    unique_vals = len(set(round(float(x), 9) for x in diffs))
    exact_ties = int(np.sum(np.abs(diffs) <= 1e-12))
    idx = rng.integers(0, n, size=(5000, n))
    bm = diffs[idx].mean(axis=1)
    blo, bhi = float(np.percentile(bm, 2.5)), float(np.percentile(bm, 97.5))
    nz = diffs[np.abs(diffs) > 1e-12]
    if len(nz) == 0:
        w, p, r_rb = 0.0, 1.0, 0.0
    else:
        res = stats.wilcoxon(nz, zero_method="wilcox", alternative="two-sided", method="auto")
        w, p = float(res.statistic), float(res.pvalue)
        r_rb = 1.0 - (2.0 * w) / (len(nz) * (len(nz) + 1) / 2.0)
    return {
        "n_seeds": n, "unique_outcomes": unique_vals, "exact_ties": exact_ties,
        "degenerate_identical": len(nz) == 0,
        "mean_diff": round(m, 6), "boot_ci95_low": round(blo, 6), "boot_ci95_high": round(bhi, 6),
        "wilcoxon_W": round(w, 4), "p_raw": p, "rank_biserial_r": round(r_rb, 4),
    }


def holm(rows: list[dict]) -> list[dict]:
    order = sorted(range(len(rows)), key=lambda i: rows[i]["p_raw"])
    m, run = len(rows), 0.0
    adj = [1.0] * m
    for k, i in enumerate(order):
        run = max(run, min(1.0, rows[i]["p_raw"] * (m - k)))
        adj[i] = run
    return [{**r, "p_raw": float(f"{r['p_raw']:.4e}"), "p_holm": float(f"{adj[i]:.4e}")} for i, r in enumerate(rows)]


def render_line_svg(title, subtitle, x_label, y_label, xs, series, width=900, height=420):
    return hns.render_line_svg(title, subtitle, x_label, y_label, xs, series, width, height)


def main():
    run_unit_tests()

    # Load offline embeddings once
    all_texts = sorted({t for sp in hns.TEMPLATES.values() for bank in sp.values() for t in bank})
    _, emb_map, _ = hns.load_model_and_embed(all_texts)

    # ---------- PHASE 2: Controlled Factorial Mathematical Invariants ----------
    inv_rows = []
    fact_n_raw = [1, 2, 3, 5, 10, 20, 40]
    fact_n_eff = [1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0]
    fact_b_raw = [1, 2, 3, 5, 10, 20]
    fact_g_raw = [1, 2, 3, 5, 10]
    fact_alphas = [0.0, 0.25, 0.5, 0.75, 1.0]
    # Subsample historical sample sizes [0,1,3,10,30,100] with empirical Bayes shrinkage k=5
    fact_m = [0, 1, 3, 10, 30, 100]

    for variant in VARIANTS_10:
        alphas_to_test = fact_alphas if "SHRINKAGE" in variant else [0.5]
        for alpha in alphas_to_test:
            floors = below1 = ex_raw = single_amp = mono_ok = mono_tot = 0
            amps, comps = [], []
            max_ncal = 0.0
            total = 0
            for nr in fact_n_raw:
                valid_ne = [ne for ne in fact_n_eff if ne <= nr + 1e-9]
                for br in fact_b_raw:
                    for gr in fact_g_raw:
                        for m_g in fact_m:
                            b_shrunk_raw = gr if m_g == 0 else (m_g * br + PRIOR_K * gr) / (m_g + PRIOR_K)
                            b_eff = max(1.0, 0.65 * b_shrunk_raw)
                            g_eff = max(1.0, 0.65 * gr)
                            prev_nc = -1.0
                            for ne in valid_ne:
                                r = calibrate_and_score(variant, nr, ne, b_shrunk_raw, b_eff, gr, g_eff, alpha=alpha)
                                total += 1
                                if r["floor_active"]: floors += 1
                                if r["b_below_1"]: below1 += 1
                                if r["exceeds_n_raw"]: ex_raw += 1
                                if nr == 1 and r["n_cal"] > 1.0 + 1e-9: single_amp += 1
                                if r["amp_ratio"] > 1.0 + 1e-9: amps.append(r["amp_ratio"])
                                if r["amp_ratio"] < 1.0 - 1e-9: comps.append(r["amp_ratio"])
                                max_ncal = max(max_ncal, r["n_cal"])
                                if prev_nc >= 0:
                                    mono_tot += 1
                                    if r["n_cal"] >= prev_nc - 1e-12: mono_ok += 1
                                prev_nc = r["n_cal"]
            inv_rows.append({
                "variant": variant, "alpha": alpha, "total_evals": total,
                "floor_activation_pct": round(100 * floors / total, 2),
                "propensity_below_1_pct": round(100 * below1 / total, 2),
                "exceeds_n_raw_pct": round(100 * ex_raw / total, 2),
                "single_report_amp_count": single_amp,
                "monotonic_pct": round(100 * mono_ok / max(1, mono_tot), 2),
                "mean_amplification_ratio": round(float(np.mean(amps)), 4) if amps else 1.0,
                "mean_compression_ratio": round(float(np.mean(comps)), 4) if comps else 1.0,
                "max_n_cal": round(max_ncal, 4),
            })
    with open(OUT_DIR / "calibration_invariants.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(inv_rows[0].keys())); w.writeheader(); w.writerows(inv_rows)

    # ---------- PHASE 3: Information Preservation Analysis ----------
    # Evaluate across low, medium, high dependency clusters with mixed groups
    info_rows = []
    dep_profiles = [("low", [1.0, 2.0, 3.0, 4.5, 6.0, 8.5, 12.0, 16.0]),
                    ("medium", [1.0, 1.4, 2.0, 2.8, 3.6, 5.0, 6.5, 8.0]),
                    ("high", [1.0, 1.05, 1.15, 1.3, 1.5, 1.8, 2.1, 2.5])]
    test_groups = [(3.0, 2.0), (5.0, 2.8), (10.0, 2.2)]  # (b_raw, b_eff) across avg, high, burst groups
    g_raw_ref, g_eff_ref = 6.0, 2.33

    for dep_name, ne_list in dep_profiles:
        for variant in VARIANTS_10:
            neffs, ncals, crowds, scores, floored = [], [], [], [], 0
            for ne in ne_list:
                for br, be in test_groups:
                    r = calibrate_and_score(variant, max(ne, math.ceil(ne * 1.2)), ne, br, be, g_raw_ref, g_eff_ref, alpha=0.5)
                    neffs.append(ne); ncals.append(r["n_cal"]); crowds.append(r["i_crowd"]); scores.append(r["aged"])
                    if r["floor_active"]: floored += 1
            sp = float(stats.spearmanr(neffs, ncals).statistic) if len(set(ncals)) > 1 else 0.0
            kd = float(stats.kendalltau(neffs, ncals).statistic) if len(set(ncals)) > 1 else 0.0
            pres, rev = pairwise_order_stats(neffs, ncals)
            info_rows.append({
                "dep_level": dep_name, "variant": variant,
                "spearman_neff_ncal": round(sp, 4) if math.isfinite(sp) else 0.0,
                "kendall_neff_ncal": round(kd, 4) if math.isfinite(kd) else 0.0,
                "distinct_ncals": len(set(round(x, 4) for x in ncals)),
                "floor_collapse_pct": round(100 * floored / len(ncals), 2),
                "pairwise_preserved_pct": round(100 * pres, 2),
                "pairwise_reversed_pct": round(100 * rev, 2),
                "crowd_impact_var": round(float(np.var(crowds)), 6),
                "final_score_var": round(float(np.var(scores)), 6),
            })
    with open(OUT_DIR / "calibration_information_preservation.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(info_rows[0].keys())); w.writeheader(); w.writerows(info_rows)

    # ---------- PHASE 6a: Select alpha strictly on DEV seeds ----------
    dev_data = [(s, *build_hist_with_globals(s), hns.build_hard_negative_dataset("dev", s)[1]) for s in DEV_SEEDS]
    test_data = [(s, *build_hist_with_globals(s), hns.build_hard_negative_dataset("test", s)[1]) for s in TEST_SEEDS]

    alpha_rows = []
    best_alpha_raw, best_obj_raw = 0.0, -1e9
    best_alpha_eff, best_obj_eff = 0.0, -1e9

    for variant in ["SHRINKAGE_CENTERED_RAW", "SHRINKAGE_CENTERED_EFFECTIVE"]:
        for alpha in ALPHAS:
            dev_ndcg, test_ndcg, test_fl, test_sp = [], [], [], []
            for s, (gbg, gr, ge), scs in [(x[0], (x[1], x[2], x[3]), x[4]) for x in dev_data]:
                scores, rels = [], []
                for sc in scs:
                    _, neff, _ = cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")
                    br, be = gbg[sc["location"]]
                    r = calibrate_and_score(variant, len(sc["reports"]), neff, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"], alpha=alpha)
                    scores.append(r["aged"]); rels.append(sc["ranking_relevance"])
                dev_ndcg.append(hns.rank_metrics(scores, rels)["ndcg5"])
            for s, (gbg, gr, ge), scs in [(x[0], (x[1], x[2], x[3]), x[4]) for x in test_data]:
                scores, rels, nes, ncs = [], [], [], []
                for sc in scs:
                    _, neff, _ = cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")
                    br, be = gbg[sc["location"]]
                    r = calibrate_and_score(variant, len(sc["reports"]), neff, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"], alpha=alpha)
                    scores.append(r["aged"]); rels.append(sc["ranking_relevance"]); nes.append(neff); ncs.append(r["n_cal"])
                    test_fl.append(1 if r["floor_active"] else 0)
                test_ndcg.append(hns.rank_metrics(scores, rels)["ndcg5"])
                sp = float(stats.spearmanr(nes, ncs).statistic) if len(set(ncs)) > 1 else 0.0
                test_sp.append(sp if math.isfinite(sp) else 0.0)
            dm = float(np.mean(dev_ndcg))
            if variant == "SHRINKAGE_CENTERED_RAW" and dm > best_obj_raw:
                best_obj_raw, best_alpha_raw = dm, alpha
            if variant == "SHRINKAGE_CENTERED_EFFECTIVE" and dm > best_obj_eff:
                best_obj_eff, best_alpha_eff = dm, alpha
            alpha_rows.append({
                "variant": variant, "alpha": alpha,
                "dev_ndcg5": round(dm, 4), "test_ndcg5": round(float(np.mean(test_ndcg)), 4),
                "test_floor_pct": round(100 * float(np.mean(test_fl)), 2),
                "test_info_spearman": round(float(np.mean(test_sp)), 4),
            })
    with open(OUT_DIR / "calibration_alpha_sensitivity.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(alpha_rows[0].keys())); w.writeheader(); w.writerows(alpha_rows)

    # ---------- PHASE 4: End-to-End Ranking Evaluation (10 Variants x 6 Estimators) ----------
    ESTS = ["lexical_only", "semantic_only", "semantic_plus_location", "semantic_plus_location_subunit", "existing_context_aware", "oracle"]
    rank_rows = []
    seed_ndcg5 = {}

    for est in ESTS:
        # Cache EFF_COUNT_ONLY and BASELINE ranks per seed for rank-change counting
        eco_ranks = {}
        base_ranks = {}
        for s, gbg, gr, ge, scs in test_data:
            for ref_v, store in [("EFF_COUNT_ONLY", eco_ranks), ("EFF_PLUS_RAW_HIST", base_ranks)]:
                sc_list = []
                for idx, sc in enumerate(scs):
                    ne = float(sc["true_independent_count"]) if est == "oracle" else cra.eval_cluster_pairs(sc, emb_map, est)[1]
                    br, be = gbg[sc["location"]]
                    sc_list.append((idx, calibrate_and_score(ref_v, len(sc["reports"]), ne, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"])["aged"]))
                store[s] = [x[0] for x in sorted(sc_list, key=lambda z: (-z[1], z[0]))]

        for variant in VARIANTS_10:
            a_use = best_alpha_raw if variant == "SHRINKAGE_CENTERED_RAW" else (best_alpha_eff if variant == "SHRINKAGE_CENTERED_EFFECTIVE" else 0.5)
            nd5s, nd10s, rec5s, pwas, sp_list, fls, chg_eco, chg_base = [], [], [], [], [], [], [], []
            for s, gbg, gr, ge, scs in test_data:
                scores, rels, raw_idx_score = [], [], []
                for idx, sc in enumerate(scs):
                    ne = float(sc["true_independent_count"]) if est == "oracle" else cra.eval_cluster_pairs(sc, emb_map, est)[1]
                    br, be = gbg[sc["location"]]
                    r = calibrate_and_score(variant, len(sc["reports"]), ne, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"], alpha=a_use)
                    scores.append(r["aged"]); rels.append(sc["ranking_relevance"]); raw_idx_score.append((idx, r["aged"]))
                    fls.append(1 if r["floor_active"] else 0)
                rm = hns.rank_metrics(scores, rels)
                nd5s.append(rm["ndcg5"]); nd10s.append(rm["ndcg10"]); rec5s.append(rm["recall5"]); pwas.append(pairwise_acc(scores, rels))
                sp = float(stats.spearmanr(scores, rels).statistic)
                sp_list.append(sp if math.isfinite(sp) else 0.0)
                cur_ord = [x[0] for x in sorted(raw_idx_score, key=lambda z: (-z[1], z[0]))]
                chg_eco.append(sum(1 for i in range(len(cur_ord)) if cur_ord[i] != eco_ranks[s][i]))
                chg_base.append(sum(1 for i in range(len(cur_ord)) if cur_ord[i] != base_ranks[s][i]))
            seed_ndcg5[(est, variant)] = np.array(nd5s)
            rank_rows.append({
                "estimator": est, "variant": variant, "alpha_used": a_use,
                "ndcg5_mean": round(float(np.mean(nd5s)), 4), "ndcg10_mean": round(float(np.mean(nd10s)), 4),
                "recall5_mean": round(float(np.mean(rec5s)), 4), "pairwise_acc": round(float(np.mean(pwas)), 4),
                "spearman_rel": round(float(np.mean(sp_list)), 4),
                "floor_pct": round(100 * float(np.mean(fls)), 2),
                "mean_rank_chg_vs_eco": round(float(np.mean(chg_eco)), 2),
                "mean_rank_chg_vs_base": round(float(np.mean(chg_base)), 2),
            })
    with open(OUT_DIR / "centered_calibration_ranking.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rank_rows[0].keys())); w.writeheader(); w.writerows(rank_rows)

    # ---------- PHASE 5: Fairness & Overcorrection Stress Test ----------
    # Hold true severity=Medium, scope=0.35, age=12h, n_eff=4.0 (AND single-report n_eff=1.0) constant across 7 reporting profiles!
    profiles = [
        ("average_group", 5.0, 2.5, 4.0, 5),
        ("high_reporting_group", 12.0, 6.0, 4.0, 5),
        ("low_reporting_group", 1.5, 1.2, 4.0, 5),
        ("high_dup_burst_group", 16.0, 1.3, 4.0, 5),
        ("low_rep_severe_inc", 1.5, 1.2, 4.0, 5),  # evaluated at High severity below
        ("cold_start_group", 5.0, 2.5, 4.0, 5),
        ("sparse_history_group", 2.0, 1.5, 1.0, 1),  # single-report overamplification stress check!
    ]
    g_raw_st, g_eff_st = 5.0, 2.5
    fair_rows = []
    for pname, br, be, ne, nr in profiles:
        prio = "High" if pname == "low_rep_severe_inc" else "Medium"
        for variant in ["EFF_COUNT_ONLY", "EFF_PLUS_RAW_HIST", "EFF_PLUS_RAHC", "CENTERED_RAW_HIST", "CENTERED_EFFECTIVE_HIST", "SHRINKAGE_CENTERED_RAW", "SHRINKAGE_CENTERED_EFFECTIVE"]:
            r = calibrate_and_score(variant, nr, ne, br, be, g_raw_st, g_eff_st, priority=prio, alpha=0.5)
            fair_rows.append({
                "profile": pname, "priority": prio, "n_raw": nr, "n_eff": ne, "b_raw": br, "b_eff": be,
                "variant": variant, "b_used": round(r["b_used"], 4), "n_cal": round(r["n_cal"], 4),
                "amp_ratio": round(r["amp_ratio"], 4), "exceeds_n_raw": r["exceeds_n_raw"],
                "floor_active": r["floor_active"], "aged_score": round(r["aged"], 4),
            })
    with open(OUT_DIR / "calibration_fairness_stress_test.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(fair_rows[0].keys())); w.writeheader(); w.writerows(fair_rows)

    # ---------- PHASE 7: Robustness & Sensitivity (Separated Calibration vs Subunit) ----------
    rob_rows = []
    # 7a. Calibration shrinkage k & contamination sweep
    for k_val in [1, 3, 5, 10, 20]:
        nd = []
        for s in TEST_SEEDS:
            gbg, gr, ge = build_hist_with_globals(s, contam_level=1.0, prior_k=k_val)
            scs = hns.build_hard_negative_dataset("test", s)[1]
            scores, rels = [], []
            for sc in scs:
                _, ne, _ = cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")
                br, be = gbg[sc["location"]]
                scores.append(calibrate_and_score("SHRINKAGE_CENTERED_EFFECTIVE", len(sc["reports"]), ne, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"], alpha=0.5)["aged"])
                rels.append(sc["ranking_relevance"])
            nd.append(hns.rank_metrics(scores, rels)["ndcg5"])
        rob_rows.append({"axis": "calibration_prior_k", "setting": f"k={k_val}", "metric": "NDCG@5", "value": round(float(np.mean(nd)), 4)})

    for c_lvl in [0.0, 0.5, 1.0]:
        nd = []
        for s in TEST_SEEDS:
            gbg, gr, ge = build_hist_with_globals(s, contam_level=c_lvl, prior_k=PRIOR_K)
            scs = hns.build_hard_negative_dataset("test", s)[1]
            scores, rels = [], []
            for sc in scs:
                _, ne, _ = cra.eval_cluster_pairs(sc, emb_map, "semantic_plus_location_subunit")
                br, be = gbg[sc["location"]]
                scores.append(calibrate_and_score("CENTERED_EFFECTIVE_HIST", len(sc["reports"]), ne, br, be, gr, ge, sc["severity"], sc["scope"], 12.0, sc["safety"])["aged"])
                rels.append(sc["ranking_relevance"])
            nd.append(hns.rank_metrics(scores, rels)["ndcg5"])
        rob_rows.append({"axis": "calibration_contam_level", "setting": f"contam={int(c_lvl*100)}%", "metric": "NDCG@5", "value": round(float(np.mean(nd)), 4)})

    # 7b. Subunit noise sweep (10%, 20%, 30%, 50%) — kept SEPARATE from calibration axis
    for noise_p in [0.0, 0.10, 0.20, 0.30, 0.50]:
        hn06_fps = []
        all_f1_num = all_f1_den = 0
        for s, _, _, _, scs in test_data:
            rn = np.random.default_rng(s + 900)
            for sc in scs:
                reps = sc["reports"]
                for a in range(len(reps)):
                    for b in range(a + 1, len(reps)):
                        ra, rb = reps[a], reps[b]
                        sem = float(np.clip(np.dot(emb_map[ra["text"]], emb_map[rb["text"]]), 0.0, 1.0))
                        loc_f = 1.0 if ra["location"] == rb["location"] else 0.25
                        ua, ub = hns.extract_unit_token(ra["text"]), hns.extract_unit_token(rb["text"])
                        diff_u = bool(ua and ub and ua != ub)
                        if rn.random() < noise_p:
                            diff_u = not diff_u
                        pred = 1 if (sem * loc_f * (0.20 if diff_u else 1.0)) >= 0.32 else 0
                        y = 1 if (ra["dep"] == 1 and rb["dep"] == 1) else 0
                        if sc["scenario"] == "HN06_same_loc_similar_diff_inc":
                            hn06_fps.append(pred)
                        if pred == 1 and y == 1: all_f1_num += 2
                        if pred == 1 or y == 1: all_f1_den += (pred + y)
        rob_rows.append({"axis": "subunit_noise_f1", "setting": f"noise={int(noise_p*100)}%", "metric": "F1", "value": round(all_f1_num / max(1, all_f1_den), 4)})
        rob_rows.append({"axis": "subunit_noise_hn06_fpr", "setting": f"noise={int(noise_p*100)}%", "metric": "HN06_FPR", "value": round(float(np.mean(hn06_fps)), 4)})

    with open(OUT_DIR / "calibration_robustness.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rob_rows[0].keys())); w.writeheader(); w.writerows(rob_rows)

    # ---------- PHASE 6b: Seed-Level Statistical Comparisons ----------
    rng_st = np.random.default_rng(20289999)
    stat_rows = []
    for est in ["semantic_plus_location_subunit", "oracle"]:
        fam = []
        for new_v in ["CENTERED_RAW_HIST", "CENTERED_EFFECTIVE_HIST", "SHRINKAGE_CENTERED_RAW", "SHRINKAGE_CENTERED_EFFECTIVE"]:
            for ref_v in ["EFF_PLUS_RAW_HIST", "EFF_COUNT_ONLY", "EFF_PLUS_RAHC", "RB_GRAHC"]:
                d = seed_ndcg5[(est, new_v)] - seed_ndcg5[(est, ref_v)]
                fam.append({"estimator": est, "comparison": f"{new_v}_minus_{ref_v}", **seed_stats(d, rng_st)})
        stat_rows.extend(holm(fam))
    with open(OUT_DIR / "calibration_statistical_comparisons.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(stat_rows[0].keys())); w.writeheader(); w.writerows(stat_rows)

    # ---------- 7 Valid XML SVG Graphs ----------
    # 1. Floor activation by calibration method (factorial mean)
    inv_single = [next(r for r in inv_rows if r["variant"] == v and r["alpha"] == (0.5 if "SHRINKAGE" in v else 0.5)) for v in VARIANTS_10]
    (OUT_DIR / "plot1_floor_activation_by_method.svg").write_text(
        hns.render_bar_svg("Plot 1: Floor Activation Rate Across All 10 Calibration Variants",
                           "Controlled factorial invariant sweep (SHRINKAGE shown at alpha = 0.5).", "Floor Active (%)",
                           [v.replace("SHRINKAGE_", "SH_").replace("CENTERED_", "CTR_")[:13] for v in VARIANTS_10],
                           [{"name": "Floor Active (%)", "color": "#dc2626", "values": [r["floor_activation_pct"] for r in inv_single]}], y_max=105.0),
        encoding="utf-8"
    )
    # 2. Effective count vs calibrated count (high-reporting group b_raw=10, g_raw=5)
    ne_grid = [1.0, 2.0, 3.0, 5.0, 8.0, 12.0, 16.0, 20.0]
    (OUT_DIR / "plot2_neff_vs_ncal.svg").write_text(
        render_line_svg("Plot 2: Effective Count (n_eff) vs Calibrated Count (n_cal)",
                        "Above-average group (b_raw=10, g_raw=5, b_eff=3, g_eff=2.5); CHC avoids excessive floor.", "Effective Count n_eff", "Calibrated Count n_cal", ne_grid, [
                            {"name": "EFF_COUNT_ONLY", "color": "#64748b", "dash": "4,3", "values": [calibrate_and_score("EFF_COUNT_ONLY", 20, ne, 10, 3, 5, 2.5)["n_cal"] for ne in ne_grid]},
                            {"name": "BASELINE (n_eff/10)", "color": "#dc2626", "values": [calibrate_and_score("EFF_PLUS_RAW_HIST", 20, ne, 10, 3, 5, 2.5)["n_cal"] for ne in ne_grid]},
                            {"name": "CTR_RAW (n_eff/2)", "color": "#f59e0b", "values": [calibrate_and_score("CENTERED_RAW_HIST", 20, ne, 10, 3, 5, 2.5)["n_cal"] for ne in ne_grid]},
                            {"name": "SH_CTR_EFF (a=0.5)", "color": "#0f766e", "values": [calibrate_and_score("SHRINKAGE_CENTERED_EFFECTIVE", 20, ne, 10, 3, 5, 2.5, alpha=0.5)["n_cal"] for ne in ne_grid]},
                        ]), encoding="utf-8"
    )
    # 3. Alpha vs information preservation (Spearman)
    (OUT_DIR / "plot3_alpha_vs_info_preservation.svg").write_text(
        render_line_svg("Plot 3: Alpha vs Information Preservation (Spearman ρ(n_eff, n_cal))",
                        "Template-disjoint TEST split (n=30 seeds, sem+loc+subunit).", "Shrinkage Alpha", "Mean Spearman ρ(n_eff, n_cal)", ALPHAS, [
                            {"name": "SH_CTR_RAW", "color": "#f59e0b", "values": [next(r["test_info_spearman"] for r in alpha_rows if r["variant"] == "SHRINKAGE_CENTERED_RAW" and r["alpha"] == a) for a in ALPHAS]},
                            {"name": "SH_CTR_EFF", "color": "#0f766e", "values": [next(r["test_info_spearman"] for r in alpha_rows if r["variant"] == "SHRINKAGE_CENTERED_EFFECTIVE" and r["alpha"] == a) for a in ALPHAS]},
                        ]), encoding="utf-8"
    )
    # 4. Alpha vs NDCG@5 (Test)
    (OUT_DIR / "plot4_alpha_vs_ndcg5.svg").write_text(
        render_line_svg("Plot 4: Alpha vs Test NDCG@5 (Sem+Loc+Unit, n=30 Seeds)",
                        "Alpha = 0 equals EFF_COUNT_ONLY; increasing alpha applies centered group correction.", "Shrinkage Alpha", "Mean Test NDCG@5", ALPHAS, [
                            {"name": "SH_CTR_RAW", "color": "#f59e0b", "values": [next(r["test_ndcg5"] for r in alpha_rows if r["variant"] == "SHRINKAGE_CENTERED_RAW" and r["alpha"] == a) for a in ALPHAS]},
                            {"name": "SH_CTR_EFF", "color": "#0f766e", "values": [next(r["test_ndcg5"] for r in alpha_rows if r["variant"] == "SHRINKAGE_CENTERED_EFFECTIVE" and r["alpha"] == a) for a in ALPHAS]},
                        ]), encoding="utf-8"
    )
    # 5. Reporting-intensity correction vs amplification (profiles)
    prof_names = ["average_group", "high_reporting_group", "low_reporting_group", "high_dup_burst_group"]
    (OUT_DIR / "plot5_correction_vs_amplification.svg").write_text(
        hns.render_bar_svg("Plot 5: Amplification Ratio (n_cal / n_eff) Across Reporting-Intensity Profiles",
                           "Values > 1 indicate upward amplification on low-reporting groups; < 1 = compression.", "n_cal / n_eff",
                           [p.replace("_group", "") for p in prof_names],
                           [
                               {"name": "BASELINE", "color": "#dc2626", "values": [next(r["amp_ratio"] for r in fair_rows if r["profile"] == p and r["variant"] == "EFF_PLUS_RAW_HIST") for p in prof_names]},
                               {"name": "CTR_RAW", "color": "#f59e0b", "values": [next(r["amp_ratio"] for r in fair_rows if r["profile"] == p and r["variant"] == "CENTERED_RAW_HIST") for p in prof_names]},
                               {"name": "CTR_EFF", "color": "#0ea5e9", "values": [next(r["amp_ratio"] for r in fair_rows if r["profile"] == p and r["variant"] == "CENTERED_EFFECTIVE_HIST") for p in prof_names]},
                               {"name": "SH_CTR_EFF", "color": "#0f766e", "values": [next(r["amp_ratio"] for r in fair_rows if r["profile"] == p and r["variant"] == "SHRINKAGE_CENTERED_EFFECTIVE") for p in prof_names]},
                           ], y_max=3.6), encoding="utf-8"
    )
    # 6. Ranking performance across dependency estimators
    (OUT_DIR / "plot6_ranking_across_estimators.svg").write_text(
        hns.render_bar_svg("Plot 6: Test NDCG@5 Across Dependency Estimators (n=30 Seeds)",
                           "Comparing BASELINE, EFF_COUNT_ONLY, CTR_EFF, and SH_CTR_EFF.", "NDCG@5",
                           [e.replace("semantic", "sem")[:14] for e in ESTS],
                           [
                               {"name": "BASELINE", "color": "#dc2626", "values": [next(r["ndcg5_mean"] for r in rank_rows if r["estimator"] == e and r["variant"] == "EFF_PLUS_RAW_HIST") for e in ESTS]},
                               {"name": "EFF_COUNT_ONLY", "color": "#64748b", "values": [next(r["ndcg5_mean"] for r in rank_rows if r["estimator"] == e and r["variant"] == "EFF_COUNT_ONLY") for e in ESTS]},
                               {"name": "CTR_EFF", "color": "#0ea5e9", "values": [next(r["ndcg5_mean"] for r in rank_rows if r["estimator"] == e and r["variant"] == "CENTERED_EFFECTIVE_HIST") for e in ESTS]},
                               {"name": "SH_CTR_EFF", "color": "#0f766e", "values": [next(r["ndcg5_mean"] for r in rank_rows if r["estimator"] == e and r["variant"] == "SHRINKAGE_CENTERED_EFFECTIVE") for e in ESTS]},
                           ], y_max=1.05), encoding="utf-8"
    )
    # 7. Worst-case fairness stress test (final priority score across all 7 profiles)
    all_profs = [p[0] for p in profiles]
    (OUT_DIR / "plot7_worst_case_fairness.svg").write_text(
        hns.render_bar_svg("Plot 7: Fairness Stress Test — Final Score P(t) for Equivalent Incidents",
                           "Single-report sparse group shows upward boost when b_centered < 1.", "Final Priority Score P(t)",
                           [p.replace("_group", "")[:12] for p in all_profs],
                           [
                               {"name": "EFF_ONLY", "color": "#64748b", "values": [next(r["aged_score"] for r in fair_rows if r["profile"] == p and r["variant"] == "EFF_COUNT_ONLY") for p in all_profs]},
                               {"name": "BASELINE", "color": "#dc2626", "values": [next(r["aged_score"] for r in fair_rows if r["profile"] == p and r["variant"] == "EFF_PLUS_RAW_HIST") for p in all_profs]},
                               {"name": "CTR_RAW", "color": "#f59e0b", "values": [next(r["aged_score"] for r in fair_rows if r["profile"] == p and r["variant"] == "CENTERED_RAW_HIST") for p in all_profs]},
                               {"name": "SH_CTR_EFF", "color": "#0f766e", "values": [next(r["aged_score"] for r in fair_rows if r["profile"] == p and r["variant"] == "SHRINKAGE_CENTERED_EFFECTIVE") for p in all_profs]},
                           ], y_max=1.05), encoding="utf-8"
    )

    # Markdown report
    md = [
        "# Centered Historical Calibration (CHC) & Information Preservation Assessment",
        "",
        f"- **Dev-selected alpha (`SHRINKAGE_CENTERED_RAW`):** `{best_alpha_raw}` (dev NDCG@5 = `{best_obj_raw:.4f}`)",
        f"- **Dev-selected alpha (`SHRINKAGE_CENTERED_EFFECTIVE`):** `{best_alpha_eff}` (dev NDCG@5 = `{best_obj_eff:.4f}`)",
        "",
        "## Exact Formulas",
        "- `b_centered_raw = b_raw / global_raw_mean`",
        "- `b_centered_eff = b_eff / global_effective_mean`",
        "- `b_shrink = b_centered ** alpha`, `n_cal = max(1.0, n_eff / b_shrink)`",
        "",
        "## Factorial Invariant Summary (alpha=0.5 for Shrinkage)",
        "| Variant | Floor % | b<1 % | n_cal>n_raw % | Single Amp | Mono % | Mean Amp | Mean Comp | Max n_cal |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| `{r['variant']}` | {r['floor_activation_pct']} | {r['propensity_below_1_pct']} | {r['exceeds_n_raw_pct']} | {r['single_report_amp_count']} | {r['monotonic_pct']} | {r['mean_amplification_ratio']} | {r['mean_compression_ratio']} | {r['max_n_cal']} |" for r in inv_single],
        "",
        "## End-to-End Ranking (`semantic_plus_location_subunit`, TEST n=30)",
        "| Variant | Alpha | NDCG@5 | NDCG@10 | Rec@5 | PWAcc | Floor % | Chg vs ECO | Chg vs Base |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| `{r['variant']}` | {r['alpha_used']} | {r['ndcg5_mean']} | {r['ndcg10_mean']} | {r['recall5_mean']} | {r['pairwise_acc']} | {r['floor_pct']} | {r['mean_rank_chg_vs_eco']} | {r['mean_rank_chg_vs_base']} |" for r in rank_rows if r["estimator"] == "semantic_plus_location_subunit"],
    ]
    (OUT_DIR / "final_centered_calibration_assessment.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print(f"DEV selected alphas: raw={best_alpha_raw} ({best_obj_raw:.4f}), eff={best_alpha_eff} ({best_obj_eff:.4f})")
    print("\n=== FACTORIAL INVARIANTS (alpha=0.5) ===")
    for r in inv_single:
        print(f"  {r['variant']:30s} floor={r['floor_activation_pct']:6.2f}% b<1={r['propensity_below_1_pct']:6.2f}% >nRaw={r['exceeds_n_raw_pct']:5.2f}% mono={r['monotonic_pct']}%")
    print("\n=== RANKING (sem+loc+subunit, TEST) ===")
    for r in rank_rows:
        if r["estimator"] == "semantic_plus_location_subunit":
            print(f"  {r['variant']:30s} a={r['alpha_used']} NDCG@5={r['ndcg5_mean']:.4f} floor={r['floor_pct']:6.2f}% PWAcc={r['pairwise_acc']:.4f}")
    print("\n=== RANKING (oracle, TEST) ===")
    for r in rank_rows:
        if r["estimator"] == "oracle":
            print(f"  {r['variant']:30s} a={r['alpha_used']} NDCG@5={r['ndcg5_mean']:.4f} floor={r['floor_pct']:6.2f}% PWAcc={r['pairwise_acc']:.4f}")
    print("\n=== KEY STATS (sem+loc+subunit, TEST) ===")
    for r in stat_rows:
        if r["estimator"] == "semantic_plus_location_subunit":
            print(f"  {r['comparison']:52s} diff={r['mean_diff']:+.4f} CI=[{r['boot_ci95_low']:+.4f},{r['boot_ci95_high']:+.4f}] p_holm={r['p_holm']} degen={r['degenerate_identical']}")


if __name__ == "__main__":
    main()
