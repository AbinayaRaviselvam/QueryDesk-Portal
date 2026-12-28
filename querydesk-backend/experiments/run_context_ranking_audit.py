"""
QueryDesk HDPS: Context-Aware Estimator & Ranking Decomposition Audit (Phases 1–7)

- Strictly read-only against production code, prior experiments, and MongoDB (zero DB access).
- Reuses exact template-disjoint dev/val/test datasets from run_hard_negative_study.py.
- Uses locally cached sentence-transformers/all-MiniLM-L6-v2 (local_files_only=True).
- Writes exclusively to: querydesk-backend/experiments/results_context_ranking_audit/
"""

from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy import stats
from sklearn.metrics import average_precision_score, precision_recall_curve

EXP_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(EXP_DIR))

import run_hard_negative_study as hns

OUT_DIR = EXP_DIR / "results_context_ranking_audit"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Exact QueryDesk production constants (read-only mirror of utils/constants.js)
TAU_HOURS = hns.TAU_HOURS
PRIOR_K = hns.PRIOR_K
CONFIDENCE_KC = hns.CONFIDENCE_KC
D_MAX = hns.D_MAX
AGING_LAMBDA = hns.AGING_LAMBDA
SAFETY_SCORE_FLOOR = hns.SAFETY_SCORE_FLOOR
AHP_W = dict(hns.AHP_W)
PRIO_SCORES = dict(hns.PRIO_SCORES)
SLA_HOURS = dict(hns.SLA_HOURS)
THRESHOLDS = dict(hns.THRESHOLDS)

DEV_SEEDS = hns.DEV_SEEDS
VAL_SEEDS = hns.VAL_SEEDS
TEST_SEEDS = hns.TEST_SEEDS

# 10 requested component-ablation estimators (no incident_id, coord_group_id, or dep labels used!)
ESTIMATORS = [
    "lexical_only",
    "semantic_only",
    "hybrid_text_only",
    "semantic_plus_temporal",
    "semantic_plus_location",
    "semantic_plus_subunit",
    "semantic_plus_location_subunit",
    "existing_context_aware",
    "context_no_reporter_rep",
    "context_with_reporter_rep",
]


def pair_score(ra: dict, rb: dict, emb_map: dict[str, np.ndarray], est: str) -> float:
    lex = hns.lexical_sim(ra["text"], rb["text"])
    sem = float(np.clip(np.dot(emb_map[ra["text"]], emb_map[rb["text"]]), 0.0, 1.0))
    decay = math.exp(-abs(ra["t_h"] - rb["t_h"]) / TAU_HOURS)

    loc_factor = 1.0 if ra["location"] == rb["location"] else 0.25
    ua, ub = hns.extract_unit_token(ra["text"]), hns.extract_unit_token(rb["text"])
    unit_factor = 0.20 if (ua and ub and ua != ub) else 1.0
    same_reporter = ra["reporter_id"] == rb["reporter_id"]

    if est == "lexical_only":
        return lex
    if est == "semantic_only":
        return sem
    if est == "hybrid_text_only":
        return 0.3 * lex + 0.7 * sem
    if est == "semantic_plus_temporal":
        return sem * decay
    if est == "semantic_plus_location":
        return sem * loc_factor
    if est == "semantic_plus_subunit":
        return sem * unit_factor
    if est == "semantic_plus_location_subunit":
        return sem * loc_factor * unit_factor
    if est == "existing_context_aware":
        return hns.context_sim(ra, rb, sem, lex) * decay
    if est == "context_no_reporter_rep":
        # Identical to existing_context_aware (explicitly omits reporter_id)
        return hns.context_sim(ra, rb, sem, lex) * decay
    if est == "context_with_reporter_rep":
        # Opt-in research-only repetition signal (same authenticated account submitting in cluster)
        base = hns.context_sim(ra, rb, sem, lex) * decay
        return 1.0 if same_reporter else base
    raise ValueError(f"Unknown estimator: {est}")


def eval_cluster_pairs(sc: dict, emb_map: dict[str, np.ndarray], est: str):
    reps = sc["reports"]
    n = len(reps)
    if n <= 1:
        return 0.0, 1.0, []
    total = 0.0
    pairs = []
    for a in range(n):
        ra = reps[a]
        for b in range(a + 1, n):
            rb = reps[b]
            s = float(min(1.0, max(0.0, pair_score(ra, rb, emb_map, est))))
            total += s
            true_dep = 1 if (ra["dep"] == 1 and rb["dep"] == 1) else 0
            pairs.append((s, true_dep, sc["scenario"]))
    mrho = total / len(pairs)
    neff = n / (1.0 + (n - 1.0) * mrho)
    return mrho, neff, pairs


