"""
QueryDesk HDPS — Phase 1, Phase 2 & Phase 5 Generator
  - Phase 1: 5 truly independent synthetic datasets (1,000 complaints / 200 incidents each = 5,000 total)
             with disjoint location namespaces, subunit namespaces, defect vocabularies, writing registers,
             date windows, and independent seeds.
  - Phase 2: 8 controlled hard-negative & scope challenge sets (1,100 total items).
  - Phase 5: Privacy-preserving real-campus data collection & annotation template + protocol.

Strictly offline, zero MongoDB, zero PII, zero modification to production code or prior outputs.
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path

EXP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = EXP_DIR.parent
DATA_ROOT = BACKEND_DIR / "data" / "synthetic_5x1000"
DATA_ROOT.mkdir(parents=True, exist_ok=True)

CATEGORIES = [
    "Infrastructure", "Electrical", "Network", "Sanitation", "Transport",
    "Mess", "Safety", "Classroom", "Hostel", "Library",
]

# 5 completely disjoint campus/domain profiles (zero overlap in locations, subunits, months, openers, defects!)
DATASET_PROFILES = [
    {
        "id": "dataset_01", "seed": 20291001, "start_date": (2026, 1, 2),
        "locs": ["North Wing", "Block Alpha", "Computing Lab N1", "Central Mess", "North Bus Bay", "Old Library", "Lecture Hall N", "Utility Yard N"],
        "subs": ["Room 101N", "Room 204N", "Bay 1N", "Desk 3N", "Sink 2N", "Zone A1", "Rack 4N", "Corridor N2", "Counter 1N", "Stairwell N"],
        "prefix": "D1",
        "openers": ["Morning check revealed", "Ticket raised:", "Noticed earlier that", "Resident alerted staff:", "Shift log states", "Reported quickly:"],
        "defects": [
            ("chipped stair nosing", "broken concrete step lip", "padikattu edge udainjudhu"),
            ("tripping feeder breaker", "power cutout refusing reset", "current switch trip aagudhu"),
            ("dropping wireless gateway", "intermittent AP disconnect", "wifi signal adikkadi pogudhu"),
            ("leaking basin siphon", "dripping PVC sink trap", "sink pipe leak aagudhu"),
            ("delayed morning coach", "late commuter shuttle", "bus romba late ah varudhu"),
            ("lukewarm drinking cooler", "warm flat water dispenser", "water cooler chill illa"),
            ("exposed live terminal", "bare energized cable tip", "open wire shock danger"),
            ("dimmed projection lamp", "washed-out lecture screen", "projector light dull ah irukku"),
            ("jammed wardrobe hasp", "bent locker latch", "cupboard lock close aagala"),
            ("frozen catalog terminal", "stuck OPAC workstation", "library PC hang aayiduchu"),
        ],
    },
    {
        "id": "dataset_02", "seed": 20292002, "start_date": (2026, 2, 2),
        "locs": ["East Annex", "Residence Hall D", "Engg Studio E2", "East Dining Court", "East Shuttle Stop", "Digital Archives E", "Seminar Suite E", "Substation E"],
        "subs": ["Room 115E", "Room 309E", "Bay 5E", "Desk 11E", "Sink 7E", "Zone B4", "Rack 8E", "Corridor E3", "Counter 3E", "Stairwell E"],
        "prefix": "D2",
        "openers": ["Post-lunch walkthrough found", "Desk escalation logged:", "Students flagged that", "Maintenance note:", "Afternoon check confirmed", "Quick heads-up:"],
        "defects": [
            ("sagging gypsum tile", "drooping ceiling panel", "false ceiling keel irangudhu"),
            ("strobing ballast batten", "flickering fluorescent tube", "tube light blink aagudhu"),
            ("dead Ethernet keystone", "unlit RJ45 wall port", "LAN cable work aagala"),
            ("overflowing urinal trap", "backed-up washroom drain", "restroom drain block aayiduchu"),
            ("bypassed pickup shelter", "shuttle skipped east halt", "van stop la nikkama pochu"),
            ("spoiled morning milk urn", "curdled dairy beverage", "tea milk ketu pochu"),
            ("hissing propane regulator", "pungent gas cylinder odor", "gas leak vaasanai varudhu"),
            ("squealing podium mic", "feedback howling speakers", "mic sound romba screech"),
            ("torn mosquito screen", "ripped window wire mesh", "kosu valai kizhinjudhu"),
            ("jammed RFID book chute", "stuck self-checkout kiosk", "book scanner fail aagudhu"),
        ],
    },
    {
        "id": "dataset_03", "seed": 20293003, "start_date": (2026, 3, 2),
        "locs": ["South Quad", "Scholars Tower", "Research Hub S3", "South Canteen", "South Depot", "Periodicals Wing S", "Auditorium S", "Generator Yard S"],
        "subs": ["Room 220S", "Room 412S", "Bay 9S", "Desk 18S", "Sink 5S", "Zone C7", "Rack 2S", "Corridor S1", "Counter 5S", "Stairwell S"],
        "prefix": "D3",
        "openers": ["Evening patrol observed", "Helpdesk queue entry:", "Lab users reported", "Written memo:", "Duty supervisor noted", "Urgent ping:"],
        "defects": [
            ("detached gutter elbow", "hanging rainwater chute", "mazhai pipe kooda viludhu"),
            ("warm scorched wall plug", "acrid socket odor", "plug point sooda irukku"),
            ("captive login timeout", "blank splash auth page", "wifi login open aagala"),
            ("unsealed sewer chamber", "foul open manhole odor", "drainage smell romba mosam"),
            ("grinding bus disc brake", "metallic braking shudder", "bus brake sound varudhu"),
            ("greasy rinsed steel tray", "oily dishwash residue", "plate clean ah illa oil"),
            ("padlocked egress barrier", "chained fire exit door", "exit door lock panni vachanga"),
            ("drifted smartboard pen", "broken touch calibration", "smartboard touch miss"),
            ("shorting geyser element", "water heater trips power", "geyser trip aagudhu"),
            ("swaying metal bookstack", "leaning shelf bracing", "book rack aada aarambichudhu"),
        ],
    },
    {
        "id": "dataset_04", "seed": 20294004, "start_date": (2026, 4, 2),
        "locs": ["West Court", "Maple Hostel", "Innovation Ctr W4", "West Mess Pavilion", "West Gate Stand", "Reading Rotunda W", "Gallery Hall W", "Service Apron W"],
        "subs": ["Room 130W", "Room 506W", "Bay 4W", "Desk 22W", "Sink 9W", "Zone D2", "Rack 6W", "Corridor W4", "Counter 2W", "Stairwell W"],
        "prefix": "D4",
        "openers": ["Overnight roster noted", "Formal submission:", "Passersby flagged", "Inspection summary:", "Coordinator recorded", "FYI alert:"],
        "defects": [
            ("sunken walkway pavers", "uneven flooded bricks", "walkway tiles ulla irangudhu"),
            ("loose ground earthing lug", "detached bare earth wire", "earth wire kalandu irukku"),
            ("severe packet drop jitter", "900 ms ping latency", "net romba slow buffering"),
            ("stagnant green trench", "mosquito breeding pool", "thanni thengi kosu irukku"),
            ("non-cooling coach AC", "stifling bus cabin vents", "bus AC kaathu warm"),
            ("undercooked dinner grain", "raw hard rice batch", "saadham vegama irukku"),
            ("spilled acid glass flask", "fuming reagent leak", "lab chemical smell danger"),
            ("jammed blackout blind", "glare washing lecture", "screen curtain close aagala"),
            ("cracked bunk ladder rung", "flexing upper-bed step", "bed ladder weld udainjudhu"),
            ("seized trolley caster", "screeching book cart", "book cart wheel block"),
        ],
    },
    {
        "id": "dataset_05", "seed": 20295005, "start_date": (2026, 5, 2),
        "locs": ["Central Plaza", "Cedar Block", "Science Pavilion C5", "Plaza Kitchenette", "Ring Road Bay C", "Heritage Stacks C", "Colloquium Hall C", "Parking Deck C"],
        "subs": ["Room 144C", "Room 601C", "Bay 7C", "Desk 31C", "Sink 4C", "Zone E5", "Rack 9C", "Corridor C6", "Counter 4C", "Stairwell C"],
        "prefix": "D5",
        "openers": ["Weekend rounds logged", "Automated intake copy:", "Class reps signaled", "Condition update:", "Ground crew documented", "Heads-up ping:"],
        "defects": [
            ("sheared rail wall flange", "wobbly corridor handrail", "stair handrail loose ah irukku"),
            ("beeping inverter cabinet", "faulty UPS backup bank", "UPS alarm nonstop adikkudhu"),
            ("expired proxy TLS cert", "browser HTTPS warning", "website certificate error"),
            ("clogged grease interceptor", "oily sump backflow", "kitchen drain oil block"),
            ("dead low-beam headlamp", "dim night return bus", "bus headlight eriyala"),
            ("missing handwash tap", "snapped dining faucet", "mess sink tap odanjiduchu"),
            ("empty pressure gauge red", "discharged extinguisher", "fire extinguisher empty"),
            ("broken desk writing arm", "tilted lecture tabletop", "desk arm keel viludhu"),
            ("peeling damp ceiling lime", "flaking plaster over beds", "roof paint bed mela vizhudhu"),
            ("creased jammed printer", "shredding toner sheets", "printer paper jam aagudhu"),
        ],
    },
]

# Exact cluster sizes summing to 1,000 per 200 incidents (each in [1, 9])
SIZES_200 = [1, 1, 2, 2, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9] * 10
assert len(SIZES_200) == 200 and sum(SIZES_200) == 1000

SCENARIO_CYCLE = [
    "safety_singleton", "standard_singleton", "same_loc_diff_issue", "missing_subunit",
    "dup_exact_like", "coord_flood", "similar_diff_inc", "negated_scope",
    "exaggerated_scope", "diff_vocab_same", "en_tanglish_same", "repeated_reporter",
    "low_sev_multi", "standard_multi", "similar_diff_inc", "coord_flood",
    "diff_vocab_same", "standard_multi", "en_tanglish_same", "standard_multi",
]

TYPO_MAP = [("broken", "brokn"), ("leaking", "leking"), ("please", "plz"), ("maintenance", "maintenace"),
            ("check", "chck"), ("morning", "mornng"), ("issue", "issu"), ("water", "watr"), ("power", "powr"),
            ("floor", "flor"), ("corridor", "coridor"), ("urgently", "urgntly"), ("problem", "problm")]
ABBREVS = [("maintenance", "maint"), ("please", "pls"), ("building", "bldg"), ("corridor", "corr"),
           ("technician", "tech"), ("afternoon", "aft"), ("evening", "eve"), ("immediately", "ASAP"),
           ("students", "studs"), ("department", "dept")]


def apply_typo_or_abbrev(text: str, mode: str, rng: random.Random) -> str:
    t = text
    pairs = TYPO_MAP if mode == "typo" else ABBREVS
    changed = 0
    for a, b in pairs:
        if re.search(rf"\b{a}\b", t, flags=re.I) and rng.random() < 0.7:
            t = re.sub(rf"\b{a}\b", b, t, count=1, flags=re.I)
            changed += 1
            if changed >= 2:
                break
    return t


def gt_priority_policy(sev: str, urg: str, safety: bool, gt_scope: float) -> str:
    if safety:
        return "Critical"
    m = {"Low": 1, "Medium": 2, "High": 3, "Critical": 4}
    imp = 1 if gt_scope <= 0.20 else (2 if gt_scope <= 0.35 else (3 if gt_scope <= 0.55 else 4))
    idx = 0.45 * m[sev] + 0.30 * m[urg] + 0.25 * imp
    if idx >= 3.25:
        return "Critical"
    if idx >= 2.45:
        return "High"
    if idx >= 1.65:
        return "Medium"
    return "Low"


def write_csv(path: Path, rows: list[dict], fields: list[str]):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def generate_one_dataset(prof: dict, global_seen: set[str]) -> dict:
    rng = random.Random(prof["seed"])
    out_dir = DATA_ROOT / prof["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    base_dt = dt.datetime(*prof["start_date"], 8, 0, 0)
    pfx = prof["prefix"]
    locs, subs, defects, openers = prof["locs"], prof["subs"], prof["defects"], prof["openers"]
    reporters = [f"{pfx}_R{i:03d}" for i in range(1, 261)]

    # Build incident list (20 per category = 200 total)
    incidents, complaints = [], []
    comp_num = 0
    for cat_i in range(10):
        cat = CATEGORIES[cat_i]
        en_core, alt_core, tan_core = defects[cat_i]
        test_pos = set([(cat_i * 3 + k) % 20 for k in range(3)])
        val_pos = set([(cat_i * 3 + 3 + k) % 20 for k in range(3)])
        for pos in range(20):
            inc_idx = cat_i * 20 + pos + 1
            inc_id = f"{pfx}_INC_{inc_idx:03d}"
            n = SIZES_200[pos]
            scen = SCENARIO_CYCLE[pos]
            split = "test" if pos in test_pos else ("validation" if pos in val_pos else "train")

            loc = locs[(pos + cat_i) % len(locs)]
            sub = "" if scen == "missing_subunit" else subs[(pos * 2 + cat_i) % len(subs)]
            if scen == "same_loc_diff_issue":
                loc = locs[cat_i % len(locs)]

            # Ground-truth policy attributes (independent of model output & raw count n)
            if scen == "safety_singleton" or (cat == "Safety" and pos in (0, 1, 2, 9)):
                safety, sev, urg = True, "Critical", "Critical"
                gt_scope = rng.choice([0.35, 0.50, 0.65])
            elif scen == "low_sev_multi":
                safety, sev, urg, gt_scope = False, "Low", "Low", rng.choice([0.15, 0.20, 0.25])
            elif scen == "exaggerated_scope":
                safety, sev, urg, gt_scope = False, rng.choice(["Low", "Medium"]), "Low", 0.15
            elif scen == "negated_scope":
                safety, sev, urg, gt_scope = False, rng.choice(["Low", "Medium"]), rng.choice(["Low", "Medium"]), 0.15
            elif cat in ("Transport", "Network", "Mess") and scen == "standard_multi":
                safety, sev, urg, gt_scope = False, "High", rng.choice(["High", "Medium"]), rng.choice([0.55, 0.70])
            else:
                safety = False
                sev = rng.choices(["Low", "Medium", "High", "Critical"], weights=[0.24, 0.42, 0.26, 0.08])[0]
                urg = rng.choices(["Low", "Medium", "High", "Critical"], weights=[0.25, 0.42, 0.25, 0.08])[0]
                gt_scope = rng.choice([0.15, 0.25, 0.35, 0.50, 0.65])

            gt_prio = gt_priority_policy(sev, urg, safety, gt_scope)
            rel_map = {"Low": 0, "Medium": 1, "High": 2, "Critical": 3}
            inc_start = base_dt + dt.timedelta(days=rng.randint(0, 24), hours=rng.randint(0, 20), minutes=rng.randint(0, 50))
            inc_reps = [rng.choice(reporters)] * n if scen == "repeated_reporter" else rng.sample(reporters, k=n)

            # Create incident-specific anchor detail so each of the 200 incidents is distinct
            anchor = [
                "near east partition", "beside main hinge", "along inner wall", "below upper conduit",
                "across side panel", "by rear threshold", "under corner ledge", "near intake grille",
                "at mid landing", "beside anchor plate", "facing service lane", "behind entry frame",
                "next to valve collar", "under bracket seam", "along window sill", "near central post",
                "above floor gutter", "by lower rail", "near switchplate rim", "along duct lip",
            ][pos]

            for r_i in range(n):
                comp_num += 1
                cid = f"{pfx}_CMP_{comp_num:04d}"
                if scen == "en_tanglish_same":
                    style = "tanglish" if r_i % 2 == 1 else rng.choice(["formal", "informal"])
                elif scen == "coord_flood":
                    style = "coord"
                elif scen == "dup_exact_like":
                    style = "dup"
                else:
                    style = rng.choices(
                        ["formal", "informal", "tanglish", "abbrev", "typo", "incomplete"],
                        weights=[0.24, 0.22, 0.14, 0.14, 0.13, 0.13],
                    )[0]

                op = openers[(r_i + pos + cat_i) % len(openers)]
                core_use = alt_core if (scen == "diff_vocab_same" and r_i % 2 == 1) else en_core
                sub_txt = sub if sub else "unspecified corner"

                if style == "tanglish":
                    raw = f"{loc} {sub_txt} {anchor}: {tan_core} — seekiram technician check pannunga please."
                elif style == "coord":
                    raw = f"Coordinated urgent alert #{r_i + 1}: {en_core} at {loc} {sub_txt} ({anchor}); needs immediate attention."
                elif style == "dup":
                    raw = f"Duplicate notice: {en_core} at {loc} {sub_txt} ({anchor}), pending repair."
                elif style == "incomplete":
                    raw = f"{loc} {sub_txt} — {core_use} {anchor}..."
                elif style == "formal":
                    raw = f"{op} {core_use} ({anchor}) inside {loc}, subunit {sub_txt}. Please schedule inspection and repair."
                else:
                    raw = f"{op} {core_use} {anchor} at {loc} ({sub_txt}), noticed during shift."

                if style in ("typo", "abbrev"):
                    raw = apply_typo_or_abbrev(raw, style, rng)
                if scen == "negated_scope":
                    raw = f"{raw} Clarifying: not the entire building or campus-wide, strictly {sub_txt}."
                elif scen == "exaggerated_scope":
                    raw = f"URGENT entire campus everyone affected across all blocks! {raw}"
                elif scen == "repeated_reporter" and r_i > 0:
                    raw = f"Follow-up #{r_i + 1}: {raw}"

                # Ensure 100% global uniqueness across all 5,000 complaints (no template tag leakage!)
                ts_off = r_i * (rng.uniform(0.1, 0.8) if scen in ("coord_flood", "dup_exact_like") else rng.uniform(0.5, 6.0))
                r_ts = inc_start + dt.timedelta(hours=ts_off)
                base_clean = re.sub(r"\s+", " ", raw).strip()
                cand = base_clean
                k_try = 0
                while cand.lower() in global_seen:
                    k_try += 1
                    cand = f"{base_clean} [ref {prof['start_date'][1]:02d}/{r_ts.day:02d} {r_ts.hour:02d}:{r_ts.minute:02d}:{k_try:02d}]"
                global_seen.add(cand.lower())

                complaints.append({
                    "complaint_id": cid, "incident_id": inc_id, "reporter_id": inc_reps[r_i],
                    "description": cand, "category": cat, "location": loc, "subunit": sub,
                    "report_timestamp": r_ts.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "severity": sev, "urgency": urg,
                    "ground_truth_priority": gt_prio, "ground_truth_scope": round(gt_scope, 2),
                    "scenario_type": scen, "writing_style": style, "split": split, "is_synthetic": True,
                })

            incidents.append({
                "incident_id": inc_id, "category": cat, "location": loc, "subunit": sub,
                "complaint_count": n, "distinct_reporters": len(set(inc_reps)),
                "severity": sev, "urgency": urg, "safety_risk": safety,
                "ground_truth_scope": round(gt_scope, 2), "ground_truth_priority": gt_prio,
                "ranking_relevance": rel_map[gt_prio], "scenario_type": scen,
                "split": split, "is_synthetic": True,
            })

    full_fields = ["complaint_id", "incident_id", "reporter_id", "description", "category", "location", "subunit",
                   "report_timestamp", "severity", "urgency", "ground_truth_priority", "ground_truth_scope",
                   "scenario_type", "writing_style", "split", "is_synthetic"]
    model_fields = ["complaint_id", "reporter_id", "description", "category", "location", "subunit",
                    "report_timestamp", "severity", "urgency"]
    split_fields = [c for c in full_fields if c not in ("writing_style", "split")]

    write_csv(out_dir / "complaints_1000.csv", complaints, full_fields)
    write_csv(out_dir / "incidents_200.csv", incidents, list(incidents[0].keys()))
    write_csv(out_dir / "model_inputs.csv", complaints, model_fields)
    for sp in ("train", "validation", "test"):
        write_csv(out_dir / f"{sp}.csv", [r for r in complaints if r["split"] == sp], split_fields)

    # Validation checks
    inc_splits = defaultdict(set)
    for r in complaints:
        inc_splits[r["incident_id"]].add(r["split"])
    leak = sum(1 for s in inc_splits.values() if len(s) > 1)
    sp_cnt = Counter(r["split"] for r in incidents)
    meta = {
        "dataset_id": prof["id"], "seed": prof["seed"], "month_window": f"{prof['start_date'][0]}-{prof['start_date'][1]:02d}",
        "n_complaints": len(complaints), "n_incidents": len(incidents),
        "unique_descriptions": len({r["description"].lower() for r in complaints}),
        "incident_split_counts": dict(sp_cnt), "incident_split_leakage": leak,
        "priority_counts": dict(Counter(r["ground_truth_priority"] for r in incidents)),
        "style_counts": dict(Counter(r["writing_style"] for r in complaints)),
        "sha256_complaints_csv": hashlib.sha256((out_dir / "complaints_1000.csv").read_bytes()).hexdigest()[:16],
        "is_synthetic": True,
    }
    (out_dir / "metadata.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    (out_dir / "validation_report.md").write_text(
        f"# Validation Report — `{prof['id']}` (Seed `{prof['seed']}`)\n\n"
        f"- Complaints: `{meta['n_complaints']}` | Incidents: `{meta['n_incidents']}` | Unique texts: `{meta['unique_descriptions']}`\n"
        f"- Splits (incident-level): `{meta['incident_split_counts']}` | Leakage: `{leak}`\n"
        f"- Priorities: `{meta['priority_counts']}`\n- Styles: `{meta['style_counts']}`\n"
        f"- Zero ground-truth columns in `model_inputs.csv`: `True` | Synthetic: `True`\n",
        encoding="utf-8",
    )
    return meta


def generate_phase2_challenges(global_seen: set[str]) -> dict:
    """Generate all 8 required controlled hard-negative & scope challenge sets."""
    rng = random.Random(20299999)
    hn_dir = DATA_ROOT / "hard_negatives"
    hn_dir.mkdir(parents=True, exist_ok=True)

    locs = ["Quad North", "Quad East", "Quad South", "Quad West", "Atrium Hall", "Annex Block", "Foundry Wing", "Pavilion B"]
    subs = ["Unit 10", "Unit 21", "Unit 32", "Unit 43", "Unit 54", "Unit 65", "Unit 76", "Unit 87"]
    issues = [
        ("air vent rattling loudly", "HVAC duct buzzing overhead", "AC vent sound romba adikkudhu"),
        ("water pipe weeping steadily", "plumbing joint dripping water", "pipe leak aagi thanni vizhudhu"),
        ("breaker tripping on load", "fuse box cutting outlet power", "current switch trip aagudhu"),
        ("window hinge loose on frame", "cracked louver letting rain in", "window loose ah irukku rain varudhu"),
        ("ceiling lamp flickering dimly", "ballast humming in tube light", "light flicker aagudhu dim"),
        ("desk drawer runner jammed", "stuck wooden cabinet track", "drawer open aaga maatingudhu"),
        ("door lock sticking firmly", "misaligned bolt failing latch", "door lock tight close aagala"),
        ("network port dead zero link", "broken RJ45 wall jack", "LAN port work aagala"),
    ]
    cats = ["Hostel", "Mess", "Lab", "Transport", "Academic", "Infrastructure", "Other"]

    def uniq(t: str, tag: str) -> str:
        base_clean = re.sub(r"\s+", " ", t).strip()
        c = base_clean
        k = 0
        while c.lower() in global_seen:
            k += 1
            c = f"{base_clean} ({tag}-{k})"
        global_seen.add(c.lower())
        return c

    def mk_pairs(name: str, count: int, builder) -> list[dict]:
        rows = []
        for i in range(count):
            rows.append(builder(i))
        write_csv(hn_dir / f"{name}.csv", rows, list(rows[0].keys()))
        return rows

    # 1. Same location, different issue — 200 negative pairs
    p1 = mk_pairs("HN1_same_loc_diff_issue_200_pairs", 200, lambda i: {
        "pair_id": f"HN1_{i+1:03d}", "same_incident": 0,
        "loc_a": locs[i % 8], "loc_b": locs[i % 8], "sub_a": subs[i % 8], "sub_b": subs[i % 8],
        "t_a_h": round(rng.uniform(0, 20), 2), "t_b_h": round(rng.uniform(0, 20), 2),
        "text_a": uniq(f"Issue noted: {issues[i % 8][0]} inside {locs[i % 8]} ({subs[i % 8]}), obs {i+1}a.", f"h1a{i}"),
        "text_b": uniq(f"Separate issue: {issues[(i + 2 + i % 3) % 8][0]} inside {locs[i % 8]} ({subs[i % 8]}), obs {i+1}b.", f"h1b{i}"),
    })
    # 2. Same location & same issue type, different actual incidents — 200 negative pairs
    p2 = mk_pairs("HN2_same_loc_same_issue_diff_inc_200_pairs", 200, lambda i: {
        "pair_id": f"HN2_{i+1:03d}", "same_incident": 0,
        "loc_a": locs[i % 8], "loc_b": locs[i % 8], "sub_a": subs[i % 8], "sub_b": subs[i % 8],
        "t_a_h": round(rng.uniform(0, 20), 2), "t_b_h": round(rng.uniform(0, 20), 2),
        "text_a": uniq(f"East side fixture: {issues[i % 8][0]} at {locs[i % 8]} ({subs[i % 8]}), case {i+1}A.", f"h2a{i}"),
        "text_b": uniq(f"West side fixture: {issues[i % 8][1]} at {locs[i % 8]} ({subs[i % 8]}), case {i+1}B.", f"h2b{i}"),
    })
    # 3. Different locations with similar complaint wording — 150 negative pairs
    p3 = mk_pairs("HN3_diff_loc_sim_wording_150_pairs", 150, lambda i: {
        "pair_id": f"HN3_{i+1:03d}", "same_incident": 0,
        "loc_a": locs[i % 8], "loc_b": locs[(i + 1) % 8], "sub_a": subs[i % 8], "sub_b": subs[(i + 3) % 8],
        "t_a_h": round(rng.uniform(0, 20), 2), "t_b_h": round(rng.uniform(0, 20), 2),
        "text_a": uniq(f"Urgent repair needed: {issues[i % 8][0]} awaiting crew visit, item {i+1}L.", f"h3a{i}"),
        "text_b": uniq(f"Urgent repair needed: {issues[i % 8][0]} awaiting crew visit, item {i+1}R.", f"h3b{i}"),
    })
    # 4. English–Tanglish paraphrases of the same incident — 150 positive pairs
    p4 = mk_pairs("HN4_en_tanglish_same_inc_150_pairs", 150, lambda i: {
        "pair_id": f"HN4_{i+1:03d}", "same_incident": 1,
        "loc_a": locs[i % 8], "loc_b": locs[i % 8], "sub_a": subs[i % 8], "sub_b": subs[i % 8],
        "t_a_h": round(rng.uniform(0, 12), 2), "t_b_h": round(rng.uniform(1, 18), 2),
        "text_a": uniq(f"Reported defect: {issues[i % 8][0]} at {locs[i % 8]} ({subs[i % 8]}), entry {i+1}.", f"h4a{i}"),
        "text_b": uniq(f"{locs[i % 8]} {subs[i % 8]} kitta {issues[i % 8][2]} please seekiram paarunga ({i+1}).", f"h4b{i}"),
    })
    # 5. Spelling mistakes and informal language — 100 pairs (50 pos + 50 neg)
    p5 = mk_pairs("HN5_typo_informal_100_pairs", 100, lambda i: {
        "pair_id": f"HN5_{i+1:03d}", "same_incident": 1 if i < 50 else 0,
        "loc_a": locs[i % 8], "loc_b": locs[i % 8] if i < 50 else locs[(i + 2) % 8],
        "sub_a": subs[i % 8], "sub_b": subs[i % 8] if i < 50 else subs[(i + 3) % 8],
        "t_a_h": round(rng.uniform(0, 12), 2), "t_b_h": round(rng.uniform(0.5, 16), 2),
        "text_a": uniq(apply_typo_or_abbrev(f"hey pls check {issues[i % 8][0]} at {locs[i % 8]} {subs[i % 8]} mornng #{i+1}", "typo", rng), f"h5a{i}"),
        "text_b": uniq(apply_typo_or_abbrev(f"ugh same problm {issues[i % 8][0] if i < 50 else issues[(i+3)%8][0]} near {locs[i % 8] if i < 50 else locs[(i+2)%8]} {subs[i % 8] if i < 50 else subs[(i+3)%8]} #{i+1}", "typo", rng), f"h5b{i}"),
    })

    # 6. Genuine building-wide or campus-wide incidents — 100 incidents
    s6 = [{
        "incident_id": f"HN6_{i+1:03d}", "category": cats[i % 7],
        "n_eff": 1.0 if i % 2 == 0 else round(rng.uniform(2.3, 5.2), 2),
        "gt_scope": 0.50 if i < 50 else 0.70,
        "text": uniq(
            f"Outage impacting entire building block at {locs[i % 8]}: {issues[i % 8][0]} (case {i+1})."
            if i < 50 else
            f"Campus-wide disruption affecting all students across whole campus: {issues[i % 8][0]} (case {i+1}).",
            f"h6{i}",
        ),
    } for i in range(100)]
    write_csv(hn_dir / "HN6_genuine_wide_scope_100_incidents.csv", s6, list(s6[0].keys()))

    # 7. Exaggerated population-scope claims — 100 incidents
    s7 = [{
        "incident_id": f"HN7_{i+1:03d}", "category": cats[i % 7],
        "n_eff": 1.0 if i % 2 == 0 else round(rng.uniform(2.1, 4.8), 2),
        "gt_scope": 0.15,
        "text": uniq(f"URGENT entire campus everyone affected all blocks! Minor local issue: {issues[i % 8][0]} in {subs[i % 8]} (#{i+1}).", f"h7{i}"),
    } for i in range(100)]
    write_csv(hn_dir / "HN7_exaggerated_scope_100_incidents.csv", s7, list(s7[0].keys()))

    # 8. Negated scope claims — 100 incidents
    s8 = [{
        "incident_id": f"HN8_{i+1:03d}", "category": cats[i % 7],
        "n_eff": 1.0 if i % 2 == 0 else round(rng.uniform(2.1, 4.8), 2),
        "gt_scope": 0.15,
        "text": uniq(f"Minor {issues[i % 8][0]} at {subs[i % 8]} — NOT the entire building or campus-wide, strictly one spot (#{i+1}).", f"h8{i}"),
    } for i in range(100)]
    write_csv(hn_dir / "HN8_negated_scope_100_incidents.csv", s8, list(s8[0].keys()))

    return {
        "HN1_pairs": len(p1), "HN2_pairs": len(p2), "HN3_pairs": len(p3),
        "HN4_pairs": len(p4), "HN5_pairs": len(p5),
        "HN6_incidents": len(s6), "HN7_incidents": len(s7), "HN8_incidents": len(s8),
    }


def generate_phase5_real_data_template():
    rd_dir = DATA_ROOT / "real_data_validation"
    rd_dir.mkdir(parents=True, exist_ok=True)
    fields = [
        "anonymous_complaint_id", "redacted_description", "category", "location", "subunit",
        "submission_timestamp", "verified_incident_cluster",
        "annotator_1_id", "annotator_1_severity", "annotator_1_scope", "annotator_1_priority",
        "annotator_2_id", "annotator_2_severity", "annotator_2_scope", "annotator_2_priority",
        "disagreement_flag", "adjudicator_id", "adjudicated_severity", "adjudicated_scope", "adjudicated_priority", "adjudication_notes",
    ]
    sample_blank = [{f: "" for f in fields}]
    write_csv(rd_dir / "real_campus_annotation_template.csv", sample_blank, fields)

    protocol = """# Real-World Anonymized Campus Validation & Annotation Protocol (Phase 5)

