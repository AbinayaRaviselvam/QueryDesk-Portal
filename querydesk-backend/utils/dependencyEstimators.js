/**
 * Experimental dependency estimators (opt-in; does NOT replace utils/nlp.js or production defaults).
 *
 * Supports:
 *   - "lexical":  existing QueryDesk word-overlap coefficient * exp(-dt / tau)
 *   - "semantic": cosine similarity of precomputed sentence embeddings * exp(-dt / tau)
 *   - "hybrid":   weighted blend (wLex * lexical + wSem * semantic) * exp(-dt / tau)
 *
 * Privacy note: uses text & timestamps only — never reporter identity or behavioral signals.
 */

import { HDPS_CONFIG, hoursBetween } from "./constants.js";
import { similarity as lexicalSimilarity } from "./nlp.js";

const round = (x, d = 6) => (Number.isFinite(x) ? Number(x.toFixed(d)) : 0);

export const DEPENDENCY_ESTIMATORS = {
  LEXICAL: "lexical",
  SEMANTIC: "semantic",
  HYBRID: "hybrid",
};

/**
 * Cosine similarity clamped to [0, 1] for two numeric embedding vectors.
 */
export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!Number.isFinite(denom) || denom <= 0) return 0;
  return Math.min(1, Math.max(0, dot / denom));
}

/**
 * Compute pairwise dependence scores and coordination-robust effective count n_eff
 * using the exact HDPS formula: n_eff = n / [1 + (n - 1) * meanRho].
 */
export function computeDependencyScores(
  reports = [],
  {
    estimator = DEPENDENCY_ESTIMATORS.LEXICAL,
    tauHours = HDPS_CONFIG.TAU_HOURS,
    embeddings = null,
    lexicalWeight = 0.3,
    semanticWeight = 0.7,
  } = {}
) {
  const n = reports.length;
  if (n <= 1) {
    return { estimator, copyScores: [], meanRho: 0, nEff: n, n };
  }

  const tau = Math.max(1e-6, Number(tauHours) || HDPS_CONFIG.TAU_HOURS);
  const wSum = Math.max(1e-6, Number(lexicalWeight) + Number(semanticWeight));
  const wLex = Math.max(0, Number(lexicalWeight)) / wSum;
  const wSem = Math.max(0, Number(semanticWeight)) / wSum;

  const copyScores = [];
  let sumRho = 0;

  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const ra = reports[a];
      const rb = reports[b];
      const textA = `${ra.title || ""} ${ra.description || ""}`.trim();
      const textB = `${rb.title || ""} ${rb.description || ""}`.trim();

      const lexSim = lexicalSimilarity(textA, textB);
      const embA = embeddings ? embeddings[a] : ra.embedding;
      const embB = embeddings ? embeddings[b] : rb.embedding;
      const semSim = embA && embB ? cosineSimilarity(embA, embB) : lexSim;

      let rawSim = lexSim;
      if (estimator === DEPENDENCY_ESTIMATORS.SEMANTIC) rawSim = semSim;
      else if (estimator === DEPENDENCY_ESTIMATORS.HYBRID) rawSim = wLex * lexSim + wSem * semSim;

      const timeDiffHours = Math.abs(hoursBetween(ra.createdAt, rb.createdAt));
      const decay = Math.exp(-timeDiffHours / tau);
      const score = Math.min(1, Math.max(0, rawSim * decay));
      sumRho += score;

      copyScores.push({
        a: ra._id ?? ra.id ?? a,
        b: rb._id ?? rb.id ?? b,
        lexSim: round(lexSim, 6),
        semSim: round(semSim, 6),
        rawSim: round(rawSim, 6),
        timeDiffHours: round(timeDiffHours, 6),
        score: round(score, 6),
      });
    }
  }

  const meanRho = copyScores.length ? sumRho / copyScores.length : 0;
  const nEff = n / (1 + (n - 1) * meanRho);

  return {
    estimator,
    copyScores,
    meanRho: round(meanRho, 6),
    nEff: round(nEff, 6),
    n,
  };
}