def compute_decomposed_score(
    severity_label: str,
    urgency_label: str,
    n_eff: float,
    b_g: float,
    b_g_star: float,
    i_scope: float,
    age_hours: float,
    safety_flagged: bool,
    mode: str,
    alpha: float = 0.5,
    lam: float = 1.5,
    w_sev: float = 0.45,
    w_urg: float = 0.25,
    w_imp: float = 0.30,
    scope_scale: float = 1.0,
    crowd_scale: float = 1.0,
    smooth_aging: bool = False,
) -> dict:
    n_eff = max(1.0, float(n_eff))
    b_g = max(1e-6, float(b_g))
    b_g_star = max(1e-6, float(b_g_star))
    n_cal_base = max(1.0, n_eff / b_g)

    if mode == "BASELINE":
        n_cal = n_cal_base
        b_used = b_g
    elif mode == "RB_GRAHC":
        b_geo = max(1e-6, math.exp((1.0 - alpha) * math.log(b_g) + alpha * math.log(b_g_star)))
        n_cal = max(1.0, min(max(1.0, n_eff / b_geo), lam * n_cal_base))
        b_used = b_geo
    else:
        raise ValueError(mode)

    i_crowd_raw = min(1.0, max(0.0, math.log2(n_cal) / math.log2(D_MAX)))
    i_crowd = min(1.0, max(0.0, i_crowd_raw * crowd_scale))
    i_scope_eff = min(1.0, max(0.0, i_scope * scope_scale))
    conf = n_eff / (n_eff + CONFIDENCE_KC)
    impact = 1.0 - (1.0 - i_scope_eff) * (1.0 - conf * i_crowd)

    sev_score = PRIO_SCORES.get(severity_label, 0.5)
    # Mirror production note: utils/hdps.js sets urgency = severity (priority field)
    urg_score = PRIO_SCORES.get(severity_label, 0.5)
    sev_comp = w_sev * sev_score
    urg_comp = w_urg * urg_score
    imp_comp = w_imp * impact
    base_score = sev_comp + urg_comp + imp_comp
    if safety_flagged:
        base_score = max(base_score, SAFETY_SCORE_FLOOR)

    level = "Critical" if safety_flagged else hns.level_from_score(base_score)
    sla = hns.smooth_sla_hours(base_score) if smooth_aging else SLA_HOURS[level]
    aging_comp = AGING_LAMBDA * (max(0.0, age_hours) / sla)
    unclipped_final = base_score + aging_comp
    clipped_final = min(1.0, unclipped_final)
    return {
        "n_cal": n_cal, "b_used": b_used, "i_crowd": i_crowd, "i_scope": i_scope_eff,
        "conf": conf, "impact": impact,
        "sev_comp": sev_comp, "urg_comp": urg_comp, "imp_comp": imp_comp,
        "base_score": base_score, "level": level, "sla": sla,
        "aging_comp": aging_comp, "unclipped_final": unclipped_final, "clipped_final": clipped_final,
    }


def f1_at_threshold(ys: np.ndarray, scores: np.ndarray, t: float) -> tuple[float, float, float, float, float]:
    preds = (scores >= t).astype(int)
    tp = int(np.sum((ys == 1) & (preds == 1)))
    fp = int(np.sum((ys == 0) & (preds == 1)))
    tn = int(np.sum((ys == 0) & (preds == 0)))
    fn = int(np.sum((ys == 1) & (preds == 0)))
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    fnr = fn / (fn + tp) if (fn + tp) else 0.0
    return prec, rec, f1, fpr, fnr


def render_pr_curve_svg(curves: dict[str, tuple[np.ndarray, np.ndarray, float]], prevalence: float, width=920, height=460) -> str:
    m = {"top": 78, "right": 36, "bottom": 66, "left": 74}
    pw, ph = width - m["left"] - m["right"], height - m["top"] - m["bottom"]
    sx = lambda r: m["left"] + r * pw
    sy = lambda p: m["top"] + ph - p * ph
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    palette = ["#64748b", "#0ea5e9", "#f59e0b", "#0284c7", "#7c3aed", "#ec4899", "#14b8a6", "#0f766e", "#2563eb", "#dc2626"]
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
        '<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.t{font-size:15px;font-weight:700}.s{font-size:11px;fill:#475569}.a{font-size:10.5px;fill:#334155}.l{font-size:10px}</style>',
        f'<text x="{m["left"]}" y="27" class="t">Plot 1: Precision-Recall Curves (Template-Disjoint TEST, n=30 Seeds)</text>',
        f'<text x="{m["left"]}" y="45" class="s">Random-ranking PR-AUC baseline = prevalence = {prevalence:.4f}</text>',
    ]
    for i in range(6):
        v = i / 5
        y = sy(v)
        out.append(f'<line x1="{m["left"]}" y1="{y:.1f}" x2="{m["left"]+pw}" y2="{y:.1f}" stroke="#e2e8f0" stroke-width="1"/>')
        out.append(f'<text x="{m["left"]-8}" y="{y+4:.1f}" text-anchor="end" class="a">{v:.2f}</text>')
        x = sx(v)
        out.append(f'<line x1="{x:.1f}" y1="{m["top"]}" x2="{x:.1f}" y2="{m["top"]+ph}" stroke="#f1f5f9" stroke-width="1"/>')
        out.append(f'<text x="{x:.1f}" y="{m["top"]+ph+16}" text-anchor="middle" class="a">{v:.2f}</text>')
    # Prevalence dashed line
    py = sy(prevalence)
    out.append(f'<line x1="{m["left"]}" y1="{py:.1f}" x2="{m["left"]+pw}" y2="{py:.1f}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5,4"/>')
    lx, ly = m["left"], 59
    for idx, (name, (rec, prec, ap)) in enumerate(curves.items()):
        color = palette[idx % len(palette)]
        step = max(1, len(rec) // 120)
        pts = " ".join(f"{sx(float(rec[k])):.1f},{sy(float(prec[k])):.1f}" for k in range(0, len(rec), step))
        out.append(f'<polyline fill="none" stroke="{color}" stroke-width="2" points="{pts}"/>')
        label = f"{name[:14]} ({ap:.2f})"
        if lx + len(label) * 5.8 + 20 > width - m["right"]:
            lx = m["left"]
            ly += 13
        out.append(f'<line x1="{lx}" y1="{ly}" x2="{lx+12}" y2="{ly}" stroke="{color}" stroke-width="2.2"/>')
        out.append(f'<text x="{lx+15}" y="{ly+3}" class="l">{esc(label)}</text>')
        lx += len(label) * 5.8 + 24
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]}" x2="{m["left"]}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]+ph}" x2="{m["left"]+pw}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<text x="{m["left"]+pw/2}" y="{height-14}" text-anchor="middle" class="a" font-weight="600">Recall</text>')
    out.append(f'<text x="16" y="{m["top"]+ph/2}" text-anchor="middle" transform="rotate(-90 16 {m["top"]+ph/2})" class="a" font-weight="600">Precision</text>')
    out.append("</svg>\n")
    return "\n".join(out)


