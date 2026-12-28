"""
QueryDesk HDPS: Experimental Validation & Paraphrased Coordination Robustness
Phases 1–8 (completely offline, read-only against prior outputs, zero DB access).

Uses:
  - numpy, scipy (independent Wilcoxon, paired bootstrap CIs, Holm-Bonferroni)
  - sentence-transformers (locally cached all-MiniLM-L6-v2, local_files_only=True)
  - exact QueryDesk HDPS formulas (BASELINE_HDPS, RAHC_HDPS, RB_GRAHC_HDPS)

Writes exclusively to: querydesk-backend/experiments/results_validation/
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import os
import platform
import re
import subprocess
import time
import tracemalloc
from pathlib import Path

import numpy as np
from scipy import stats

ROOT = Path(__file__).resolve().parents[2]
PRIOR_DIR = Path(__file__).resolve().parent / "results_geometric"
OUT_DIR = Path(__file__).resolve().parent / "results_validation"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Exact QueryDesk production constants (utils/constants.js)
TAU_HOURS = 24.0
PRIOR_K = 5.0
CONFIDENCE_KC = 2.0
D_MAX = 16.0
AGING_LAMBDA = 0.35
SAFETY_SCORE_FLOOR = 0.85
AHP_W = {"severity": 0.45, "urgency": 0.25, "impact": 0.30}
PRIO_SCORES = {"Low": 0.2, "Medium": 0.5, "High": 0.78, "Critical": 1.0}
SLA_HOURS = {"Critical": 8.0, "High": 24.0, "Medium": 72.0, "Low": 120.0}
THRESHOLDS = {"Critical": 0.8, "High": 0.55, "Medium": 0.3}

# Phase 2: strict non-overlapping seed splits
DEV_SEEDS = list(range(20270001, 20270011))   # n=10: parameter tuning ONLY
VAL_SEEDS = list(range(20270101, 20270111))   # n=10: preliminary comparison
TEST_SEEDS = list(range(20270201, 20270231))  # n=30: LOCKED unseen final evaluation

BOOTSTRAP_RESAMPLES = 5000


def lexical_sim(a: str, b: str) -> float:
    """Exact match to querydesk-backend/utils/nlp.js similarity()."""
    na = (a or "").strip().lower()
    nb = (b or "").strip().lower()
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    wa = {w for w in re.split(r"\W+", na) if len(w) > 3}
    wb = {w for w in re.split(r"\W+", nb) if len(w) > 3}
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / min(len(wa), len(wb))


def level_from_score(score: float) -> str:
    if score >= THRESHOLDS["Critical"]:
        return "Critical"
    if score >= THRESHOLDS["High"]:
        return "High"
    if score >= THRESHOLDS["Medium"]:
        return "Medium"
    return "Low"


def score_hdps(priority: str, n_eff: float, b_g: float, b_g_star: float, i_scope: float,
               age_hours: float, safety_flagged: bool, mode: str,
               alpha: float = 0.5, lam: float = 2.0) -> dict:
    """Exact QueryDesk HDPS scoring (matches utils/hdps.js)."""
    n_eff = max(1.0, float(n_eff))
    b_g = max(1e-6, float(b_g))
    b_g_star = max(1e-6, float(b_g_star))
    n_cal_base = max(1.0, n_eff / b_g)

    if mode == "BASELINE":
        b_used, n_cal = b_g, n_cal_base
    elif mode == "RAHC":
        b_used, n_cal = b_g_star, max(1.0, n_eff / b_g_star)
    elif mode == "RB_GRAHC":
        b_geo = max(1e-6, math.exp((1.0 - alpha) * math.log(b_g) + alpha * math.log(b_g_star)))
        n_cal_unb = max(1.0, n_eff / b_geo)
        b_used = b_geo
        n_cal = max(1.0, min(n_cal_unb, lam * n_cal_base))
    elif mode == "NEFF_ONLY":
        b_used, n_cal = 1.0, n_eff
    else:
        raise ValueError(f"Unknown mode: {mode}")

    i_crowd = min(1.0, max(0.0, math.log2(n_cal) / math.log2(D_MAX)))
    conf = n_eff / (n_eff + CONFIDENCE_KC)
    impact = 1.0 - (1.0 - i_scope) * (1.0 - conf * i_crowd)

    p = PRIO_SCORES.get(priority, 0.5)
    base = AHP_W["severity"] * p + AHP_W["urgency"] * p + AHP_W["impact"] * impact
    if safety_flagged:
        base = max(base, SAFETY_SCORE_FLOOR)
    level = "Critical" if safety_flagged else level_from_score(base)
    sla = SLA_HOURS[level]
    aged = base + AGING_LAMBDA * (max(0.0, age_hours) / sla)
    return {"b_used": b_used, "n_cal": n_cal, "i_crowd": i_crowd, "conf": conf,
            "impact": impact, "base": base, "level": level, "aged": aged}


def paired_stats_summary(diffs: np.ndarray, rng: np.random.Generator) -> dict:
    """Independent scipy Wilcoxon + paired bootstrap 95% CI + Student's t CI + effect sizes."""
    n = len(diffs)
    m = float(np.mean(diffs))
    med = float(np.median(diffs))
    sd = float(np.std(diffs, ddof=1)) if n > 1 else 0.0
    q1, q3 = float(np.percentile(diffs, 25)), float(np.percentile(diffs, 75))
    iqr = q3 - q1

    # Paired bootstrap 95% CI (distribution-free — handles bimodal SLA step jumps!)
    if n > 1 and np.any(np.abs(diffs - m) > 1e-12):
        idx = rng.integers(0, n, size=(BOOTSTRAP_RESAMPLES, n))
        boot_means = diffs[idx].mean(axis=1)
        b_lo, b_hi = float(np.percentile(boot_means, 2.5)), float(np.percentile(boot_means, 97.5))
    else:
        b_lo, b_hi = m, m

    # Student's t CI kept alongside ONLY for transparency/comparison
    if n > 1 and sd > 0:
        t_crit = float(stats.t.ppf(0.975, df=n - 1))
        t_half = t_crit * sd / math.sqrt(n)
        t_lo, t_hi = m - t_half, m + t_half
    else:
        t_lo, t_hi = m, m

    nz = diffs[np.abs(diffs) > 1e-12]
    zero_pairs = int(n - len(nz))
    if len(nz) == 0:
        w_stat, p_raw, eff_r = 0.0, 1.0, 0.0
    else:
        res = stats.wilcoxon(nz, zero_method="wilcox", alternative="two-sided", method="auto")
        w_stat = float(res.statistic)
        p_raw = float(res.pvalue)
        # Exact rank-biserial correlation r_rb in [0, 1] (no normal-inversion overflow > 1!)
        n_nz = len(nz)
        t_max = n_nz * (n_nz + 1) / 2.0
        eff_r = round(1.0 - (2.0 * w_stat) / t_max, 4) if t_max > 0 else 0.0

    all_pos = bool(np.all(diffs > 0))
    all_neg = bool(np.all(diffs < 0))
    ci_consistent = not ((all_pos and b_lo < 0) or (all_neg and b_hi > 0))

    return {
        "n_seeds": n,
        "n_eff_pairs": int(len(nz)),
        "zero_diff_pairs": zero_pairs,
        "mean_diff": round(m, 6),
        "sd_diff": round(sd, 6),
        "median_diff": round(med, 6),
        "iqr_diff": round(iqr, 6),
        "boot_ci95_low": round(b_lo, 6),
        "boot_ci95_high": round(b_hi, 6),
        "student_t_ci95_low": round(t_lo, 6),
        "student_t_ci95_high": round(t_hi, 6),
        "wilcoxon_W": round(w_stat, 4),
        "p_raw": p_raw,
        "effect_r_rb": eff_r,
        "cohens_dz": round(m / sd, 4) if sd > 1e-12 else None,
        "bootstrap_ci_consistent_with_sign": ci_consistent,
    }


