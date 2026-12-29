"""
QueryDesk HDPS — Expanded Diverse Synthetic Dataset Generator (1,000 Complaints / 200 Incidents)

- Strictly isolated, offline, deterministic (seed = 42).
- Zero MongoDB access; zero PII; zero modification to production files or prior outputs.
- Explicitly labels every record with is_synthetic = True.
- Ground-truth priority is assigned via a documented annotation policy over
  (severity, urgency, safety_risk, ground_truth_scope) — NEVER from model output
  and NEVER from raw complaint count alone.
- Outputs:
    querydesk-backend/data/synthetic/querydesk_complaints_1000.csv
    querydesk-backend/data/synthetic/querydesk_incidents_200.csv
    querydesk-backend/data/synthetic/model_inputs.csv
    querydesk-backend/data/synthetic/train.csv
    querydesk-backend/data/synthetic/validation.csv
    querydesk-backend/data/synthetic/test.csv
    querydesk-backend/experiments/results_expanded/dataset_validation.md
"""

from __future__ import annotations

import csv
import datetime as dt
import random
import re
from collections import Counter, defaultdict
from pathlib import Path

SEED = 42
EXP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = EXP_DIR.parent
DATA_DIR = BACKEND_DIR / "data" / "synthetic"
OUT_DIR = EXP_DIR / "results_expanded"
DATA_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)

CATEGORIES = [
    "Infrastructure",
    "Electrical",
    "Network",
    "Sanitation",
    "Transport",
    "Mess",
    "Safety",
    "Classroom",
    "Hostel",
    "Library",
]

LOCATIONS_BY_CAT = {
    "Infrastructure": ["Main Block", "Campus Grounds", "Hostel Block A", "Hostel Block B", "Academic Block"],
    "Electrical": ["Hostel Block A", "Hostel Block C", "Lab Complex", "Main Block", "Academic Block"],
    "Network": ["Library", "Lab Complex", "Hostel Block B", "Hostel Block C", "Academic Block"],
    "Sanitation": ["Hostel Block A", "Hostel Block B", "Mess Hall", "Academic Block", "Campus Grounds"],
    "Transport": ["Transport", "Main Gate", "Ring Road Stop", "South Gate Depot", "East Shuttle Bay"],
    "Mess": ["Mess Hall", "South Canteen", "North Dining Annex", "Mess Hall", "Hostel Block C"],
    "Safety": ["Lab Complex", "Hostel Block B", "Campus Grounds", "Main Block", "Parking Yard"],
    "Classroom": ["Academic Block", "Main Block", "Seminar Wing", "Lab Complex", "Academic Block"],
    "Hostel": ["Hostel Block A", "Hostel Block B", "Hostel Block C", "Hostel Block A", "Hostel Block B"],
    "Library": ["Library", "Library Annex", "Digital Reading Wing", "Library", "Library"],
}

SUBUNITS_BY_CAT = {
    "Infrastructure": ["Corridor East", "Stairwell B", "Lobby Gate", "Terrace Deck", "Ramp 2", "Foyer North", "Passage 3"],
    "Electrical": ["Room 104", "Room 218", "Bay 3", "Panel 2B", "Corridor 2", "Suite 11", "Cabin 5"],
    "Network": ["Floor 2", "Lab 204", "Room 312", "Zone C", "Bay 7", "Reading Table 4", "Wing 1"],
    "Sanitation": ["Sink 1", "Sink 5", "Washroom 2A", "Washroom 3B", "Drain Gate 4", "Bay 6", "Restroom East"],
    "Transport": ["Route 3", "Route 7", "Route 11", "Bus 14", "Bus 22", "Shuttle 4", "Van 2"],
    "Mess": ["Counter 1", "Counter 3", "Kitchen Bay", "Wash Station", "Dining Row 4", "Salad Bar", "Serving Line 2"],
    "Safety": ["Gate 1", "Lab 108", "Staircase C", "Walkway West", "Generator Yard", "Parking Slot 9", "Corridor 4"],
    "Classroom": ["Room 101", "Room 204", "Room 308", "Hall Alpha", "Hall Beta", "Desk 12", "Bench 6"],
    "Hostel": ["Room 112", "Room 215", "Room 304", "Suite 22", "Suite 41", "Dorm Wing B", "Floor 3"],
    "Library": ["Desk 3", "Desk 14", "Cabin 2", "Cabin 8", "Rack Row 5", "Study Bay A", "Stack 7"],
}