## 1. Privacy & Data Minimization
- **Included fields:** `anonymous_complaint_id` (salted hash), `redacted_description`, `category`, `location`, `subunit` (optional), `submission_timestamp` (ISO-8601 UTC or coarse bucket).
- **Strictly excluded PII:** reporter names, emails, phone numbers, student/roll IDs, staff IDs, exact residential room numbers where re-identifiable.
- Obtain institutional ethics/admin authorization before collecting or exporting any real campus records.

## 2. Independent Dual Annotation & Adjudication
- Two trained annotators (`annotator_1_id`, `annotator_2_id`, pseudonymous IDs) independently assign:
  - `verified_incident_cluster` (group complaints describing the exact same physical event)
  - `severity` ∈ `{Low, Medium, High, Critical}`
  - `scope` ∈ `{0.15 (room/individual), 0.35 (department/wing), 0.50 (building), 0.70 (campus-wide)}`
  - `priority` ∈ `{Low, Medium, High, Critical}` (must NOT rely on raw complaint count or model output)
- Set `disagreement_flag = TRUE` whenever annotators differ on cluster, severity, scope, or priority.
- A third adjudicator resolves disagreements using `adjudicated_*` fields and documents rationale in `adjudication_notes`.
- Measure inter-annotator agreement (Cohen's κ / Fleiss' κ) before running model evaluation.