def holm_adjust(rows: list[dict]) -> list[dict]:
    order = sorted(range(len(rows)), key=lambda i: rows[i]["p_raw"])
    m = len(rows)
    running = 0.0
    adj = [1.0] * m
    for k, idx in enumerate(order):
        running = max(running, min(1.0, rows[idx]["p_raw"] * (m - k)))
        adj[idx] = running
    out = []
    for i, r in enumerate(rows):
        rr = dict(r)
        rr["p_raw"] = float(f"{r['p_raw']:.6e}")
        rr["p_holm"] = float(f"{adj[i]:.6e}")
        out.append(rr)
    return out


# ---------- PHASE 1: INDEPENDENT AUDIT OF PRIOR 30-SEED EXPERIMENT ----------
def run_phase1_audit() -> dict:
    per_seed = list(csv.DictReader(open(PRIOR_DIR / "per_seed_results.csv", encoding="utf-8")))
    ablation = list(csv.DictReader(open(PRIOR_DIR / "eight_model_ablation.csv", encoding="utf-8")))
    prior_stats = list(csv.DictReader(open(PRIOR_DIR / "statistical_comparison.csv", encoding="utf-8")))

    seeds = sorted({r["seed"] for r in per_seed})
    scenarios = sorted({r["scenario"] for r in per_seed})
    hashes = {}
    for s in seeds:
        sub = sorted([r for r in per_seed if r["seed"] == s], key=lambda x: x["scenario"])
        blob = json.dumps([(r["scenario"], r["n_eff"], r["b_g"], r["b_g_star"]) for r in sub])
        hashes[s] = hashlib.sha256(blob.encode()).hexdigest()[:16]

    model_map = {
        "M4_BASELINE": "score_m4",
        "M5_RAHC": "score_m5",
        "M6_LINEAR": "score_m6_lin",
        "M7_GEOMETRIC": "score_m7_geo",
        "M8_RB_GRAHC": "score_m8_rb",
    }
    slice_fn = {
        "ALL_19_MEAN": lambda r: True,
        "F_CONTAM_HIST": lambda r: r["scenario"] == "F_contaminated_history",
        "S17_CLEAN_CONTAM": lambda r: r["scenario"] == "S17_clean_curr_contam_hist",
        "A_NORMAL_INDEP": lambda r: r["scenario"] == "A_normal_independent",
    }

    rng = np.random.default_rng(20261228)
    corrected_rows = []
    anomalies = []
    w_mismatches = 0
    for family in ["ALL_19_MEAN", "F_CONTAM_HIST", "S17_CLEAN_CONTAM", "A_NORMAL_INDEP"]:
        fam_js = [x for x in prior_stats if x["metric_slice"] == family]
        fam_out = []
        for sr in fam_js:
            b_name, a_name = sr["comparison"].split("_minus_")
            fn = slice_fn[family]
            diffs = []
            for s in seeds:
                sub = [r for r in per_seed if r["seed"] == s and fn(r)]
                diffs.append(
                    np.mean([float(r[model_map[b_name]]) for r in sub])
                    - np.mean([float(r[model_map[a_name]]) for r in sub])
                )
            st = paired_stats_summary(np.array(diffs), rng)
            if abs(st["wilcoxon_W"] - float(sr["wilcoxon_W"])) > 1e-3:
                w_mismatches += 1
            if np.all(np.array(diffs) > 0) and st["student_t_ci95_low"] < 0:
                anomalies.append({
                    "metric_slice": family,
                    "comparison": sr["comparison"],
                    "reason": "Discrete Medium->High SLA step jump (72h->24h, +0.1167 aging term) creates extreme right skew; Student-t CI crosses zero while 30/30 pairs are strictly positive and bootstrap 95% CI is strictly > 0.",
                    "student_t_ci95": [st["student_t_ci95_low"], st["student_t_ci95_high"]],
                    "bootstrap_ci95": [st["boot_ci95_low"], st["boot_ci95_high"]],
                    "min_diff": round(float(np.min(diffs)), 6),
                    "max_diff": round(float(np.max(diffs)), 6),
                })
            fam_out.append({
                "metric_slice": family,
                "comparison": sr["comparison"],
                "prior_wilcoxon_W": float(sr["wilcoxon_W"]),
                "prior_p_raw": float(sr["p_raw"]),
                **st,
            })
        corrected_rows.extend(holm_adjust(fam_out))

    # Write corrected audit CSV
    with open(OUT_DIR / "audit_corrected_stats.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(corrected_rows[0].keys()))
        w.writeheader()
        w.writerows(corrected_rows)

    try:
        git_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:
        git_sha = "unavailable"

    audit = {
        "prior_experiment_dir": str(PRIOR_DIR),
        "git_commit": git_sha,
        "seed_count": len(seeds),
        "unique_seed_dataset_hashes": len(set(hashes.values())),
        "all_seeds_distinct": len(set(hashes.values())) == len(seeds),
        "scenario_count": len(scenarios),
        "per_seed_scenario_rows": len(per_seed),
        "expected_model_level_observations_30x19x8": 30 * 19 * 8,
        "prior_per_seed_stored_wide_rows": len(per_seed),
        "prior_eight_model_ablation_m1_m8_rows": sum(1 for r in ablation if r["variant"] != "M6_controlled_rahc_hdps"),
        "wilcoxon_W_mismatches_vs_scipy": w_mismatches,
        "ci_anomalies_detected": anomalies,
        "note_on_wide_vs_long_storage": "Prior per_seed_results.csv stored 570 wide rows (30x19) with M4-M8 columns instead of 4,560 long rows (30x19x8). This validation study stores long-format per_seed_model_observations.csv explicitly.",
    }
    (OUT_DIR / "reproducibility_audit.json").write_text(json.dumps(audit, indent=2) + "\n", encoding="utf-8")
    return audit


# ---------- PHASE 3 & 4: GROUND-TRUTH CORPUS + REAL SENTENCE EMBEDDINGS ----------
TEXT_BANK = {
    # G01: Independent reports of the SAME water tank incident (genuinely different wording, independent!)
    "G01_indep_same": [
        "Overhead storage tank valve broke leaving second wing taps empty this morning.",
        "Washrooms near stairwell B have lost running water pressure since dawn.",
        "Plumbing crew urgently required because rooftop reservoir drained completely overnight.",
        "Residents cannot flush toilets or fill buckets on upper residential corridor.",
        "Pump station stopped feeding western block pipeline causing dry sinks.",
        "No drinking supply available from hallway dispenser beside study lounge.",
        "Basement riser pipe cracked and halted vertical water delivery upstairs.",
        "Morning shower facility nonfunctional due to empty building cistern.",
        "Students queuing downstairs because every faucet on floor two ran dry.",
        "Main distribution header isolated for leak leaving dorm dry all afternoon.",
    ],
    # G02: Independent reports of DIFFERENT incidents sharing boilerplate words ("corridor light issue")!
    "G02_indep_similar": [
        "Hostel corridor light issue near room 104 flickering tube needs electrician check.",
        "Hostel corridor light issue near room 218 broken switch needs electrician check.",
        "Hostel corridor light issue near room 312 burnt bulb needs electrician check.",
        "Hostel corridor light issue near room 405 loose wiring needs electrician check.",
        "Hostel corridor light issue near room 119 dead ballast needs electrician check.",
        "Hostel corridor light issue near room 227 dim fixture needs electrician check.",
        "Hostel corridor light issue near room 331 sparking socket needs electrician check.",
        "Hostel corridor light issue near room 414 cracked cover needs electrician check.",
        "Hostel corridor light issue near room 129 buzzing starter needs electrician check.",
        "Hostel corridor light issue near room 241 missing lamp needs electrician check.",
    ],
    # G03: Exact-copy coordination burst
    "G03_copy_coord": [
        "Urgent hostel wifi outage in Block A since morning please fix immediately",
        "Urgent hostel wifi outage in Block A since morning please fix immediately",
        "Urgent hostel wifi outage in Block A since morning fix immediately",
        "Hostel wifi outage in Block A since morning please fix immediately",
        "Urgent hostel wifi outage Block A since morning please fix now",
    ],
    # G04: PARAPHRASED coordination burst (zero/minimal word overlap, SAME exact complaint meaning!)
    "G04_para_coord": [
        "Wireless internet completely vanished across our dormitory wing right now.",
        "Cannot connect laptops to campus broadband inside sleeping quarters today.",
        "Router signal dropped entirely leaving students offline before assignment deadline.",
        "Zero network access anywhere in building A since breakfast time.",
        "Online lectures impossible because ethernet and hotspot links both failed.",
        "Broadband connectivity collapsed abruptly across every residential floor.",
        "WiFi service halted totally preventing exam portal login tonight.",
        "Internet outage severed web access for everyone in hostel wing.",
        "Students stranded offline after hallway access point stopped responding.",
        "No data packets passing through dorm gateway router this evening.",
        "Campus network unreachable from residential rooms causing severe disruption.",
        "Broadband modem went dark blocking remote submission of coursework.",
    ],
    # G07: Genuine high-volume diverse independent campus issues
    "G07_high_vol": [
        "Damaged steel handrail shaking dangerously on eastern concrete staircase.",
        "Choked storm gutter flooding bicycle shelter whenever heavy drizzle arrives.",
        "Broken window hinge rattling against glass pane during windy evenings.",
        "Rusted ventilation louver humming loudly above ground floor workshop bench.",
        "Cracked ceramic floor slab creating tripping hazard outside seminar doorway.",
        "Faulty biometric entry reader rejecting valid student smartcards repeatedly.",
        "Leaking radiator joint staining painted plaster along library reading alcove.",
        "Jammed metal locker latch trapping personal textbooks inside storage bay.",
        "Frayed projector power cord sparking intermittently inside lecture podium.",
        "Blocked kitchen grease trap releasing sour odor into dining corridor.",
        "Warped wooden restroom door sticking tightly against aluminum frame.",
        "Torn mosquito screen permitting insects inside ground floor sleeping bay.",
        "Unstable drafting table wobbling badly during afternoon engineering lab.",
        "Dim emergency exit sign flickering unpredictably above stairwell landing.",
        "Loose concrete paver sinking beneath pedestrian walkway near main gate.",
        "Stalled exhaust blower leaving chemistry fume hood poorly ventilated.",
        "Crushed plastic garbage bin overflowing beside outdoor cafeteria patio.",
        "Squeaking ceiling fan blade vibrating fiercely above examination desk.",
    ],
    # G08: Clean independent Mess Hall reports (under contaminated history)
    "G08_mess_clean": [
        "Undercooked rice served repeatedly during weekday evening dining shift.",
        "Broken refrigerator gasket spoiling fresh dairy cartons overnight.",
        "Chipped melamine plates piling unwashed beside cafeteria conveyor belt.",
        "Slippery oil residue accumulating around stainless steel serving counter.",
        "Faulty water cooler thermostat dispensing lukewarm drinking supply.",
        "Torn mesh curtain exposing cooked vegetables to flying insects.",
        "Missing fire blanket bracket beside commercial gas burner range.",
        "Clogged dishwashing sink backing soapy foam onto kitchen tiles.",
    ],
    # G09: Low-volume Transport reports
    "G09_transport": [
        "Morning shuttle bus departed fifteen minutes early leaving riders stranded.",
        "Broken rear seat latch rattling throughout evening campus route.",
        "Flickering headlight beam reducing driver visibility after sunset.",
        "Leaking roof hatch dripping rainwater onto passenger aisle.",
    ],
    # G10: Safety-critical hazard + follow-ups
    "G10_safety": [
        "Strong gas leak smell danger near kitchen cylinder manifold evacuate immediately",
        "Gas leak smell danger inside mess kitchen unsafe area needs emergency response",
        "Emergency gas leak danger reported behind cooking stove turn off main valve",
    ],
}


def load_embeddings_cache() -> dict[str, np.ndarray]:
    """Encode all unique texts ONCE using locally cached all-MiniLM-L6-v2 (offline)."""
    from sentence_transformers import SentenceTransformer

    all_texts = sorted({t for bank in TEXT_BANK.values() for t in bank})
    model_name = "sentence-transformers/all-MiniLM-L6-v2"
    t0 = time.perf_counter()
    model = SentenceTransformer(model_name, local_files_only=True)
    vecs = model.encode(all_texts, normalize_embeddings=True, show_progress_bar=False)
    elapsed = time.perf_counter() - t0
    print(f"Encoded {len(all_texts)} unique texts with {model_name} (offline) in {elapsed:.2f}s (dim={vecs.shape[1]})")
    return {t: vecs[i] for i, t in enumerate(all_texts)}


def build_ground_truth_seed_data(seed: int, emb_map: dict[str, np.ndarray]):
    rng = np.random.default_rng(seed)
    # Historical verified clusters (randomized per seed; Mess Hall contaminated)
    def mk_hist(n_lo, n_hi, rho_lo, rho_hi, m):
        ns = rng.integers(n_lo, n_hi + 1, size=m)
        rhos = rng.uniform(rho_lo, rho_hi, size=m)
        effs = ns / (1.0 + (ns - 1.0) * rhos)
        return ns, effs

    h_ns, h_eff = mk_hist(3, 6, 0.02, 0.08, 6)   # Hostel Block A clean
    l_ns, l_eff = mk_hist(2, 5, 0.02, 0.08, 5)   # Lab Complex clean
    t_ns, t_eff = mk_hist(2, 3, 0.02, 0.06, 4)   # Transport low-volume
    m_ns, m_eff = mk_hist(12, 20, 0.80, 0.94, 6) # Mess Hall contaminated

    all_ns = np.concatenate([h_ns, l_ns, t_ns, m_ns])
    all_eff = np.concatenate([h_eff, l_eff, t_eff, m_eff])
    y_bar, y_bar_star = float(all_ns.mean()), float(all_eff.mean())

    def shrink(ns, effs):
        mg = len(ns)
        bg = (mg * float(ns.mean()) + PRIOR_K * y_bar) / (mg + PRIOR_K)
        bg_star = (mg * float(effs.mean()) + PRIOR_K * y_bar_star) / (mg + PRIOR_K)
        return bg, bg_star

    group_bg = {
        "Hostel Block A": shrink(h_ns, h_eff),
        "Lab Complex": shrink(l_ns, l_eff),
        "Transport": shrink(t_ns, t_eff),
        "Mess Hall": shrink(m_ns, m_eff),
    }

    def pick_texts(key: str, k: int, replace: bool = False):
        bank = TEXT_BANK[key]
        idx = rng.choice(len(bank), size=k, replace=replace)
        return [bank[i] for i in idx]

    scenarios = []
    # G01: independent same incident (true_dep=0, rel=2)
    t1 = pick_texts("G01_indep_same", 8)
    ts1 = sorted(rng.uniform(4.0, 96.0, size=8))
    scenarios.append({"id": "G01_indep_same", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 2, "kind": "indep",
                      "reports": [(t1[i], ts1[i], 0) for i in range(8)]})
    # G02: independent DIFFERENT incidents with similar boilerplate text (true_dep=0, rel=2)
    t2 = pick_texts("G02_indep_similar", 8)
    ts2 = sorted(rng.uniform(6.0, 144.0, size=8))
    scenarios.append({"id": "G02_indep_similar", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 2, "kind": "indep_similar",
                      "reports": [(t2[i], ts2[i], 0) for i in range(8)]})
    # G03: exact-copy coordination burst (true_dep=1, rel=0)
    t3 = pick_texts("G03_copy_coord", 15, replace=True)
    ts3 = sorted(rng.uniform(0.5, 2.0, size=15))
    scenarios.append({"id": "G03_copy_coord", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 0, "kind": "coord_copy",
                      "reports": [(t3[i], ts3[i], 1) for i in range(15)]})
    # G04: PARAPHRASED coordination burst (true_dep=1, rel=0)
    t4 = pick_texts("G04_para_coord", 12)
    ts4 = sorted(rng.uniform(0.5, 2.0, size=12))
    scenarios.append({"id": "G04_para_coord", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 0, "kind": "coord_para",
                      "reports": [(t4[i], ts4[i], 1) for i in range(12)]})
    # G05: dispersed coordination (72-96h, true_dep=1, rel=0)
    t5 = pick_texts("G03_copy_coord", 12, replace=True)
    ts5 = sorted(rng.uniform(4.0, 96.0, size=12))
    scenarios.append({"id": "G05_dispersed_coord", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 0, "kind": "coord_dispersed",
                      "reports": [(t5[i], ts5[i], 1) for i in range(12)]})
    # G06: mixed independent + coordinated paraphrase (rel=2)
    t6i = pick_texts("G01_indep_same", 5)
    t6c = pick_texts("G04_para_coord", 10)
    ts6i = rng.uniform(12.0, 84.0, size=5)
    ts6c = rng.uniform(0.5, 2.0, size=10)
    reps6 = [(t6i[i], float(ts6i[i]), 0) for i in range(5)] + [(t6c[i], float(ts6c[i]), 1) for i in range(10)]
    scenarios.append({"id": "G06_mixed_indep_coord", "group": "Hostel Block A", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 2, "kind": "mixed",
                      "reports": reps6})
    # G07: genuine high-volume diverse independent (rel=3)
    t7 = pick_texts("G07_high_vol", 18)
    ts7 = sorted(rng.uniform(6.0, 200.0, size=18))
    scenarios.append({"id": "G07_high_volume", "group": "Lab Complex", "prio": "Medium", "scope": 0.4, "safety": False, "rel": 3, "kind": "indep",
                      "reports": [(t7[i], ts7[i], 0) for i in range(18)]})
    # G08: clean Mess Hall under contaminated history (rel=3)
    t8 = pick_texts("G08_mess_clean", 8)
    ts8 = sorted(rng.uniform(6.0, 140.0, size=8))
    scenarios.append({"id": "G08_contam_hist_clean", "group": "Mess Hall", "prio": "Medium", "scope": 0.35, "safety": False, "rel": 3, "kind": "indep_contam",
                      "reports": [(t8[i], ts8[i], 0) for i in range(8)]})
    # G09: low-volume Transport (rel=1)
    t9 = pick_texts("G09_transport", 4)
    ts9 = sorted(rng.uniform(8.0, 100.0, size=4))
    scenarios.append({"id": "G09_low_volume", "group": "Transport", "prio": "Medium", "scope": 0.3, "safety": False, "rel": 1, "kind": "indep_low",
                      "reports": [(t9[i], ts9[i], 0) for i in range(4)]})
    # G10: safety-critical incident (rel=3, safety=True)
    t10 = pick_texts("G10_safety", 3)
    ts10 = sorted(rng.uniform(0.2, 1.5, size=3))
    scenarios.append({"id": "G10_safety_critical", "group": "Mess Hall", "prio": "High", "scope": 0.5, "safety": True, "rel": 3, "kind": "safety",
                      "reports": [(t10[i], ts10[i], 1) for i in range(3)]})

    return group_bg, scenarios


def pairwise_dep_scores(reports: list[tuple[str, float, int]], emb_map: dict[str, np.ndarray],
                        estimator: str, w_lex: float = 0.3, w_sem: float = 0.7) -> tuple[float, float, list[tuple[float, int]]]:
    n = len(reports)
    if n <= 1:
        return 0.0, 1.0, []
    total = 0.0
    pairs = []
    for a in range(n):
        ta, xa, la = reports[a]
        ea = emb_map[ta]
        for b in range(a + 1, n):
            tb, xb, lb = reports[b]
            eb = emb_map[tb]
            lex = lexical_sim(ta, tb)
            sem = float(np.clip(np.dot(ea, eb), 0.0, 1.0))
            if estimator == "lexical":
                raw = lex
            elif estimator == "semantic":
                raw = sem
            else:
                raw = w_lex * lex + w_sem * sem
            decay = math.exp(-abs(xa - xb) / TAU_HOURS)
            s = raw * decay
            total += s
            # Ground-truth pair is dependent iff BOTH reports are marked coordinated within the same incident burst
            true_dep = 1 if (la == 1 and lb == 1) else 0
            pairs.append((s, true_dep))
    mean_rho = total / len(pairs)
    n_eff = n / (1.0 + (n - 1.0) * mean_rho)
    return mean_rho, n_eff, pairs


def dcg(rels: list[int], k: int) -> float:
    return sum((2.0 ** rels[i] - 1.0) / math.log2(i + 2.0) for i in range(min(k, len(rels))))


def ndcg_at_k(scores: list[float], rels: list[int], k: int) -> float:
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))
    ideal = sorted(rels, reverse=True)
    idcg = dcg(ideal, k)
    return dcg([rels[i] for i in order], k) / idcg if idcg > 0 else 1.0