# 20 distinct physical incident topics per category (200 distinct incidents total).
# Tuple: (short_topic_label, formal_core, alt_vocab_cores, symptom_angles, location_override_idx_or_None)
INCIDENT_BLUEPRINTS: dict[str, list[tuple[str, str, list[str]]]] = {
    "Infrastructure": [
        ("Concrete step edge chipped on main staircase", "concrete stair nosing cracked sharply", ["broken step lip creating trip risk", "fractured riser edge near landing", "crumbling stair tread concrete piece"]),
        ("Rainwater gutter downspout detached from facade", "metal rainwater downspout broke loose", ["vertical drainage pipe pulled off bracket", "stormwater chute hanging sideways off wall", "detached gutter elbow pouring water onto path"]),
        ("Lobby glass entry door hydraulic closer leaking", "door closer arm leaking hydraulic oil", ["main entry swing door slamming violently", "overhead closer cylinder dripping fluid", "hinged glass door failing to latch softly"]),
        ("Exterior paving blocks settled into deep puddle", "interlocking walkway pavers sank unevenly", ["sunken footpath bricks collecting rainwater", "depressed cobble patch forming muddy basin", "tilted stone tiles wobbling underfoot"]),
        ("Overhead walkway canopy sheet rattling in gusts", "corrugated shelter roof sheet came unbolted", ["loose polycarbonate awning panel flapping loudly", "overhead shade sheet vibrating above path", "missing fasteners on pedestrian canopy"]),
        ("Handrail bracket sheared off stairwell wall", "steel staircase railing anchor pulled out", ["wobbly balustrade loose against plaster", "detached metal handrail swaying on stairs", "corroded wall flange broke on stairway rail"]),
        ("Expansion joint seal split across foyer floor", "ceramic floor expansion gap cracked wide", ["gaping tile seam trapping heels in lobby", "buckled flooring strip lifting at doorway", "peeling joint sealant exposing concrete edge"]),
        ("Roof parapet plaster spalling near entrance", "wet plaster slabs flaking off parapet wall", ["chunks of facade mortar falling onto steps", "damp ceiling overhang shedding stucco grit", "weathered concrete edge crumbling overhead"]),
        ("Steel storm drain grate bent below grade", "cast iron trench grate bowed under wheel", ["twisted drainage grille rattling when stepped on", "warped roadside grating leaving wide gap", "collapsed channel cover tilted inside curb"]),
        ("Ramp anti-slip tread strips peeled completely", "rubber grip tape detached on wheelchair ramp", ["smooth sloped surface missing traction strips", "curled adhesive mat creating snag on ramp", "worn non-skid coating turned slick in rain"]),
        ("Automatic sliding gate track jammed with grit", "entry sliding barrier derailed on lower rail", ["motorized gate sticking halfway open", "rollers grinding loudly inside steel channel", "gate leaf skewed off guide post"]),
        ("Ceiling acoustic panel sagging after moisture", "water-stained false ceiling tile drooping down", ["soft gypsum board bowed above hallway", "grid frame tile hanging unevenly overhead", "damp fiberboard ceiling panel about to slip"]),
        ("Window louver blade bent out of aluminum frame", "corridor glass louver cracked and tilted open", ["missing sash latch letting wind and rain inside", "jammed casement frame refusing to shut tight", "bent window hinge leaving narrow gap"]),
        ("Boundary wall mesh fencing torn open at back", "chain-link perimeter wire cut near pathway", ["snapped fence tie wire exposing open edge", "sagging security mesh leaning over drain", "rusted corner post tilted on compound fence"]),
        ("External notice board acrylic cover shattered", "cracked display case panel with sharp edge", ["weatherproof signboard hinge broke off wall", "fogged shattered plexiglass on announcement board", "fallen corkboard cover resting on ledge"]),
        ("Speed breaker asphalt ridge eroded heavily", "crumbled road hump exposing rough gravel", ["broken traffic calming bump dislodging rubber strip", "sharp pothole beside courtyard speed bump", "damaged asphalt patch scraping scooter tires"]),
        ("Bench concrete leg cracked on lawn seating", "fractured outdoor bench pedestal leaning sideways", ["splintered wooden slat missing carriage bolt", "unstable courtyard seat rocking when sat on", "chipped stone backrest resting unevenly"]),
        ("Water fountain drainage spout rusted through", "drinking kiosk splash basin leaking underneath", ["corroded standpipe dripping steadily onto curb", "cracked concrete apron soaking lobby mat", "loose pedestal tap spraying outside drain"]),
        ("Fire hose cabinet glass pane cracked diagonally", "wall-mounted hydrant box door bent slightly", ["loose latch rattling on hose reel enclosure", "rusted hinge stalling red cabinet cover", "chipped viewing glass on corridor hydrant box"]),
        ("Car park bollard knocked off anchor bolts", "reflective steel curb post bent across lane", ["uprooted parking stopper lying near pillar", "loose anchor plate sticking above tarmac", "sheared barrier cone blocking bay turn"]),
    ],
    "Electrical": [
        ("Main distribution breaker keeps tripping repeatedly", "miniature circuit breaker tripped under normal load", ["power cutoff switch refuses to stay latched", "feeder panel shut down twice this morning", "breaker drop cut wall outlets across zone"]),
        ("Ceiling tube ballast buzzing with heavy flicker", "fluorescent light fixture strobing continuously", ["choke coil humming loudly in overhead lamp", "intermittent tube light flashing every second", "blinking LED batten dimming unexpectedly"]),
        ("Wall socket faceplate warm with acrid odor", "power outlet emitted faint burning plastic smell", ["scorched pin hole visible on three-pin socket", "loose receptacle arcing when charger inserted", "overheated switchboard smelling sharply of heat"]),
        ("Earthing terminal detached behind equipment rack", "bare ground wire hanging loose from panel", ["mild static tingle felt on metal casing", "unbonded earth strip missing lug bolt", "faulty grounding wire swinging behind socket"]),
        ("UPS backup bank emitting continuous fault beep", "uninterruptible power supply sounding low battery alarm", ["amber fault indicator blinking on inverter cabinet", "backup supply dropped immediately during blip", "buzzing battery pack overheating inside rack"]),
        ("Ceiling fan shaft wobbling violently at speed", "overhead fan vibrating on bent downrod", ["noisy bearing grinding inside spinning fan hub", "loose canopy cup dropping toward blades", "unbalanced ceiling fan rattling regulator box"]),
        ("Exhaust fan jammed producing humming current draw", "ventilation motor stalled with warm casing", ["seized extractor blades not rotating when switched", "buzzing wall exhaust unit overheating quietly", "broken fan shutter rattling against duct"]),
        ("Wall regulator knob spinning without changing speed", "fan dimmer dial cracked off rotary shaft", ["speed controller stuck permanently on full blast", "burnt contact inside rotary regulator switch", "loose switchplate wobbling around fan knob"]),
        ("Corridor emergency exit luminaire stays dark", "battery backup exit sign unlit during power test", ["glowing arrow indicator bulb completely dead", "emergency floodlight failed to trigger on outage", "dead NiCd cell inside stairwell safety lamp"]),
        ("Water seepage dripping directly onto switchboard", "damp wall leak soaking live electrical enclosure", ["moisture streaks running behind rocker switches", "condensation pooling inside junction conduit", "wet plaster bubbling around energized outlet"]),
        ("Sub-meter display blank with pulsing red LED", "energy meter LCD unreadable after surge", ["fault warning light blinking on feeder meter", "loose terminal screw sparking inside meter box", "tripped contactor beside utility sub-meter"]),
        ("Overhead busbar trunking emitting buzzing hum", "high-load electrical riser humming noticeably", ["vibration heard from ceiling conduit junction", "loose cable gland hanging beneath metal tray", "warm aluminum trunking panel near bend"]),
        ("Outdoor floodlight photocell stuck on in daylight", "dusk-to-dawn sensor lamp burning all afternoon", ["failed relay keeping courtyard mast lit noon", "timer contactor jammed inside pole box", "flickering halogen floodlight cycling rapidly"]),
        ("Extension junction box cover snapped off wall", "exposed colored wires inside open wall box", ["missing blanking plate revealing live splices", "cracked PVC trunking cap dangling loosely", "uncovered conduit elbow showing taped joints"]),
        ("Air conditioner stabilizer cutting off erratically", "voltage guard relay clicking rapidly non-stop", ["high-cut alarm blinking on AC stabilizer", "frequent compressor drop every three minutes", "burnt fuse cap inside wall-mounted guard"]),
        ("Two-way stairwell light switch stuck mid-toggle", "stairway rocker switch jammed and sparking softly", ["dead bottom switch failing to control upper lamp", "cracked switch housing exposing brass screw", "intermittent wall toggle needing repeated taps"]),
        ("Power factor capacitor bank showing fault code", "panel capacitor indicator lamp glowing red", ["tripped bank relay humming near substation door", "bulged cylindrical capacitor noticed during check", "overload buzzer firing from electrical room"]),
        ("Projector ceiling socket lost voltage completely", "overhead AC outlet showing zero supply reading", ["dead wall plug disabling classroom presentation gear", "tripped lighting sub-circuit affecting ceiling plug", "loose neutral terminal inside ceiling box"]),
        ("Battery charger station outlet pins bent inward", "loose socket failing to hold three-pin plug", ["sagging charging point sparks faintly on touch", "broken shutter flap blocking plug insertion", "worn power strip socket dropping contact"]),
        ("Water heater isolator switch arcing faintly", "geyser DP switch turning dark around rocker", ["hot neon indicator flickering on heater switch", "stiff heavy-duty switch stuck in ON position", "melted insulation smell beside geyser box"]),
    ],
    "Network": [
        ("Wi-Fi access point stuck in amber boot loop", "ceiling router restarting every two minutes", ["wireless AP LED cycling orange endlessly", "SSID disappears repeatedly across reading seats", "unstable access point dropping authenticated laptops"]),
        ("Ethernet wall jack dead with no link light", "RJ45 port showing zero carrier signal", ["loose keystone socket failing to click cables", "broken patch jack disabling desktop LAN", "no DHCP lease received from wired wall port"]),
        ("Packet loss spiking severely during evening peak", "severe latency jitter making calls freeze", ["round-trip ping exceeding 900 ms regularly", "video lectures stuttering and buffering constantly", "burst packet drops disrupting lab submissions"]),
        ("Captive portal login page failing to redirect", "authentication splash screen timing out blank", ["gateway login form throws HTTP 502 error", "voucher sign-in page loops back endlessly", "DNS redirect fails on student Wi-Fi SSID"]),
        ("Optical fiber patch cord bent inside IDF rack", "attenuated uplink fiber blinking loss-of-signal", ["crushed yellow patch cable degrading backbone speed", "LOS red lamp steady on wall-mount media converter", "high optical drop causing wing disconnect"]),
        ("DNS resolver returning NXDOMAIN on portal hosts", "internal domain lookup timing out repeatedly", ["academic LMS resolves slowly or fails lookup", "DHCP-assigned DNS unresponsive for browsers", "name resolution intermittent across subnets"]),
        ("Core switch uplink port flapping up and down", "network rack link light pulsing erratically", ["frequent 30-second disconnects across corridor APs", "STP topology churn dropping active SSH sessions", "auto-negotiation mismatch causing half-duplex crawl"]),
        ("Dead Wi-Fi coverage pocket along corner desks", "zero wireless signal bars near rear wall", ["heavy attenuation dropping phones to LTE indoors", "unusable throughput behind concrete support pillar", "weak -85 dBm signal disconnecting tablets"]),
        ("IPv4 DHCP pool exhausted refusing new devices", "devices stuck on self-assigned 169.254 address", ["unable to obtain IP address after morning rush", "lease exhaustion error rejecting connecting laptops", "static fallback needed as DHCP offers fail"]),
        ("Rogue broadcast storm slowing local switch", "sustained heavy broadcast traffic saturating LAN", ["LED activity indicators stuck solid green", "desktops timing out on local print server", "possible looped patch cable flooding VLAN"]),
        ("Proxy certificate expired throwing browser warning", "HTTPS inspection cert mismatch blocking websites", ["TLS handshake error on campus gateway proxy", "invalid date warning popping on secure sites", "SSL error preventing package manager downloads"]),
        ("Outdoor bridge dish misaligned after wind gust", "point-to-point wireless antenna losing RSSI", ["intermittent annex link dropping during breeze", "tilted pole-mounted CPE dish cutting bandwidth", "unstable cross-building bridge link quality"]),
        ("Eduroam RADIUS authentication rejecting valid creds", "802.1X login failing with credentials error", ["valid student passwords denied by auth server", "PEAP handshake timing out after 10 seconds", "repeated prompts for username on laptops"]),
        ("PoE injector dead leaving ceiling AP unpowered", "power-over-Ethernet adapter cold with dark LED", ["switch PoE budget fault dropped corridor radio", "unpowered access point unreachable on ping", "tripped inline surge suppressor cutting AP power"]),
        ("Floor patch panel port labels completely swapped", "miswired Ethernet drops causing VLAN mismatch", ["guest subnet appearing on restricted lab desktop", "port 14 routed to wrong workstation bay", "unlabelled tangle slowing link fault tracing"]),
        ("Bandwidth throttling capping downloads at 100 kbps", "QoS policy misapplied throttling academic traffic", ["dataset fetches crawling despite idle link", "upload capped tightly breaking Git pushes", "unusual speed ceiling across research subnet"]),
        ("Multicast traffic failing for lecture stream", "live seminar broadcast freezing after five seconds", ["IGMP snooping dropping video packets locally", "blank stream canvas inside overflow classroom", "buffer underrun hitting multicast viewer clients"]),
        ("Firewall rule blocking outbound SSH port 22", "remote repository git clone timing out", ["connection refused on standard SSH endpoints", "recent policy update broke lab cloud tunnels", "TCP SYN dropped to approved academic servers"]),
        ("Switch cooling fan screaming with thermal alert", "network closet switch hitting over-temperature", ["high-pitched fan whine from wall cabinet", "amber health LED warning of heat rise", "dust-clogged intake grille heating rack"]),
        ("VoIP desk phone stuck displaying registering", "intercom IP phone unable to reach SIP server", ["no dial tone on security desk Ethernet handset", "call transfer dropping after three seconds", "NTP time sync failed on corridor phone"]),
    ],
    "Sanitation": [
        ("Washbasin P-trap leaking dirty water onto floor", "corroded under-sink siphon dripping steadily", ["puddle growing beneath cracked PVC drain elbow", "loose slip nut spraying greywater at washbasin", "stale soapy water pooling around pedestal base"]),
        ("Blocked urinal overflowing onto tiled walkway", "clogged urinal trap backing foul effluent", ["standing yellow liquid spreading across restroom", "slow flush flooding floor drain beside stall", "strong ammonia stench from choked urinal line"]),
        ("Overflowing waste bin attracting flies near entry", "uncollected overflowing trash receptacle spilling scraps", ["rotting litter scattered around brim-full bin", "missing liner leaving wet garbage trail outside", "swarming insects hovering over open dustbin"]),
        ("Open sewer manhole emitting severe foul stench", "displaced drainage cover exposing raw sewage", ["harsh odor drifting into adjacent corridor windows", "wastewater rising near rim of uncovered chamber", "missing locking bolt on smelly inspection lid"]),
        ("Flush cistern valve running water continuously", "stuck rubber flapper wasting steady stream", ["noisy toilet tank never stops refilling", "overflow tube discharging nonstop into bowl", "jammed push button stuck in open flush state"]),
        ("Stagnant puddle breeding mosquitoes behind block", "greenish standing water trapped along rear drain", ["blocked stormwater trough holding stagnant pool", "larvae visible inside clogged exterior gutter", "foul algal film covering undrained corner"]),
        ("Grease trap overflowing beside dishwash zone", "congealed fat clogging kitchen interceptor pit", ["oily sludge seeping toward loading apron", "rancid smell rising from cracked grease lid", "backing drain slowing sink runoff sharply"]),
        ("Broken floor drain grating letting debris enter", "missing stainless strainer exposing open pipe", ["cockroaches emerging through uncovered drain hole", "slippery scum rim around bare drain throat", "plastic cap snapped off washroom gulley"]),
        ("Soap dispenser cracked dripping gel on counter", "leaking wall soap bottle empty with sticky pool", ["broken pump head refusing to release sanitizer", "detached dispenser bracket resting on sink", "refill tank unsealed pouring liquid down tile"]),
        ("Sludge buildup coating drinking water tank lip", "dirty sediment ring inside overhead storage tank", ["murky particles floating from rooftop supply tap", "unsealed inspection hatch admitting dust leaves", "overdue chlorination smell absent from tank"]),
        ("Blocked balcony pipe flooding corridor sill", "choked rainwater outlet backing deep puddle", ["leaves plugging vertical balcony drainage pipe", "soaking mat beside overflowing veranda wall", "greyish runoff spilling down exterior ledge"]),
        ("Mold patches spreading rapidly across damp ceiling", "dark fungal spots growing above shower stalls", ["peeling blistered paint with musty mildew smell", "poor exhaust leaving ceiling constantly wet", "blackened grout seams along upper wall"]),
        ("Broken toilet seat hinge pinching and shifting", "loose cracked commode seat sliding sideways", ["missing bolt leaving plastic lid unattached", "damaged backrest hinge posing minor cut risk", "wobbly ceramic pedestal seal oozing faintly"]),
        ("Foul sewer gas backflow rising from dry trap", "dry floor trap venting raw drain odor indoors", ["no water seal inside unused utility drain", "sour gas smell spiking every afternoon", "gurgling drain pipe venting smelly bubbles"]),
        ("Stray dog overturned unsecured garbage skip", "scattered food wrappers trailing across courtyard", ["broken lid latch on large wheeled dumpster", "spilled mess requiring sweeping and disinfectant", "crows tearing open unbagged refuse heap"]),
        ("Bio-waste bin missing lid near sickbay corner", "uncovered medical disposal drum left open", ["used dressings visible inside unsealed bin", "pedal hinge snapped on sanitary waste container", "missing color-coded liner inside clinic bin"]),
        ("Dirty mop bucket water left stagnant in alcove", "stale grey cleaning water smelling sour", ["unwashed rags piled beside damp janitor sink", "spilled bleach residue staining floor tiles", "foul puddle underneath leaking wringer bucket"]),
        ("Hand dryer unit blowing cold air with grit", "jammed warm-air jet venting dusty smell", ["stuck proximity sensor turning dryer on randomly", "cracked nozzle grille vibrating loudly", "no heat output leaving wet floor droplets"]),
        ("Clogged kitchen floor trench backing vegetable waste", "food scraps blocking stainless drain grate", ["sluggish runoff pooling around cooking vats", "rotting peels trapped inside gutter trough", "slippery starch paste coating washroom sill"]),
        ("Broken cistern supply braided hose spraying mist", "pinhole burst in flexible toilet inlet pipe", ["fine jet wetting dry bathroom wall continuously", "corroded brass nut weeping onto tile", "high pressure spray pooling behind commode"]),
    ],
    "Transport": [
        ("Morning shuttle tire burst on perimeter lane", "flat rear wheel immobilized commuter bus", ["loud blowout halted shuttle along ring road", "stranded passengers waiting beside punctured tire", "jack missing delaying roadside wheel swap"]),
        ("Route bus arrived twenty-five minutes overdue", "scheduled morning coach delayed heavily", ["missed first-hour lecture due to late bus", "no live ETA alert posted for late departure", "crowded boarding queue spilled onto pavement"]),
        ("Driver bypassed pickup stop without slowing", "shuttle sped past waiting queue at bay", ["students waved at passing bus ignoring shelter", "skipped scheduled halt leaving riders stranded", "unannounced route diversion skipped east gate"]),
        ("Severe brake squeal noticed on downhill curve", "metallic grinding noise during bus deceleration", ["worn brake pads causing shudder at stops", "pulling left heavily under firm braking", "burning brake lining smell after steep turn"]),
        ("Air-conditioning vents blowing warm humid air", "shuttle cabin chiller failed during noon trip", ["fogged windows with stifling interior heat", "compressor clutch clicking without cooling", "water dripping from overhead AC duct"]),
        ("Severe overcrowding leaving doorway blocked", "bus packed far beyond seated and standing capacity", ["hydraulic folding door struggling to shut cleanly", "riders standing on bottom stairwell steps", "extra relief shuttle needed for peak slot"]),
        ("Rear emergency exit door latch rattling loose", "buzzing safety door seal emitting warning chime", ["dust billowing through misaligned back exit", "rusted locking rod hard to release manually", "missing glass hammer near rear window"]),
        ("Front wiper blades tearing streaking windshield", "smearing wiper rubber obscuring rain visibility", ["chattering left wiper arm skipping dry glass", "clogged washer nozzle failing to clear mud", "scratched blade leaving blind spot in rain"]),
        ("Headlight low beam dead on evening return run", "burnt driver-side headlamp dimming dark lane", ["flickering fog lamp cutting road visibility", "dim yellow high beam pointing off shoulder", "cracked lens fogged with trapped condensation"]),
        ("Loose passenger seat backrest wobbling backward", "broken recliner latch rocking middle row seat", ["missing aisle armrest bolt exposing sharp tab", "torn vinyl cushion stuffing spilling onto floor", "rattling seat frame vibrating loudly on bumps"]),
        ("GPS tracker offline on student live-map app", "bus beacon stuck showing yard location", ["unable to see approaching shuttle ETA online", "frozen telemetry pin misleading waiting riders", "stale timestamp on transport tracking dashboard"]),
        ("Diesel exhaust billowing dark smoke on climb", "thick black soot puffing out tailpipe", ["harsh fuel fumes entering rear cabin windows", "sluggish acceleration climbing overpass ramp", "misfiring injector shaking engine at idle"]),
        ("Handrail grab straps torn off ceiling bar", "missing nylon loops leaving standing riders unstable", ["frayed grip strap snapped during sudden stop", "loose overhead stanchion bracket clicking loudly", "cracked rubber sleeve spinning on vertical pole"]),
        ("Hydraulic step ramp jammed halfway down", "boarding step refused to retract before departure", ["accessible wheelchair lift stuck on curb edge", "warning buzzer sounding continuously at bay", "sluggish piston leaking oil near bottom step"]),
        ("Shuttle fuel gauge stuck reading half tank", "bus stalled briefly due to unlogged low diesel", ["erratic dashboard needle jumping over bumps", "warning light failed to flag near-empty tank", "delayed trip while spare jerrycan fetched"]),
        ("Side mirror bracket knocked loose by branch", "vibrating wing mirror obscuring blind-spot view", ["cracked convex lens distorting approaching scooters", "taped mirror arm tilting inward at speed", "loose pivot screw shifting angle on potholes"]),
        ("Horn switch stuck silent at blind exit curve", "dead acoustic horn preventing pedestrian warning", ["intermittent steering button failing on turns", "muffled weak tone barely audible outside", "faulty relay disabling front warning horn"]),
        ("Speed governor alert chiming falsely at 30 kmph", "calibration drift capping shuttle to crawl", ["dashboard limiter beep irritating cabin riders", "engine cutting power unexpectedly on straight road", "faulty speed sensor flashing amber check lamp"]),
        ("Ticket QR scanner unresponsive during rush", "boarding pass reader frozen on loading screen", ["dead scanner battery slowing entry line badly", "camera lens fogged refusing student ID barcode", "duplicate beep error double-logging rides"]),
        ("Roof luggage hatch leaking rain onto rear seats", "cracked skylight gasket dripping steadily inside", ["puddle wetting backpack along back row", "warped vent lid humming loudly above 40 kmph", "peeling sealant strip around roof hatch"]),
    ],
    "Mess": [
        ("Foreign plastic shard found inside lunch curry", "hard blue wrapper piece discovered in meal", ["foreign object contaminated serving vat batch", "kitchen staff alerted after sharp fragment spotted", "hygiene check requested on packaged spice mix"]),
        ("Drinking water cooler dispensing warm flat water", "ro water chiller compressor quit mid-afternoon", ["empty chilled line forcing queue to lobby", "lukewarm water flowing from steel spout", "condenser grille clogged overheating cooler"]),
        ("Undercooked rice batch served at dinner line", "hard raw grains noticed across serving trays", ["uneven steam kettle left center pan half-raw", "starchy mushy top with crunchy bottom rice", "quality check skipped before opening counter"]),
        ("Insect spotted floating in breakfast sambar", "small fly found inside open gravy vessel", ["uncovered serving pot exposed to insects", "contaminated ladle container replaced late", "missing mesh lid on morning hot table"]),
        ("Steel plates returning greasy with food film", "dishwash cycle leaving oily residue on trays", ["cold rinse water failing to clear masala stain", "depleted detergent tank causing cloudy tumblers", "damp stacked plates smelling faintly sour"]),
        ("Milk curdled inside tea dispenser before nine", "spoiled sour milk ruined morning coffee urn", ["unrefrigerated dairy left warm overnight", "separated lumps clogging beverage tap nozzle", "bad smell drifting from tea counter"]),
        ("Exhaust hood dripping condensation into fry pan", "oily grime weeping off overhead kitchen canopy", ["grease-laden droplets falling beside stove edge", "clogged baffle filter leaking dark oil", "blocked chimney damper filling hall with smoke"]),
        ("Wet slippery rice spill beside exit tray rack", "slick food puddle causing near-slip hazard", ["dropped sambar bowl left unmopped ten minutes", "greasy track spreading across dining walkway", "missing wet-floor caution cone near return bin"]),
        ("Breakfast stock ran out forty minutes early", "empty idli and chutney trays before closing", ["late shift students left without hot breakfast", "poor headcount prep exhausted morning supply", "long wait for replacement batch from kitchen"]),
        ("Refrigerator seal torn warming dairy shelves", "walk-in chiller stuck at 14 degrees Celsius", ["frosted coil dripping inside veggie cold room", "hanging rubber gasket refusing to latch shut", "spoiling curd packets pulled from warm rack"]),
        ("Chapati dough overly salty across whole line", "excess salt ruined evening flatbread batch", ["unmeasured seasoning spoiled dinner breads", "inedible bitter taste reported by whole table", "replacement roti delayed thirty minutes"]),
        ("Handwash tap lever snapped off dining entrance", "broken elbow tap blocking pre-meal handwashing", ["dry sanitizer dispenser beside jammed sink", "splashing loose spindle wetting wall mirror", "zero flow leaving soapy palms unrinseable"]),
        ("Chipping enamel edge on large steel cooking vat", "worn ladle rim flaking metallic bits faintly", ["dented container rim snagging serving spoons", "scratched Teflon pan peeling dark specks", "damaged utensil flagged for immediate retirement"]),
        ("Severe kitchen smoke billowing into dining hall", "dense frying haze irritating diners eyes", ["stalled exhaust blower failed during dinner peak", "poor cross-ventilation trapping acrid fumes", "smoke detector chirp echoing across serving bay"]),
        ("Canteen POS billing machine double-charged card", "UPI terminal deducted meal token twice", ["frozen receipt printer swallowed successful payment", "wrong rate coded on evening snack button", "network timeout caused duplicate debit alert"]),
        ("Insect screen mesh torn on rear kitchen window", "gaping hole admitting flies near prep table", ["bent aluminum sash letting sparrows enter", "unlatched back service door propped open", "pests crawling beside open vegetable crate"]),
        ("Water purifier filter overdue indicator blinking red", "muddy faint aftertaste in filtered drinking line", ["stale odor noticed filling steel bottles", "flashing RO membrane alert ignored three days", "reduced flow rate stalling lunch hydration line"]),
        ("Dining bench weld cracked tilting seated students", "wobbly canteen table frame rocking sideways", ["missing rubber foot screeching on tiled floor", "loose carriage bolt sticking under tabletop", "bent stainless leg flexing under tray weight"]),
        ("Food waste compost bin leaking sour leachate", "cracked collection barrel seeping brown liquid", ["pungent fermenting odor drifting to row one", "clogged sump valve spilling organic slurry", "unsealed tarp letting rainwater flood compost"]),
        ("Broken electric insect zapper humming intermittently", "dead UV fly catcher tube unlit above counter", ["plastic catch tray full of dead bugs", "loose grid wire sparking loudly once", "tripped wall socket powering kitchen trap"]),
    ],
    "Safety": [
        ("Exposed live cable hanging at shoulder height", "frayed energized wire dangling near passage", ["bare copper conductor touching damp metal rail", "immediate shock hazard beside outdoor junction", "snapped overhead insulation sagging across walkway"]),
        ("Smoke scent and sparking observed near lab bench", "acrid electrical fire smell behind supply panel", ["faint blue sparks spotted inside outlet strip", "overheated soldering station scorched wood lip", "urgent breaker shutoff requested for safety"]),
        ("LPG cylinder regulator hissing gas leak odor", "strong mercaptan gas smell beside storage cage", ["faulty manifold valve weeping propane fumes", "urgent evacuation needed near kitchen line", "bubbling soap test confirmed valve leak"]),
        ("Chemical reagent bottle cracked spilling fumes", "broken glass flask leaking pungent acid vapor", ["sharp irritating odor stinging eyes in corridor", "corroded spill tray foaming under fume hood", "urgent hazmat cleanup requested immediately"]),
        ("Broken stairwell glass pane overhanging exit", "jagged shattered window glass ready to drop", ["sharp shards scattered across bottom landing", "cracked transom panel shifting in door slam", "unsafe laceration risk on busy exit stairs"]),
        ("Dark unlit alley stretch raising harassment risk", "pitch-black pathway missing three streetlights", ["unsafe blind spot along rear hostel shortcut", "students uneasy walking alone after eight pm", "requested immediate security patrol and lighting"]),
        ("Slippery oil slick spilled across entry ramp", "viscous lubricant coat causing skidding falls", ["rider nearly slipped carrying heavy gear", "dark engine oil trail spreading across tarmac", "sand absorbent urgently needed on slope"]),
        ("Fire extinguisher gauge reading zero empty red", "depressurized dry-powder cylinder hanging on wall", ["missing safety pin on corridor extinguisher", "expired inspection tag dated two years ago", "damaged rubber hose split at nozzle crimp"]),
        ("Aggressive stray dog pack chasing cyclists", "snarling dogs lunging at evening pedestrians", ["minor nip incident reported near gate corner", "students frightened walking past parking yard", "requested humane animal control intervention"]),
        ("Blocked fire exit door chained shut inside", "padlocked emergency egress preventing exit flow", ["stacked old desks barricading crash bar door", "jammed panic latch refusing downward press", "urgent code violation along auditorium flank"]),
        ("Deep uncovered excavation pit lacking barricades", "open trench dug across path without tape", ["missing warning lamp beside two-meter hole", "loose soil edge threatening fall in darkness", "pedestrians rerouted narrowly around pit"]),
        ("Loose heavy ceiling projector bracket tilting", "unbalanced overhead mount sagging sharply", ["missing lockbolt threatening equipment drop", "bent steel arm hanging above front seats", "immediate area cordoned under wobbly projector"]),
        ("Eye-wash safety shower valve seized shut", "emergency lab flush station producing zero flow", ["rusted pull handle jammed dry during check", "brown stagnant trickle exiting drench nozzle", "missing cap exposing dirty eyewash bowls"]),
        ("First-aid wall kit completely empty of bandages", "unlocked medical cabinet missing antiseptic stock", ["expired gauze packs only inside corridor box", "broken door clasp spilling sterile wipes", "urgent replenishment needed for workshop wing"]),
        ("Broken security CCTV dome pointed at ceiling", "dead IR LEDs leaving rear gate unmonitored", ["cracked weather shield blurring night feed", "hanging disconnected BNC cable under eaves", "offline entrance camera flagged at desk"]),
        ("Sharp rusted rebar protruding beside lawn path", "exposed steel rod jutting ankle height in grass", ["hazard risk for joggers cutting across turf", "bent fence stake hidden in tall weeds", "minor trouser tear reported near footpath edge"]),
        ("Unauthorized intruder tailgated past hostel gate", "stranger bypassed turnstile without entry log", ["unmanned guard booth left barrier unmonitored", "security requested to verify visitor badges", "door prop wedge found keeping entry open"]),
        ("Fume hood sash alarm sounding airflow failure", "blocked lab exhaust letting vapors spill out", ["weak suction failing tissue-paper draft test", "red low-flow LED steady on organic bench", "work halted awaiting ventilation clearance"]),
        ("Loose stone cornice hovering above walkway", "cracked decorative block threatening to fall", ["small debris crumbs dropped near doorway", "widening diagonal fissure along upper beam", "temporary barrier tape urged under overhang"]),
        ("Bio-safety cabinet UV lamp stuck ON with door open", "defective interlock exposing eyes to UV light", ["faulty reed switch failing to cut germicidal tube", "warning sign faded on microbiology hood", "urgent technician lockout requested now"]),
    ],
    "Classroom": [
        ("Projector lamp dimmed to unreadable yellow haze", "aged bulb failing to display slide contrast", ["washed-out faint projection impossible from rear", "magenta color tint distorting lecture diagrams", "lamp hours exceeded warning flashing on screen"]),
        ("Smartboard touch calibration drifted ten inches", "stylus taps registering far off actual mark", ["unresponsive infrared bezel ignoring writing input", "frozen interactive display refusing finger gestures", "loose USB touch cable dropping pen tracking"]),
        ("Podium microphone emitting loud feedback whine", "clipping gooseneck mic squealing across speakers", ["crackling static bursts interrupting faculty voice", "dead battery pack inside wireless collar mic", "intermittent XLR jack muting every sentence"]),
        ("Broken desk hinge dumping notebook shelf flat", "collapsed writing arm hanging off steel frame", ["missing rivet leaving tabletop tilting sharply", "loose wooden plank rocking during exams", "sharp bent edge snagging shirt sleeves"]),
        ("Window blackout curtain jammed halfway open", "torn roller blind letting harsh sun glare screen", ["snapped pull cord leaving drape bunched high", "missing bottom rod flapping window shade", "unusable projection visibility during morning class"]),
        ("Whiteboard surface stained permanently grey", "ghosted marker ink refusing eraser cleaning", ["peeling magnetic laminate bubbling in center", "broken marker tray dropping pens constantly", "deep scratch gouging dry-erase panel"]),
        ("Wall air conditioner rattling plastic louver loudly", "buzzing indoor blower disturbing quiet lectures", ["loud metallic clack every ten seconds from AC", "uneven cooling leaving back rows sweltering", "ice frost forming across evaporator fins"]),
        ("Ceiling projector remote control missing batteries", "dead IR handset forcing ladder power toggle", ["stuck input source button ignoring HDMI laptop", "corroded battery springs disabling keypad", "lost classroom remote since Monday session"]),
        ("HDMI wall faceplate socket pins bent inside", "cracked AV port failing to detect laptops", ["flickering purple tint on projected slides", "loose VGA adapter dropping video signal", "dead podium selector switch ignoring input"]),
        ("Classroom wall clock stopped two hours behind", "dead analog clock misleading exam timing", ["missing minute hand behind foggy plastic cover", "loud clicking gear stalling at four oclock", "fallen wall hook leaving clock on desk"]),
        ("Loose floor electrical hatch flapping underfoot", "warped metal floor box clattering when walked on", ["broken latch exposing recessed data plugs", "uneven podium carpet curling around riser", "missing rubber gasket around power flap"]),
        ("Acoustic echo panel unglued and tilted forward", "detached wall foam sheet hanging on one nail", ["peeling felt board shedding yellow dust grit", "missing bottom bracket risking panel slip", "damaged sound diffuser leaning behind bench"]),
        ("Podium cabinet door stuck locked with key bent", "jammed drawer holding presentation dongles", ["broken cam lock refusing spare podium key", "warped plywood side rubbing drawer rails", "cracked glass top covering lecturer tray"]),
        ("Chalk dust tray choked with wet soggy paste", "damp wall leak ruined entire chalk trough", ["splintered wooden ledge peeling loose from wall", "overflowing dust residue staining front wall", "missing board eraser leaving smudges"]),
        ("Swivel seminar chair pneumatic cylinder sinking", "broken gas lift dropping seat to lowest height", ["cracked plastic caster jamming chair rolling", "wobbly backrest screw loosening mid-lecture", "snapped armrest cap exposing hollow tube"]),
        ("Lecture recording camera frozen mid-capture", "PTZ auto-tracking lens stuck facing sidewall", ["offline stream encoder showing red status icon", "out-of-focus blurry video output on archive", "muted room ambience mic in recorded lecture"]),
        ("Corridor door transom glass rattling loudly", "loose pane vibrating whenever wind passes", ["missing door stopper slamming handle into wall", "noisy dry hinge screeching during quiet quiz", "sticking mortise latch trapping door shut"]),
        ("Front ceiling fan blade visibly bent downward", "lopsided metal vane creating rhythmic wobble", ["dust shower dropping from spinning hub", "slower rotation than adjacent classroom fans", "loose downrod clamp ticking overhead"]),
        ("Markerboard lighting spotlight burnt out dark", "dead track lamp dimming front teaching board", ["flickering glare reflection on left board corner", "aimed bracket drooping away from whiteboard", "missing diffuser lens hanging slightly loose"]),
        ("Tiered gallery step strip missing fluorescent tape", "faded dark riser edge causing stumbled footing", ["loose wooden nose trim popping up on row three", "scuffed carpet seam lifting along side aisle", "creaking riser plank under moving feet"]),
    ],
    "Hostel": [
        ("Overhead water tank empty since early morning", "zero running tap water across upper floors", ["dry showerheads and empty cisterns disrupting routine", "weak trickle lasted two minutes then stopped", "no water available for morning bathing"]),
        ("Bedroom wardrobe steel latch snapped clean off", "bent locker hasp refusing padlock closure", ["sagging cupboard door rubbing floor frame", "missing internal shelf brackets collapsing clothes", "loose hinge pins dropping metal door"]),
        ("Window mosquito mesh torn leaving wide opening", "ripped wire screen letting insects swarm nightly", ["bent aluminum screen frame popped off channel", "gaping corner hole admitting mosquitoes indoors", "corroded mesh crumbling along bottom sill"]),
        ("Hot water geyser tripping power after two minutes", "element short heating tank unevenly then off", ["lukewarm output failing even after long wait", "dripping pressure relief valve soaking wall", "broken thermostat dial stuck cool"]),
        ("Washing machine stuck in endless spin cycle", "front-load drain pump jammed with water inside", ["loud knocking imbalance shaking laundry floor", "locked hatch door refusing to open post-cycle", "error code E20 flashing on hostel washer"]),
        ("Ceiling paint flaking directly onto study beds", "damp plaster chips dusting pillow overnight", ["bubbling lime paint peeling above bunk frame", "persistent ceiling seepage patch expanding slowly", "musty wet patch darkening corner joint"]),
        ("Corridor drinking water purifier tank leaking", "overflowing RO dispenser wetting stairwell landing", ["jammed float valve flooding stainless tray", "slow trickle from bent dispenser faucet", "stale taste reported in hostel drinking point"]),
        ("Bathroom door bolt misaligned failing to slide", "swollen wooden door refusing latch engagement", ["broken privacy tower bolt rattling open", "rotted bottom rail dragging hard across tile", "missing handle screw spinning loosely"]),
        ("Metal bunk bed ladder rung weld fractured", "cracked upper-bunk step flexing under weight", ["loose frame bolt causing loud squeaking sway", "bent guard rail exposing gap on top bunk", "missing rubber cap scratching tiled floor"]),
        ("Balcony drain clogged flooding bedroom threshold", "standing rainwater seeping beneath balcony door", ["dried leaves choking narrow terrace spout", "wet muddy puddle creeping toward power strip", "blocked weep hole holding dirty water"]),
        ("Curtain rod bracket ripped out of brick wall", "sagging aluminum rail drooping drapes sideways", ["missing wall plug loosening window rod end", "bent bracket hook dropping heavy curtain", "stripped screw hole unable to hold pole"]),
        ("Study table drawer runner jammed shut solidly", "warped plywood drawer refusing to slide out", ["missing knob screw leaving sharp stud edge", "cracked desktop laminate peeling near elbow", "uneven table leg rocking during writing"]),
        ("Common room television remote and HDMI dead", "blank no-signal screen on hostel lounge TV", ["loose coax feed cutting live match broadcast", "frozen smart menu ignoring keypad buttons", "speaker buzzing distorted audio at low volume"]),
        ("Corridor night lamp burning out leaving hall dim", "dead bulkhead bulb darkening bathroom approach", ["flickering sensor light turning off mid-walk", "cracked opaque diffuser globe hanging crooked", "faulty timer keeping corridor totally dark"]),
        ("Mattress springs poking through torn fabric cover", "collapsed sagging foam bed causing back pain", ["broken slatted frame cracking under weight", "stained damp mattress needing replacement swap", "uneven wire coil lifting corner edge"]),
        ("Towel rail anchor pulled loose from shower tile", "bent stainless rod swinging off wall screws", ["missing plastic end cap exposing sharp rim", "loose robe hook dropping wet clothes", "cracked ceramic tile beside wall bar"]),
        ("Roof exhaust turbine squeaking nonstop at night", "rusted spinning ventilator disturbing light sleepers", ["metallic screech intensifying during night wind", "wobbling rooftop cowl rattling metal sheet", "intermittent thump coming from air shaft"]),
        ("Intercom handset receiver silent on floor desk", "dead warden desk call buzzer failing ring", ["tangled coiled cord dropping voice mid-call", "cracked cradle hook keeping line busy", "static crackle obscuring incoming floor calls"]),
        ("Bicycle parking rack weld snapped leaning bikes", "rusted stand bar bending under parked frames", ["sharp sheared bolt sticking beside tire slot", "missing shade cloth exposing seats to rain", "collapsed end hoop blocking rear exit"]),
        ("Room keycard RFID lock beeping low battery", "sluggish door latch blinking amber five times", ["card swipe failed thrice before unlocking", "sticky deadbolt forcing heavy shoulder push", "loose exterior handle rotating past stop"]),
    ],
    "Library": [
        ("Study carrel power socket dead on reading desk", "no AC voltage at table charging strip", ["laptop adapters losing charge at desk row", "loose faceplate wobbling around charging port", "tripped table-bank breaker cutting four seats"]),
        ("HVAC chill wind blasting cold air on quiet bay", "broken diffuser vane dumping freezing draft", ["stuck thermostat cooling reading zone to 17 C", "noisy rushing air vent disrupting study focus", "condensation dripping lightly onto carpet edge"]),
        ("RFID self-checkout kiosk rejecting barcode scans", "stuck return chute failing to log returned books", ["frozen touchscreen hanging on receipt prompt", "false security alarm beeping on issued volumes", "loose scanner cable dropping book detection"]),
        ("Overhead desk task lamp flickering steadily", "strobing warm LED strip tiring reading eyes", ["dead motion sensor cutting carrel light prematurely", "loose dimmer knob blinking bar lamp bright", "buzzing transformer humming under wooden shelf"]),
        ("Book rolling trolley wheel seized and screeching", "flat caster jamming library cart down aisle", ["tilted metal cart dropping spines on turns", "bent push handle pinching shelving clearance", "loose bottom shelf rattling loudly"]),
        ("Quiet zone glass partition door slamming hard", "uncontrolled floor spring banging acoustic door", ["gaping rubber gasket leaking lobby chatter", "loose pull bar wobbling on heavy glass", "sticking latch scraping aluminum frame"]),
        ("Digital archive terminal PC frozen at login", "unresponsive public catalog workstation stuck", ["broken mouse scroll wheel skipping search hits", "missing letter keycaps on OPAC keyboard", "monitor cable loose throwing fuzzy green lines"]),
        ("Metal bookshelf row brace leaning slightly off", "creaking overloaded steel rack swaying faintly", ["missing shelf pin tilting heavy reference row", "sharp sheet-metal bookend bent sideways", "scuffed bottom kickplate sticking into aisle"]),
        ("Water seepage staining ceiling near rare stacks", "damp brown ring spreading above journal shelves", ["musty mildew smell beside reference racks", "active slow drip landing near paperbacks", "peeling paint chips falling on stack edge"]),
        ("Network printer jammed shredding paper edges", "worn pickup roller feeding blank creased sheets", ["low toner streaks fading printout readability", "paper drawer latch broken refusing tray lock", "offline spooler holding twenty queued jobs"]),
        ("Ergonomic reading chair armrest cracked open", "peeling vinyl padding exposing hard plastic rib", ["loose backrest tension dial flopping fully back", "squeaky tilt spring echoing across quiet room", "stuck swivel wheel snagging aisle carpet"]),
        ("Periodicals display rack hinge broke off slat", "tilted magazine flap sliding journals to floor", ["missing acrylic lip letting papers curl", "loose bottom screw catching passing bags", "warped wood divider jamming wide folios"]),
        ("Drinking water corner tap splashing floor mat", "misaligned spout missing narrow steel basin", ["warm flat water flowing slowly from dispenser", "damp soggy carpet creeping toward power strip", "broken paper cup rack scattered on table"]),
        ("Study cabin soundproof foam peeling off seam", "sagging acoustic tile creating harsh echo", ["broken door lock indicator stuck showing busy", "scratched glass writing panel smeared badly", "cracked table veneer snagging paper sheets"]),
        ("OPAC touchscreen unresponsive along bottom edge", "dead touch zone blocking submit button tap", ["scratched glare filter blurring search input", "slow catalog database lagging eight seconds", "stuck virtual keyboard refusing backspace"]),
        ("Emergency exit corridor obstructed by packed boxes", "unstacked book cartons narrowing exit walkway", ["partial blockage behind stack seven exit door", "loose dolly parked directly beneath exit sign", "staff notified to clear boxed donations"]),
        ("Reading desk drawer divider snapped inside cabinet", "loose screw sticking inside wooden cubicle", ["chipped edge laminate flaking near chair", "wobbly carrel partition shaking when typing", "missing number tag complicating seat booking"]),
        ("Blinds chain snapped exposing desks to glare", "sunlight blinding monitors along west glass", ["jammed horizontal slats stuck wide open", "bent wand connector dangling above windowsill", "bright midday reflection washing out screens"]),
        ("Charging locker compartment door failed to open", "stuck magnetic pin trapping phone charger inside", ["dead keypad LED refusing PIN reset code", "broken USB port inside locker slot four", "loose cable tether frayed near hinge"]),
        ("Microfilm reader lens blurred with dust speck", "stiff focus knob resisting fine text adjustment", ["dim halogen lamp yellowing old scan images", "stuck carriage roller scraping glass plate", "outdated driver stalling USB image export"]),
    ],
}