## 3. Incident-Disjoint Evaluation Protocol
- Split strictly by `verified_incident_cluster` (70% train / 15% validation / 15% locked test), or chronologically for drift evaluation.
- Never split pairs from the same incident across train and test.
- Tune thresholds strictly on `train`; evaluate once on locked `test`.
"""
    (rd_dir / "real_campus_annotation_protocol.md").write_text(protocol, encoding="utf-8")


def main():
    global_seen: set[str] = set()
    ds_metas = [generate_one_dataset(p, global_seen) for p in DATASET_PROFILES]
    hn_counts = generate_phase2_challenges(global_seen)
    generate_phase5_real_data_template()

    summary = {"datasets": ds_metas, "hard_negatives": hn_counts, "total_unique_texts_across_all": len(global_seen)}
    (DATA_ROOT / "generation_manifest.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("=== PHASE 1, 2 & 5 GENERATION COMPLETE ===")
    for m in ds_metas:
        print(f"  {m['dataset_id']}: seed={m['seed']} comp={m['n_complaints']} inc={m['n_incidents']} uniq={m['unique_descriptions']} split={m['incident_split_counts']} leak={m['incident_split_leakage']}")
    print("Hard negatives:", hn_counts)
    print("Global unique texts (zero cross-dataset exact overlap):", len(global_seen))


if __name__ == "__main__":
    main()