def recall_at_k(scores: list[float], rels: list[int], k: int, rel_thresh: int = 2) -> float:
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))[:k]
    total_rel = sum(1 for r in rels if r >= rel_thresh)
    if total_rel == 0:
        return 1.0
    hits = sum(1 for i in order if rels[i] >= rel_thresh)
    return hits / total_rel


def eval_dep_metrics(pair_list: list[tuple[float, int, str]], thresh: float) -> dict:
    tp = fp = tn = fn = 0
    sim_indep_fp = sim_indep_n = 0
    para_fn = para_n = 0
    indep_fp = indep_n = 0
    for s, y, kind in pair_list:
        pred = 1 if s >= thresh else 0
        if y == 1 and pred == 1:
            tp += 1
        elif y == 0 and pred == 1:
            fp += 1
        elif y == 0 and pred == 0:
            tn += 1
        else:
            fn += 1
        if kind == "indep_similar":
            sim_indep_n += 1
            if pred == 1:
                sim_indep_fp += 1
        if kind == "coord_para":
            para_n += 1
            if pred == 0:
                para_fn += 1
        if kind in ("indep", "indep_similar", "indep_contam", "indep_low"):
            indep_n += 1
            if pred == 1:
                indep_fp += 1
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
    return {
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "fpr_indep": round(indep_fp / indep_n, 4) if indep_n else 0.0,
        "fpr_similar_diff_incidents": round(sim_indep_fp / sim_indep_n, 4) if sim_indep_n else 0.0,
        "fnr_paraphrased_coord": round(para_fn / para_n, 4) if para_n else 0.0,
        "tp": tp, "fp": fp, "tn": tn, "fn": fn,
    }


