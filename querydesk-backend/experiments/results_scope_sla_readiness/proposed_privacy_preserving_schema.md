# Proposed Privacy-Preserving Complaint Schema Changes (Review Only)

> **Status:** Proposal only. Production `models/Complaint.js` was **not** modified.

## Recommended Optional Additions for Future Real-World Validation
```js
// Optional structured fields (consent-based, data-minimized)
facilityCode: { type: String, default: null },       // e.g., "HOSTEL_A", "MESS_HALL"
subunitCategory: { type: String, default: null },    // e.g., "WING_FLOOR" / "RESTROOM" / "LAB_BAY" (NOT raw PII)
subunitHash: { type: String, default: null },        // salted SHA-256 hash of exact room/unit for equality checks only
researchConsent: { type: Boolean, default: false },  // explicit opt-in flag for anonymized research exports
verifiedIncidentId: { type: String, default: null }, // populated ONLY by staff post-triage (never used at intake)
resolvedAt: { type: Date, default: null },           // already present in schema; enforce population on resolve
```

## Privacy & Governance Principles
- **Data minimization:** Hash exact room/bench IDs (`subunitHash`) so pairwise mismatch checks (`subunitHash_a !== subunitHash_b`) work **without** exposing residential room numbers in exports.
- **Zero leakage:** `verifiedIncidentId` and `resolvedAt` are strictly post-intake/evaluation fields and must never enter real-time priority scoring.
- **Authorization:** Restrict exports to `researchConsent === true` records or institutional IRB/ethics approval.