# Build exact cluster sizes summing to 1,000 across 200 incidents (20 per category, each 1..9)
# Per category sum = 100 across 20 incidents:
# e.g., [1, 1, 2, 2, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9] -> sum = 100!
BASE_SIZES_20 = [1, 1, 2, 2, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9]
assert len(BASE_SIZES_20) == 20 and sum(BASE_SIZES_20) == 100

SCENARIO_TAGS_20 = [
    "single_report_critical_safety",     # size 1
    "standard_singleton",                # size 1
    "same_issue_diff_rooms",             # size 2
    "missing_ambiguous_subunit",         # size 2
    "same_vocab_diff_incident",          # size 3
    "same_facility_diff_objects",        # size 4
    "same_subunit_diff_issues",          # size 4
    "unrelated_similar_timestamp",       # size 4
    "negated_scope",                     # size 5
    "unsupported_population_claim",      # size 5
    "similar_hours_apart",               # size 5
    "diff_vocab_same_incident",          # size 6
    "tanglish_english_paraphrase",       # size 6
    "repeated_same_reporter",            # size 6
    "multi_report_low_severity",         # size 7
    "same_vocab_diff_incident",          # size 7
    "diff_vocab_same_incident",          # size 7
    "standard_multi_independent",        # size 8
    "tanglish_english_paraphrase",       # size 8
    "standard_multi_independent",        # size 9
]
assert len(SCENARIO_TAGS_20) == 20