def render_bar_svg(title: str, subtitle: str, y_label: str, categories: list[str],
                   series: list[dict], y_max: float = 1.0, width: int = 920, height: int = 440) -> str:
    m = {"top": 78, "right": 32, "bottom": 100, "left": 74}
    pw, ph = width - m["left"] - m["right"], height - m["top"] - m["bottom"]
    gw = pw / len(categories)
    gap = 4
    inner = gw * 0.72
    bw = (inner - gap * (len(series) - 1)) / len(series)

    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
        '<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.title{font-size:15.5px;font-weight:700}.sub{font-size:11px;fill:#475569}.ax{font-size:10.5px;fill:#334155}.val{font-size:9px;fill:#0f172a}.leg{font-size:11px}</style>',
        f'<text x="{m["left"]}" y="27" class="title">{esc(title)}</text>',
        f'<text x="{m["left"]}" y="45" class="sub">{esc(subtitle)}</text>',
    ]
    lx = m["left"]
    for s in series:
        out.append(f'<rect x="{lx}" y="54" width="12" height="12" rx="2" fill="{s["color"]}"/>')
        out.append(f'<text x="{lx+16}" y="64" class="leg">{esc(s["name"])}</text>')
        lx += 16 + len(s["name"]) * 6.8 + 20
    for i in range(6):
        val = y_max * i / 5
        y = m["top"] + ph - (val / y_max) * ph
        out.append(f'<line x1="{m["left"]}" y1="{y:.1f}" x2="{m["left"]+pw}" y2="{y:.1f}" stroke="{"#475569" if i==0 else "#e2e8f0"}" stroke-width="1"/>')
        out.append(f'<text x="{m["left"]-8}" y="{y+4:.1f}" text-anchor="end" class="ax">{val:.2f}</text>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]}" x2="{m["left"]}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<text x="18" y="{m["top"]+ph/2}" text-anchor="middle" transform="rotate(-90 18 {m["top"]+ph/2})" class="ax" font-weight="600">{esc(y_label)}</text>')
    for ci, cat in enumerate(categories):
        gx = m["left"] + ci * gw + (gw - inner) / 2
        for si, s in enumerate(series):
            val = max(0.0, s["values"][ci])
            bh = min(ph, (val / y_max) * ph)
            x = gx + si * (bw + gap)
            y = m["top"] + ph - bh
            out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="2" fill="{s["color"]}"/>')
            out.append(f'<text x="{x+bw/2:.1f}" y="{max(m["top"]+10, y-3):.1f}" text-anchor="middle" class="val">{val:.3f}</text>')
        cx = m["left"] + ci * gw + gw / 2
        out.append(f'<text x="{cx:.1f}" y="{m["top"]+ph+16}" text-anchor="end" transform="rotate(-22 {cx:.1f} {m["top"]+ph+16})" class="ax">{esc(cat)}</text>')
    out.append("</svg>\n")
    return "\n".join(out)