def render_stacked_bar_svg(title, subtitle, categories, segments, width=980, height=450) -> str:
    m = {"top": 78, "right": 32, "bottom": 122, "left": 70}
    pw, ph = width - m["left"] - m["right"], height - m["top"] - m["bottom"]
    totals = [sum(seg["values"][i] for seg in segments) for i in range(len(categories))]
    y_max = max(0.8, max(totals) * 1.12)
    gw = pw / len(categories)
    bw = gw * 0.62
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
        '<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.t{font-size:15px;font-weight:700}.s{font-size:11px;fill:#475569}.a{font-size:10px;fill:#334155}.l{font-size:10.5px}</style>',
        f'<text x="{m["left"]}" y="27" class="t">{esc(title)}</text>',
        f'<text x="{m["left"]}" y="45" class="s">{esc(subtitle)}</text>',
    ]
    lx = m["left"]
    for seg in segments:
        out.append(f'<rect x="{lx}" y="54" width="11" height="11" rx="2" fill="{seg["color"]}"/>')
        out.append(f'<text x="{lx+15}" y="63" class="l">{esc(seg["name"])}</text>')
        lx += 15 + len(seg["name"]) * 6.8 + 18
    for i in range(6):
        v = y_max * i / 5
        y = m["top"] + ph - (v / y_max) * ph
        out.append(f'<line x1="{m["left"]}" y1="{y:.1f}" x2="{m["left"]+pw}" y2="{y:.1f}" stroke="#e2e8f0" stroke-width="1"/>')
        out.append(f'<text x="{m["left"]-8}" y="{y+4:.1f}" text-anchor="end" class="a">{v:.2f}</text>')
    for ci, cat in enumerate(categories):
        x = m["left"] + ci * gw + (gw - bw) / 2
        y_curr = m["top"] + ph
        for seg in segments:
            val = max(0.0, seg["values"][ci])
            bh = (val / y_max) * ph
            y_curr -= bh
            out.append(f'<rect x="{x:.1f}" y="{y_curr:.1f}" width="{bw:.1f}" height="{bh:.1f}" fill="{seg["color"]}"/>')
        cx = x + bw / 2
        out.append(f'<text x="{cx:.1f}" y="{m["top"]+ph+14}" text-anchor="end" transform="rotate(-28 {cx:.1f} {m["top"]+ph+14})" class="a">{esc(cat)}</text>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]}" x2="{m["left"]}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append("</svg>\n")
    return "\n".join(out)


def main():
    # Phase 1: Context-feature & schema leakage audit
    all_texts = sorted({t for sp in hns.TEMPLATES.values() for bank in sp.values() for t in bank})
    _, emb_map, _ = hns.load_model_and_embed(all_texts)

    hn06_matches = sum(1 for t in hns.TEMPLATES["test"]["HN06_same_loc_sim"] if hns.extract_unit_token(t) is not None)
    other_matches = sum(
        1 for k, bank in hns.TEMPLATES["test"].items() if k != "HN06_same_loc_sim"
        for t in bank if hns.extract_unit_token(t) is not None
    )
    other_total = sum(len(bank) for k, bank in hns.TEMPLATES["test"].items() if k != "HN06_same_loc_sim")

    leakage_audit = {
        "context_aware_formula": "s_ctx(a,b) = [0.3 * lex(a,b) + 0.7 * clip(cos(e_a, e_b), 0, 1)] * loc_factor * unit_factor * exp(-|t_a - t_b| / 24h)",
        "feature_weights": {"lexical_overlap": 0.3, "semantic_cosine": 0.7, "loc_mismatch_factor": 0.25, "unit_mismatch_factor": 0.20, "tau_hours": 24.0},
        "submission_time_availability": {
            "title_description_text": "AVAILABLE in Complaint schema (models/Complaint.js).",
            "createdAt_timestamp": "AVAILABLE in Complaint schema (timestamps: true).",
            "group_location": "AVAILABLE in Complaint schema (derived from detectGroup(text, category) at creation time).",
            "reporter_id_user": "AVAILABLE in Complaint schema (user ObjectId/Number; authenticated account only, never exposed to regular users).",
            "subunit_token_regex": "UNRELIABLE in real complaints — no dedicated schema field exists; parsed via regex /(room|desk|chair|bench|stool|sink|bay|table|suite|cabin) (\\w+)/.",
            "incident_id_coord_group_dep_label": "GROUND-TRUTH ONLY — strictly EXCLUDED from all estimators.",
        },
        "synthetic_subunit_artifact_finding": {
            "test_HN06_regex_match_rate": f"{hn06_matches}/{len(hns.TEMPLATES['test']['HN06_same_loc_sim'])} (100%)",
            "test_non_HN06_regex_match_rate": f"{other_matches}/{other_total} ({100*other_matches/other_total:.1f}%)",
            "implication": "Because HN06 sentences systematically embedded 'sink one/three/five/seven/nine' while other categories mostly lacked unit tokens, subunit mismatch acts as a strong synthetic cue that may under-generalize on unstructured real-world complaints.",
        },
        "prior_threshold_0100_root_cause": "run_hard_negative_study.py searched np.linspace(0.10, 0.85, 31). Because prevalence is low (~31.7%) and HN04 delayed paraphrases decay strongly via exp(-dt/24), maximizing F1 on dev hit the LOWER search boundary t=0.10 for lexical, semantic, and hybrid.",
        "production_score_clipping_finding": "utils/hdps.js computeAgedScore() does NOT clip agedScore to [0,1]; agedScore = baseScore + agingTerm is unclipped. Clipped [0,1] scores are reported separately here as a diagnostic.",
    }
    (OUT_DIR / "context_feature_leakage_audit.json").write_text(json.dumps(leakage_audit, indent=2) + "\n", encoding="utf-8")

    # Build template-disjoint datasets (same seeds & data as prior hard-negative study)
    dev_ds = [(s, *hns.build_hard_negative_dataset("dev", s)) for s in DEV_SEEDS]
    val_ds = [(s, *hns.build_hard_negative_dataset("val", s)) for s in VAL_SEEDS]
    test_ds = [(s, *hns.build_hard_negative_dataset("test", s)) for s in TEST_SEEDS]

    # ---------- PHASE 2 & 3: Wide Threshold Grid [0.01..0.99] + Component Ablation ----------
    fine_grid = np.linspace(0.01, 0.99, 99)
    ablation_rows = []
    threshold_rows = []
    pr_rows = []
    pr_curves_svg = {}
    sc_names = [sc["scenario"] for sc in test_ds[0][2]]
    fpr_by_est_sc = {e: [] for e in ESTIMATORS}
    neff_est_vs_oracle = []

    prevalence_test = None
    for est in ESTIMATORS:
        dev_pairs = [p for _, _, scs in dev_ds for sc in scs for p in eval_cluster_pairs(sc, emb_map, est)[2]]
        val_pairs = [p for _, _, scs in val_ds for sc in scs for p in eval_cluster_pairs(sc, emb_map, est)[2]]
        test_pairs = []
        abs_errs = []
        sc_counts = {sn: {"tp": 0, "fp": 0, "tn": 0, "fn": 0} for sn in sc_names}
        est_neff_by_sc = {sn: [] for sn in sc_names}
        oracle_neff_by_sc = {sn: [] for sn in sc_names}

        for _, _, scs in test_ds:
            for sc in scs:
                _, neff, ps = eval_cluster_pairs(sc, emb_map, est)
                test_pairs.extend(ps)
                abs_errs.append(abs(neff - sc["true_independent_count"]))
                est_neff_by_sc[sc["scenario"]].append(neff)
                oracle_neff_by_sc[sc["scenario"]].append(sc["true_independent_count"])

        ys_dev = np.array([p[1] for p in dev_pairs])
        sc_dev = np.array([p[0] for p in dev_pairs])
        ys_val = np.array([p[1] for p in val_pairs])
        sc_val = np.array([p[0] for p in val_pairs])
        ys_test = np.array([p[1] for p in test_pairs])
        sc_test = np.array([p[0] for p in test_pairs])
        if prevalence_test is None:
            prevalence_test = float(np.mean(ys_test))

        # Fine threshold sweep on DEV -> select by max F1 on DEV
        best_f1_dev, best_t_dev = -1.0, 0.5
        for t in fine_grid:
            p, r, f1, fpr, fnr = f1_at_threshold(ys_dev, sc_dev, float(t))
            if f1 > best_f1_dev:
                best_f1_dev, best_t_dev = f1, round(float(t), 4)
            if abs((t * 100) % 5) < 1e-6 or abs(t - 0.01) < 1e-6 or abs(t - 0.99) < 1e-6:
                pv, rv, f1v, fprv, fnrv = f1_at_threshold(ys_val, sc_val, float(t))
                threshold_rows.append({
                    "estimator": est, "threshold": round(float(t), 2),
                    "dev_precision": round(p, 4), "dev_recall": round(r, 4), "dev_f1": round(f1, 4), "dev_fpr": round(fpr, 4),
                    "val_f1": round(f1v, 4), "val_fpr": round(fprv, 4), "val_fnr": round(fnrv, 4),
                })

        # Evaluate selected DEV threshold strictly on UNSEEN TEST
        prec_t, rec_t, f1_t, fpr_t, fnr_t = f1_at_threshold(ys_test, sc_test, best_t_dev)
        ap_test = float(average_precision_score(ys_test, sc_test))

        # Per-scenario FPR/FNR
        for s_val, y_val, sn in test_pairs:
            pr = 1 if s_val >= best_t_dev else 0
            if y_val == 1 and pr == 1: sc_counts[sn]["tp"] += 1
            elif y_val == 0 and pr == 1: sc_counts[sn]["fp"] += 1
            elif y_val == 0 and pr == 0: sc_counts[sn]["tn"] += 1
            else: sc_counts[sn]["fn"] += 1

        sc_fprs = {}
        sc_fnrs = {}
        for sn in sc_names:
            d = sc_counts[sn]
            sc_fprs[sn[:4]] = round(d["fp"] / (d["fp"] + d["tn"]), 4) if (d["fp"] + d["tn"]) else 0.0
            sc_fnrs[sn[:4]] = round(d["fn"] / (d["fn"] + d["tp"]), 4) if (d["fn"] + d["tp"]) else 0.0
            fpr_by_est_sc[est].append(sc_fprs[sn[:4]])

        ablation_rows.append({
            "estimator": est, "dev_opt_threshold": best_t_dev, "dev_opt_f1": round(best_f1_dev, 4),
            "hit_lower_grid_edge": best_t_dev <= 0.02,
            "test_prevalence": round(prevalence_test, 4),
            "test_precision": round(prec_t, 4), "test_recall": round(rec_t, 4), "test_f1": round(f1_t, 4),
            "test_pr_auc": round(ap_test, 4), "test_fpr": round(fpr_t, 4), "test_fnr": round(fnr_t, 4),
            "test_neff_mae": round(float(np.mean(abs_errs)), 4),
            "fpr_HN01": sc_fprs["HN01"], "fpr_HN02": sc_fprs["HN02"], "fpr_HN06": sc_fprs["HN06"],
            "fpr_HN07": sc_fprs["HN07"], "fpr_HN09": sc_fprs["HN09"],
            "fnr_HN04": sc_fnrs["HN04"], "fnr_HN05": sc_fnrs["HN05"], "fnr_HN08": sc_fnrs["HN08"], "fnr_HN10": sc_fnrs["HN10"],
        })

        # Sampled PR curve CSV
        pr_p, pr_r, pr_th = precision_recall_curve(ys_test, sc_test)
        pr_curves_svg[est] = (pr_r, pr_p, ap_test)
        stride = max(1, len(pr_r) // 40)
        for k in range(0, len(pr_r), stride):
            pr_rows.append({
                "estimator": est, "recall": round(float(pr_r[k]), 4), "precision": round(float(pr_p[k]), 4),
                "threshold": round(float(pr_th[min(k, len(pr_th) - 1)]), 4) if len(pr_th) else 1.0,
                "pr_auc": round(ap_test, 4), "prevalence_baseline": round(prevalence_test, 4),
            })

        if est in ("lexical_only", "semantic_plus_temporal", "existing_context_aware", "context_with_reporter_rep"):
            for sn in sc_names:
                neff_est_vs_oracle.append({
                    "estimator": est, "scenario": sn,
                    "est_mean": float(np.mean(est_neff_by_sc[sn])),
                    "oracle_mean": float(np.mean(oracle_neff_by_sc[sn])),
                })

    with open(OUT_DIR / "estimator_component_ablation.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(ablation_rows[0].keys())); w.writeheader(); w.writerows(ablation_rows)
    with open(OUT_DIR / "threshold_analysis.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(threshold_rows[0].keys())); w.writeheader(); w.writerows(threshold_rows)
    with open(OUT_DIR / "dependency_precision_recall.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(pr_rows[0].keys())); w.writeheader(); w.writerows(pr_rows)

    # ---------- PHASE 4: Full Ranking Score Decomposition & Oracle Rank Gap ----------
    decomp_rows = []
    oracle_gap_rows = []
    ref_seed, ref_bg, ref_scs = test_ds[0]
    RANK_MODELS = [
        ("BASE_LEX", "BASELINE", "lexical_only"),
        ("BASE_SEM", "BASELINE", "semantic_plus_temporal"),
        ("BASE_CTX", "BASELINE", "existing_context_aware"),
        ("RBG_SEM", "RB_GRAHC", "semantic_plus_temporal"),
        ("RBG_CTX", "RB_GRAHC", "existing_context_aware"),
        ("RBG_CTX_REP", "RB_GRAHC", "context_with_reporter_rep"),
        ("REF_ORACLE", "RB_GRAHC", "oracle"),
    ]
    ranked_by_model = {}
    for mname, mode, est in RANK_MODELS:
        items = []
        for idx, sc in enumerate(ref_scs):
            bg, bgs = ref_bg[sc["location"]]
            neff_est = float(sc["true_independent_count"]) if est == "oracle" else eval_cluster_pairs(sc, emb_map, est)[1]
            d = compute_decomposed_score(sc["severity"], sc["urgency"], neff_est, bg, bgs, sc["scope"], 12.0, sc["safety"], mode)
            items.append((idx, sc, neff_est, d))
        # Exact production tie-break: descending unclipped agedScore, then earliest idx
        items.sort(key=lambda x: (-x[3]["unclipped_final"], x[0]))
        ranked_by_model[mname] = {x[1]["scenario"]: r + 1 for r, x in enumerate(items)}
        for rank_idx, (orig_idx, sc, neff_est, d) in enumerate(items):
            decomp_rows.append({
                "seed": ref_seed, "model": mname, "scenario": sc["scenario"],
                "raw_n": len(sc["reports"]), "oracle_indep_n": sc["true_independent_count"],
                "est_n_eff": round(neff_est, 4), "n_cal": round(d["n_cal"], 4),
                "i_crowd": round(d["i_crowd"], 4), "i_scope": round(d["i_scope"], 4),
                "sev_comp": round(d["sev_comp"], 4), "urg_comp": round(d["urg_comp"], 4),
                "imp_comp": round(d["imp_comp"], 4), "base_score": round(d["base_score"], 4),
                "aging_comp": round(d["aging_comp"], 4),
                "final_unclipped": round(d["unclipped_final"], 4),
                "final_clipped_diag": round(d["clipped_final"], 4),
                "priority_level": d["level"], "relevance_label": sc["ranking_relevance"],
                "rank": rank_idx + 1, "tie_breaker": f"aged_score_desc_then_created_idx({orig_idx})",
            })

    with open(OUT_DIR / "ranking_score_decomposition.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(decomp_rows[0].keys())); w.writeheader(); w.writerows(decomp_rows)

    # Identify every pair of clusters whose relative order flips under REF_ORACLE vs BASE_LEX / RBG_CTX
    oracle_ranks = ranked_by_model["REF_ORACLE"]
    base_map = {r["scenario"]: r for r in decomp_rows if r["model"] == "BASE_LEX"}
    orac_map = {r["scenario"]: r for r in decomp_rows if r["model"] == "REF_ORACLE"}
    for i in range(len(sc_names)):
        for j in range(i + 1, len(sc_names)):
            a, b = sc_names[i], sc_names[j]
            ord_orac = oracle_ranks[a] < oracle_ranks[b]
            for mname in ["BASE_LEX", "BASE_SEM", "RBG_CTX", "RBG_CTX_REP"]:
                ord_m = ranked_by_model[mname][a] < ranked_by_model[mname][b]
                if ord_m != ord_orac:
                    oracle_gap_rows.append({
                        "model": mname, "cluster_A": a, "cluster_B": b,
                        "model_rank_A": ranked_by_model[mname][a], "model_rank_B": ranked_by_model[mname][b],
                        "oracle_rank_A": oracle_ranks[a], "oracle_rank_B": oracle_ranks[b],
                        "model_diff_A_minus_B": round(base_map[a]["final_unclipped"] - base_map[b]["final_unclipped"], 4) if mname == "BASE_LEX" else "",
                        "oracle_diff_A_minus_B": round(orac_map[a]["final_unclipped"] - orac_map[b]["final_unclipped"], 4),
                        "blocking_reason": "n_cal floored at 1.0 under estimated n_eff / b_g, leaving AHP sev+urg+i_scope fixed.",
                    })
    with open(OUT_DIR / "oracle_rank_gap.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(oracle_gap_rows[0].keys()) if oracle_gap_rows else ["model", "cluster_A", "cluster_B"])
        w.writeheader()
        if oracle_gap_rows:
            w.writerows(oracle_gap_rows)

    # ---------- PHASE 5: Controlled Ranking Sensitivity (research-only!) ----------
    sens_configs = [
        ("REF_PROD_0.45_0.25_0.30", 0.45, 0.25, 0.30, 1.0, 1.0, False),
        ("LOW_SEV_0.25_0.15_0.60", 0.25, 0.15, 0.60, 1.0, 1.0, False),
        ("HIGH_IMP_0.20_0.10_0.70", 0.20, 0.10, 0.70, 1.0, 1.0, False),
        ("SCOPE_HALF_0.5x", 0.45, 0.25, 0.30, 0.5, 1.0, False),
        ("CROWD_BOOST_1.5x", 0.45, 0.25, 0.30, 1.0, 1.5, False),
        ("SMOOTH_AGING_ONLY", 0.45, 0.25, 0.30, 1.0, 1.0, True),
        ("LOW_SEV_HALF_SCOPE_SMOOTH", 0.25, 0.15, 0.60, 0.5, 1.0, True),
    ]
    sens_rows = []
    for cfg_name, ws, wu, wi, sc_s, cr_s, sm in sens_configs:
        for est_label, est_key, mode in [
            ("BASE_LEX", "lexical_only", "BASELINE"),
            ("RBG_CTX", "existing_context_aware", "RB_GRAHC"),
            ("RBG_CTX_REP", "context_with_reporter_rep", "RB_GRAHC"),
            ("ORACLE", "oracle", "RB_GRAHC"),
        ]:
            ndcgs, rec5s, false_prios = [], [], []
            for _, gbg, scs in test_ds:
                scores, rels = [], []
                for sc in scs:
                    bg, bgs = gbg[sc["location"]]
                    neff = float(sc["true_independent_count"]) if est_key == "oracle" else eval_cluster_pairs(sc, emb_map, est_key)[1]
                    d = compute_decomposed_score(sc["severity"], sc["urgency"], neff, bg, bgs, sc["scope"], 12.0, sc["safety"], mode, 0.5, 1.5, ws, wu, wi, sc_s, cr_s, sm)
                    scores.append(d["unclipped_final"])
                    rels.append(sc["ranking_relevance"])
                rm = hns.rank_metrics(scores, rels)
                order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))[:5]
                false_p = sum(1 for i in order if rels[i] == 0) / 5.0
                ndcgs.append(rm["ndcg5"]); rec5s.append(rm["recall5"]); false_prios.append(false_p)
            sens_rows.append({
                "config": cfg_name, "model": est_label, "w_sev": ws, "w_urg": wu, "w_imp": wi,
                "scope_scale": sc_s, "crowd_scale": cr_s, "smooth_aging": sm,
                "ndcg5_mean": round(float(np.mean(ndcgs)), 4),
                "recall5_mean": round(float(np.mean(rec5s)), 4),
                "false_prio_top5_rate": round(float(np.mean(false_prios)), 4),
            })
    with open(OUT_DIR / "ranking_sensitivity.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(sens_rows[0].keys())); w.writeheader(); w.writerows(sens_rows)

    # ---------- PHASE 6: Unclipped vs Clipped SLA Discontinuity Verification ----------
    sla_rows = []
    for thresh in [0.30, 0.55, 0.80]:
        for elapsed in [6, 12, 24, 48]:
            b_lo, b_hi = thresh - 0.0001, thresh + 0.0001
            l_lo, l_hi = hns.level_from_score(b_lo), hns.level_from_score(b_hi)
            u_lo = b_lo + AGING_LAMBDA * (elapsed / SLA_HOURS[l_lo])
            u_hi = b_hi + AGING_LAMBDA * (elapsed / SLA_HOURS[l_hi])
            c_lo, c_hi = min(1.0, u_lo), min(1.0, u_hi)
            su_lo = b_lo + AGING_LAMBDA * (elapsed / hns.smooth_sla_hours(b_lo))
            su_hi = b_hi + AGING_LAMBDA * (elapsed / hns.smooth_sla_hours(b_hi))
            sla_rows.append({
                "threshold": thresh, "elapsed_hours": elapsed, "level_below": l_lo, "level_above": l_hi,
                "unclipped_below": round(u_lo, 6), "unclipped_above": round(u_hi, 6), "unclipped_jump": round(u_hi - u_lo, 6),
                "clipped_01_below": round(c_lo, 6), "clipped_01_above": round(c_hi, 6), "clipped_01_jump": round(c_hi - c_lo, 6),
                "smooth_unclipped_jump": round(su_hi - su_lo, 6),
            })
    with open(OUT_DIR / "sla_clipped_score_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(sla_rows[0].keys())); w.writeheader(); w.writerows(sla_rows)

    # ---------- 7 Valid XML SVG Graphs ----------
    (OUT_DIR / "plot1_precision_recall_curves.svg").write_text(render_pr_curve_svg(pr_curves_svg, prevalence_test), encoding="utf-8")
    hn_neg_idx = [i for i, sn in enumerate(sc_names) if sn[:4] in ("HN01", "HN02", "HN03", "HN06", "HN07", "HN09")]
    (OUT_DIR / "plot2_fpr_by_hard_negative_scenario.svg").write_text(
        hns.render_bar_svg(
            "Plot 2: False-Positive Rate by Hard-Negative Scenario (Template-Disjoint TEST)",
            "Dev-tuned thresholds. Subunit regex drops HN06 FPR to 0%, but relies on synthetic wording.",
            "False-Positive Rate",
            [sc_names[i][:10] for i in hn_neg_idx],
            [
                {"name": "Lexical", "color": "#64748b", "values": [fpr_by_est_sc["lexical_only"][i] for i in hn_neg_idx]},
                {"name": "Sem+Temp", "color": "#0ea5e9", "values": [fpr_by_est_sc["semantic_plus_temporal"][i] for i in hn_neg_idx]},
                {"name": "Sem+Loc+Unit", "color": "#7c3aed", "values": [fpr_by_est_sc["semantic_plus_location_subunit"][i] for i in hn_neg_idx]},
                {"name": "Existing Ctx", "color": "#0f766e", "values": [fpr_by_est_sc["existing_context_aware"][i] for i in hn_neg_idx]},
            ], y_max=1.05,
        ), encoding="utf-8"
    )
    (OUT_DIR / "plot3_component_wise_f1.svg").write_text(
        hns.render_bar_svg(
            "Plot 3: Component-Wise Test F1 & PR-AUC Across 10 Estimators",
            f"Template-disjoint TEST split (n=30 seeds; prevalence baseline = {prevalence_test:.3f}).",
            "Score (0–1)",
            [r["estimator"].replace("semantic", "sem").replace("context", "ctx")[:14] for r in ablation_rows],
            [
                {"name": "F1 Score", "color": "#2563eb", "values": [r["test_f1"] for r in ablation_rows]},
                {"name": "PR-AUC", "color": "#0f766e", "values": [r["test_pr_auc"] for r in ablation_rows]},
            ], y_max=1.05,
        ), encoding="utf-8"
    )
    (OUT_DIR / "plot4_estimated_vs_oracle_neff.svg").write_text(
        hns.render_bar_svg(
            "Plot 4: Estimated vs Ground-Truth Effective Count (n_eff) MAE",
            "Lower is better; compared against true independent reporter count per scenario.",
            "MAE (reports)",
            [r["estimator"].replace("semantic", "sem").replace("context", "ctx")[:14] for r in ablation_rows],
            [{"name": "n_eff MAE", "color": "#dc2626", "values": [r["test_neff_mae"] for r in ablation_rows]}],
            y_max=max(r["test_neff_mae"] for r in ablation_rows) * 1.2,
        ), encoding="utf-8"
    )
    # Plot 5: Stacked priority score decomposition (BASE_LEX seed 0)
    b_rows = [r for r in decomp_rows if r["model"] == "BASE_LEX"]
    (OUT_DIR / "plot5_priority_score_decomposition.svg").write_text(
        render_stacked_bar_svg(
            "Plot 5: Priority-Score Component Decomposition (BASE_LEX, Seed 20280201)",
            "AHP severity (0.45) + urgency (0.25) dominate impact (0.30) and explain model ties.",
            [r["scenario"][:10] for r in b_rows],
            [
                {"name": "Severity (0.45)", "color": "#1e293b", "values": [r["sev_comp"] for r in b_rows]},
                {"name": "Urgency (0.25)", "color": "#475569", "values": [r["urg_comp"] for r in b_rows]},
                {"name": "Impact (0.30)", "color": "#0ea5e9", "values": [r["imp_comp"] for r in b_rows]},
                {"name": "SLA Aging (12h)", "color": "#f59e0b", "values": [r["aging_comp"] for r in b_rows]},
            ],
        ), encoding="utf-8"
    )
    # Plot 6: NDCG@5 sensitivity across configs
    cfg_labels = [c[0][:14] for c in sens_configs]
    (OUT_DIR / "plot6_ndcg_sensitivity.svg").write_text(
        hns.render_bar_svg(
            "Plot 6: NDCG@5 Sensitivity to Score Weights & Aging (Test, n=30)",
            "Research-only sensitivity; production weights remain unchanged.",
            "NDCG@5",
            cfg_labels,
            [
                {"name": "BASE_LEX", "color": "#64748b", "values": [next(r["ndcg5_mean"] for r in sens_rows if r["config"] == c[0] and r["model"] == "BASE_LEX") for c in sens_configs]},
                {"name": "RBG_CTX", "color": "#0f766e", "values": [next(r["ndcg5_mean"] for r in sens_rows if r["config"] == c[0] and r["model"] == "RBG_CTX") for c in sens_configs]},
                {"name": "ORACLE", "color": "#2563eb", "values": [next(r["ndcg5_mean"] for r in sens_rows if r["config"] == c[0] and r["model"] == "ORACLE") for c in sens_configs]},
            ], y_max=1.05,
        ), encoding="utf-8"
    )
    # Plot 7: Clipped vs Unclipped SLA Transitions at 24h
    b_pts = [0.25, 0.2999, 0.3001, 0.5499, 0.5501, 0.7999, 0.8001, 0.85]
    (OUT_DIR / "plot7_clipped_vs_unclipped_sla.svg").write_text(
        hns.render_line_svg(
            "Plot 7: Unclipped Production P(t) vs Diagnostic [0,1]-Clipped Score (24h)",
            "Production utils/hdps.js does NOT clip agedScore; clipping hides Critical/High separation.",
            "Base Score B", "Priority Score P(24h)", b_pts,
            [
                {"name": "Unclipped Step-SLA (Prod.)", "color": "#dc2626", "values": [b + AGING_LAMBDA * (24.0 / SLA_HOURS[hns.level_from_score(b)]) for b in b_pts]},
                {"name": "Diagnostic Clipped [0,1]", "color": "#64748b", "dash": "5,3", "values": [min(1.0, b + AGING_LAMBDA * (24.0 / SLA_HOURS[hns.level_from_score(b)])) for b in b_pts]},
                {"name": "Smooth SLA (Experimental)", "color": "#0f766e", "dash": "3,2", "values": [b + AGING_LAMBDA * (24.0 / hns.smooth_sla_hours(b)) for b in b_pts]},
            ],
        ), encoding="utf-8"
    )

    # Markdown report
    md = [
        "# Context-Aware Estimator & Ranking Decomposition Audit",
        "",
        f"- **Dependency prevalence (test):** `{prevalence_test:.4f}` (random-ranking PR-AUC baseline)",
        f"- **Oracle rank-gap flipped pairs (seed 20280201):** `{len(oracle_gap_rows)}`",
        "",
        "## Phase 2: 10-Estimator Component Ablation (Template-Disjoint TEST, n=30)",
        "| Estimator | Dev t | Edge? | Prec | Rec | F1 | PR-AUC | FPR | FNR | MAE | HN02 FPR | HN06 FPR | HN07 FPR | HN09 FPR |",
        "|---|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| {r['estimator']} | {r['dev_opt_threshold']} | {'YES' if r['hit_lower_grid_edge'] else 'no'} | {r['test_precision']} | {r['test_recall']} | {r['test_f1']} | {r['test_pr_auc']} | {r['test_fpr']} | {r['test_fnr']} | {r['test_neff_mae']} | {r['fpr_HN02']} | {r['fpr_HN06']} | {r['fpr_HN07']} | {r['fpr_HN09']} |" for r in ablation_rows],
    ]
    (OUT_DIR / "final_context_ranking_assessment.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print(f"Prevalence baseline = {prevalence_test:.4f}")
    print("\n=== 10-ESTIMATOR ABLATION (TEST) ===")
    for r in ablation_rows:
        print(f"  {r['estimator']:32s} t={r['dev_opt_threshold']:.2f} F1={r['test_f1']:.4f} PR-AUC={r['test_pr_auc']:.4f} FPR={r['test_fpr']:.4f} FNR={r['test_fnr']:.4f} MAE={r['test_neff_mae']:.4f} HN02={r['fpr_HN02']} HN06={r['fpr_HN06']} HN07={r['fpr_HN07']}")
    print(f"\nOracle rank-gap pairs found: {len(oracle_gap_rows)}")
    for g in oracle_gap_rows[:8]:
        print(" ", g)
    print("\n=== RANKING SENSITIVITY (TEST) ===")
    for r in sens_rows:
        if r["model"] in ("BASE_LEX", "RBG_CTX", "ORACLE"):
            print(f"  {r['config']:28s} {r['model']:10s} NDCG@5={r['ndcg5_mean']:.4f} Rec@5={r['recall5_mean']:.4f} FP@5={r['false_prio_top5_rate']:.4f}")
    print("\n=== SLA CLIPPED VS UNCLIPPED (48h) ===")
    for r in sla_rows:
        if r["elapsed_hours"] == 48:
            print(" ", r)


if __name__ == "__main__":
    main()