# Writing-style realization builders — varied perspectives, lengths, registers, NO PII.
FORMAL_PREFIXES = [
    "I am writing to formally report that",
    "Please log a maintenance ticket because",
    "This is to bring to facility staff notice that",
    "Kindly arrange inspection at the earliest since",
    "For the record, observers confirmed that",
    "An unresolved operational defect has been noted:",
    "Requesting prompt technical verification because",
    "Maintenance attention is required here:",
    "Upon checking the facility today, I found that",
    "Documenting a recurring service issue:",
]
FORMAL_SUFFIXES = [
    "Kindly update the resolution ETA once assigned.",
    "Please inspect the affected section and confirm rectification.",
    "Timely intervention will prevent further disruption.",
    "A technician visit with proper tools is recommended.",
    "Please record completion status after testing thoroughly.",
    "This continues to affect daily academic schedule.",
    "Further follow-up will be raised if unresolved.",
    "Appreciate swift maintenance coordination.",
    "Requesting acknowledgement and scheduled repair time.",
    "Please ensure proper safety verification before reopening.",
]
INFORMAL_PREFIXES = [
    "hey heads up,",
    "just saw that",
    "ugh still dealing with this —",
    "quick note:",
    "can someone pls check this,",
    "noticed again today that",
    "honestly this needs fixing asap,",
    "fyi folks,",
    "wanted to flag this quickly:",
    "any chance staff can look at",
]
INFORMAL_SUFFIXES = [
    "been like this for a while now.",
    "pretty annoying honestly, pls send someone.",
    "really slowing everyone down today.",
    "hope this gets sorted before evening.",
    "tried waiting it out, didnt get better.",
    "thanks if you can push this up the queue.",
    "others around me noticed it too.",
    "super inconvenient right before classes.",
    "let us know once the team arrives.",
    "needs a proper fix not a quick tape job.",
]
TANGLISH_TEMPLATES = [
    "{loc} {sub} side la {core} — romba kashtama irukku, seekiram fix pannunga please.",
    "Morning la irundhu {loc} {sub} kitta {core}; students ellarum wait pannitu irukanga, immediate ah paakanum.",
    "Bro {loc} {sub} la {core}, konjam urgent ah technician anuppunga boss.",
    "Again same prachana {loc} {sub}: {core}. Daily ipdi aagudhu, proper repair pannunga.",
    "Sir/Madam, {loc} {sub} area la {core} nu notice pannom; work/study romba affect aagudhu.",
    "Pls help, {loc} {sub} pakkathula {core} — yaravathu quick ah vandhu check pannunga.",
    "Evening time la {loc} {sub} la {core} romba problem ah irukku, safe ah iruka maari ready pannunga.",
    "Two days ah {loc} {sub} la {core}; konjam speed ah action edunga please.",
]
PERSPECTIVE_DETAILS = [
    "Observed right after morning rush hours.",
    "Noticed while walking past with lab gear.",
    "First spotted near the turn before peak crowd.",
    "Checked twice from both sides before logging.",
    "Verified that restarting nearby switches did nothing.",
    "Still persisting despite earlier temporary check.",
    "Flagged while moving between back-to-back sessions.",
    "Multiple passersby paused around the same spot.",
    "Took a careful mental note of exact surroundings.",
    "Reported promptly so evening users stay informed.",
    "Checked the adjacent bay as well for comparison.",
    "No signage or barrier tape visible at the spot.",
    "Appears worse compared with how it looked yesterday.",
    "Problem becomes noticeably harder to manage during rush.",
    "Re-checked ten minutes later and condition was unchanged.",
    "Logged carefully to avoid confusion with nearby wings.",
]
NEGATION_PHRASES = [
    "Note that this is not the entire building, strictly limited to {sub}.",
    "Not campus-wide at all — only {sub} inside {loc} shows this.",
    "To be clear, this does not affect all blocks or whole hostel, just {sub}.",
    "This is not an all-students outage; surrounding corridors remain unaffected.",
    "Clarifying scope: not the whole facility, only the single spot at {sub}.",
]
EXAGGERATED_PHRASES = [
    "URGENT entire campus everyone affected immediately all blocks impacted!",
    "Massive emergency affecting hundreds of students across the whole campus!",
    "All students stranded everywhere — whole college disrupted right now!",
    "Entire facility paralyzed, everyone on campus suffering major crisis!",
    "Critical disaster affecting all blocks and every resident urgently!",
]