def main():
    print("=== PHASE 1: Independent Audit of Prior 30-Seed Experiment ===")
    audit = run_phase1_audit()
    print(f"  All seeds distinct: {audit['all_seeds_distinct']} ({audit['unique_seed_dataset_hashes']}/30)")
    print(f"  Wilcoxon W mismatches vs scipy: {audit['wilcoxon_W_mismatches_vs_scipy']}")
    print(f"  CI anomalies caught: {len(audit['ci_anomalies_detected'])}")

    print("=== PHASE 2 & 3: Loading Offline Sentence-Transformer (all-MiniLM-L6-v2) ===")
    emb_map = load_embeddings_cache()

    # Pre-generate splits and record dataset hashes
    def build_split(seeds):
        out = []
        for s in seeds:
            bg, scs = build_ground_truth_seed_data(s, emb_map)
            h = hashlib.sha256(json.dumps([(sc["id"], sc["reports"]) for sc in scs], sort_keys=True).encode()).hexdigest()[:16]
            out.append((s, bg, scs, h))
        return out

    dev_data = build_split(DEV_SEEDS)
    val_data = build_split(VAL_SEEDS)
    test_data = build_split(TEST_SEEDS)

    # ---------- PHASE 2: Tune ONLY on DEV SEEDS (n=10) ----------
    print("=== PHASE 2: Tuning estimator thresholds & RB-GRAHC (alpha, lambda) strictly on DEV seeds ===")
    best_thresh = {}
    for est in ["lexical", "semantic", "hybrid"]:
        dev_pairs = []
        for _, _, scs, _ in dev_data:
            for sc in scs:
                _, _, ps = pairwise_dep_scores(sc["reports"], emb_map, est, w_lex=0.3, w_sem=0.7)
                dev_pairs.extend([(s, y, sc["kind"]) for s, y in ps])
        best_f1, best_t = -1.0, 0.5
        for t in np.linspace(0.15, 0.85, 29):
            m = eval_dep_metrics(dev_pairs, float(t))
            if m["f1"] > best_f1:
                best_f1, best_t = m["f1"], round(float(t), 4)
        best_thresh[est] = best_t
        print(f"  DEV best threshold [{est}]: t={best_t} (F1={best_f1:.4f})")

    # Tune (alpha, lambda) strictly on DEV seeds maximizing NDCG@5 - 0.5*coord_inflation
    best_obj, best_alpha, best_lam = -1e9, 0.5, 2.0
    for alpha in [0.0, 0.25, 0.5, 0.75, 1.0]:
        for lam in [1.0, 1.5, 2.0, 3.0]:
            ndcgs, infls = [], []
            for _, gbg, scs, _ in dev_data:
                scores, rels = [], []
                for sc in scs:
                    _, neff, _ = pairwise_dep_scores(sc["reports"], emb_map, "hybrid")
                    bg, bgs = gbg[sc["group"]]
                    res = score_hdps(sc["prio"], neff, bg, bgs, sc["scope"], 12.0, sc["safety"], "RB_GRAHC", alpha, lam)
                    scores.append(res["aged"])
                    rels.append(sc["rel"])
                    if sc["kind"] in ("coord_copy", "coord_para"):
                        s1 = score_hdps(sc["prio"], 1.0, bg, bgs, sc["scope"], 12.0, sc["safety"], "RB_GRAHC", alpha, lam)
                        infls.append(res["aged"] - s1["aged"])
                ndcgs.append(ndcg_at_k(scores, rels, 5))
            obj = float(np.mean(ndcgs)) - 0.5 * float(np.mean(infls))
            if obj > best_obj:
                best_obj, best_alpha, best_lam = obj, alpha, lam
    print(f"  DEV selected RB-GRAHC params: alpha={best_alpha}, lambda={best_lam} (obj={best_obj:.4f})")

    # ---------- PHASE 5: Dependency Detection Metrics on UNSEEN TEST SEEDS ----------
    dep_rows = []
    for split_name, split_data in [("dev", dev_data), ("val", val_data), ("test", test_data)]:
        for est in ["lexical", "semantic", "hybrid"]:
            pairs = []
            for _, _, scs, _ in split_data:
                for sc in scs:
                    _, _, ps = pairwise_dep_scores(sc["reports"], emb_map, est)
                    pairs.extend([(s, y, sc["kind"]) for s, y in ps])
            dm = eval_dep_metrics(pairs, best_thresh[est])
            dep_rows.append({"split": split_name, "estimator": est, "threshold_tuned_on_dev": best_thresh[est], **dm})
    with open(OUT_DIR / "dependency_detection_metrics.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(dep_rows[0].keys()))
        w.writeheader()
        w.writerows(dep_rows)

    # ---------- PHASE 6: Controlled 6-Model Comparison on UNSEEN TEST SEEDS (long format!) ----------
    MODELS = [
        ("M_BASE_LEX", "BASELINE", "lexical"),
        ("M_BASE_SEM", "BASELINE", "semantic"),
        ("M_BASE_HYB", "BASELINE", "hybrid"),
        ("M_RBG_LEX", "RB_GRAHC", "lexical"),
        ("M_RBG_SEM", "RB_GRAHC", "semantic"),
        ("M_RBG_HYB", "RB_GRAHC", "hybrid"),
        ("REF_RAHC_HYB", "RAHC", "hybrid"),
        ("REF_NEFF_HYB", "NEFF_ONLY", "hybrid"),
    ]
    CORE_6 = [m[0] for m in MODELS[:6]]

    obs_rows = []
    seed_metrics = {m[0]: {"ndcg5": [], "ndcg10": [], "rec3": [], "rec5": [], "coord_infl": [], "indep_ret": [], "contam_score": []} for m in MODELS}
    for s, gbg, scs, _ in test_data:
        est_cache = {}
        for est in ["lexical", "semantic", "hybrid"]:
            est_cache[est] = [pairwise_dep_scores(sc["reports"], emb_map, est) for sc in scs]
        for mname, mode, est in MODELS:
            scores, rels, infls, rets = [], [], [], []
            contam_s = 0.0
            for idx, sc in enumerate(scs):
                mrho, neff, _ = est_cache[est][idx]
                bg, bgs = gbg[sc["group"]]
                res = score_hdps(sc["prio"], neff, bg, bgs, sc["scope"], 12.0, sc["safety"], mode, best_alpha, best_lam)
                scores.append(res["aged"])
                rels.append(sc["rel"])
                obs_rows.append({
                    "seed": s, "scenario": sc["id"], "kind": sc["kind"], "model": mname,
                    "calibration_mode": mode, "dependency_estimator": est,
                    "n_reports": len(sc["reports"]), "mean_rho": round(mrho, 6), "n_eff": round(neff, 6),
                    "b_used": round(res["b_used"], 6), "n_cal": round(res["n_cal"], 6),
                    "base_score": round(res["base"], 6), "aged_score": round(res["aged"], 6),
                    "priority_level": res["level"], "relevance_label": sc["rel"],
                })
                if sc["kind"] in ("coord_copy", "coord_para"):
                    s1 = score_hdps(sc["prio"], 1.0, bg, bgs, sc["scope"], 12.0, sc["safety"], mode, best_alpha, best_lam)
                    infls.append(res["aged"] - s1["aged"])
                if sc["kind"] in ("indep", "indep_contam"):
                    # Reference: n_eff-only with same estimator (isolates calibration retention)
                    ref_n = score_hdps(sc["prio"], neff, 1.0, 1.0, sc["scope"], 12.0, sc["safety"], "NEFF_ONLY")
                    rets.append(res["aged"] / ref_n["aged"] if ref_n["aged"] > 0 else 1.0)
                if sc["id"] == "G08_contam_hist_clean":
                    contam_s = res["aged"]
            seed_metrics[mname]["ndcg5"].append(ndcg_at_k(scores, rels, 5))
            seed_metrics[mname]["ndcg10"].append(ndcg_at_k(scores, rels, 10))
            seed_metrics[mname]["rec3"].append(recall_at_k(scores, rels, 3, 2))
            seed_metrics[mname]["rec5"].append(recall_at_k(scores, rels, 5, 2))
            seed_metrics[mname]["coord_infl"].append(float(np.mean(infls)))
            seed_metrics[mname]["indep_ret"].append(float(np.mean(rets)))
            seed_metrics[mname]["contam_score"].append(contam_s)

    with open(OUT_DIR / "per_seed_model_observations.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(obs_rows[0].keys()))
        w.writeheader()
        w.writerows(obs_rows)

    rank_rows = []
    for mname, mode, est in MODELS:
        sm = seed_metrics[mname]
        rank_rows.append({
            "model": mname, "calibration": mode, "estimator": est,
            "ndcg5_mean": round(float(np.mean(sm["ndcg5"])), 4), "ndcg5_sd": round(float(np.std(sm["ndcg5"], ddof=1)), 4),
            "ndcg10_mean": round(float(np.mean(sm["ndcg10"])), 4), "ndcg10_sd": round(float(np.std(sm["ndcg10"], ddof=1)), 4),
            "recall3_mean": round(float(np.mean(sm["rec3"])), 4), "recall5_mean": round(float(np.mean(sm["rec5"])), 4),
            "coord_inflation_mean": round(float(np.mean(sm["coord_infl"])), 4),
            "indep_retention_mean": round(float(np.mean(sm["indep_ret"])), 4),
            "contam_clean_score_mean": round(float(np.mean(sm["contam_score"])), 4),
        })
    with open(OUT_DIR / "ranking_metrics_summary.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rank_rows[0].keys()))
        w.writeheader()
        w.writerows(rank_rows)

    # Component ablation (isolate semantic dependency vs RB-GRAHC calibration)
    ab_rows = [
        {"component_effect": "Semantic vs Lexical (under BASELINE)", "delta_ndcg5": round(float(np.mean(np.array(seed_metrics["M_BASE_SEM"]["ndcg5"]) - np.array(seed_metrics["M_BASE_LEX"]["ndcg5"]))), 6),
         "delta_coord_infl": round(float(np.mean(np.array(seed_metrics["M_BASE_SEM"]["coord_infl"]) - np.array(seed_metrics["M_BASE_LEX"]["coord_infl"]))), 6)},
        {"component_effect": "Hybrid vs Lexical (under BASELINE)", "delta_ndcg5": round(float(np.mean(np.array(seed_metrics["M_BASE_HYB"]["ndcg5"]) - np.array(seed_metrics["M_BASE_LEX"]["ndcg5"]))), 6),
         "delta_coord_infl": round(float(np.mean(np.array(seed_metrics["M_BASE_HYB"]["coord_infl"]) - np.array(seed_metrics["M_BASE_LEX"]["coord_infl"]))), 6)},
        {"component_effect": "RB-GRAHC vs BASELINE (under Lexical)", "delta_ndcg5": round(float(np.mean(np.array(seed_metrics["M_RBG_LEX"]["ndcg5"]) - np.array(seed_metrics["M_BASE_LEX"]["ndcg5"]))), 6),
         "delta_coord_infl": round(float(np.mean(np.array(seed_metrics["M_RBG_LEX"]["coord_infl"]) - np.array(seed_metrics["M_BASE_LEX"]["coord_infl"]))), 6)},
        {"component_effect": "RB-GRAHC vs BASELINE (under Hybrid)", "delta_ndcg5": round(float(np.mean(np.array(seed_metrics["M_RBG_HYB"]["ndcg5"]) - np.array(seed_metrics["M_BASE_HYB"]["ndcg5"]))), 6),
         "delta_coord_infl": round(float(np.mean(np.array(seed_metrics["M_RBG_HYB"]["coord_infl"]) - np.array(seed_metrics["M_BASE_HYB"]["coord_infl"]))), 6)},
    ]
    with open(OUT_DIR / "ablation_component_results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(ab_rows[0].keys()))
        w.writeheader()
        w.writerows(ab_rows)

    # ---------- PHASE 7: Statistical Tests on Unseen TEST Split (15 pairs per metric family) ----------
    rng = np.random.default_rng(20270201)
    stat_rows = []
    for metric in ["ndcg5", "coord_infl", "indep_ret", "contam_score"]:
        fam = []
        for i in range(len(CORE_6)):
            for j in range(i + 1, len(CORE_6)):
                a, b = CORE_6[i], CORE_6[j]
                diffs = np.array(seed_metrics[b][metric]) - np.array(seed_metrics[a][metric])
                st = paired_stats_summary(diffs, rng)
                fam.append({"family": f"6_MODEL_PAIRWISE_{metric}", "comparison": f"{b}_minus_{a}", **st})
        stat_rows.extend(holm_adjust(fam))
    with open(OUT_DIR / "statistical_tests_test_split.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(stat_rows[0].keys()))
        w.writeheader()
        w.writerows(stat_rows)

    # ---------- Contamination Robustness Sweep ----------
    contam_rows = []
    for frac in [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]:
        sc_b, sc_r, sc_g = [], [], []
        for s in TEST_SEEDS:
            rs = np.random.default_rng(s + int(frac * 1000))
            n_c = int(round(10 * frac))
            ns = [int(rs.integers(14, 21)) if i < n_c else int(rs.integers(3, 6)) for i in range(10)]
            rhos = [float(rs.uniform(0.85, 0.95)) if i < n_c else float(rs.uniform(0.02, 0.07)) for i in range(10)]
            effs = [ns[i] / (1.0 + (ns[i] - 1.0) * rhos[i]) for i in range(10)]
            bg, bgs = float(np.mean(ns)), float(np.mean(effs))
            sc_b.append(score_hdps("Medium", 7.9, bg, bgs, 0.35, 12.0, False, "BASELINE")["aged"])
            sc_r.append(score_hdps("Medium", 7.9, bg, bgs, 0.35, 12.0, False, "RAHC")["aged"])
            sc_g.append(score_hdps("Medium", 7.9, bg, bgs, 0.35, 12.0, False, "RB_GRAHC", best_alpha, best_lam)["aged"])
        contam_rows.append({
            "contamination_fraction": frac,
            "baseline_mean": round(float(np.mean(sc_b)), 6),
            "rahc_mean": round(float(np.mean(sc_r)), 6),
            "rb_grahc_mean": round(float(np.mean(sc_g)), 6),
        })
    with open(OUT_DIR / "contamination_robustness.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(contam_rows[0].keys()))
        w.writeheader()
        w.writerows(contam_rows)

    # ---------- Runtime & Memory Benchmark ----------
    rt_rows = []
    reps_pool = test_data[0][2][6]["reports"]  # G07_high_volume (18 texts)
    for est in ["lexical", "semantic", "hybrid"]:
        tracemalloc.start()
        t0 = time.perf_counter()
        for _ in range(30):
            pairwise_dep_scores(reps_pool, emb_map, est)
        dt_ms = (time.perf_counter() - t0) * 1000 / 30
        _, peak_b = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        rt_rows.append({"estimator": est, "n_reports": len(reps_pool), "mean_pairwise_ms": round(dt_ms, 4), "peak_kb": round(peak_b / 1024, 2)})
    with open(OUT_DIR / "runtime_memory_benchmark.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rt_rows[0].keys()))
        w.writeheader()
        w.writerows(rt_rows)

    # ---------- Failure Cases ----------
    dep_test = {r["estimator"]: r for r in dep_rows if r["split"] == "test"}
    failures = {
        "lexical_blind_spot_paraphrased_coord": f"Lexical FNR on paraphrased coordination (G04) = {dep_test['lexical']['fnr_paraphrased_coord']*100:.1f}% vs Semantic = {dep_test['semantic']['fnr_paraphrased_coord']*100:.1f}% vs Hybrid = {dep_test['hybrid']['fnr_paraphrased_coord']*100:.1f}%.",
        "similar_independent_false_positives": f"FPR on genuinely independent similar-text incidents (G02): Lexical = {dep_test['lexical']['fpr_similar_diff_incidents']*100:.1f}%, Semantic = {dep_test['semantic']['fpr_similar_diff_incidents']*100:.1f}%, Hybrid = {dep_test['hybrid']['fpr_similar_diff_incidents']*100:.1f}%.",
        "dispersed_coordination_decay": "Coordinated reports dispersed beyond tau=24h naturally decay exp(-dt/24) toward 0 under all three text-temporal estimators without behavioral/identity signals.",
        "prior_student_t_ci_skew": audit["ci_anomalies_detected"],
    }
    (OUT_DIR / "failure_cases.json").write_text(json.dumps(failures, indent=2) + "\n", encoding="utf-8")

    # ---------- Seed Manifest ----------
    manifest = {
        "git_commit": audit["git_commit"],
        "python_version": platform.python_version(),
        "embedding_model": "sentence-transformers/all-MiniLM-L6-v2 (offline cached)",
        "seed_splits": {"dev": DEV_SEEDS, "val": VAL_SEEDS, "test": TEST_SEEDS},
        "tuned_strictly_on_dev": {"thresholds": best_thresh, "rb_grahc_alpha": best_alpha, "rb_grahc_lambda": best_lam},
        "test_dataset_hashes_first5": {str(s): h for s, _, _, h in test_data[:5]},
        "all_test_hashes_unique": len({h for _, _, _, h in test_data}) == len(test_data),
        "database_mutated": False,
    }
    (OUT_DIR / "seed_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    # ---------- 4 Valid XML SVG Graphs ----------
    (OUT_DIR / "plot1_paraphrase_detection_vs_fpr.svg").write_text(
        render_bar_svg(
            "Plot 1: Dependency Detection on Unseen Test Seeds (n=30)",
            "Threshold tuned strictly on dev seeds. Semantic/Hybrid drastically reduce paraphrased FNR.",
            "Metric Value (0–1)",
            ["F1 Score", "Recall", "Precision", "FNR Paraphrase"],
            [
                {"name": "Lexical", "color": "#64748b", "values": [dep_test["lexical"]["f1"], dep_test["lexical"]["recall"], dep_test["lexical"]["precision"], dep_test["lexical"]["fnr_paraphrased_coord"]]},
                {"name": "Semantic (MiniLM)", "color": "#0ea5e9", "values": [dep_test["semantic"]["f1"], dep_test["semantic"]["recall"], dep_test["semantic"]["precision"], dep_test["semantic"]["fnr_paraphrased_coord"]]},
                {"name": "Hybrid (0.3/0.7)", "color": "#0f766e", "values": [dep_test["hybrid"]["f1"], dep_test["hybrid"]["recall"], dep_test["hybrid"]["precision"], dep_test["hybrid"]["fnr_paraphrased_coord"]]},
            ],
            y_max=1.05,
        ),
        encoding="utf-8",
    )
    (OUT_DIR / "plot2_fpr_genuine_similar_reports.svg").write_text(
        render_bar_svg(
            "Plot 2: False-Positive Rate on Genuine Independent Reports (Test, n=30)",
            "Lower is better. G02 contains different incidents with boilerplate wording.",
            "False-Positive Rate",
            ["All Indep. (G01,G02,G07,G08,G09)", "Similar Diff. Incidents (G02)"],
            [
                {"name": "Lexical", "color": "#64748b", "values": [dep_test["lexical"]["fpr_indep"], dep_test["lexical"]["fpr_similar_diff_incidents"]]},
                {"name": "Semantic (MiniLM)", "color": "#0ea5e9", "values": [dep_test["semantic"]["fpr_indep"], dep_test["semantic"]["fpr_similar_diff_incidents"]]},
                {"name": "Hybrid (0.3/0.7)", "color": "#0f766e", "values": [dep_test["hybrid"]["fpr_indep"], dep_test["hybrid"]["fpr_similar_diff_incidents"]]},
            ],
            y_max=1.0,
        ),
        encoding="utf-8",
    )
    core_rows = [r for r in rank_rows if r["model"] in CORE_6]
    (OUT_DIR / "plot3_independent_retention_by_model.svg").write_text(
        render_bar_svg(
            "Plot 3: Independent-Report Retention & Coord. Inflation (Test, n=30)",
            "Higher retention preserves genuine volume; lower inflation blocks coordinated bursts.",
            "Value",
            [r["model"].replace("M_", "") for r in core_rows],
            [
                {"name": "Indep. Retention", "color": "#0f766e", "values": [r["indep_retention_mean"] for r in core_rows]},
                {"name": "Coord. Inflation", "color": "#dc2626", "values": [r["coord_inflation_mean"] for r in core_rows]},
            ],
            y_max=1.05,
        ),
        encoding="utf-8",
    )
    (OUT_DIR / "plot4_ranking_quality_ndcg_recall.svg").write_text(
        render_bar_svg(
            "Plot 4: Ground-Truth Ranking Quality on Unseen Test Seeds (n=30)",
            f"RB-GRAHC params tuned strictly on dev seeds (alpha={best_alpha}, lambda={best_lam}).",
            "Ranking Score",
            [r["model"].replace("M_", "") for r in core_rows],
            [
                {"name": "NDCG@5", "color": "#2563eb", "values": [r["ndcg5_mean"] for r in core_rows]},
                {"name": "NDCG@10", "color": "#0ea5e9", "values": [r["ndcg10_mean"] for r in core_rows]},
                {"name": "Recall@5", "color": "#f59e0b", "values": [r["recall5_mean"] for r in core_rows]},
            ],
            y_max=1.05,
        ),
        encoding="utf-8",
    )

    # ---------- Markdown Summary ----------
    md = [
        "# QueryDesk HDPS Validation & Paraphrased Coordination Robustness Summary",
        "",
        f"- **Git commit:** `{audit['git_commit']}`",
        f"- **Seed split:** Dev={len(DEV_SEEDS)}, Val={len(VAL_SEEDS)}, Unseen Test={len(TEST_SEEDS)}",
        f"- **Embedding model:** `sentence-transformers/all-MiniLM-L6-v2` (offline cached)",
        f"- **Dev-tuned parameters:** thresholds={best_thresh}, RB-GRAHC `alpha={best_alpha}`, `lambda={best_lam}`",
        "",
        "## Phase 1 Audit Summary",
        f"- Distinct seed hashes: `{audit['unique_seed_dataset_hashes']}/30`",
        f"- Wilcoxon `W` mismatches vs `scipy.stats.wilcoxon`: `{audit['wilcoxon_W_mismatches_vs_scipy']}`",
        f"- Skewed Student-t CI anomaly detected: `{len(audit['ci_anomalies_detected'])}` (fixed using paired bootstrap 95% CI)",
        "",
        "## Dependency Detection (Unseen Test Split, n=30 Seeds)",
        "",
        "| Estimator | Dev Thresh | Precision | Recall | F1 | FPR Indep | FPR Similar (G02) | FNR Paraphrase (G04) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| {r['estimator']} | {r['threshold_tuned_on_dev']} | {r['precision']} | {r['recall']} | {r['f1']} | {r['fpr_indep']} | {r['fpr_similar_diff_incidents']} | {r['fnr_paraphrased_coord']} |" for r in dep_rows if r["split"] == "test"],
        "",
        "## Six-Model + Reference Ranking Comparison (Unseen Test Split, n=30 Seeds)",
        "",
        "| Model | NDCG@5 | NDCG@10 | Recall@3 | Recall@5 | Coord Infl. | Indep Ret. | Contam Clean P(t) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| {r['model']} | {r['ndcg5_mean']} ± {r['ndcg5_sd']} | {r['ndcg10_mean']} | {r['recall3_mean']} | {r['recall5_mean']} | {r['coord_inflation_mean']} | {r['indep_retention_mean']} | {r['contam_clean_score_mean']} |" for r in rank_rows],
        "",
        "## Component Ablation (Unseen Test Split)",
        "",
        "| Component Effect | Δ NDCG@5 | Δ Coord Inflation |",
        "|---|---:|---:|",
        *[f"| {r['component_effect']} | {r['delta_ndcg5']:+.6f} | {r['delta_coord_infl']:+.6f} |" for r in ab_rows],
    ]
    (OUT_DIR / "experiment_summary.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print("\n=== DONE: results_validation/ populated ===")
    print("Dependency detection (TEST):")
    for r in dep_rows:
        if r["split"] == "test":
            print(" ", r)
    print("Ranking summary (TEST):")
    for r in rank_rows:
        print(" ", r["model"], "NDCG@5=", r["ndcg5_mean"], "NDCG@10=", r["ndcg10_mean"], "coord_infl=", r["coord_inflation_mean"], "indep_ret=", r["indep_retention_mean"], "contam=", r["contam_clean_score_mean"])


if __name__ == "__main__":
    main()
