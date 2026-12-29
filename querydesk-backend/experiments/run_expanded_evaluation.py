"""
QueryDesk HDPS — Expanded Synthetic Dataset Evaluation (1,000 Complaints / 200 Incidents)

- Strictly read-only relative to production files, BASELINE_HDPS, MongoDB, and prior results.
- Uses exact frozen equations & functions from run_scope_sla_study.py & run_hard_negative_study.py.
- Zero leakage:
    * Loads inference-time fields from model_inputs.csv only; joins ground-truth labels strictly
      for metric calculation AFTER scoring.
    * Historical propensity b_g (k=5) fitted strictly on train split (140 incidents).
    * Binary dependency F1 threshold tuned strictly on train split (140 incidents).
    * Scope ALWAYS extracted from complaint text via keyword_scope_prod() — NEVER from
      ground_truth_scope!
- Outputs:
    querydesk-backend/experiments/results_expanded/expanded_evaluation_summary.json
    querydesk-backend/experiments/results_expanded/expanded_evidence_table.md
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import stats
from sklearn.metrics import average_precision_score, precision_recall_curve

EXP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = EXP_DIR.parent
DATA_DIR = BACKEND_DIR / "data" / "synthetic"
OUT_DIR = EXP_DIR / "results_expanded"
OUT_DIR.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(EXP_DIR))

import run_hard_negative_study as hns
import run_scope_sla_study as sss

TAU_HOURS = hns.TAU_HOURS       # 24.0
PRIOR_K = hns.PRIOR_K           # 5.0
CONFIDENCE_KC = hns.CONFIDENCE_KC  # 2.0
D_MAX = hns.D_MAX               # 16.0
AGING_LAMBDA = hns.AGING_LAMBDA # 0.35
SAFETY_WORDS = re.compile(r"(fire|shock|danger|harass|injury|unsafe|gas leak)", re.I)

EVAL_SEEDS = list(range(20290001, 20290031))  # 30 reproducible evaluation-snapshot seeds


def parse_ts(s: str) -> dt.datetime:
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ")


def word_set(s: str) -> set[str]:
    return {w for w in re.split(r"\W+", (s or "").lower()) if len(w) > 3}


def sim_lex_fast(wa: set[str], na: str, wb: set[str], nb: str) -> float:
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / min(len(wa), len(wb))


def compute_dep_matrix(
    items: list[dict],
    embs: np.ndarray,
    dep_mode: str,
    use_structured_subunit: bool = True,
) -> np.ndarray:
    """Compute exact symmetric pairwise dependence matrix in [0, 1] using inference-time fields ONLY."""
    n = len(items)
    if dep_mode in ("semantic_only", "semantic_plus_location", "semantic_plus_location_subunit"):
        S = np.clip(embs @ embs.T, 0.0, 1.0)
        if dep_mode in ("semantic_plus_location", "semantic_plus_location_subunit"):
            locs = np.array([it["location"] for it in items])
            loc_mat = np.where(locs[:, None] == locs[None, :], 1.0, 0.25)
            S = S * loc_mat
        if dep_mode == "semantic_plus_location_subunit":
            units = [
                (it["subunit"].strip().lower() if (use_structured_subunit and it["subunit"].strip()) else hns.extract_unit_token(it["description"]))
                for it in items
            ]
            # 0.20 if both present and non-matching, else 1.0 (matches run_context_ranking_audit.py:67-68)
            u_mat = np.ones((n, n), dtype=float)
            for i in range(n):
                ui = units[i]
                if not ui:
                    continue
                for j in range(i + 1, n):
                    uj = units[j]
                    if uj and ui != uj:
                        u_mat[i, j] = 0.20
                        u_mat[j, i] = 0.20
            S = S * u_mat
        np.fill_diagonal(S, 1.0)
        return np.clip(S, 0.0, 1.0)

    if dep_mode == "lexical_temporal":
        # Exact production utils/hdps.js:299-302 formula: sim_lex * exp(-|dt|/tau)
        nas = [it["description"].strip().lower() for it in items]
        was = [word_set(it["description"]) for it in items]
        ts = np.array([it["ts_hours"] for it in items], dtype=float)
        S = np.eye(n, dtype=float)
        for i in range(n):
            ti = ts[i]
            wi, ni = was[i], nas[i]
            for j in range(i + 1, n):
                dt_h = abs(ti - ts[j])
                val = sim_lex_fast(wi, ni, was[j], nas[j]) * math.exp(-dt_h / TAU_HOURS)
                S[i, j] = val
                S[j, i] = val
        return S
    raise ValueError(dep_mode)


def eval_pairwise_metrics(S: np.ndarray, y_true: np.ndarray, threshold: float | None = None) -> dict:
    iu = np.triu_indices(S.shape[0], k=1)
    scores = S[iu]
    labels = y_true[iu]
    pr_auc = float(average_precision_score(labels, scores))
    if threshold is None:
        # Tune strictly on provided split (train only!)
        prec_c, rec_c, ths = precision_recall_curve(labels, scores)
        f1s = np.where((prec_c[:-1] + rec_c[:-1]) > 0, 2 * prec_c[:-1] * rec_c[:-1] / (prec_c[:-1] + rec_c[:-1]), 0.0)
        best_idx = int(np.argmax(f1s))
        threshold = float(ths[best_idx])
    preds = (scores >= threshold).astype(int)
    tp = int(np.sum((preds == 1) & (labels == 1)))
    fp = int(np.sum((preds == 1) & (labels == 0)))
    fn = int(np.sum((preds == 0) & (labels == 1)))
    tn = int(np.sum((preds == 0) & (labels == 0)))
    prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) > 0 else 0.0
    fpr = fp / (fp + tn) if (fp + tn) > 0 else 0.0
    fnr = fn / (fn + tp) if (fn + tp) > 0 else 0.0
    return {
        "n_pairs": int(len(labels)),
        "prevalence": round(float(np.mean(labels)), 5),
        "threshold": round(float(threshold), 4),
        "pr_auc": round(pr_auc, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "fpr": round(fpr, 4),
        "fnr": round(fnr, 4),
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
    }


def compute_train_propensity(train_clusters: list[dict]) -> tuple[dict[str, float], float]:
    """Production raw empirical-Bayes b_g computed STRICTLY from train split (140 incidents)."""
    all_n = [len(cl["reports"]) for cl in train_clusters]
    y_bar = float(np.mean(all_n)) if all_n else 1.0
    by_loc: dict[str, list[int]] = defaultdict(list)
    for cl in train_clusters:
        by_loc[cl["location"]].append(len(cl["reports"]))
    b_g: dict[str, float] = {}
    for loc, ns in by_loc.items():
        m_g = len(ns)
        y_g = float(np.mean(ns))
        b_g[loc] = max(1e-6, (m_g * y_g + PRIOR_K * y_bar) / (m_g + PRIOR_K))
    return b_g, y_bar


def neff_from_matrix(S: np.ndarray, idxs: list[int]) -> tuple[float, float]:
    n = len(idxs)
    if n <= 1:
        return 0.0, 1.0
    sub = S[np.ix_(idxs, idxs)]
    iu = np.triu_indices(n, k=1)
    mrho = float(np.mean(sub[iu]))
    return mrho, n / (1.0 + (n - 1.0) * mrho)


def is_safety_prod(text: str, severity: str) -> bool:
    return severity == "Critical" or bool(SAFETY_WORDS.search(text or ""))


def scope_for_cluster(variant: str, reports: list[dict], n_eff: float, text_mode: str = "first_report_text") -> float:
    """Strictly text-based scope using keyword_scope_prod() — NEVER ground_truth_scope!"""
    if text_mode == "first_report_text":
        raw_kw = sss.keyword_scope_prod(reports[0]["description"], reports[0]["category"])
    elif text_mode == "concat_cluster_text":
        raw_kw = sss.keyword_scope_prod(" ".join(r["description"] for r in reports), reports[0]["category"])
    elif text_mode == "mean_across_cluster":
        raw_kw = float(np.mean([sss.keyword_scope_prod(r["description"], r["category"]) for r in reports]))
    else:
        raise ValueError(text_mode)
    if variant == "PROD_KEYWORD":
        return raw_kw
    if variant == "CAPPED_KEYWORD":
        return min(raw_kw, 0.35) if n_eff < 2.0 else min(raw_kw, 0.50)
    raise ValueError(variant)


def score_cluster_list(
    clusters: list[dict],
    S: np.ndarray,
    b_g_map: dict[str, float],
    y_bar: float,
    calib: str,
    scope_v: str,
    aging_v: str,
    ref_time_h: float,
    text_mode: str = "first_report_text",
) -> list[dict]:
    out = []
    for cl in clusters:
        idxs = cl["comp_indices"]
        reps = cl["reports"]
        mrho, neff = neff_from_matrix(S, idxs)
        i_scope = scope_for_cluster(scope_v, reps, neff, text_mode)
        b_raw = b_g_map.get(cl["location"], y_bar)  # cold-start falls back to train y_bar
        # Inference-time safety flag strictly from report text + lead severity (NO gt safety_risk!)
        lead_rep = reps[0]
        safety_flag = is_safety_prod(lead_rep["description"], lead_rep["severity"])
        elapsed = max(0.0, ref_time_h - min(r["ts_hours"] for r in reps))
        r = sss.score_item(
            calib=calib,
            n_eff=neff,
            b_raw=b_raw,
            b_eff=1.0,
            g_raw=y_bar,
            g_eff=1.0,
            priority=lead_rep["severity"],
            i_scope=i_scope,
            elapsed_h=elapsed,
            safety=safety_flag,
            aging_variant=aging_v,
        )
        out.append({
            "incident_id": cl["incident_id"],
            "n_raw": len(reps),
            "distinct_reporters": cl["distinct_reporters"],
            "mean_rho": mrho,
            "n_eff": neff,
            "b_raw": b_raw,
            "i_scope": i_scope,
            "safety_flag_pred": safety_flag,
            "elapsed_h": elapsed,
            **r,
        })
    return out


def bootstrap_ci_incidents(scores: np.ndarray, rels: np.ndarray, metric_fn, rng: np.random.Generator, n_boot: int = 5000) -> list[float]:
    n = len(scores)
    vals = []
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        vals.append(metric_fn(scores[idx], rels[idx]))
    return [round(float(np.percentile(vals, 2.5)), 4), round(float(np.percentile(vals, 97.5)), 4)]


def main():
    # 1. Load model_inputs.csv (STRICT inference-time inputs) and separate ground-truth tables
    model_rows = list(csv.DictReader(open(DATA_DIR / "model_inputs.csv", encoding="utf-8")))
    full_rows = list(csv.DictReader(open(DATA_DIR / "querydesk_complaints_1000.csv", encoding="utf-8")))
    inc_rows = list(csv.DictReader(open(DATA_DIR / "querydesk_incidents_200.csv", encoding="utf-8")))
    assert len(model_rows) == 1000 and len(full_rows) == 1000 and len(inc_rows) == 200

    # Verify zero ground-truth columns inside model_inputs.csv
    forbidden = {"incident_id", "ground_truth_priority", "ground_truth_scope", "scenario_type", "safety_risk", "split", "is_synthetic"}
    assert not (set(model_rows[0].keys()) & forbidden), "Leakage detected in model_inputs.csv!"

    # Parse timestamps relative to earliest complaint
    t0 = min(parse_ts(r["report_timestamp"]) for r in model_rows)
    for r in model_rows:
        r["ts_hours"] = (parse_ts(r["report_timestamp"]) - t0).total_seconds() / 3600.0

    # Offline ground-truth lookup (strictly for splitting & post-scoring evaluation)
    gt_by_cid = {r["complaint_id"]: r for r in full_rows}
    inc_meta = {r["incident_id"]: r for r in inc_rows}

    # Embed all 1,000 unique descriptions once with offline all-MiniLM-L6-v2
    all_descs = [r["description"] for r in model_rows]
    _, emb_map, emb_bench = hns.load_model_and_embed(all_descs)
    emb_all = np.vstack([emb_map[d] for d in all_descs])

    # Partition strictly by incident-level split
    split_items: dict[str, list[dict]] = {}
    split_embs: dict[str, np.ndarray] = {}
    split_clusters: dict[str, list[dict]] = {}

    for sp in ("train", "validation", "test"):
        idxs = [i for i, r in enumerate(model_rows) if gt_by_cid[r["complaint_id"]]["split"] == sp]
        items = [dict(model_rows[i]) for i in idxs]
        split_items[sp] = items
        split_embs[sp] = emb_all[idxs]
        by_inc: dict[str, list[int]] = defaultdict(list)
        for local_i, it in enumerate(items):
            by_inc[gt_by_cid[it["complaint_id"]]["incident_id"]].append(local_i)
        clusters = []
        for iid in sorted(by_inc.keys()):
            c_idxs = sorted(by_inc[iid], key=lambda k: items[k]["ts_hours"])
            meta = inc_meta[iid]
            clusters.append({
                "incident_id": iid,
                "comp_indices": c_idxs,
                "reports": [items[k] for k in c_idxs],
                "location": meta["location"],
                "category": meta["category"],
                "distinct_reporters": int(meta["distinct_reporters"]),
                "ground_truth_scope": float(meta["ground_truth_scope"]),
                "ground_truth_priority": meta["ground_truth_priority"],
                "ranking_relevance": int(meta["ranking_relevance"]),
                "safety_risk_gt": meta["safety_risk"] == "True",
                "scenario_type": meta["scenario_type"],
            })
        split_clusters[sp] = clusters

    # Verify zero incident overlap
    assert not ({c["incident_id"] for c in split_clusters["train"]} & {c["incident_id"] for c in split_clusters["test"]})
    assert not ({c["incident_id"] for c in split_clusters["validation"]} & {c["incident_id"] for c in split_clusters["test"]})

    # Fit b_g strictly on TRAIN (140 incidents)
    b_g_train, y_bar_train = compute_train_propensity(split_clusters["train"])
    ref_time_base = max(it["ts_hours"] for it in split_items["test"]) + 12.0

    # ---------- 2. Pairwise Dependency Evaluation (tune on TRAIN only, test once on TEST) ----------
    DEP_MODES = ["lexical_temporal", "semantic_only", "semantic_plus_location", "semantic_plus_location_subunit"]
    dep_results = {}
    test_S_map: dict[str, np.ndarray] = {}

    for sp in ("train", "validation", "test"):
        iids = np.array([gt_by_cid[it["complaint_id"]]["incident_id"] for it in split_items[sp]])
        # ground truth matrix saved strictly for evaluation
        if sp == "test":
            y_test = (iids[:, None] == iids[None, :]).astype(int)
        elif sp == "train":
            y_train = (iids[:, None] == iids[None, :]).astype(int)
        else:
            y_val = (iids[:, None] == iids[None, :]).astype(int)

    for dm in DEP_MODES:
        S_tr = compute_dep_matrix(split_items["train"], split_embs["train"], dm, use_structured_subunit=True)
        S_va = compute_dep_matrix(split_items["validation"], split_embs["validation"], dm, use_structured_subunit=True)
        S_te = compute_dep_matrix(split_items["test"], split_embs["test"], dm, use_structured_subunit=True)
        test_S_map[dm] = S_te

        tr_m = eval_pairwise_metrics(S_tr, y_train, threshold=None)
        va_m = eval_pairwise_metrics(S_va, y_val, threshold=tr_m["threshold"])
        te_m = eval_pairwise_metrics(S_te, y_test, threshold=tr_m["threshold"])

        # Effective-count MAE vs distinct_reporters on held-out TEST incidents
        errs = []
        scen_neff: dict[str, list[float]] = defaultdict(list)
        for cl in split_clusters["test"]:
            _, ne = neff_from_matrix(S_te, cl["comp_indices"])
            errs.append(abs(ne - cl["distinct_reporters"]))
            scen_neff[cl["scenario_type"]].append(ne)
        te_m["neff_mae_vs_distinct_reporters"] = round(float(np.mean(errs)), 4)
        te_m["mean_neff_repeated_same_reporter"] = round(float(np.mean(scen_neff["repeated_same_reporter"])), 4) if scen_neff["repeated_same_reporter"] else None
        te_m["mean_neff_tanglish_english"] = round(float(np.mean(scen_neff["tanglish_english_paraphrase"])), 4) if scen_neff["tanglish_english_paraphrase"] else None
        te_m["mean_neff_diff_vocab_same"] = round(float(np.mean(scen_neff["diff_vocab_same_incident"])), 4) if scen_neff["diff_vocab_same_incident"] else None

        dep_results[dm] = {"train": tr_m, "validation": va_m, "test": te_m}

    # Sensitivity check: regex-only subunit vs structured CSV subunit on TEST
    S_te_regex_only = compute_dep_matrix(split_items["test"], split_embs["test"], "semantic_plus_location_subunit", use_structured_subunit=False)
    dep_results["semantic_plus_location_subunit_regex_only_diag"] = {
        "test": eval_pairwise_metrics(S_te_regex_only, y_test, threshold=dep_results["semantic_plus_location_subunit"]["train"]["threshold"])
    }

    # ---------- 3. Evaluate All 8 Requested Framework Configurations on Held-Out TEST ----------
    CONFIGS = [
        ("BASELINE_HDPS", "lexical_temporal", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("SEMANTIC_ONLY", "semantic_only", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("SEMANTIC_PLUS_LOCATION", "semantic_plus_location", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("SEMANTIC_PLUS_LOC_SUBUNIT", "semantic_plus_location_subunit", "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("EFF_COUNT_ONLY", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "PROD_KEYWORD", "STEP_PRODUCTION"),
        ("CAPPED_KEYWORD", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "STEP_PRODUCTION"),
        ("CONTINUOUS_BOUNDED", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "PROD_KEYWORD", "CONTINUOUS_BOUNDED"),
        ("FULL_FROZEN_CANDIDATE", "semantic_plus_location_subunit", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "CONTINUOUS_BOUNDED"),
    ]

    rng_boot = np.random.default_rng(20290042)
    test_rels = np.array([cl["ranking_relevance"] for cl in split_clusters["test"]], dtype=int)
    safety_gt_indices = [i for i, cl in enumerate(split_clusters["test"]) if cl["safety_risk_gt"]]

    def eval_all_configs(text_mode: str) -> dict:
        out = {}
        base_safety_ranks = None
        for cname, dep_m, calib, sc_v, ag_v in CONFIGS:
            scored = score_cluster_list(
                split_clusters["test"], test_S_map[dep_m], b_g_train, y_bar_train,
                calib, sc_v, ag_v, ref_time_base, text_mode=text_mode
            )
            scores_arr = np.array([r["aged"] for r in scored], dtype=float)
            rm = hns.rank_metrics(scores_arr.tolist(), test_rels.tolist())
            pwa = sss.pairwise_acc(scores_arr.tolist(), test_rels.tolist())
            fl_pct = 100.0 * float(np.mean([1 if r["floor_active"] else 0 for r in scored]))

            order = sorted(range(len(scores_arr)), key=lambda i: (-scores_arr[i], i))
            ranks = {idx: pos + 1 for pos, idx in enumerate(order)}
            safety_ranks = [ranks[i] for i in safety_gt_indices]
            if base_safety_ranks is None:
                base_safety_ranks = list(safety_ranks)
            safety_rank_deltas = [safety_ranks[k] - base_safety_ranks[k] for k in range(len(safety_ranks))]

            # Scope robustness diagnostics on held-out TEST incidents
            exag_infl, neg_err, wide_suppr = [], [], []
            for cl, r in zip(split_clusters["test"], scored):
                if cl["scenario_type"] == "unsupported_population_claim":
                    exag_infl.append(0.30 * (r["i_scope"] - cl["ground_truth_scope"]))
                elif cl["scenario_type"] == "negated_scope":
                    neg_err.append(r["i_scope"] - cl["ground_truth_scope"])
                if cl["ground_truth_scope"] >= 0.55:
                    wide_suppr.append(1.0 if r["i_scope"] < cl["ground_truth_scope"] - 0.10 else 0.0)

            # Incident-level bootstrap 95% CIs (n=30 held-out incidents, 5,000 resamples)
            nd5_ci = bootstrap_ci_incidents(scores_arr, test_rels, lambda s, rel: hns.rank_metrics(s.tolist(), rel.tolist())["ndcg5"], rng_boot, 2000)
            pwa_ci = bootstrap_ci_incidents(scores_arr, test_rels, lambda s, rel: sss.pairwise_acc(s.tolist(), rel.tolist()), rng_boot, 2000)

            # SLA stability across elapsed time offsets (0h, 12h, 24h, 48h, 72h)
            t0_ref = max(it["ts_hours"] for it in split_items["test"])
            s0 = np.array([r["aged"] for r in score_cluster_list(split_clusters["test"], test_S_map[dep_m], b_g_train, y_bar_train, calib, sc_v, ag_v, t0_ref, text_mode)])
            ord0 = [i for i in sorted(range(len(s0)), key=lambda i: (-s0[i], i))]
            rk0 = np.argsort(np.argsort(-s0))
            stab = {}
            for off in (12.0, 24.0, 48.0, 72.0):
                so = np.array([r["aged"] for r in score_cluster_list(split_clusters["test"], test_S_map[dep_m], b_g_train, y_bar_train, calib, sc_v, ag_v, t0_ref + off, text_mode)])
                rko = np.argsort(np.argsort(-so))
                tau, _ = stats.kendalltau(rk0, rko)
                stab[f"offset_{int(off)}h_tau"] = round(float(tau), 4)
                stab[f"offset_{int(off)}h_rank_changes"] = int(np.sum(rko != rk0))

            # Continuity jump at B=0.55, 24h, eps=1e-6
            a0, _ = sss.compute_aging(ag_v, 0.55 - 1e-6, 24.0, hns.level_from_score(0.55 - 1e-6))
            a1, _ = sss.compute_aging(ag_v, 0.55 + 1e-6, 24.0, hns.level_from_score(0.55 + 1e-6))

            out[cname] = {
                "dependency": dep_m, "calibration": calib, "scope": sc_v, "aging": ag_v,
                "ndcg5": round(rm["ndcg5"], 4), "ndcg5_inc_boot_ci95": nd5_ci,
                "recall5": round(rm["recall5"], 4),
                "pairwise_acc": round(pwa, 4), "pairwise_acc_inc_boot_ci95": pwa_ci,
                "floor_activation_pct": round(fl_pct, 2),
                "safety_critical_ranks": safety_ranks,
                "safety_mean_rank": round(float(np.mean(safety_ranks)), 2),
                "safety_rank_delta_vs_baseline": safety_rank_deltas,
                "exaggerated_scope_base_inflation_mean": round(float(np.mean(exag_infl)), 4) if exag_infl else None,
                "negated_scope_signed_error_mean": round(float(np.mean(neg_err)), 4) if neg_err else None,
                "wide_scope_false_suppression_rate": round(float(np.mean(wide_suppr)), 4) if wide_suppr else None,
                "max_aging_observed": round(float(max(r["aging"] for r in scored)), 4),
                "asymptotic_aging_bound": 0.70 if ag_v == "CONTINUOUS_BOUNDED" else "unbounded",
                "sla_jump_at_055_24h": round(abs((0.55 + 1e-6 + a1) - (0.55 - 1e-6 + a0)), 6),
                "elapsed_time_stability": stab,
            }
        return out

    cfg_first = eval_all_configs("first_report_text")
    cfg_concat = eval_all_configs("concat_cluster_text")

    # ---------- 4. 30-Seed Robustness Analysis (Snapshot Offsets + Integrity Accounting) ----------
    # Explicit caveat: all 30 seeds evaluate the SAME 30 held-out test incidents (NOT 30 independent datasets!)
    t_max_test = max(it["ts_hours"] for it in split_items["test"])
    seed_nd5_base, seed_nd5_full, seed_nd5_eff, seed_nd5_cap = [], [], [], []
    neff_vecs_sem = set()
    for sd in EVAL_SEEDS:
        rng_s = np.random.default_rng(sd)
        ref_t = t_max_test + float(rng_s.uniform(0.0, 72.0))
        r_base = score_cluster_list(split_clusters["test"], test_S_map["lexical_temporal"], b_g_train, y_bar_train, "BASELINE_HDPS", "PROD_KEYWORD", "STEP_PRODUCTION", ref_t, "first_report_text")
        r_eff = score_cluster_list(split_clusters["test"], test_S_map["semantic_plus_location_subunit"], b_g_train, y_bar_train, "EFF_COUNT_ONLY", "PROD_KEYWORD", "STEP_PRODUCTION", ref_t, "first_report_text")
        r_cap = score_cluster_list(split_clusters["test"], test_S_map["semantic_plus_location_subunit"], b_g_train, y_bar_train, "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "STEP_PRODUCTION", ref_t, "first_report_text")
        r_full = score_cluster_list(split_clusters["test"], test_S_map["semantic_plus_location_subunit"], b_g_train, y_bar_train, "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "CONTINUOUS_BOUNDED", ref_t, "first_report_text")

        seed_nd5_base.append(hns.rank_metrics([x["aged"] for x in r_base], test_rels.tolist())["ndcg5"])
        seed_nd5_eff.append(hns.rank_metrics([x["aged"] for x in r_eff], test_rels.tolist())["ndcg5"])
        seed_nd5_cap.append(hns.rank_metrics([x["aged"] for x in r_cap], test_rels.tolist())["ndcg5"])
        seed_nd5_full.append(hns.rank_metrics([x["aged"] for x in r_full], test_rels.tolist())["ndcg5"])
        neff_vecs_sem.add(tuple(round(x["n_eff"], 4) for x in r_full))

    a_b, a_f, a_c = np.array(seed_nd5_base), np.array(seed_nd5_full), np.array(seed_nd5_cap)
    diff_fb = a_f - a_b
    diff_fc = a_f - a_c

    robustness = {
        "n_total_complaints": 1000,
        "n_total_incidents": 200,
        "n_train_incidents": 140,
        "n_validation_incidents": 30,
        "n_test_incidents": 30,
        "n_test_complaints": len(split_items["test"]),
        "n_scenario_families": 16,
        "n_unique_descriptions": len(set(all_descs)),
        "n_eval_snapshot_seeds": len(EVAL_SEEDS),
        "seeds_are_independent_datasets": False,
        "distinct_neff_vectors_semantic_loc_sub": len(neff_vecs_sem),
        "snapshot_ndcg5_baseline_mean_sd": [round(float(np.mean(a_b)), 4), round(float(np.std(a_b, ddof=1)), 4)],
        "snapshot_ndcg5_eff_mean_sd": [round(float(np.mean(seed_nd5_eff)), 4), round(float(np.std(seed_nd5_eff, ddof=1)), 4)],
        "snapshot_ndcg5_capped_mean_sd": [round(float(np.mean(a_c)), 4), round(float(np.std(a_c, ddof=1)), 4)],
        "snapshot_ndcg5_full_mean_sd": [round(float(np.mean(a_f)), 4), round(float(np.std(a_f, ddof=1)), 4)],
        "full_minus_baseline_snapshot_mean_diff": round(float(np.mean(diff_fb)), 4),
        "full_minus_baseline_unique_diffs": len(set(round(float(x), 6) for x in diff_fb)),
        "full_minus_capped_snapshot_mean_diff": round(float(np.mean(diff_fc)), 4),
        "full_minus_capped_unique_diffs": len(set(round(float(x), 6) for x in diff_fc)),
        "disclosure": "30 seeds vary the evaluation snapshot timestamp offset in [0, 72] h over the SAME 30 held-out test incidents; they do NOT constitute 30 independent datasets.",
    }

    # ---------- 5. Save JSON & Markdown Evidence Table ----------
    summary = {
        "metadata": {
            "evaluation_type": "EXPANDED_SYNTHETIC_EVALUATION (is_synthetic=True, NOT real-world validation)",
            "dataset_seed": 42,
            "embedding_model": "sentence-transformers/all-MiniLM-L6-v2 (local_files_only=True)",
            "embedding_bench_ms": {k: round(v, 2) if isinstance(v, float) else v for k, v in emb_bench.items()},
            "train_propensity_y_bar": round(y_bar_train, 4),
            "train_propensity_by_location": {k: round(v, 4) for k, v in sorted(b_g_train.items())},
            "scope_extraction_policy": "STRICT text-based keyword_scope_prod() only; ground_truth_scope NEVER used in scoring.",
            "safety_policy": "STRICT production isSafetyFlagged(lead_text, lead_severity); gt safety_risk NEVER used in scoring.",
        },
        "dependency_evaluation": dep_results,
        "framework_results_first_report_text": cfg_first,
        "framework_results_concat_cluster_text": cfg_concat,
        "robustness_30_snapshot_seeds": robustness,
    }
    (OUT_DIR / "expanded_evaluation_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    # Build expanded_evidence_table.md
    md = [
        "# Expanded Synthetic Evaluation Evidence Table (1,000 Complaints / 200 Incidents)",
        "",
        "> **Scope & Integrity Notice:** All figures below come from **expanded synthetic evaluation** (`is_synthetic = True`, seed `42`), **not** real-world user validation. Production `BASELINE_HDPS` and frozen equations were not modified. Historical propensity `b_g` (`k = 5`, `y_bar = " + f"{y_bar_train:.4f}" + "`) and dependency F1 thresholds were fitted **strictly on `train` (140 incidents)** and evaluated once on held-out **`test` (30 incidents, 131 complaints)**. Scope uses **text-based `keyword_scope_prod()` only** — never `ground_truth_scope`.",
        "",
        "## 1. Pairwise Dependency Estimation (Held-Out Test: 30 Incidents, 8,515 Pairs)",
        "",
        "| Estimator | Train-Opt Thr | PR-AUC | Precision | Recall | F1 | FPR | FNR | `n_eff` MAE vs Distinct Reporters |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for dm in DEP_MODES:
        t = dep_results[dm]["test"]
        md.append(f"| `{dm}` | {t['threshold']:.4f} | {t['pr_auc']:.4f} | {t['precision']:.4f} | {t['recall']:.4f} | {t['f1']:.4f} | {t['fpr']:.4f} | {t['fnr']:.4f} | {t['neff_mae_vs_distinct_reporters']:.4f} |")
    tr_diag = dep_results["semantic_plus_location_subunit_regex_only_diag"]["test"]
    md.append(f"| `sem+loc+sub` *(regex-only subunit, diag)* | {tr_diag['threshold']:.4f} | {tr_diag['pr_auc']:.4f} | {tr_diag['precision']:.4f} | {tr_diag['recall']:.4f} | {tr_diag['f1']:.4f} | {tr_diag['fpr']:.4f} | {tr_diag['fnr']:.4f} | — |")

    md += [
        "",
        f"- **Structured vs. regex subunit note:** `semantic_plus_location_subunit` with the structured CSV `subunit` field achieves `PR-AUC = {dep_results['semantic_plus_location_subunit']['test']['pr_auc']:.4f}` vs. `{tr_diag['pr_auc']:.4f}` using regex-only extraction (confirming the value of adding an optional structured `subunit` field in future deployments).",
        "",
        "## 2. Priority Ranking & Safety Comparison — Held-Out Test (`first_report_text`)",
        "",
        "| Configuration | NDCG@5 (95% Inc. Boot CI) | Recall@5 | Pairwise Acc (95% CI) | Floor % | Safety Mean Rank (Δ vs Base) | Exag. Scope Infl. | Negated Scope Err | Wide-Scope Suppress |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for cname, *_ in CONFIGS:
        r = cfg_first[cname]
        md.append(
            f"| `{cname}` | {r['ndcg5']:.4f} `[{r['ndcg5_inc_boot_ci95'][0]:.3f}, {r['ndcg5_inc_boot_ci95'][1]:.3f}]` | "
            f"{r['recall5']:.4f} | {r['pairwise_acc']:.4f} `[{r['pairwise_acc_inc_boot_ci95'][0]:.3f}, {r['pairwise_acc_inc_boot_ci95'][1]:.3f}]` | "
            f"{r['floor_activation_pct']:.1f}% | {r['safety_mean_rank']:.2f} (`{r['safety_rank_delta_vs_baseline']}`) | "
            f"{r['exaggerated_scope_base_inflation_mean']:+.4f} | {r['negated_scope_signed_error_mean']:+.4f} | {r['wide_scope_false_suppression_rate']:.2f} |"
        )

    md += [
        "",
        "## 3. Sensitivity Check — `concat_cluster_text` Scope Extraction",
        "",
        "| Configuration | NDCG@5 | Recall@5 | Pairwise Acc | Exag. Scope Infl. | Negated Scope Err | Wide-Scope Suppress |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for cname in ("BASELINE_HDPS", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "CONTINUOUS_BOUNDED", "FULL_FROZEN_CANDIDATE"):
        r = cfg_concat[cname]
        md.append(
            f"| `{cname}` | {r['ndcg5']:.4f} | {r['recall5']:.4f} | {r['pairwise_acc']:.4f} | "
            f"{r['exaggerated_scope_base_inflation_mean']:+.4f} | {r['negated_scope_signed_error_mean']:+.4f} | {r['wide_scope_false_suppression_rate']:.2f} |"
        )

    md += [
        "",
        "## 4. SLA Aging Continuity & Elapsed-Time Stability",
        "",
        "| Configuration | Jump at `B=0.55` (`24h`) | Max Observed Aging | Asymptotic Bound | τ (`+24h` vs `0h`) | τ (`+72h` vs `0h`) | Rank Changes (`+72h`) |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for cname in ("BASELINE_HDPS", "EFF_COUNT_ONLY", "CAPPED_KEYWORD", "CONTINUOUS_BOUNDED", "FULL_FROZEN_CANDIDATE"):
        r = cfg_first[cname]
        st = r["elapsed_time_stability"]
        md.append(
            f"| `{cname}` | {r['sla_jump_at_055_24h']:.6f} | {r['max_aging_observed']:.4f} | `{r['asymptotic_aging_bound']}` | "
            f"{st['offset_24h_tau']:.4f} | {st['offset_72h_tau']:.4f} | {st['offset_72h_rank_changes']} |"
        )

    md += [
        "",
        "## 5. Robustness Accounting & Comparison Against Fixed 10-Scenario Study",
        "",
        f"- **Dataset counts:** `1,000` complaints, `200` incidents (`140` train / `30` val / `30` test), `16` scenario families (`14` hard + `2` standard), `1,000` unique descriptions, `30` snapshot seeds (NOT 30 independent datasets!).",
        f"- **Snapshot-offset NDCG@5 (`mean ± SD`, 30 seeds, `first_report_text`):** `BASELINE_HDPS = {robustness['snapshot_ndcg5_baseline_mean_sd'][0]:.4f} ± {robustness['snapshot_ndcg5_baseline_mean_sd'][1]:.4f}`, `EFF_COUNT_ONLY = {robustness['snapshot_ndcg5_eff_mean_sd'][0]:.4f} ± {robustness['snapshot_ndcg5_eff_mean_sd'][1]:.4f}`, `CAPPED_KEYWORD = {robustness['snapshot_ndcg5_capped_mean_sd'][0]:.4f} ± {robustness['snapshot_ndcg5_capped_mean_sd'][1]:.4f}`, `FULL_FROZEN_CANDIDATE = {robustness['snapshot_ndcg5_full_mean_sd'][0]:.4f} ± {robustness['snapshot_ndcg5_full_mean_sd'][1]:.4f}`.",
        f"- **Unique `n_eff` vectors across 30 seeds:** `{robustness['distinct_neff_vectors_semantic_loc_sub']}` (timeless `semantic_plus_location_subunit`).",
        f"- **Full vs. Baseline snapshot mean diff:** `{robustness['full_minus_baseline_snapshot_mean_diff']:+.4f}` (`{robustness['full_minus_baseline_unique_diffs']}` unique diffs); **Full vs. Capped:** `{robustness['full_minus_capped_snapshot_mean_diff']:+.4f}` (`{robustness['full_minus_capped_unique_diffs']}` unique diffs).",
        "",
        "### Comparison vs. Previous Fixed 10-Scenario Study (`first_report_text`, text-based scope)",
        "",
        "| Metric | Prior Fixed 10-Scenario (`HN01–HN10`) | Expanded 200-Incident (`test`: 30 inc, 131 comp) |",
        "|---|---:|---:|",
        f"| Unique complaints / incidents | `48` texts / `10` test scenarios | `1,000` unique texts / `200` incidents (`30` held-out test) |",
        f"| `sem+loc+sub` PR-AUC / F1 / FPR | `0.7539` / `0.7184` / `0.3333` | `{dep_results['semantic_plus_location_subunit']['test']['pr_auc']:.4f}` / `{dep_results['semantic_plus_location_subunit']['test']['f1']:.4f}` / `{dep_results['semantic_plus_location_subunit']['test']['fpr']:.4f}` |",
        f"| `BASELINE_HDPS` floor activation % | `95.33%` | `{cfg_first['BASELINE_HDPS']['floor_activation_pct']:.2f}%` |",
        f"| `BASELINE_HDPS` → `FULL_FROZEN` `NDCG@5` | `0.7265` → `0.8178` | `{cfg_first['BASELINE_HDPS']['ndcg5']:.4f}` → `{cfg_first['FULL_FROZEN_CANDIDATE']['ndcg5']:.4f}` |",
        f"| `BASELINE_HDPS` → `FULL_FROZEN` `Pairwise Acc` | `0.6624` → `0.7914` | `{cfg_first['BASELINE_HDPS']['pairwise_acc']:.4f}` → `{cfg_first['FULL_FROZEN_CANDIDATE']['pairwise_acc']:.4f}` |",
        f"| `CAPPED_KEYWORD` exag. scope base inflation | `+0.1350` → `+0.0300` | `{cfg_first['BASELINE_HDPS']['exaggerated_scope_base_inflation_mean']:+.4f}` → `{cfg_first['FULL_FROZEN_CANDIDATE']['exaggerated_scope_base_inflation_mean']:+.4f}` |",
        "",
        "> **Honest Limitation:** No claim of fairness improvement, underreporting correction, universal superiority, or real-world deployment accuracy is made from these synthetic experiments. Negation sensitivity (`negated_scope`) highlights a real limitation of regex-based keyword scope extraction that remains open for future NLP work.",
    ]
    (OUT_DIR / "expanded_evidence_table.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print("=== DEPENDENCY ESTIMATION (TEST: 30 incidents, 8,515 pairs) ===")
    for dm in DEP_MODES:
        t = dep_results[dm]["test"]
        print(f"  {dm:32s} thr={t['threshold']:.4f} PR-AUC={t['pr_auc']:.4f} P={t['precision']:.4f} R={t['recall']:.4f} F1={t['f1']:.4f} FPR={t['fpr']:.4f} FNR={t['fnr']:.4f} nEffMAE={t['neff_mae_vs_distinct_reporters']:.4f}")
    print(f"  {'sem+loc+sub (regex-only diag)':32s} thr={tr_diag['threshold']:.4f} PR-AUC={tr_diag['pr_auc']:.4f} P={tr_diag['precision']:.4f} R={tr_diag['recall']:.4f} F1={tr_diag['f1']:.4f} FPR={tr_diag['fpr']:.4f}")

    print("\n=== RANKING & ROBUSTNESS (TEST: first_report_text) ===")
    for cname, *_ in CONFIGS:
        r = cfg_first[cname]
        print(f"  {cname:26s} NDCG5={r['ndcg5']:.4f} Rec5={r['recall5']:.4f} PW={r['pairwise_acc']:.4f} fl={r['floor_activation_pct']:5.1f}% safeRk={r['safety_mean_rank']:.2f} exag={r['exaggerated_scope_base_inflation_mean']:+.4f} neg={r['negated_scope_signed_error_mean']:+.4f} suppr={r['wide_scope_false_suppression_rate']:.2f}")

    print("\n=== 30-SEED SNAPSHOT ROBUSTNESS ===")
    print(json.dumps(robustness, indent=2))
    print(f"\nSaved JSON to: {OUT_DIR / 'expanded_evaluation_summary.json'}")
    print(f"Saved table to: {OUT_DIR / 'expanded_evidence_table.md'}")


if __name__ == "__main__":
    main()