TYPO_SWAPS = [
    ("broken", "brokn"),
    ("leaking", "leking"),
    ("water", "watr"),
    ("lighting", "liting"),
    ("please", "plz"),
    ("corridor", "coridor"),
    ("maintenance", "maintenace"),
    ("working", "workng"),
    ("problem", "problm"),
    ("afternoon", "aftrnoon"),
    ("morning", "mornng"),
    ("students", "studnts"),
    ("technician", "technican"),
    ("stopped", "stoppd"),
    ("damaged", "damagd"),
    ("missing", "misng"),
    ("switch", "swtch"),
    ("window", "windw"),
    ("outlet", "outlt"),
    ("repair", "repar"),
]


def inject_typos(text: str, rng: random.Random) -> str:
    words = text
    applied = 0
    for src, dst in TYPO_SWAPS:
        if re.search(rf"\b{src}\b", words, flags=re.I) and rng.random() < 0.65:
            words = re.sub(rf"\b{src}\b", dst, words, count=1, flags=re.I)
            applied += 1
            if applied >= 2:
                break
    if applied == 0 and len(words) > 25:
        idx = rng.randint(5, len(words) - 6)
        if words[idx].isalpha() and words[idx + 1].isalpha():
            words = words[:idx] + words[idx + 1] + words[idx] + words[idx + 2:]
    return words


