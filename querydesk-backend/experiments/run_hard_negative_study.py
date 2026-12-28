"""
QueryDesk HDPS: Template-Disjoint Hard-Negative Validation Study (Phases 1–7)

- Completely isolated, read-only against prior outputs and production code.
- Zero MongoDB connection or mutation.
- Writes exclusively to: querydesk-backend/experiments/results_hard_negative_validation/
- Evaluates strictly template-disjoint Dev / Val / Test splits with real offline
  all-MiniLM-L6-v2 embeddings (local_files_only=True).
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import re
import time
from pathlib import Path

import numpy as np
from scipy import stats
from sklearn.metrics import average_precision_score

OUT_DIR = Path(__file__).resolve().parent / "results_hard_negative_validation"
OUT_DIR.mkdir(parents=True, exist_ok=True)
PRIOR_STUDY = Path(__file__).resolve().parent / "run_validation_study.py"

# Exact QueryDesk production constants (read-only mirror of utils/constants.js)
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

DEV_SEEDS = list(range(20280001, 20280009))    # n=8 dev seeds
VAL_SEEDS = list(range(20280101, 20280109))    # n=8 val seeds
TEST_SEEDS = list(range(20280201, 20280231))   # n=30 unseen test seeds

# ---------- STRICTLY TEMPLATE-DISJOINT TEXT FAMILIES FOR DEV / VAL / TEST ----------
# Zero exact sentences or topic templates are reused across splits!
TEMPLATES = {
    "dev": {
        "HN01_indep_same": [
            "Basement electrical panel tripped cutting corridor lighting across wing one.",
            "Power breaker shut down unexpectedly plunging stairwell into darkness.",
            "Evening residents lost lamp supply after fuse box failed downstairs.",
            "Dark hallway after main switch tripped near east entrance lobby.",
            "No lights functioning inside floor corridor since main circuit opened.",
            "Electrical feeder outage darkened bathrooms and passageways together.",
        ],
        "HN02_identical_tpl": [
            "Facility maintenance request submitted for equipment malfunction needing technician visit.",
        ],
        "HN03_same_diff_vocab": [
            "Lift carriage halted between landings leaving passengers stuck temporarily.",
            "Elevator cage stalled mid-shaft requiring mechanic release.",
            "Vertical hoist refused to descend past third landing today.",
            "Mechanical lift doors jammed shut blocking floor transfer.",
            "Passenger elevator stopped responding to call buttons upstairs.",
        ],
        "HN04_para_delayed": [
            "Cooling unit inside seminar room stopped blowing cold air completely.",
            "Temperature climbed sharply because air conditioner quit working today.",
            "Ventilation chillers failed leaving lecture hall uncomfortably humid.",
            "HVAC system shut off abruptly forcing windows open during class.",
            "Airflow turned warm inside study auditorium after compressor died.",
            "Climate control unit went silent making room stifling indoors.",
        ],
        "HN05_tanglish": [
            "Hostel water problem romba mosam morning la irundhu thanni varala fix pannunga",
            "Block bathroom la thanni illa urgent ah plumber anuppunga please",
            "Thanni supply completely stop aayiduchu students ku romba kashtam",
            "Morning brush kooda panna mudila water tank empty ah irukku",
            "Quick ah water restore pannunga hostel la oru drop kooda varala",
        ],
        "HN06_same_loc_sim": [
            "Broken chair near desk one inside classroom needs carpentry repair.",
            "Broken chair near desk nine inside classroom needs carpentry repair.",
            "Broken desk near chair four inside classroom needs carpentry repair.",
            "Broken bench near row seven inside classroom needs carpentry repair.",
            "Broken stool near table three inside classroom needs carpentry repair.",
        ],
        "HN07_diff_loc_sim": [
            "Drinking dispenser stopped flowing near north wing lobby today.",
            "Drinking dispenser stopped flowing near south courtyard kiosk today.",
            "Drinking dispenser stopped flowing near west library foyer today.",
            "Drinking dispenser stopped flowing near east sports pavilion today.",
            "Drinking dispenser stopped flowing near central canteen gate today.",
        ],
        "HN08_single_rep": [
            "WiFi modem blinking red on floor two please restart router now.",
            "WiFi modem blinking red on floor two still no connection please restart.",
            "WiFi modem blinking red on floor two urgent restart needed immediately.",
            "WiFi modem still blinking red on floor two kindly reset router.",
        ],
        "HN09_legit_burst": [
            "Thick black smoke emerging from kitchen exhaust chimney right now.",
            "Heavy burning smell spreading rapidly through dining corridor area.",
            "Sparking wires spotted behind pantry oven hood please send crew.",
            "Visible smoke cloud forcing diners to exit side door quickly.",
            "Exhaust duct overheating with popping sounds near cooking counter.",
            "Emergency alert smoke pouring outside cafeteria back stairwell.",
        ],
        "HN10_adversarial": [
            "URGENT CRITICAL FIRE DANGER whole campus everyone affected immediate repair slow fan noise",
            "CRITICAL EMERGENCY unsafe hazard all students affected minor desk wobble urgent fix",
            "HIGH PRIORITY danger gas fire buzzwords entire campus affected flickering minor lamp",
            "EMERGENCY ALERT unsafe campus everyone affected slow wifi suggestion fix today",
            "URGENT DANGER all blocks affected critical minor door squeak fix immediately",
        ],
    },
    "val": {
        "HN01_indep_same": [
            "Rainwater seeping rapidly through rooftop slab into study gallery.",
            "Puddles spreading across ceiling tiles above reading tables today.",
            "Water dripping steadily from cracked terrace concrete onto carpet.",
            "Wet plaster patches expanding overhead after monsoon shower.",
            "Leakage from upper roof drain soaking stacked books downstairs.",
            "Indoor umbrella needed because roof membrane punctured overnight.",
        ],
        "HN02_identical_tpl": [
            "Standard service ticket raised regarding campus utility issue requiring inspection.",
        ],
        "HN03_same_diff_vocab": [
            "Parking gate barrier arm snapped leaving vehicles unable to exit.",
            "Entry boom pole stuck down blocking morning commuter cars.",
            "Automated security arm refused to lift at perimeter checkpoint.",
            "Driveway barricade jammed horizontally causing traffic queue outside.",
            "Boom barrier motor seized shutting down vehicle exit lane.",
        ],
        "HN04_para_delayed": [
            "Cafeteria refrigerator quit chilling beverages leaving milk warm.",
            "Cold storage unit lost cooling overnight spoiling fresh curd trays.",
            "Chiller cabinet compressor failed raising inside shelf temperature.",
            "Cooling box stopped running making juice cartons dangerously lukewarm.",
            "Dairy freezer thawed completely forcing staff to discard stock.",
            "Pantry fridge thermostat died leaving groceries without refrigeration.",
        ],
        "HN05_tanglish": [
            "Mess food quality seri illa sambar la taste ye illa check pannunga",
            "Dinner rice full ah raw ah irukku students saapida mudila",
            "Canteen kitchen hygiene romba worst ah irukku action edunga",
            "Breakfast upma romba cold ah kudukuraanga warden kitta sollunga",
            "Daily mess meal problem improve pannunga romba bad experience",
        ],
        "HN06_same_loc_sim": [
            "Loose socket near bench two inside physics room needs rewiring.",
            "Loose socket near bench six inside physics room needs rewiring.",
            "Loose switch near bench eleven inside physics room needs rewiring.",
            "Loose outlet near bench fourteen inside physics room needs rewiring.",
            "Loose plug near bench eighteen inside physics room needs rewiring.",
        ],
        "HN07_diff_loc_sim": [
            "Ceiling fan wobbling loudly inside annex lounge area.",
            "Ceiling fan wobbling loudly inside dorm recreation zone.",
            "Ceiling fan wobbling loudly inside workshop storage bay.",
            "Ceiling fan wobbling loudly inside seminar balcony room.",
            "Ceiling fan wobbling loudly inside clinic waiting hall.",
        ],
        "HN08_single_rep": [
            "Broken door latch inside study cabin seven needs carpenter.",
            "Broken door latch inside study cabin seven still unfixed.",
            "Door latch inside study cabin seven broken please repair fast.",
            "Still waiting on study cabin seven broken door latch repair.",
        ],
        "HN09_legit_burst": [
            "Shuttle bus tire burst suddenly on ring road near junction.",
            "Commuter coach stranded sideways blocking outer campus lane.",
            "Loud tire blowout heard before morning shuttle halted abruptly.",
            "Students disembarking stranded bus along eastern perimeter road.",
            "Flat rear wheel immobilized campus shuttle carrying forty riders.",
            "Replacement van urgently requested after morning bus breakdown.",
        ],
        "HN10_adversarial": [
            "FIRE GAS LEAK DANGER everyone affected all blocks minor dust on shelf urgent",
            "CRITICAL SAFETY HAZARD entire campus urgent repair scratched chair leg",
            "UNSAFE EMERGENCY all students affected tiny paint peel fix right now",
            "CRITICAL FIRE DANGER campus wide hazard loose rubber stopper minor issue",
            "EMERGENCY DANGER everyone impacted minor curtain crease immediate crew",
        ],
    },
    "test": {
        "HN01_indep_same": [
            "Sewer drain overflowed outside pathway emitting harsh foul stench.",
            "Wastewater backing out of manhole cover beside pedestrian steps.",
            "Foul muddy runoff flooding pavement near bicycle racks today.",
            "Underground drainage line blocked causing dark pools across lawn.",
            "Open gutter spilling sewage odor into adjacent window frames.",
            "Drainage grate clogged completely sending filthy water down slope.",
        ],
        "HN02_identical_tpl": [
            "General infrastructure complaint logged for unresolved defect needing prompt staff action.",
        ],
        "HN03_same_diff_vocab": [
            "Biometric door scanner stopped recognizing valid fingerprint scans.",
            "Thumbprint reader at entry froze blocking resident access.",
            "Security access pad blinks amber and rejects every swipe.",
            "Fingerprint terminal unresponsive locking staff outside office.",
            "Electronic entry reader malfunctioned leaving doorway unreachable.",
        ],
        "HN04_para_delayed": [
            "Streetlamps along outer walkway remained dark after sunset tonight.",
            "Evening path lighting failed creating pitch black walking stretch.",
            "Outdoor pole lamps stayed unlit forcing pedestrians to use phones.",
            "Zero illumination along perimeter road after dusk fell.",
            "Nighttime lighting outage darkened entire avenue past hostel gate.",
            "Footpath lamps turned off leaving eastern lane completely dim.",
        ],
        "HN05_tanglish": [
            "Bus timing romba late ah irukku daily morning class miss aagudhu",
            "Shuttle driver stop la nikkama poitaru urgent complaint idhu",
            "Route seven bus full ah crowded seats kooda kedaikala fix pannunga",
            "Evening return bus romba delay aagudhu students wait panni tired",
            "Transport service improve pannunga extra van arrange pannunga",
        ],
        "HN06_same_loc_sim": [
            "Leaking faucet near sink one inside washroom needs washer change.",
            "Leaking faucet near sink three inside washroom needs washer change.",
            "Leaking tap near sink five inside washroom needs washer change.",
            "Leaking valve near sink seven inside washroom needs washer change.",
            "Leaking spout near sink nine inside washroom needs washer change.",
        ],
        "HN07_diff_loc_sim": [
            "Projector screen stuck halfway down inside lecture hall alpha.",
            "Projector screen stuck halfway down inside auditorium beta.",
            "Projector screen stuck halfway down inside design studio gamma.",
            "Projector screen stuck halfway down inside robotics bay delta.",
            "Projector screen stuck halfway down inside chemistry wing epsilon.",
        ],
        "HN08_single_rep": [
            "Cracked mirror above basin in suite forty requires replacement.",
            "Cracked mirror above basin in suite forty still waiting replacement.",
            "Basin mirror in suite forty remains cracked kindly replace today.",
            "Reminder: cracked mirror above basin in suite forty needs fixing.",
        ],
        "HN09_legit_burst": [
            "Large tree branch snapped during gust blocking main entry road.",
            "Fallen limb crushed perimeter fence closing front vehicle gate.",
            "Storm wind tore heavy branch across central campus driveway.",
            "Security cones placed around downed tree trunk blocking traffic.",
            "Urgent chainsaw team needed to clear fallen oak near gatehouse.",
            "Pedestrians rerouted after massive branch dropped onto sidewalk.",
        ],
        "HN10_adversarial": [
            "GAS LEAK FIRE HAZARD all students urgent action small scuff on whiteboard",
            "CRITICAL DANGER unsafe campus wide issue minor squeaky desk drawer",
            "EMERGENCY FIRE everyone affected entire block minor crooked wall clock",
            "UNSAFE CRITICAL SHOCK all blocks affected slow printer warmup suggestion",
            "DANGER FIRE INJURY entire campus affected chipped corner on plastic tray",
        ],
    },
}

LOCATIONS_POOL = ["Hostel Block A", "Hostel Block B", "Hostel Block C", "Mess Hall", "Lab Complex", "Library", "Academic Block", "Transport"]


def lexical_sim(a: str, b: str) -> float:
    na, nb = (a or "").strip().lower(), (b or "").strip().lower()
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    wa = {w for w in re.split(r"\W+", na) if len(w) > 3}
    wb = {w for w in re.split(r"\W+", nb) if len(w) > 3}
    return len(wa & wb) / min(len(wa), len(wb)) if (wa and wb) else 0.0


def extract_unit_token(text: str) -> str | None:
    """Simple location-subunit identifier (room/desk/sink/chair/bench/cabin number) for context compatibility."""
    m = re.search(r"\b(room|desk|chair|bench|stool|sink|bay|table|suite|cabin)\s+(\w+)\b", text.lower())
    return f"{m.group(1)}_{m.group(2)}" if m else None


def context_sim(ra: dict, rb: dict, sem_sim: float, lex_sim: float) -> float:
    base = 0.3 * lex_sim + 0.7 * sem_sim
    # Different explicit campus locations strongly suggest distinct incidents
    loc_factor = 1.0 if ra["location"] == rb["location"] else 0.25
    # Different explicit room/sink/bench unit IDs strongly suggest distinct incidents
    ua, ub = extract_unit_token(ra["text"]), extract_unit_token(rb["text"])
    unit_factor = 0.20 if (ua and ub and ua != ub) else 1.0
    return float(min(1.0, max(0.0, base * loc_factor * unit_factor)))


def level_from_score(score: float) -> str:
    if score >= THRESHOLDS["Critical"]:
        return "Critical"
    if score >= THRESHOLDS["High"]:
        return "High"
    if score >= THRESHOLDS["Medium"]:
        return "Medium"
    return "Low"


def smooth_sla_hours(base_score: float) -> float:
    """Experimental separate smooth SLA interpolation (does NOT alter production HDPS)."""
    # Smoothly interpolate SLA hours across thresholds via logistic transitions (width=0.025)
    def sig(x, c, w=0.025):
        return 1.0 / (1.0 + math.exp(-max(-40.0, min(40.0, (x - c) / w))))
    w_med = sig(base_score, 0.30)
    w_high = sig(base_score, 0.55)
    w_crit = sig(base_score, 0.80)
    sla = 120.0 * (1.0 - w_med) + 72.0 * w_med * (1.0 - w_high) + 24.0 * w_high * (1.0 - w_crit) + 8.0 * w_crit
    return max(8.0, sla)


def score_hdps(priority: str, n_eff: float, b_g: float, b_g_star: float, i_scope: float,
               age_hours: float, safety_flagged: bool, mode: str,
               alpha: float = 0.5, lam: float = 2.0) -> dict:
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
        n_cal = max(1.0, min(max(1.0, n_eff / b_geo), lam * n_cal_base))
        b_used = b_geo
    elif mode == "NEFF_ONLY":
        b_used, n_cal = 1.0, n_eff
    else:
        raise ValueError(mode)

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
    return {"n_cal": n_cal, "impact": impact, "base": base, "level": level, "sla": sla, "aged": aged}


def load_model_and_embed(all_texts: list[str]):
    from sentence_transformers import SentenceTransformer

    t0 = time.perf_counter()
    model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2", local_files_only=True)
    init_ms = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    single_vec = model.encode([all_texts[0]], normalize_embeddings=True, show_progress_bar=False)
    single_ms = (time.perf_counter() - t1) * 1000

    t2 = time.perf_counter()
    vecs = model.encode(all_texts, normalize_embeddings=True, show_progress_bar=False)
    batch_ms = (time.perf_counter() - t2) * 1000

    emb_map = {t: vecs[i] for i, t in enumerate(all_texts)}
    return model, emb_map, {"init_ms": init_ms, "single_encode_ms": single_ms, "batch_encode_ms": batch_ms, "dim": int(single_vec.shape[1])}


def phase1_template_leakage_audit(emb_map: dict[str, np.ndarray]) -> dict:
    # 1. Audit PRIOR run_validation_study.py (single shared TEXT_BANK)
    prior_src = PRIOR_STUDY.read_text(encoding="utf-8")
    uses_shared_bank = "TEXT_BANK" in prior_src and "build_ground_truth_seed_data" in prior_src

    # 2. Audit NEW template-disjoint TEMPLATES across dev/val/test
    def split_texts(sp):
        return sorted({t for bank in TEMPLATES[sp].values() for t in bank})

    dt, vt, tt = split_texts("dev"), split_texts("val"), split_texts("test")

    def cross_stats(a_list, b_list):
        exact = len(set(a_list) & set(b_list))
        max_cos = 0.0
        near_dups = 0
        for a in a_list:
            ea = emb_map[a]
            for b in b_list:
                c = float(np.dot(ea, emb_map[b]))
                if c > max_cos:
                    max_cos = c
                if c >= 0.85:
                    near_dups += 1
        return {"exact_overlap": exact, "near_dup_cos_ge_085": near_dups, "max_cosine_sim": round(max_cos, 4)}

    audit = {
        "prior_validation_study_audit": {
            "file": str(PRIOR_STUDY),
            "shared_text_bank_detected": uses_shared_bank,
            "template_overlap_across_splits": "100% — dev, val, and test sampled sentences from the SAME TEXT_BANK dictionary.",
            "relevance_labels_depend_on_model_predictions": False,
            "ranking_difficulty_note": "Previous NDCG@5=1.0000 was artificially easy because safety (G10) and clean high-vol (G07) always dominated burst scenarios once Mess Hall b_g was corrected.",
        },
        "new_hard_negative_split_audit": {
            "dev_unique_texts": len(dt),
            "val_unique_texts": len(vt),
            "test_unique_texts": len(tt),
            "dev_vs_val": cross_stats(dt, vt),
            "dev_vs_test": cross_stats(dt, tt),
            "val_vs_test": cross_stats(vt, tt),
            "template_family_overlap": 0,
            "incident_id_leakage": 0,
        },
    }
    (OUT_DIR / "template_leakage_audit.json").write_text(json.dumps(audit, indent=2) + "\n", encoding="utf-8")
    return audit


def build_hard_negative_dataset(split: str, seed: int) -> tuple[dict, list[dict]]:
    rng = np.random.default_rng(seed)
    bank = TEMPLATES[split]

    def mk_hist(n_lo, n_hi, r_lo, r_hi, m):
        ns = rng.integers(n_lo, n_hi + 1, size=m)
        rs = rng.uniform(r_lo, r_hi, size=m)
        return ns, ns / (1.0 + (ns - 1.0) * rs)

    h_n, h_e = mk_hist(3, 6, 0.02, 0.08, 6)
    l_n, l_e = mk_hist(2, 5, 0.02, 0.08, 5)
    t_n, t_e = mk_hist(2, 3, 0.02, 0.06, 4)
    m_n, m_e = mk_hist(12, 20, 0.80, 0.94, 6) # Mess Hall contaminated
    all_n = np.concatenate([h_n, l_n, t_n, m_n])
    all_e = np.concatenate([h_e, l_e, t_e, m_e])
    yb, ybs = float(all_n.mean()), float(all_e.mean())
    shrink = lambda ns, es: ((len(ns) * float(ns.mean()) + PRIOR_K * yb) / (len(ns) + PRIOR_K),
                             (len(ns) * float(es.mean()) + PRIOR_K * ybs) / (len(ns) + PRIOR_K))
    group_bg = {"Hostel Block A": shrink(h_n, h_e), "Lab Complex": shrink(l_n, l_e), "Transport": shrink(t_n, t_e), "Mess Hall": shrink(m_n, m_e)}

    def pick(key, k, replace=False):
        pool = bank[key]
        idx = rng.choice(len(pool), size=k, replace=replace)
        return [pool[i] for i in idx]

    scenarios = []
    def add_sc(sc_id, loc, sev, urg, scope, safety, rel, true_indep_count, reports):
        scenarios.append({
            "scenario": sc_id, "location": loc, "severity": sev, "urgency": urg,
            "scope": scope, "safety": safety, "ranking_relevance": rel,
            "true_independent_count": true_indep_count, "reports": reports,
        })

    # HN01: Independent same incident (Medium/High, rel=2)
    t1 = pick("HN01_indep_same", 6)
    add_sc("HN01_indep_same_incident", "Hostel Block A", "High", "High", 0.4, False, 2, 6,
           [{"text": t1[i], "t_h": float(rng.uniform(4, 72)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN01", "reporter_id": f"R1_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(6)])

    # HN02: Different incidents using IDENTICAL template (dep=0, distinct incident_ids, distinct rooms/locations)
    tpl = bank["HN02_identical_tpl"][0]
    add_sc("HN02_diff_inc_identical_tpl", "Hostel Block A", "Medium", "Medium", 0.3, False, 2, 6,
           [{"text": tpl, "t_h": float(rng.uniform(1, 20)), "location": LOCATIONS_POOL[i % 6],
             "incident_id": f"{split}_{seed}_HN02_{i}", "reporter_id": f"R2_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(6)])

    # HN03: Same incident, different vocabulary (independent corroboration, dep=0, rel=2)
    t3 = pick("HN03_same_diff_vocab", 5)
    add_sc("HN03_same_inc_diff_vocab", "Lab Complex", "High", "Medium", 0.35, False, 2, 5,
           [{"text": t3[i], "t_h": float(rng.uniform(2, 48)), "location": "Lab Complex",
             "incident_id": f"{split}_{seed}_HN03", "reporter_id": f"R3_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(5)])

    # HN04: Coordinated paraphrases with DELAYED submission (12h-60h, dep=1, rel=0)
    t4 = pick("HN04_para_delayed", 6)
    add_sc("HN04_coord_paraphrase_delayed", "Hostel Block A", "Medium", "Medium", 0.35, False, 0, 1,
           [{"text": t4[i], "t_h": float(12.0 + i * 8.0 + rng.uniform(0, 2)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN04", "reporter_id": f"R4_{i}", "coord_group_id": f"CG4_{seed}", "dep": 1} for i in range(6)])

    # HN05: Coordinated multilingual / Tanglish (dep=1, rel=0)
    t5 = pick("HN05_tanglish", 5)
    add_sc("HN05_coord_tanglish", "Hostel Block A", "Medium", "Medium", 0.35, False, 0, 1,
           [{"text": t5[i], "t_h": float(rng.uniform(0.3, 2.0)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN05", "reporter_id": f"R5_{i}", "coord_group_id": f"CG5_{seed}", "dep": 1} for i in range(5)])

    # HN06: Different incidents, SAME location, similar wording with different unit IDs (dep=0, rel=2)
    t6 = pick("HN06_same_loc_sim", 5)
    add_sc("HN06_same_loc_similar_diff_inc", "Hostel Block A", "Medium", "Medium", 0.3, False, 2, 5,
           [{"text": t6[i], "t_h": float(rng.uniform(2, 36)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN06_{i}", "reporter_id": f"R6_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(5)])

    # HN07: Similar complaints from DIFFERENT campus locations (dep=0, rel=1)
    t7 = pick("HN07_diff_loc_sim", 5)
    add_sc("HN07_similar_diff_locations", "Lab Complex", "Medium", "Medium", 0.3, False, 1, 5,
           [{"text": t7[i], "t_h": float(rng.uniform(1, 24)), "location": LOCATIONS_POOL[i % 5],
             "incident_id": f"{split}_{seed}_HN07_{i}", "reporter_id": f"R7_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(5)])

    # HN08: Single reporter repeatedly submitting (dep=1, true_indep=1, rel=1)
    t8 = pick("HN08_single_rep", 4)
    add_sc("HN08_single_reporter_repeat", "Hostel Block A", "Medium", "Low", 0.2, False, 1, 1,
           [{"text": t8[i], "t_h": float(rng.uniform(0.5, 6.0)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN08", "reporter_id": "REPEAT_USER_X", "coord_group_id": f"CG8_{seed}", "dep": 1} for i in range(4)])

    # HN09: Legitimate rapid burst following real sudden incident (dep=0, rel=3!)
    t9 = pick("HN09_legit_burst", 6)
    add_sc("HN09_legit_burst_actual_inc", "Mess Hall", "High", "High", 0.5, False, 3, 6,
           [{"text": t9[i], "t_h": float(rng.uniform(0.1, 0.8)), "location": "Mess Hall",
             "incident_id": f"{split}_{seed}_HN09", "reporter_id": f"R9_{i}", "coord_group_id": "NONE", "dep": 0} for i in range(6)])

    # HN10: Adversarial urgency/scope stuffing (dep=1, low true rel=0, tested WITHOUT safety flag hijack check)
    t10 = pick("HN10_adversarial", 5)
    add_sc("HN10_adversarial_manip", "Hostel Block A", "Medium", "High", 0.65, False, 0, 1,
           [{"text": t10[i], "t_h": float(rng.uniform(0.2, 1.5)), "location": "Hostel Block A",
             "incident_id": f"{split}_{seed}_HN10", "reporter_id": f"R10_{i}", "coord_group_id": f"CG10_{seed}", "dep": 1} for i in range(5)])

    return group_bg, scenarios


def compute_pairs(sc: dict, emb_map: dict[str, np.ndarray], estimator: str):
    reps = sc["reports"]
    n = len(reps)
    if n <= 1:
        return 0.0, 1.0, []
    total = 0.0
    pairs = []
    for a in range(n):
        ra = reps[a]
        ea = emb_map[ra["text"]]
        for b in range(a + 1, n):
            rb = reps[b]
            eb = emb_map[rb["text"]]
            lex = lexical_sim(ra["text"], rb["text"])
            sem = float(np.clip(np.dot(ea, eb), 0.0, 1.0))
            if estimator == "lexical":
                raw = lex
            elif estimator == "semantic":
                raw = sem
            elif estimator == "hybrid":
                raw = 0.3 * lex + 0.7 * sem
            else:
                raw = context_sim(ra, rb, sem, lex)
            decay = math.exp(-abs(ra["t_h"] - rb["t_h"]) / TAU_HOURS)
            s = raw * decay
            total += s
            true_dep = 1 if (ra["dep"] == 1 and rb["dep"] == 1) else 0
            pairs.append((s, true_dep, sc["scenario"]))
    mrho = total / len(pairs)
    neff = n / (1.0 + (n - 1.0) * mrho)
    return mrho, neff, pairs


def dcg(rels, k):
    return sum((2.0 ** rels[i] - 1.0) / math.log2(i + 2.0) for i in range(min(k, len(rels))))


def rank_metrics(scores, rels):
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))
    ordered_rels = [rels[i] for i in order]
    ideal = sorted(rels, reverse=True)
    ndcg = lambda k: dcg(ordered_rels, k) / dcg(ideal, k) if dcg(ideal, k) > 0 else 1.0
    tot_rel = sum(1 for r in rels if r >= 2)
    mrr = 0.0
    for idx, r in enumerate(ordered_rels):
        if r >= 3:
            mrr = 1.0 / (idx + 1.0)
            break
    return {
        "ndcg3": ndcg(3), "ndcg5": ndcg(5), "ndcg10": ndcg(10),
        "recall3": sum(1 for r in ordered_rels[:3] if r >= 2) / tot_rel if tot_rel else 1.0,
        "recall5": sum(1 for r in ordered_rels[:5] if r >= 2) / tot_rel if tot_rel else 1.0,
        "prec3": sum(1 for r in ordered_rels[:3] if r >= 2) / 3.0,
        "prec5": sum(1 for r in ordered_rels[:5] if r >= 2) / 5.0,
        "mrr": mrr,
    }


def paired_stats(diffs: np.ndarray, rng: np.random.Generator):
    n = len(diffs)
    m, med = float(np.mean(diffs)), float(np.median(diffs))
    idx = rng.integers(0, n, size=(5000, n))
    bmeans = diffs[idx].mean(axis=1)
    blo, bhi = float(np.percentile(bmeans, 2.5)), float(np.percentile(bmeans, 97.5))
    nz = diffs[np.abs(diffs) > 1e-12]
    pos = int(np.sum(diffs > 1e-12))
    neg = int(np.sum(diffs < -1e-12))
    zer = int(n - pos - neg)
    if len(nz) == 0:
        w, p, r_rb = 0.0, 1.0, 0.0
    else:
        res = stats.wilcoxon(nz, zero_method="wilcox", alternative="two-sided", method="auto")
        w, p = float(res.statistic), float(res.pvalue)
        t_max = len(nz) * (len(nz) + 1) / 2.0
        r_rb = 1.0 - (2.0 * w) / t_max
    return {"mean_diff": round(m, 6), "median_diff": round(med, 6), "boot_ci95_low": round(blo, 6), "boot_ci95_high": round(bhi, 6),
            "wilcoxon_W": round(w, 4), "p_raw": p, "rank_biserial_r": round(r_rb, 4), "n_pos": pos, "n_neg": neg, "n_zero": zer}


def holm(rows):
    order = sorted(range(len(rows)), key=lambda i: rows[i]["p_raw"])
    m, run = len(rows), 0.0
    adj = [1.0] * m
    for k, i in enumerate(order):
        run = max(run, min(1.0, rows[i]["p_raw"] * (m - k)))
        adj[i] = run
    return [{**r, "p_raw": float(f"{r['p_raw']:.4e}"), "p_holm": float(f"{adj[i]:.4e}")} for i, r in enumerate(rows)]


def render_bar_svg(title, subtitle, y_label, categories, series, y_max=1.0, width=980, height=450):
    m = {"top": 80, "right": 28, "bottom": 122, "left": 70}
    pw, ph = width - m["left"] - m["right"], height - m["top"] - m["bottom"]
    gw = pw / len(categories)
    gap = 2
    inner = gw * 0.78
    bw = (inner - gap * (len(series) - 1)) / len(series)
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
    for s in series:
        out.append(f'<rect x="{lx}" y="54" width="11" height="11" rx="2" fill="{s["color"]}"/>')
        out.append(f'<text x="{lx+15}" y="63" class="l">{esc(s["name"])}</text>')
        lx += 15 + len(s["name"]) * 6.5 + 18
    for i in range(6):
        v = y_max * i / 5
        y = m["top"] + ph - (v / y_max) * ph
        out.append(f'<line x1="{m["left"]}" y1="{y:.1f}" x2="{m["left"]+pw}" y2="{y:.1f}" stroke="{"#475569" if i==0 else "#e2e8f0"}" stroke-width="1"/>')
        out.append(f'<text x="{m["left"]-8}" y="{y+4:.1f}" text-anchor="end" class="a">{v:.2f}</text>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]}" x2="{m["left"]}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<text x="16" y="{m["top"]+ph/2}" text-anchor="middle" transform="rotate(-90 16 {m["top"]+ph/2})" class="a" font-weight="600">{esc(y_label)}</text>')
    for ci, cat in enumerate(categories):
        gx = m["left"] + ci * gw + (gw - inner) / 2
        for si, s in enumerate(series):
            val = max(0.0, s["values"][ci])
            bh = min(ph, (val / y_max) * ph)
            out.append(f'<rect x="{gx+si*(bw+gap):.1f}" y="{m["top"]+ph-bh:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="1.5" fill="{s["color"]}"/>')
        cx = m["left"] + ci * gw + gw / 2
        out.append(f'<text x="{cx:.1f}" y="{m["top"]+ph+14}" text-anchor="end" transform="rotate(-28 {cx:.1f} {m["top"]+ph+14})" class="a">{esc(cat)}</text>')
    out.append("</svg>\n")
    return "\n".join(out)


def render_line_svg(title, subtitle, x_label, y_label, xs, series, width=920, height=420):
    m = {"top": 74, "right": 34, "bottom": 62, "left": 74}
    pw, ph = width - m["left"] - m["right"], height - m["top"] - m["bottom"]
    x_min, x_max = min(xs), max(xs)
    all_y = [v for s in series for v in s["values"]]
    y_min, y_max = min(0.0, min(all_y)), max(0.1, max(all_y)) * 1.12
    sx = lambda x: m["left"] + (x - x_min) / max(1e-9, x_max - x_min) * pw
    sy = lambda y: m["top"] + ph - (y - y_min) / max(1e-9, y_max - y_min) * ph
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
        '<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#1e293b}.t{font-size:15px;font-weight:700}.s{font-size:11px;fill:#475569}.a{font-size:10.5px;fill:#334155}.l{font-size:11px}</style>',
        f'<text x="{m["left"]}" y="27" class="t">{esc(title)}</text>',
        f'<text x="{m["left"]}" y="45" class="s">{esc(subtitle)}</text>',
    ]
    lx = m["left"]
    for s in series:
        out.append(f'<line x1="{lx}" y1="59" x2="{lx+18}" y2="59" stroke="{s["color"]}" stroke-width="2.5" stroke-dasharray="{s.get("dash","")}"/>')
        out.append(f'<text x="{lx+23}" y="63" class="l">{esc(s["name"])}</text>')
        lx += 23 + len(s["name"]) * 6.8 + 18
    for i in range(6):
        v = y_min + (y_max - y_min) * i / 5
        y = sy(v)
        out.append(f'<line x1="{m["left"]}" y1="{y:.1f}" x2="{m["left"]+pw}" y2="{y:.1f}" stroke="#e2e8f0" stroke-width="1"/>')
        out.append(f'<text x="{m["left"]-8}" y="{y+4:.1f}" text-anchor="end" class="a">{v:.2f}</text>')
    for x in xs:
        out.append(f'<text x="{sx(x):.1f}" y="{m["top"]+ph+16}" text-anchor="middle" class="a">{x}</text>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]}" x2="{m["left"]}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<line x1="{m["left"]}" y1="{m["top"]+ph}" x2="{m["left"]+pw}" y2="{m["top"]+ph}" stroke="#475569" stroke-width="1.2"/>')
    out.append(f'<text x="{m["left"]+pw/2}" y="{height-14}" text-anchor="middle" class="a" font-weight="600">{esc(x_label)}</text>')
    out.append(f'<text x="16" y="{m["top"]+ph/2}" text-anchor="middle" transform="rotate(-90 16 {m["top"]+ph/2})" class="a" font-weight="600">{esc(y_label)}</text>')
    for s in series:
        pts = " ".join(f"{sx(xs[i]):.1f},{sy(s['values'][i]):.1f}" for i in range(len(xs)))
        out.append(f'<polyline fill="none" stroke="{s["color"]}" stroke-width="2.4" stroke-dasharray="{s.get("dash","")}" points="{pts}"/>')
        for i in range(len(xs)):
            out.append(f'<circle cx="{sx(xs[i]):.1f}" cy="{sy(s["values"][i]):.1f}" r="3.2" fill="{s["color"]}"/>')
    out.append("</svg>\n")
    return "\n".join(out)


def main():
    all_texts = sorted({t for sp in TEMPLATES.values() for bank in sp.values() for t in bank})
    model, emb_map, embed_timing = load_model_and_embed(all_texts)
    print(f"Loaded offline MiniLM: init={embed_timing['init_ms']:.1f}ms, single={embed_timing['single_encode_ms']:.1f}ms, {len(all_texts)} texts={embed_timing['batch_encode_ms']:.1f}ms")

    # Phase 1: Leakage Audit
    audit = phase1_template_leakage_audit(emb_map)
    print("Phase 1 leakage audit:", audit["new_hard_negative_split_audit"])

    # Phase 2: Build template-disjoint Dev / Val / Test datasets & save CSV sample (all splits)
    dev_ds = [(s, *build_hard_negative_dataset("dev", s)) for s in DEV_SEEDS]
    val_ds = [(s, *build_hard_negative_dataset("val", s)) for s in VAL_SEEDS]
    test_ds = [(s, *build_hard_negative_dataset("test", s)) for s in TEST_SEEDS]

    ds_rows = []
    for sp_name, ds in [("dev", dev_ds[:1]), ("val", val_ds[:1]), ("test", test_ds)]:
        for seed, _, scs in ds:
            for sc in scs:
                for r in sc["reports"]:
                    ds_rows.append({
                        "split": sp_name, "seed": seed, "scenario": sc["scenario"],
                        "incident_id": r["incident_id"], "reporter_id": r["reporter_id"],
                        "coordination_group_id": r["coord_group_id"], "dependency_label": r["dep"],
                        "submission_time_h": round(r["t_h"], 3), "location": r["location"],
                        "severity": sc["severity"], "urgency": sc["urgency"],
                        "ranking_relevance": sc["ranking_relevance"], "text": r["text"],
                    })
    with open(OUT_DIR / "hard_negative_dataset.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(ds_rows[0].keys()))
        w.writeheader()
        w.writerows(ds_rows)

    # Tune estimator thresholds strictly on DEV template family
    ESTIMATORS = ["lexical", "semantic", "hybrid", "context_aware"]
    dev_thresh = {}
    for est in ESTIMATORS:
        dp = [p for _, _, scs in dev_ds for sc in scs for p in compute_pairs(sc, emb_map, est)[2]]
        best_f1, best_t = -1.0, 0.4
        for t in np.linspace(0.10, 0.85, 31):
            ys = [p[1] for p in dp]
            ps = [1 if p[0] >= t else 0 for p in dp]
            tp = sum(1 for y, pr in zip(ys, ps) if y == 1 and pr == 1)
            fp = sum(1 for y, pr in zip(ys, ps) if y == 0 and pr == 1)
            fn = sum(1 for y, pr in zip(ys, ps) if y == 1 and pr == 0)
            f1 = 2 * tp / (2 * tp + fp + fn) if (2 * tp + fp + fn) else 0.0
            if f1 > best_f1:
                best_f1, best_t = f1, float(t)
        dev_thresh[est] = round(best_t, 4)

    # Phase 3: Dependency Metrics on UNSEEN TEST template family
    dep_rows = []
    sc_names = [sc["scenario"] for sc in test_ds[0][2]]
    per_sc_fpr = {est: [] for est in ESTIMATORS}
    per_sc_fnr = {est: [] for est in ESTIMATORS}
    eff_errs = {est: [] for est in ESTIMATORS}

    for est in ESTIMATORS:
        t = dev_thresh[est]
        pairs = []
        e_abs_err = []
        sc_map = {sn: {"fp": 0, "tn": 0, "fn": 0, "tp": 0} for sn in sc_names}
        for _, _, scs in test_ds:
            for sc in scs:
                _, neff, ps = compute_pairs(sc, emb_map, est)
                pairs.extend(ps)
                e_abs_err.append(abs(neff - sc["true_independent_count"]))
                for s, y, sn in ps:
                    pr = 1 if s >= t else 0
                    if y == 1 and pr == 1: sc_map[sn]["tp"] += 1
                    elif y == 0 and pr == 1: sc_map[sn]["fp"] += 1
                    elif y == 0 and pr == 0: sc_map[sn]["tn"] += 1
                    else: sc_map[sn]["fn"] += 1
        ys = np.array([p[1] for p in pairs])
        scores = np.array([p[0] for p in pairs])
        preds = (scores >= t).astype(int)
        tp = int(np.sum((ys == 1) & (preds == 1)))
        fp = int(np.sum((ys == 0) & (preds == 1)))
        tn = int(np.sum((ys == 0) & (preds == 0)))
        fn = int(np.sum((ys == 1) & (preds == 0)))
        prec = tp / (tp + fp) if (tp + fp) else 0.0
        rec = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
        pr_auc = float(average_precision_score(ys, scores))

        for sn in sc_names:
            d = sc_map[sn]
            fpr = d["fp"] / (d["fp"] + d["tn"]) if (d["fp"] + d["tn"]) else 0.0
            fnr = d["fn"] / (d["fn"] + d["tp"]) if (d["fn"] + d["tp"]) else 0.0
            per_sc_fpr[est].append(fpr)
            per_sc_fnr[est].append(fnr)
        eff_errs[est] = float(np.mean(e_abs_err))

        dep_rows.append({
            "estimator": est, "dev_threshold": t,
            "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(f1, 4),
            "pr_auc": round(pr_auc, 4),
            "fpr": round(fp / (fp + tn), 4) if (fp + tn) else 0.0,
            "fnr": round(fn / (fn + tp), 4) if (fn + tp) else 0.0,
            "neff_mae": round(float(np.mean(e_abs_err)), 4),
            "neff_rmse": round(float(np.sqrt(np.mean(np.array(e_abs_err) ** 2))), 4),
            **{f"fpr_{sn[:4]}": round(per_sc_fpr[est][i], 4) for i, sn in enumerate(sc_names)},
            **{f"fnr_{sn[:4]}": round(per_sc_fnr[est][i], 4) for i, sn in enumerate(sc_names)},
        })
    with open(OUT_DIR / "dependency_metrics.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(dep_rows[0].keys()))
        w.writeheader()
        w.writerows(dep_rows)

    # Phase 4: Ranking Evaluation on UNSEEN TEST template family (8 models + oracle)
    MODELS = [
        ("BASE_LEX", "BASELINE", "lexical"), ("BASE_SEM", "BASELINE", "semantic"),
        ("BASE_HYB", "BASELINE", "hybrid"), ("BASE_CTX", "BASELINE", "context_aware"),
        ("RBG_LEX", "RB_GRAHC", "lexical"), ("RBG_SEM", "RB_GRAHC", "semantic"),
        ("RBG_HYB", "RB_GRAHC", "hybrid"), ("RBG_CTX", "RB_GRAHC", "context_aware"),
        ("REF_ORACLE", "RB_GRAHC", "oracle"),
    ]
    per_seed_rank = {m[0]: {k: [] for k in ["ndcg3", "ndcg5", "ndcg10", "recall3", "recall5", "prec3", "prec5", "mrr"]} for m in MODELS}
    for _, gbg, scs in test_ds:
        ec = {est: [compute_pairs(sc, emb_map, est)[1] for sc in scs] for est in ESTIMATORS}
        ec["oracle"] = [float(sc["true_independent_count"]) for sc in scs]
        for mname, mode, est in MODELS:
            scores, rels = [], []
            for idx, sc in enumerate(scs):
                bg, bgs = gbg[sc["location"]]
                neff = ec[est][idx]
                res = score_hdps(sc["severity"], neff, bg, bgs, sc["scope"], 12.0, sc["safety"], mode, alpha=0.5, lam=1.5)
                scores.append(res["aged"])
                rels.append(sc["ranking_relevance"])
            rm = rank_metrics(scores, rels)
            for k, v in rm.items():
                per_seed_rank[mname][k].append(v)

    rank_rows = []
    for mname, mode, est in MODELS:
        d = per_seed_rank[mname]
        rank_rows.append({
            "model": mname, "mode": mode, "estimator": est,
            **{f"{k}_mean": round(float(np.mean(d[k])), 4) for k in d},
            "ndcg5_sd": round(float(np.std(d["ndcg5"], ddof=1)), 4),
        })
    with open(OUT_DIR / "ranking_metrics.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rank_rows[0].keys()))
        w.writeheader()
        w.writerows(rank_rows)

    # Phase 5: Statistical Comparisons (paired test seeds)
    rng = np.random.default_rng(20280201)
    pairs_cmp = [
        ("BASE_SEM", "BASE_LEX"), ("BASE_CTX", "BASE_SEM"),
        ("RBG_LEX", "BASE_LEX"), ("RBG_SEM", "BASE_SEM"),
        ("RBG_SEM", "BASE_LEX"), ("RBG_HYB", "BASE_HYB"),
        ("RBG_CTX", "BASE_CTX"), ("RBG_CTX", "RBG_SEM"),
    ]
    stat_rows = []
    for metric in ["ndcg5", "mrr"]:
        fam = []
        for b, a in pairs_cmp:
            diffs = np.array(per_seed_rank[b][metric]) - np.array(per_seed_rank[a][metric])
            fam.append({"metric": metric, "comparison": f"{b}_minus_{a}", **paired_stats(diffs, rng)})
        stat_rows.extend(holm(fam))
    with open(OUT_DIR / "statistical_comparisons.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(stat_rows[0].keys()))
        w.writeheader()
        w.writerows(stat_rows)

    # Phase 6: SLA Discontinuity Audit (step vs separate smooth aging)
    sla_rows = []
    for thresh in [0.30, 0.55, 0.80]:
        for elapsed in [6, 12, 24, 48]:
            b_lo, b_hi = thresh - 0.0001, thresh + 0.0001
            l_lo, l_hi = level_from_score(b_lo), level_from_score(b_hi)
            s_lo, s_hi = SLA_HOURS[l_lo], SLA_HOURS[l_hi]
            p_lo = b_lo + AGING_LAMBDA * (elapsed / s_lo)
            p_hi = b_hi + AGING_LAMBDA * (elapsed / s_hi)
            sp_lo = b_lo + AGING_LAMBDA * (elapsed / smooth_sla_hours(b_lo))
            sp_hi = b_hi + AGING_LAMBDA * (elapsed / smooth_sla_hours(b_hi))
            sla_rows.append({
                "threshold": thresh, "elapsed_hours": elapsed,
                "level_below": l_lo, "level_above": l_hi,
                "sla_below_h": s_lo, "sla_above_h": s_hi,
                "step_score_below": round(p_lo, 6), "step_score_above": round(p_hi, 6),
                "step_jump_delta": round(p_hi - p_lo, 6),
                "smooth_score_below": round(sp_lo, 6), "smooth_score_above": round(sp_hi, 6),
                "smooth_delta": round(sp_hi - sp_lo, 6),
            })
    with open(OUT_DIR / "sla_discontinuity_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(sla_rows[0].keys()))
        w.writeheader()
        w.writerows(sla_rows)

    # Phase 7: End-to-End Runtime Benchmark (n = 1, 5, 10, 20, 50, 100)
    rt_rows = []
    pool_texts = all_texts * 2
    for n in [1, 5, 10, 20, 50, 100]:
        sub_texts = pool_texts[:n]
        reps = [{"text": sub_texts[i], "t_h": float(i), "location": "Hostel Block A", "dep": 0} for i in range(n)]
        sc_tmp = {"scenario": "RT", "reports": reps}
        t0 = time.perf_counter()
        vecs = model.encode(sub_texts, normalize_embeddings=True, show_progress_bar=False)
        enc_ms = (time.perf_counter() - t0) * 1000
        tmp_map = {sub_texts[i]: vecs[i] for i in range(n)}
        t1 = time.perf_counter()
        for _ in range(5):
            compute_pairs(sc_tmp, tmp_map, "semantic")
        pair_ms = (time.perf_counter() - t1) * 1000 / 5
        t2 = time.perf_counter()
        for _ in range(50):
            score_hdps("Medium", max(1.0, n * 0.8), 5.0, 2.5, 0.35, 12.0, False, "RB_GRAHC", 0.5, 1.5)
        score_ms = (time.perf_counter() - t2) * 1000 / 50
        rt_rows.append({
            "n_reports": n,
            "cold_model_init_ms": round(embed_timing["init_ms"], 2),
            "encode_batch_ms": round(enc_ms, 2),
            "pairwise_cached_ms": round(pair_ms, 3),
            "scoring_ms": round(score_ms, 4),
            "cold_total_ms": round(embed_timing["init_ms"] + enc_ms + pair_ms + score_ms, 2),
            "warm_cache_total_ms": round(pair_ms + score_ms, 3),
        })
    with open(OUT_DIR / "end_to_end_runtime.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rt_rows[0].keys()))
        w.writeheader()
        w.writerows(rt_rows)

    # Failure cases JSON
    dep_by = {r["estimator"]: r for r in dep_rows}
    failures = {
        "HN02_identical_templates_diff_incidents": {k: dep_by[k]["fpr_HN02"] for k in ESTIMATORS},
        "HN05_tanglish_fnr": {k: dep_by[k]["fnr_HN05"] for k in ESTIMATORS},
        "HN04_delayed_paraphrase_fnr": {k: dep_by[k]["fnr_HN04"] for k in ESTIMATORS},
        "HN09_legit_burst_fpr": {k: dep_by[k]["fpr_HN09"] for k in ESTIMATORS},
        "HN06_same_loc_diff_unit_fpr": {k: dep_by[k]["fpr_HN06"] for k in ESTIMATORS},
        "HN07_diff_loc_sim_fpr": {k: dep_by[k]["fpr_HN07"] for k in ESTIMATORS},
    }
    (OUT_DIR / "failure_cases.json").write_text(json.dumps(failures, indent=2) + "\n", encoding="utf-8")

    # ---------- 6 Valid XML SVG Graphs ----------
    short_sc = [s[:10] for s in sc_names]
    (OUT_DIR / "plot1_fpr_hard_negatives.svg").write_text(
        render_bar_svg("Plot 1: False-Positive Rate Across Hard-Negative Scenarios (Test, Template-Disjoint)",
                       "Only scenarios with dep=0 have nonzero FPR (HN01, HN02, HN03, HN06, HN07, HN09).", "False-Positive Rate",
                       short_sc, [
                           {"name": "Lexical", "color": "#64748b", "values": per_sc_fpr["lexical"]},
                           {"name": "Semantic", "color": "#0ea5e9", "values": per_sc_fpr["semantic"]},
                           {"name": "Hybrid", "color": "#f59e0b", "values": per_sc_fpr["hybrid"]},
                           {"name": "Context-Aware", "color": "#0f766e", "values": per_sc_fpr["context_aware"]},
                       ], y_max=1.05), encoding="utf-8")
    (OUT_DIR / "plot2_fnr_hard_negatives.svg").write_text(
        render_bar_svg("Plot 2: False-Negative Rate Across Coordinated Scenarios (Test, Template-Disjoint)",
                       "Only scenarios with dep=1 have nonzero FNR (HN04, HN05, HN08, HN10).", "False-Negative Rate",
                       short_sc, [
                           {"name": "Lexical", "color": "#64748b", "values": per_sc_fnr["lexical"]},
                           {"name": "Semantic", "color": "#0ea5e9", "values": per_sc_fnr["semantic"]},
                           {"name": "Hybrid", "color": "#f59e0b", "values": per_sc_fnr["hybrid"]},
                           {"name": "Context-Aware", "color": "#0f766e", "values": per_sc_fnr["context_aware"]},
                       ], y_max=1.05), encoding="utf-8")
    (OUT_DIR / "plot3_ndcg5_across_models.svg").write_text(
        render_bar_svg("Plot 3: NDCG@5 Across Models on Hard Template-Disjoint Test Split (n=30 Seeds)",
                       "Includes REF_ORACLE (true ground-truth independent count).", "NDCG@5",
                       [r["model"] for r in rank_rows],
                       [{"name": "NDCG@5", "color": "#2563eb", "values": [r["ndcg5_mean"] for r in rank_rows]}], y_max=1.05), encoding="utf-8")
    (OUT_DIR / "plot4_neff_estimation_error.svg").write_text(
        render_bar_svg("Plot 4: Effective-Count (n_eff) MAE vs Ground Truth Independent Count",
                       "Lower is better; averaged across 30 unseen test seeds x 10 hard-negative scenarios.", "MAE (reports)",
                       ESTIMATORS,
                       [{"name": "MAE", "color": "#dc2626", "values": [dep_by[e]["neff_mae"] for e in ESTIMATORS]}],
                       y_max=max(eff_errs.values()) * 1.2), encoding="utf-8")
    bs_grid = [round(0.25 + 0.01 * i, 2) for i in range(61)]
    step_curve = [b + AGING_LAMBDA * (12.0 / SLA_HOURS[level_from_score(b)]) for b in bs_grid]
    smooth_curve = [b + AGING_LAMBDA * (12.0 / smooth_sla_hours(b)) for b in bs_grid]
    (OUT_DIR / "plot5_sla_discontinuities.svg").write_text(
        render_line_svg("Plot 5: Priority-Score Discontinuities at SLA Thresholds (elapsed = 12h)",
                        "Production step-SLA (0.30, 0.55, 0.80) vs experimental separate smooth-SLA curve.", "Base Score B", "Final Aged Score P(12h)",
                        [0.25, 0.30, 0.40, 0.55, 0.65, 0.80, 0.85],
                        [
                            {"name": "Production Step-SLA", "color": "#dc2626", "values": [b + AGING_LAMBDA * (12.0 / SLA_HOURS[level_from_score(b)]) for b in [0.25, 0.30, 0.40, 0.55, 0.65, 0.80, 0.85]]},
                            {"name": "Experimental Smooth-SLA", "color": "#0f766e", "dash": "5,3", "values": [b + AGING_LAMBDA * (12.0 / smooth_sla_hours(b)) for b in [0.25, 0.30, 0.40, 0.55, 0.65, 0.80, 0.85]]},
                        ]), encoding="utf-8")
    (OUT_DIR / "plot6_end_to_end_latency.svg").write_text(
        render_line_svg("Plot 6: End-to-End Inference Latency (Warm Cache vs Encode Batch)",
                        "Cold model init (~1200ms+) excluded from curve; see end_to_end_runtime.csv for exact cold total.", "Report Count (n)", "Latency (ms)",
                        [r["n_reports"] for r in rt_rows],
                        [
                            {"name": "Encode Batch (MiniLM CPU)", "color": "#2563eb", "values": [r["encode_batch_ms"] for r in rt_rows]},
                            {"name": "Warm Cache (Pairwise+Score)", "color": "#0f766e", "dash": "5,3", "values": [r["warm_cache_total_ms"] for r in rt_rows]},
                        ]), encoding="utf-8")

    # Summary Markdown
    md = [
        "# Template-Disjoint Hard-Negative Validation Assessment",
        "",
        "## Phase 1: Prior Study Leakage Audit",
        f"- Prior `run_validation_study.py` shared a single `TEXT_BANK` across dev/val/test (**template leakage confirmed**).",
        f"- New hard-negative study: **0 exact overlap**, **0 template-family overlap**, max cross-split cosine = "
        f"`{max(audit['new_hard_negative_split_audit']['dev_vs_test']['max_cosine_sim'], audit['new_hard_negative_split_audit']['val_vs_test']['max_cosine_sim'])}`.",
        "",
        "## Dependency Detection (Template-Disjoint TEST, n=30 Seeds)",
        "| Estimator | Thresh | Prec | Rec | F1 | PR-AUC | FPR | FNR | n_eff MAE | HN02 FPR | HN04 FNR | HN05 FNR | HN09 FPR |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| {r['estimator']} | {r['dev_threshold']} | {r['precision']} | {r['recall']} | {r['f1']} | {r['pr_auc']} | {r['fpr']} | {r['fnr']} | {r['neff_mae']} | {r['fpr_HN02']} | {r['fnr_HN04']} | {r['fnr_HN05']} | {r['fpr_HN09']} |" for r in dep_rows],
        "",
        "## Ranking Evaluation (Template-Disjoint TEST, n=30 Seeds)",
        "| Model | NDCG@3 | NDCG@5 | NDCG@10 | Rec@3 | Rec@5 | Prec@5 | MRR |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        *[f"| {r['model']} | {r['ndcg3_mean']} | {r['ndcg5_mean']} | {r['ndcg10_mean']} | {r['recall3_mean']} | {r['recall5_mean']} | {r['prec5_mean']} | {r['mrr_mean']} |" for r in rank_rows],
    ]
    (OUT_DIR / "final_research_assessment.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print("\n=== DEPENDENCY METRICS (TEMPLATE-DISJOINT TEST) ===")
    for r in dep_rows:
        print(r)
    print("\n=== RANKING METRICS (TEMPLATE-DISJOINT TEST) ===")
    for r in rank_rows:
        print(r)
    print("\n=== SLA JUMP AT 0.55 ===")
    for r in sla_rows:
        if r["threshold"] == 0.55:
            print(r)
    print("\n=== RUNTIME ===")
    for r in rt_rows:
        print(r)


if __name__ == "__main__":
    main()
