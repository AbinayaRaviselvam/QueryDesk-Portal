import assert from "node:assert/strict";
import { computeCopyScores } from "../utils/hdps.js";
import {
  DEPENDENCY_ESTIMATORS,
  cosineSimilarity,
  computeDependencyScores,
} from "../utils/dependencyEstimators.js";

const approx = (a, b, tol = 1e-5, label = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${label}: expected ${b} ± ${tol}, got ${a}`);

console.log("Running dependency estimator unit tests...");
const NOW = new Date("2026-12-28T12:00:00.000Z");
const mk = (id, title, desc, hoursAgo, emb) => ({
  _id: id,
  title,
  description: desc,
  createdAt: new Date(NOW.getTime() - hoursAgo * 3600000),
  embedding: emb,
});

// 1. Lexical estimator matches production computeCopyScores() exactly
const r1 = mk(1, "Zero hydration flowing", "Taps completely arid upstairs", 1, [1, 0, 0]);
const r2 = mk(2, "Dry plumbing crisis", "No liquid exiting fixtures", 1.2, [0.92, 0.39, 0]);
const prod = computeCopyScores([r1, r2], 24);
const lex = computeDependencyScores([r1, r2], { estimator: DEPENDENCY_ESTIMATORS.LEXICAL, tauHours: 24 });
approx(lex.meanRho, prod.meanRho, 1e-6, "lexical meanRho matches production");
approx(lex.nEff, prod.nEff, 1e-6, "lexical nEff matches production");
console.log("  PASS  1. Lexical estimator matches production computeCopyScores()");

// 2. Semantic estimator detects paraphrased vectors with zero lexical overlap
const sem = computeDependencyScores([r1, r2], { estimator: DEPENDENCY_ESTIMATORS.SEMANTIC, tauHours: 24 });
assert.equal(lex.meanRho, 0, "lexical fails to detect disjoint paraphrase");
assert.ok(sem.meanRho > 0.9, `semantic should detect paraphrase, got ${sem.meanRho}`);
assert.ok(sem.nEff < 1.1, `semantic should discount paraphrase, got ${sem.nEff}`);
console.log("  PASS  2. Semantic estimator detects disjoint paraphrase");

// 3. Hybrid estimator blends lexical and semantic cleanly between the two
const hyb = computeDependencyScores([r1, r2], { estimator: DEPENDENCY_ESTIMATORS.HYBRID, tauHours: 24, lexicalWeight: 0.3, semanticWeight: 0.7 });
assert.ok(lex.meanRho < hyb.meanRho && hyb.meanRho < sem.meanRho, "hybrid lies between lexical and semantic");
approx(cosineSimilarity([1, 0], [0, 1]), 0, 1e-6, "orthogonal cosine");
approx(cosineSimilarity([1, 0], [-1, 0]), 0, 1e-6, "clamped negative cosine");
console.log("  PASS  3. Hybrid estimator blends lexical & semantic with safe cosine clamping");

console.log("All 3 dependency estimator unit tests passed.");