def assign_ground_truth_priority(severity: str, urgency: str, safety_risk: bool, gt_scope: float) -> str:
    """
    Explicit documented synthetic annotation policy (ZERO dependence on model output or raw count n):
      1. If safety_risk is True -> Critical.
      2. Map severity, urgency in {Low:1, Medium:2, High:3, Critical:4}.
      3. Map gt_scope into impact level: <=0.20->1, <=0.35->2, <=0.55->3, >0.55->4.
      4. policy_index = 0.45*sev + 0.30*urg + 0.25*impact.
      5. >=3.25 -> Critical; >=2.45 -> High; >=1.65 -> Medium; else Low.
    """
    if safety_risk:
        return "Critical"
    m = {"Low": 1, "Medium": 2, "High": 3, "Critical": 4}
    sev_n, urg_n = m[severity], m[urgency]
    imp_n = 1 if gt_scope <= 0.20 else (2 if gt_scope <= 0.35 else (3 if gt_scope <= 0.55 else 4))
    idx = 0.45 * sev_n + 0.30 * urg_n + 0.25 * imp_n
    if idx >= 3.25:
        return "Critical"
    if idx >= 2.45:
        return "High"
    if idx >= 1.65:
        return "Medium"
    return "Low"


def build_description(
    *,
    style: str,
    scenario: str,
    core: str,
    loc: str,
    sub: str,
    cat: str,
    rep_idx: int,
    inc_idx: int,
    rng: random.Random,
    seen_texts: set[str],
) -> str:
    sub_display = sub if sub else "an unspecified spot"
    for attempt in range(40):
        detail = PERSPECTIVE_DETAILS[(rep_idx * 3 + inc_idx + attempt) % len(PERSPECTIVE_DETAILS)]
        ts_hint = ["this morning", "around noon", "earlier today", "since afternoon", "after evening bell", "during peak shift", "just after lunch", "before class began"][(rep_idx + inc_idx + attempt) % 8]
        angle_tag = f"[obs-{inc_idx:03d}-{rep_idx + 1}]"  # fallback only if collision after 30 tries

        if style == "formal":
            p = FORMAL_PREFIXES[(rep_idx + inc_idx + attempt) % len(FORMAL_PREFIXES)]
            s = FORMAL_SUFFIXES[(rep_idx * 2 + inc_idx + attempt) % len(FORMAL_SUFFIXES)]
            txt = f"{p} {core} at {loc} ({sub_display}), noticed {ts_hint}. {detail} {s}"
        elif style == "informal":
            p = INFORMAL_PREFIXES[(rep_idx + inc_idx + attempt) % len(INFORMAL_PREFIXES)]
            s = INFORMAL_SUFFIXES[(rep_idx * 3 + inc_idx + attempt) % len(INFORMAL_SUFFIXES)]
            txt = f"{p} {core} near {sub_display} in {loc} {ts_hint} — {s} {detail}"
        elif style == "tanglish":
            tpl = TANGLISH_TEMPLATES[(rep_idx + inc_idx + attempt) % len(TANGLISH_TEMPLATES)]
            txt = tpl.format(loc=loc, sub=sub_display, core=core)
            if attempt > 0:
                txt = f"{txt} ({ts_hint})"
        elif style == "typo":
            p = INFORMAL_PREFIXES[(rep_idx + attempt) % len(INFORMAL_PREFIXES)]
            s = INFORMAL_SUFFIXES[(inc_idx + attempt) % len(INFORMAL_SUFFIXES)]
            txt = inject_typos(f"{p} {core} at {loc} {sub_display} {ts_hint}. {s}", rng)
        elif style == "short":
            forms = [
                f"{core} — {loc}, {sub_display}.",
                f"{loc} {sub_display}: {core} ({ts_hint}).",
                f"Issue at {sub_display} ({loc}): {core}.",
                f"{cat} fault: {core}, {sub_display}.",
                f"Need help, {core} at {sub_display}.",
            ]
            txt = forms[(rep_idx + inc_idx + attempt) % len(forms)]
        elif style == "long":
            p = FORMAL_PREFIXES[(rep_idx + inc_idx + attempt) % len(FORMAL_PREFIXES)]
            s = FORMAL_SUFFIXES[(rep_idx + attempt) % len(FORMAL_SUFFIXES)]
            txt = (
                f"{p} {core} inside {loc}, specifically around {sub_display}, first noticed {ts_hint}. "
                f"{detail} Nearby users noted this falls under {cat} maintenance and checked that the immediate "
                f"neighboring area did not show the exact same condition. Please dispatch the relevant crew with "
                f"standard replacement hardware and log the diagnostic reading upon arrival. {s}"
            )
        else:
            txt = f"{core} at {loc} ({sub_display}) observed {ts_hint}. {detail}"

        # Scenario-specific linguistic traits (authentic hard-negatives & hard-positives)
        if scenario == "negated_scope":
            neg = NEGATION_PHRASES[(rep_idx + inc_idx + attempt) % len(NEGATION_PHRASES)].format(sub=sub_display, loc=loc)
            txt = f"{txt} {neg}"
        elif scenario == "unsupported_population_claim":
            ex = EXAGGERATED_PHRASES[(rep_idx + inc_idx + attempt) % len(EXAGGERATED_PHRASES)]
            txt = f"{ex} {txt}"
        elif scenario == "missing_ambiguous_subunit":
            txt = txt.replace(f"({sub_display})", "(exact spot unclear)").replace(sub_display, "somewhere near that wing")
        elif scenario == "repeated_same_reporter" and rep_idx > 0:
            txt = f"Follow-up #{rep_idx + 1} (still pending): {txt}"

        # Make strictly distinct across all 1,000 rows without leaking scenario/incident IDs
        norm = re.sub(r"\s+", " ", txt).strip()
        if norm.lower() not in seen_texts:
            seen_texts.add(norm.lower())
            return norm
        if attempt >= 25:
            # Add benign temporal/observational qualifier instead of an ID tag
            extra = f" Re-observed at minute {10 + (attempt * 3 + rep_idx * 7) % 49} after check."
            cand = norm + extra
            if cand.lower() not in seen_texts:
                seen_texts.add(cand.lower())
                return cand
    raise RuntimeError(f"Could not generate unique description for {cat}/{inc_idx}/{rep_idx}")


def main():
    rng = random.Random(SEED)
    base_dt = dt.datetime(2026, 11, 1, 8, 0, 0)

    # Shuffle category-level assignments deterministically while keeping exact 200 incidents / 1,000 complaints
    incidents: list[dict] = []
    complaints: list[dict] = []
    seen_texts: set[str] = set()
    reporter_pool = [f"REP_{i:04d}" for i in range(1, 321)]

    # Split per category: exactly 14 train / 3 val / 3 test = 140 / 30 / 30 incidents!
    # Guarantee scenario variety in val & test splits.
    inc_global_num = 0
    comp_global_num = 0

    for cat_idx, cat in enumerate(CATEGORIES):
        blueprints = INCIDENT_BLUEPRINTS[cat]
        sizes = list(BASE_SIZES_20)
        tags = list(SCENARIO_TAGS_20)
        assert len(blueprints) == 20

        # Deterministic permutation of split assignment per category (14 train, 3 val, 3 test)
        # Ensure safety singleton, negated/exaggerated, and hard-negatives appear in test across categories
        order = list(range(20))
        rng.shuffle(order)
        # Fixed balanced split pattern rotating across categories so test sees every scenario family!
        split_for_pos = {}
        test_positions = [(cat_idx * 3 + k) % 20 for k in range(3)]
        val_positions = [(cat_idx * 3 + 3 + k) % 20 for k in range(3)]
        for pos in range(20):
            if pos in test_positions:
                split_for_pos[pos] = "test"
            elif pos in val_positions:
                split_for_pos[pos] = "validation"
            else:
                split_for_pos[pos] = "train"

        loc_pool = LOCATIONS_BY_CAT[cat]
        sub_pool = SUBUNITS_BY_CAT[cat]

        for pos in range(20):
            inc_global_num += 1
            inc_id = f"INC_{inc_global_num:03d}"
            title, formal_core, alt_cores = blueprints[pos]
            scenario = tags[pos]
            n_reports = sizes[pos]
            split = split_for_pos[pos]

            loc = loc_pool[(pos + cat_idx) % len(loc_pool)]
            if scenario == "missing_ambiguous_subunit":
                sub = "" if (pos + cat_idx) % 2 == 0 else "near corner"
            elif scenario == "same_subunit_diff_issues":
                sub = sub_pool[0]  # deliberately reuse subunit across distinct incidents
            elif scenario == "same_facility_diff_objects":
                loc = loc_pool[0]  # deliberately reuse facility
                sub = sub_pool[(pos + 1) % len(sub_pool)]
            elif scenario == "same_issue_diff_rooms":
                sub = sub_pool[(pos + cat_idx) % len(sub_pool)]
            else:
                sub = sub_pool[(pos * 2 + cat_idx) % len(sub_pool)]

            # Assign severity, urgency, safety_risk, ground_truth_scope cleanly by scenario + category
            if scenario == "single_report_critical_safety" or (cat == "Safety" and pos in (0, 1, 2, 3, 9, 10)):
                safety_risk = True
                severity = "Critical"
                urgency = "Critical" if rng.random() < 0.75 else "High"
                gt_scope = rng.choice([0.35, 0.50, 0.65])
            elif scenario == "multi_report_low_severity":
                safety_risk = False
                severity = "Low"
                urgency = "Low"
                gt_scope = rng.choice([0.15, 0.20, 0.25])
            elif scenario == "unsupported_population_claim":
                safety_risk = False
                severity = "Low" if pos % 2 == 0 else "Medium"
                urgency = "Low"
                gt_scope = 0.15  # genuinely local despite exaggerated text!
            elif scenario == "negated_scope":
                safety_risk = False
                severity = rng.choice(["Low", "Medium"])
                urgency = rng.choice(["Low", "Medium"])
                gt_scope = 0.20  # genuinely limited scope
            elif cat in ("Transport", "Network", "Mess") and scenario == "standard_multi_independent":
                safety_risk = False
                severity = rng.choice(["High", "Medium", "High"])
                urgency = rng.choice(["High", "Medium"])
                gt_scope = rng.choice([0.55, 0.65, 0.70])
            else:
                safety_risk = False
                severity = rng.choices(["Low", "Medium", "High", "Critical"], weights=[0.22, 0.42, 0.28, 0.08])[0]
                urgency = rng.choices(["Low", "Medium", "High", "Critical"], weights=[0.25, 0.42, 0.26, 0.07])[0]
                gt_scope = rng.choice([0.15, 0.25, 0.35, 0.40, 0.55, 0.65])

            gt_priority = assign_ground_truth_priority(severity, urgency, safety_risk, gt_scope)
            rel_map = {"Low": 0, "Medium": 1, "High": 2, "Critical": 3}

            # Timestamp anchor spread across ~28 days; unrelated_similar_timestamp clusters near day 10
            if scenario == "unrelated_similar_timestamp":
                inc_start = base_dt + dt.timedelta(days=10, hours=2, minutes=rng.randint(0, 20))
            else:
                inc_start = base_dt + dt.timedelta(days=rng.randint(0, 27), hours=rng.randint(0, 22), minutes=rng.randint(0, 55))

            # Assign distinct reporters (except repeated_same_reporter!)
            if scenario == "repeated_same_reporter":
                sole_rep = rng.choice(reporter_pool)
                inc_reporters = [sole_rep] * n_reports
            else:
                inc_reporters = rng.sample(reporter_pool, k=n_reports)

            # Build per-report styles
            styles_used = []
            for r_idx in range(n_reports):
                comp_global_num += 1
                comp_id = f"CMP_{comp_global_num:04d}"

                if scenario == "tanglish_english_paraphrase":
                    style = "tanglish" if r_idx % 2 == 1 else rng.choice(["formal", "informal", "short"])
                elif scenario == "diff_vocab_same_incident":
                    style = ["formal", "informal", "long", "short", "typo"][r_idx % 5]
                else:
                    style = rng.choices(
                        ["formal", "informal", "tanglish", "typo", "short", "long"],
                        weights=[0.26, 0.24, 0.14, 0.12, 0.12, 0.12],
                    )[0]
                styles_used.append(style)

                # Pick distinct phrasing core per report (true paraphrase diversity!)
                all_cores = [formal_core] + alt_cores
                if scenario == "diff_vocab_same_incident":
                    core_choice = all_cores[r_idx % len(all_cores)]
                else:
                    core_choice = all_cores[(r_idx + rng.randint(0, len(all_cores) - 1)) % len(all_cores)]

                # Spread timestamps realistically
                if scenario == "similar_hours_apart":
                    dt_offset_h = r_idx * rng.uniform(6.0, 18.0)
                elif scenario == "repeated_same_reporter":
                    dt_offset_h = r_idx * rng.uniform(0.5, 4.0)
                elif scenario == "unrelated_similar_timestamp":
                    dt_offset_h = rng.uniform(0.0, 0.35)
                else:
                    dt_offset_h = r_idx * rng.uniform(0.2, 6.0)
                r_ts = inc_start + dt.timedelta(hours=dt_offset_h)

                desc = build_description(
                    style=style,
                    scenario=scenario,
                    core=core_choice,
                    loc=loc,
                    sub=sub,
                    cat=cat,
                    rep_idx=r_idx,
                    inc_idx=inc_global_num,
                    rng=rng,
                    seen_texts=seen_texts,
                )

                # Per-report severity/urgency may match incident or vary slightly on subjective reports
                r_sev = severity
                r_urg = urgency
                if n_reports >= 4 and scenario not in ("single_report_critical_safety", "multi_report_low_severity") and rng.random() < 0.12:
                    # mild realistic reporter disagreement
                    levels = ["Low", "Medium", "High", "Critical"]
                    cur = levels.index(r_urg)
                    r_urg = levels[max(0, min(3, cur + rng.choice([-1, 1])))]

                complaints.append({
                    "complaint_id": comp_id,
                    "incident_id": inc_id,
                    "reporter_id": inc_reporters[r_idx],
                    "description": desc,
                    "category": cat,
                    "location": loc,
                    "subunit": sub,
                    "report_timestamp": r_ts.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "severity": r_sev,
                    "urgency": r_urg,
                    "ground_truth_priority": gt_priority,
                    "ground_truth_scope": round(gt_scope, 2),
                    "scenario_type": scenario,
                    "writing_style": style,
                    "split": split,
                    "is_synthetic": True,
                })

            incidents.append({
                "incident_id": inc_id,
                "category": cat,
                "title": title,
                "location": loc,
                "subunit": sub,
                "complaint_count": n_reports,
                "distinct_reporters": len(set(inc_reporters)),
                "severity": severity,
                "urgency": urgency,
                "safety_risk": safety_risk,
                "ground_truth_scope": round(gt_scope, 2),
                "ground_truth_priority": gt_priority,
                "ranking_relevance": rel_map[gt_priority],
                "scenario_type": scenario,
                "split": split,
                "first_timestamp": inc_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "is_synthetic": True,
            })

    # ---------- Save all required CSVs ----------
    comp_fields = [
        "complaint_id", "incident_id", "reporter_id", "description", "category",
        "location", "subunit", "report_timestamp", "severity", "urgency",
        "ground_truth_priority", "ground_truth_scope", "scenario_type", "is_synthetic",
    ]
    comp_full_fields = comp_fields + ["writing_style", "split"]

    def write_csv(path: Path, rows: list[dict], fields: list[str]):
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)

    write_csv(DATA_DIR / "querydesk_complaints_1000.csv", complaints, comp_full_fields)
    write_csv(DATA_DIR / "querydesk_incidents_200.csv", incidents, list(incidents[0].keys()))

    # Strict model_inputs.csv — EXCLUDES ground-truth labels, scenario_type, split, is_synthetic, writing_style, incident_id!
    model_fields = [
        "complaint_id", "reporter_id", "description", "category",
        "location", "subunit", "report_timestamp", "severity", "urgency",
    ]
    write_csv(DATA_DIR / "model_inputs.csv", complaints, model_fields)

    for sp_name in ("train", "validation", "test"):
        sp_rows = [r for r in complaints if r["split"] == sp_name]
        write_csv(DATA_DIR / f"{sp_name}.csv", sp_rows, comp_fields)

    # ---------- Automatic Validation Checks (Step 9) ----------
    comp_ids = [r["complaint_id"] for r in complaints]
    inc_ids = [r["incident_id"] for r in complaints]
    descs_norm = [re.sub(r"\s+", " ", r["description"]).strip().lower() for r in complaints]

    # Timestamp validity
    bad_ts = 0
    for r in complaints:
        try:
            dt.datetime.strptime(r["report_timestamp"], "%Y-%m-%dT%H:%M:%SZ")
        except Exception:
            bad_ts += 1

    # PII scan (email, 10-digit phone)
    pii_hits = sum(
        1 for r in complaints
        if re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", r["description"])
        or re.search(r"\b\d{10}\b", r["description"])
    )

    # Incident-level split leakage check
    inc_to_splits: dict[str, set[str]] = defaultdict(set)
    for r in complaints:
        inc_to_splits[r["incident_id"]].add(r["split"])
    leakage_count = sum(1 for s in inc_to_splits.values() if len(s) > 1)

    # Required fields present and non-null (subunit may intentionally be empty for missing_ambiguous_subunit)
    required_nonempty = ["complaint_id", "incident_id", "reporter_id", "description", "category",
                         "location", "report_timestamp", "severity", "urgency",
                         "ground_truth_priority", "ground_truth_scope", "scenario_type", "is_synthetic"]
    missing_req = sum(
        1 for r in complaints for k in required_nonempty
        if r.get(k) is None or str(r.get(k)).strip() == ""
    )

    # Check model_inputs excludes forbidden fields
    forbidden_in_model = {"incident_id", "ground_truth_priority", "ground_truth_scope", "scenario_type", "is_synthetic", "split", "safety_risk", "ranking_relevance"}
    model_leaked_cols = sorted(set(model_fields) & forbidden_in_model)

    cat_dist = Counter(r["category"] for r in incidents)
    cat_comp_dist = Counter(r["category"] for r in complaints)
    prio_inc_dist = Counter(r["ground_truth_priority"] for r in incidents)
    prio_comp_dist = Counter(r["ground_truth_priority"] for r in complaints)
    size_dist = Counter(r["complaint_count"] for r in incidents)
    style_dist = Counter(r["writing_style"] for r in complaints)
    scen_inc_dist = Counter(r["scenario_type"] for r in incidents)
    split_inc_dist = Counter(r["split"] for r in incidents)
    split_comp_dist = Counter(r["split"] for r in complaints)

    checks = [
        ("Exactly 1,000 complaints", len(complaints) == 1000, len(complaints)),
        ("Exactly 200 unique incident IDs", len(set(inc_ids)) == 200, len(set(inc_ids))),
        ("No duplicate complaint IDs", len(set(comp_ids)) == len(comp_ids), len(comp_ids) - len(set(comp_ids))),
        ("No exact duplicate descriptions", len(set(descs_norm)) == len(descs_norm), len(descs_norm) - len(set(descs_norm))),
        ("Valid ISO-8601 timestamps", bad_ts == 0, bad_ts),
        ("All required non-empty fields present", missing_req == 0, missing_req),
        ("Zero incident-level split leakage", leakage_count == 0, leakage_count),
        ("Split sizes 140 / 30 / 30 incidents", dict(split_inc_dist) == {"train": 140, "validation": 30, "test": 30}, dict(split_inc_dist)),
        ("All 4 priority classes represented", set(prio_inc_dist.keys()) == {"Low", "Medium", "High", "Critical"}, dict(prio_inc_dist)),
        ("Both singleton & multi-report incidents present", (1 in size_dist) and any(k > 1 for k in size_dist), f"min={min(size_dist)}, max={max(size_dist)}"),
        ("Cluster sizes strictly within [1, 9]", min(size_dist) >= 1 and max(size_dist) <= 9, f"[{min(size_dist)}, {max(size_dist)}]"),
        ("Zero PII detected (email/10-digit phone)", pii_hits == 0, pii_hits),
        ("Zero ground-truth fields in model_inputs.csv", len(model_leaked_cols) == 0, model_leaked_cols),
    ]

    all_passed = all(ok for _, ok, _ in checks)

    # ---------- Write dataset_validation.md ----------
    md_lines = [
        "# Expanded Synthetic Dataset Validation Report — QueryDesk (1,000 Complaints / 200 Incidents)",
        "",
        "> **Synthetic Data Disclosure:** All 1,000 complaints, 200 incidents, timestamps, and anonymous reporter IDs are **100% synthetic** (`is_synthetic = True`, seed `42`). All `ground_truth_priority` and `ground_truth_scope` labels are **synthetic scenario-design labels** — not human-verified real-world annotations — and were assigned strictly by the documented policy independent of model output and raw complaint count.",
        "",
        "## 1. Automated Validation Checks",
        "",
        "| Check | Status | Observed Value |",
        "|---|---|---|",
    ]
    for label, ok, val in checks:
        md_lines.append(f"| {label} | {'✅ PASS' if ok else '❌ FAIL'} | `{val}` |")

    md_lines += [
        "",
        f"**Overall validation result:** **{'ALL 13 CHECKS PASSED' if all_passed else 'FAILED'}**",
        "",
        "## 2. Ground-Truth Annotation Policy",
        "",
        "- `ground_truth_scope` ∈ `[0.15, 0.70]`: assigned from scenario design (e.g., `0.15` for local `unsupported_population_claim` despite exaggerated text, `0.20` for `negated_scope`, `0.55–0.70` for widespread Transport/Network/Mess disruptions).",
        "- `ground_truth_priority`:",
        "  - If `safety_risk = True` → `Critical` (independent of complaint count `n`).",
        "  - Otherwise compute `policy_index = 0.45 * sev + 0.30 * urg + 0.25 * imp` (`Low=1, Medium=2, High=3, Critical=4`; `imp`: `<=0.20→1, <=0.35→2, <=0.55→3, >0.55→4`).",
        "  - Thresholds: `>=3.25 → Critical`, `>=2.45 → High`, `>=1.65 → Medium`, else `Low`.",
        "- Raw complaint count `n` is **never** used to assign `ground_truth_priority`.",
        "",
        "## 3. Incident-Level Split Summary (Zero Leakage)",
        "",
        "| Split | Incidents | Complaints |",
        "|---|---:|---:|",
        f"| `train` | {split_inc_dist['train']} | {split_comp_dist['train']} |",
        f"| `validation` | {split_inc_dist['validation']} | {split_comp_dist['validation']} |",
        f"| `test` | {split_inc_dist['test']} | {split_comp_dist['test']} |",
        "",
        "- `model_inputs.csv` columns (strictly inference-time): `" + ", ".join(model_fields) + "`.",
        "- Excluded from `model_inputs.csv`: `incident_id`, `ground_truth_priority`, `ground_truth_scope`, `scenario_type`, `writing_style`, `split`, `is_synthetic`, `safety_risk`, `ranking_relevance`.",
        "",
        "## 4. Category Distribution",
        "",
        "| Category | Incidents | Complaints |",
        "|---|---:|---:|",
    ]
    for c in CATEGORIES:
        md_lines.append(f"| {c} | {cat_dist[c]} | {cat_comp_dist[c]} |")

    md_lines += [
        "",
        "## 5. Ground-Truth Priority Distribution",
        "",
        "| Priority | Incidents | Complaints |",
        "|---|---:|---:|",
    ]
    for p in ["Critical", "High", "Medium", "Low"]:
        md_lines.append(f"| {p} | {prio_inc_dist[p]} | {prio_comp_dist[p]} |")

    md_lines += [
        "",
        "## 6. Cluster-Size Distribution (Complaints per Incident)",
        "",
        "| Cluster Size `n` | Incidents | Total Complaints |",
        "|---:|---:|---:|",
    ]
    for sz in sorted(size_dist.keys()):
        md_lines.append(f"| {sz} | {size_dist[sz]} | {sz * size_dist[sz]} |")

    md_lines += [
        "",
        "## 7. Writing-Style Distribution (Across 1,000 Complaints)",
        "",
        "| Writing Style | Complaints | Share |",
        "|---|---:|---:|",
    ]
    for st, cnt in style_dist.most_common():
        md_lines.append(f"| `{st}` | {cnt} | {100.0 * cnt / len(complaints):.1f}% |")

    md_lines += [
        "",
        "## 8. Hard-Negative, Hard-Positive & Standard Scenario Counts (200 Incidents)",
        "",
        "| Scenario Type | Incidents |",
        "|---|---:|",
    ]
    for sc_t, cnt in sorted(scen_inc_dist.items(), key=lambda x: (-x[1], x[0])):
        md_lines.append(f"| `{sc_t}` | {cnt} |")

    (OUT_DIR / "dataset_validation.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    print("=== EXPANDED DATASET VALIDATION ===")
    for label, ok, val in checks:
        print(f"  [{'PASS' if ok else 'FAIL'}] {label}: {val}")
    print(f"\nSaved CSVs to: {DATA_DIR}")
    print(f"Saved report to: {OUT_DIR / 'dataset_validation.md'}")
    if not all_passed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
