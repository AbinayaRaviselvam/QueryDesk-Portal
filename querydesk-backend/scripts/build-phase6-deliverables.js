// Generates Phase 6 deliverables for the expanded 30-seed synthetic benchmark
// and the combined post-migration validation report. Zero DB writes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildGenericXlsx } from "../utils/xlsxExport.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../research_outputs");
const EXP = path.join(ROOT, "expanded_benchmark");
const FIG = path.join(EXP, "ieee_tables_and_figures");

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const readCsv = (p) => {
  const lines = fs.readFileSync(p, "utf8").trim().split(/\r?\n/);
  const parseLine = (line) => {
    const out = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((l) => {
    const vals = parseLine(l);
    const obj = {};
    headers.forEach((h, i) => {
      const raw = vals[i];
      const num = Number(raw);
      obj[h] = raw !== "" && raw !== "true" && raw !== "false" && Number.isFinite(num) ? num : raw;
    });
    return obj;
  });
};

const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "-" : Number(v).toFixed(d));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function barChartSvg({ title, subtitle, yLabel, items, maxVal, unit = "", width = 760, height = 390, color = "#1e4fa3" }) {
  const padL = 74, padR = 26, padT = 62, padB = 92;
  const cw = width - padL - padR;
  const ch = height - padT - padB;
  const yMax = maxVal || Math.max(1, ...items.map((d) => (d.hi ?? d.value) * 1.15));
  const ticks = 5;
  const bw = cw / items.length;

  const gridLines = [];
  for (let i = 0; i <= ticks; i++) {
    const v = (yMax * i) / ticks;
    const y = padT + ch - (v / yMax) * ch;
    gridLines.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e3e8f0" stroke-width="1"/>`);
    gridLines.push(`<text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4a5568">${v.toFixed(yMax >= 10 ? 0 : 1)}${unit}</text>`);
  }

  const bars = items.map((d, i) => {
    const x = padL + i * bw + bw * 0.16;
    const w = bw * 0.68;
    const h = Math.max(0, (d.value / yMax) * ch);
    const y = padT + ch - h;
    const fill = d.color || color;
    let errBar = "";
    if (Number.isFinite(d.lo) && Number.isFinite(d.hi) && d.hi > d.lo) {
      const yLo = padT + ch - (Math.max(0, d.lo) / yMax) * ch;
      const yHi = padT + ch - (Math.min(yMax, d.hi) / yMax) * ch;
      const cx = x + w / 2;
      errBar = `<line x1="${cx.toFixed(1)}" y1="${yHi.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yLo.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`
        + `<line x1="${(cx - 5).toFixed(1)}" y1="${yHi.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`
        + `<line x1="${(cx - 5).toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${yLo.toFixed(1)}" stroke="#102b49" stroke-width="1.4"/>`;
    }
    const labelY = Math.max(padT + 12, (Number.isFinite(d.hi) ? padT + ch - (Math.min(yMax, d.hi) / yMax) * ch : y) - 7);
    const cx = x + w / 2;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${fill}"/>`
      + errBar
      + `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#15233a">${fmt(d.value, d.dec ?? 2)}${unit}</text>`
      + `<text x="${cx.toFixed(1)}" y="${padT + ch + 18}" text-anchor="middle" font-size="11" fill="#2b3a52">${esc(d.label)}</text>`
      + (d.sub ? `<text x="${cx.toFixed(1)}" y="${padT + ch + 33}" text-anchor="middle" font-size="10" fill="#6b778c">${esc(d.sub)}</text>` : "");
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <text x="${padL}" y="28" font-size="15" font-weight="700" fill="#0b2036">${esc(title)}</text>
  <text x="${padL}" y="46" font-size="11" fill="#5d6a80">${esc(subtitle)}</text>
  ${gridLines.join("\n  ")}
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="#6b778c" stroke-width="1.2"/>
  <line x1="${padL}" y1="${padT + ch}" x2="${width - padR}" y2="${padT + ch}" stroke="#6b778c" stroke-width="1.2"/>
  <text x="18" y="${(padT + ch / 2).toFixed(1)}" transform="rotate(-90 18 ${(padT + ch / 2).toFixed(1)})" text-anchor="middle" font-size="12" fill="#2b3a52">${esc(yLabel)}</text>
  ${bars.join("\n  ")}
</svg>`;
}

function linePanelSvg({ title, subtitle, panels, width = 820, height = 430 }) {
  const cols = 2, rows = 2;
  const pw = (width - 40) / cols;
  const ph = (height - 70) / rows;
  const colors = ["#1e4fa3", "#1f8a4c", "#b86e00", "#5b3fb3"];

  const out = panels.map((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = 20 + col * pw;
    const oy = 56 + row * ph;
    const pl = 52, pr = 18, pt = 28, pb = 34;
    const cw = pw - pl - pr, ch = ph - pt - pb;
    const vals = p.points.map((x) => x.y);
    const yMin = Math.floor(Math.min(...vals) - 2);
    const yMax = Math.ceil(Math.max(...vals) + 2);
    const span = Math.max(1, yMax - yMin);

    const coords = p.points.map((ptItem, i) => {
      const x = ox + pl + (p.points.length === 1 ? cw / 2 : (i / (p.points.length - 1)) * cw);
      const y = oy + pt + ch - ((ptItem.y - yMin) / span) * ch;
      return { x, y, ...ptItem };
    });
    const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const clr = colors[idx % colors.length];

    return `<text x="${(ox + pl).toFixed(1)}" y="${(oy + 16).toFixed(1)}" font-size="12" font-weight="700" fill="#0b2036">${esc(p.title)}</text>
    <line x1="${ox + pl}" y1="${oy + pt}" x2="${ox + pl}" y2="${oy + pt + ch}" stroke="#94a3b8" stroke-width="1"/>
    <line x1="${ox + pl}" y1="${oy + pt + ch}" x2="${ox + pl + cw}" y2="${oy + pt + ch}" stroke="#94a3b8" stroke-width="1"/>
    <text x="${ox + pl - 6}" y="${oy + pt + 6}" text-anchor="end" font-size="10" fill="#64748b">${yMax}</text>
    <text x="${ox + pl - 6}" y="${oy + pt + ch}" text-anchor="end" font-size="10" fill="#64748b">${yMin}</text>
    <polyline points="${poly}" fill="none" stroke="${clr}" stroke-width="2.2"/>
    ${coords.map((c) => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="${clr}"/>
      <text x="${c.x.toFixed(1)}" y="${(c.y - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#15233a">${c.y.toFixed(2)}</text>
      <text x="${c.x.toFixed(1)}" y="${oy + pt + ch + 16}" text-anchor="middle" font-size="10" fill="#475569">${c.xLabel}</text>`).join("")}`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Segoe UI, Arial, sans-serif">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <text x="24" y="26" font-size="15" font-weight="700" fill="#0b2036">${esc(title)}</text>
  <text x="24" y="43" font-size="11" fill="#5d6a80">${esc(subtitle)}</text>
  ${out.join("\n  ")}
</svg>`;
}

function main() {
  fs.mkdirSync(FIG, { recursive: true });

  const stats = readJson(path.join(EXP, "statistical_evaluation_report.json"));
  const baseRows = readCsv(path.join(EXP, "baseline_comparison.csv"));
  const ablRows = readCsv(path.join(EXP, "ablation_study_results.csv"));
  const sweepRows = readCsv(path.join(EXP, "sensitivity_results.csv"));
  const liveVal = readJson(path.join(ROOT, "post_migration_live/querydesk_validation_report.json"));

  const LABELS = {
    full_hdps: "Full HDPS",
    raw_count: "Raw Count",
    distinct_requesters: "Distinct",
    n_eff_only: "n_eff Only",
    propensity_only: "Prop. Only",
    static_priority: "Static",
    fcfs: "FCFS",
    earliest_sla: "Earliest SLA",
  };
  const ABL_LABELS = {
    full_hdps: "Full HDPS",
    ablate_no_discount: "−Discount",
    ablate_no_propensity: "−Propensity",
    ablate_no_confidence: "−Confidence",
    ablate_no_aging: "−SLA Aging",
  };

  // 1. Combined Updated Mathematical Validation Report
  const updatedValidation = {
    generated_at: new Date().toISOString(),
    precision_policy: {
      internal_computation: "IEEE-754 double precision (no intermediate rounding)",
      storage_and_export_decimals: 6,
      validation_tolerance: 1e-5,
      s2_rounding_drift_resolved: true,
    },
    group_detection_fix: {
      qd_1004_before: "Campus Grounds",
      qd_1004_after: "Transport",
      rule_order: "specific buildings -> transport/academic services -> generic campus/outdoor -> category fallback",
    },
    live_migrated_mongodb: {
      data_origin: "LIVE_QUERYDESK_MONGODB_POST_MIGRATION",
      as_of: liveVal.as_of,
      reproducibility_hash: liveVal.reproducibility_hash,
      summary: liveVal.summary,
      source_database: liveVal.source_database,
    },
    expanded_synthetic_benchmark_trial_1001: {
      data_origin: "SYNTHETIC_CONTROLLED_SIMULATION",
      summary: stats.sample_trial_validation,
    },
  };
  fs.writeFileSync(path.join(EXP, "updated_validation_report.json"), JSON.stringify(updatedValidation, null, 2), "utf8");

  // 2. Aggregated Baseline Stats table for XLSX
  const aggRows = Object.entries(stats.method_summary).map(([method, m]) => ({
    method,
    label: LABELS[method] || method,
    tau_mean: m.kendall_tau_vs_hdps.mean,
    tau_sd: m.kendall_tau_vs_hdps.sd,
    rho_mean: m.spearman_rho_vs_hdps.mean,
    rho_sd: m.spearman_rho_vs_hdps.sd,
    top10_flood_pct_mean: m.top10_flood_pct.mean,
    top10_flood_pct_ci95_low: m.top10_flood_pct.ci95_low,
    top10_flood_pct_ci95_high: m.top10_flood_pct.ci95_high,
    top20_flood_pct_mean: m.top20_flood_pct.mean,
    top20_flood_pct_sd: m.top20_flood_pct.sd,
    top20_flood_pct_ci95_low: m.top20_flood_pct.ci95_low,
    top20_flood_pct_ci95_high: m.top20_flood_pct.ci95_high,
    mean_flood_rank: m.mean_flood_rank.mean,
    mean_indep_rank: m.mean_indep_rank.mean,
    safety_top_tier_pct: m.safety_top_tier_pct.mean,
    crit_high_sla_pct: m.crit_high_sla_pct.mean,
    overall_sla_pct: m.overall_sla_pct.mean,
    high_prop_mean_wait_h: m.high_prop_mean_wait.mean,
    low_prop_mean_wait_h: m.low_prop_mean_wait.mean,
    wait_disparity_abs_h: m.wait_disparity_abs.mean,
    wait_disparity_ci95_low: m.wait_disparity_abs.ci95_low,
    wait_disparity_ci95_high: m.wait_disparity_abs.ci95_high,
    max_wait_hours: m.max_wait_hours.mean,
  }));

  const wilcRows = Object.entries(stats.paired_wilcoxon_tests).map(([bm, t]) => ({
    baseline: bm,
    flood20_W: t.top20_flood_suppression.W_plus,
    flood20_z: t.top20_flood_suppression.z,
    flood20_p: t.top20_flood_suppression.p_value,
    flood20_p_holm: t.top20_flood_suppression.p_holm,
    flood20_cohens_d: t.top20_flood_suppression.cohens_d,
    flood_rank_p: t.mean_flood_rank_demotion.p_value,
    flood_rank_d: t.mean_flood_rank_demotion.cohens_d,
    disp_p: t.wait_disparity_reduction.p_value,
    disp_p_holm: t.wait_disparity_reduction.p_holm,
    disp_cohens_d: t.wait_disparity_reduction.cohens_d,
    sla_p: t.crit_high_sla_delta.p_value,
  }));

  fs.writeFileSync(
    path.join(EXP, "baseline_comparison.xlsx"),
    buildGenericXlsx([
      { name: "AggregatedStats", rows: aggRows },
      { name: "PairedWilcoxon", rows: wilcRows },
      { name: "PerTrial", rows: baseRows },
    ])
  );

  // 3. Ablation XLSX
  const ablAggRows = Object.entries(stats.ablation_summary).map(([abl, s]) => ({
    ablation: abl,
    label: ABL_LABELS[abl] || abl,
    tau_vs_full_mean: s.kendall_tau_vs_full.mean,
    top20_flood_pct_mean: s.top20_flood_pct.mean,
    top20_flood_ci95_low: s.top20_flood_pct.ci95_low,
    top20_flood_ci95_high: s.top20_flood_pct.ci95_high,
    mean_flood_rank: s.mean_flood_rank.mean,
    mean_indep_rank: s.mean_indep_rank.mean,
    crit_high_sla_pct: s.crit_high_sla_pct.mean,
    wait_disparity_abs_h: s.wait_disparity_abs.mean,
    max_wait_hours: s.max_wait_hours.mean,
  }));

  fs.writeFileSync(
    path.join(EXP, "ablation_study_results.xlsx"),
    buildGenericXlsx([
      { name: "AblationSummary", rows: ablAggRows },
      { name: "SensitivitySweep", rows: sweepRows },
      { name: "AblationPerTrial", rows: ablRows },
    ])
  );

  // 4. Statistical Evaluation Report (Markdown)
  const statMd = [
    "# Statistical Evaluation Report — Expanded Synthetic Benchmark (30 Seeds)",
    "",
    "> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (seeds `1001–1030`, Mulberry32 PRNG, `120` arrivals/trial + `60` verified warm-up problems/trial, `168h` horizon). These results test mathematical mechanisms only and are **not** real-world campus evidence.",
    "",
    "## Summary Across 8 Methods (Mean, 95% CI where shown)",
    "",
    "| Method | τ vs HDPS | Flood@20 (%) [95% CI] | Mean Flood Rank | Mean Indep. Rank | Safety Top-Tier (%) | C/H SLA (%) | Wait Disparity (h) | Max Wait (h) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...aggRows.map(
      (r) => `| **${r.label}** | ${fmt(r.tau_mean, 4)} | ${fmt(r.top20_flood_pct_mean, 2)} [${fmt(r.top20_flood_pct_ci95_low, 2)}, ${fmt(r.top20_flood_pct_ci95_high, 2)}] | ${fmt(r.mean_flood_rank, 2)} | ${fmt(r.mean_indep_rank, 2)} | ${fmt(r.safety_top_tier_pct, 1)} | ${fmt(r.crit_high_sla_pct, 2)} | ${fmt(r.wait_disparity_abs_h, 2)} | ${fmt(r.max_wait_hours, 2)} |`
    ),
    "",
    "## Paired Wilcoxon Signed-Rank Tests (Full HDPS vs Baselines, Holm-Bonferroni Adjusted)",
    "",
    "| Baseline | Flood@20 `p_holm` | Cohen's `d` | Flood Rank `p` | Wait Disp. `p_holm` | Disp. `d` |",
    "|---|---:|---:|---:|---:|---:|",
    ...wilcRows.map(
      (r) => `| ${LABELS[r.baseline] || r.baseline} | ${r.flood20_p_holm} | ${fmt(r.flood20_cohens_d, 3)} | ${r.flood_rank_p} | ${r.disp_p_holm} | ${fmt(r.disp_cohens_d, 3)} |`
    ),
    "",
    "## Honest Interpretation of Statistical Tests",
    "",
    "- **Coordinated flood suppression (H3):** Full HDPS achieved `0.00%` flood share in the top-20 (mean flood rank `92.94/120`), significantly lower than **Raw Count** (`4.50%`, `p_holm = 0.0019`, `d = 0.760`), **Propensity Only** (`2.17%`, `p_holm = 0.0296`, `d = 0.638`), and **FCFS** (`10.83%`, `p_holm = 2.81e-5`, `d = 1.756`).",
    "- **Safety override preservation:** Full HDPS kept `100.0%` of safety-critical hazards in the top tier, compared with `50.8%` (Static Priority), `20.2%` (Earliest SLA), and `2.0%` (FCFS).",
    "- **Wait-time disparity (H2):** Under the current single-team service cadence (`1.15h/ticket`, `100%` C/H SLA compliance for priority policies), differences in absolute group wait-time disparity between Full HDPS (`0.82h`) and Raw Count (`0.95h`) were **not statistically significant** after Holm-Bonferroni correction (`p_holm = 1.0`, `d = 0.168`). A higher-congestion queue regime is required to evaluate H2 disparity effects.",
    "- **Distinct Requesters & `n_eff` Only:** On this flood profile (3 repeating attackers), Distinct Requesters also scored `0.00%` Flood@20 (`mean flood rank 91.47` vs `92.94`), confirming why adversarial Sybil/copy tests with **many unique accounts** are needed in future H3 runs.",
    "",
  ];
  fs.writeFileSync(path.join(EXP, "statistical_evaluation_report.md"), statMd.join("\n"), "utf8");

  // 5. Ablation Study Report (Markdown)
  const ablMd = [
    "# Ablation Study & Parameter Sensitivity Report (30-Seed Synthetic Benchmark)",
    "",
    "> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (zero real-world claims).",
    "",
    "## Component Ablations",
    "",
    "| Variant | τ vs Full HDPS | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank | C/H SLA (%) | Wait Disparity (h) | Max Wait (h) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...ablAggRows.map(
      (r) => `| **${r.label}** | ${fmt(r.tau_vs_full_mean, 4)} | ${fmt(r.top20_flood_pct_mean, 2)} | ${fmt(r.mean_flood_rank, 2)} | ${fmt(r.mean_indep_rank, 2)} | ${fmt(r.crit_high_sla_pct, 2)} | ${fmt(r.wait_disparity_abs_h, 2)} | ${fmt(r.max_wait_hours, 2)} |`
    ),
    "",
    "Removing the **coordination discount** (`n_eff → n`) had the largest flood-robustness penalty (`Flood@20` rose from `0.00%` to `2.17%`, and mean flood rank moved up `14.2` positions from `92.94` to `78.73`).",
    "",
    "## Sensitivity Sweep Summary",
    "",
    "| Parameter | Value | τ vs Default | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank |",
    "|---|---:|---:|---:|---:|---:|",
    ...sweepRows.map(
      (r) => `| \`${r.param}\` | ${r.value} | ${fmt(r.tau_mean, 4)} | ${fmt(r.top20_flood_mean, 2)} | ${fmt(r.flood_rank_mean, 2)} | ${fmt(r.indep_rank_mean, 2)} |`
    ),
    "",
  ];
  fs.writeFileSync(path.join(EXP, "ablation_study_results.md"), ablMd.join("\n"), "utf8");

  // 6. Research Methodology Disclosure
  const discMd = [
    "# Research Methodology & Integrity Disclosure",
    "",
    "## 1. Core Formulas (Unmodified)",
    "",
    "- `s_ab = sim(x_a, x_b) × exp(−|t_a − t_b| / τ)` (`τ = 24h`, overlap similarity on lowercased words `> 3` chars)",
    "- `ρ̄ = mean_{a<b}(s_ab)`",
    "- `n_eff = n / [1 + (n − 1) × ρ̄]`",
    "- `b_g = (m_g × y_g + k × ȳ) / (m_g + k)` (cold start `m_g = 0` → `b_g = ȳ`, `k = 5`)",
    "- `n_cal = max(1, n_eff / b_g)`",
    "- `i_crowd = min(1, max(0, log₂(n_cal) / log₂(d_max)))` (`d_max = 16`)",
    "- `c = n_eff / (n_eff + k_c)` (`k_c = 2`)",
    "- `i = 1 − (1 − i_scope) × (1 − c × i_crowd)`",
    "- `B_raw = 0.45·severity + 0.25·urgency + 0.30·i`",
    "- Safety override: if `safetyFlagged`, `B = max(B_raw, 0.85)`, `L = Critical`",
    "- `P(t) = B + λ × (t − t₀) / SLA(L)` (`λ = 0.35`, `SLA = {Critical: 8, High: 24, Medium: 72, Low: 120}` h)",
    "",
    "## 2. Precision Policy (Phase 1 Fix)",
    "",
    "- Internal computation uses full **IEEE-754 double precision** with zero intermediate rounding.",
    "- Storage, API JSON, CSV, and XLSX outputs serialize continuous metrics to **6 decimal places**.",
    "- Automated validation enforces `tolerance = 1e-5` (eliminating the `0.00107` drift previously observed on `S2`).",
    "",
    "## 3. Group Classification Fix (Phase 2)",
    "",
    "- `detectGroup()` now evaluates specific buildings/facilities first, then specific services (`Transport`, `Academic Block`), then generic outdoor words (`gate`, `road`, `streetlight`, `campus`), and finally category fallback.",
    "- Regression-tested on `QD-1004` (`Transport`, previously misclassified as `Campus Grounds`) and 8 additional ambiguous cases.",
    "- Known heuristic limitation retained: `estimateScopeImpact()` still matches `campus` on `QD-1004` (`0.7`); documented transparently.",
    "",
    "## 4. Strict Data-Origin Separation",
    "",
    "- **Live MongoDB (`research_outputs/post_migration_live/`):** 13 migrated application records (`0` missing HDPS fields, backup at `research_outputs/backups/`). All 13 clusters remain **unverified singletons (`verified = false`)** — no historical correlations or propensities were fabricated.",
    "- **Expanded Synthetic Benchmark (`research_outputs/expanded_benchmark/`):** 30 deterministic Mulberry32 trials (`seeds 1001–1030`), `60` warm-up verified problems + `120` evaluation arrivals per trial. Evaluated for mechanism verification only; **never** presented as real-world campus evidence.",
    "- **H1 Gap:** Expert multi-annotator ground-truth impact ratings are not yet collected.",
    "",
  ];
  fs.writeFileSync(path.join(EXP, "research_methodology_disclosure.md"), discMd.join("\n"), "utf8");

  // 7. IEEE-Ready Markdown & LaTeX Tables
  const texTables = [
    "% Auto-generated IEEE tables from SYNTHETIC 30-seed benchmark (NOT real-world data)",
    "\\begin{table}[t]",
    "\\centering",
    "\\caption{Baseline Comparison on 30-Seed Synthetic Benchmark (Mean over 30 Trials).}",
    "\\label{tab:hdps_baselines}",
    "\\begin{tabular}{lrrrrr}",
    "\\hline",
    "Method & Flood@20 (\\%) & Flood Rank & Indep. Rank & Safety (\\%) & C/H SLA (\\%) \\\\",
    "\\hline",
    ...aggRows.map(
      (r) => `${r.label} & ${fmt(r.top20_flood_pct_mean, 2)} & ${fmt(r.mean_flood_rank, 2)} & ${fmt(r.mean_indep_rank, 2)} & ${fmt(r.safety_top_tier_pct, 1)} & ${fmt(r.crit_high_sla_pct, 2)} \\\\`
    ),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
    "",
    "\\begin{table}[t]",
    "\\centering",
    "\\caption{Ablation Study on 30-Seed Synthetic Benchmark (Mean over 30 Trials).}",
    "\\label{tab:hdps_ablation}",
    "\\begin{tabular}{lrrrr}",
    "\\hline",
    "Variant & $\\tau$ vs Full & Flood@20 (\\%) & Flood Rank & Wait Disp. (h) \\\\",
    "\\hline",
    ...ablAggRows.map(
      (r) => `${r.label} & ${fmt(r.tau_vs_full_mean, 4)} & ${fmt(r.top20_flood_pct_mean, 2)} & ${fmt(r.mean_flood_rank, 2)} & ${fmt(r.wait_disparity_abs_h, 2)} \\\\`
    ),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
  ].join("\n");
  fs.writeFileSync(path.join(FIG, "ieee_tables.tex"), texTables, "utf8");
  fs.writeFileSync(path.join(FIG, "ieee_tables.md"), statMd.slice(4, 17).join("\n") + "\n\n" + ablMd.slice(4, 13).join("\n"), "utf8");

  // 8. Standalone Publication-Ready SVG Figures
  fs.writeFileSync(
    path.join(FIG, "fig1_flood_suppression.svg"),
    barChartSvg({
      title: "Fig. 1: Coordinated Flood Share in Top-20 Queue (Synthetic, 30 Seeds)",
      subtitle: "Mean % of top-20 ranked complaints that are coordinated Low/Med floods (error bars: 95% CI). Lower is better.",
      yLabel: "Flood Share in Top-20 (%)",
      unit: "%",
      maxVal: 14,
      items: aggRows.map((r) => ({
        label: r.label,
        value: r.top20_flood_pct_mean,
        lo: r.top20_flood_pct_ci95_low,
        hi: r.top20_flood_pct_ci95_high,
        color: r.method === "full_hdps" ? "#1f8a4c" : "#1e4fa3",
      })),
    }),
    "utf8"
  );

  fs.writeFileSync(
    path.join(FIG, "fig2_safety_preservation.svg"),
    barChartSvg({
      title: "Fig. 2: Safety-Critical Top-Tier Preservation (Synthetic, 30 Seeds)",
      subtitle: "Percentage of safety-flagged hazards retained within the top safety tier. Higher is better.",
      yLabel: "Top-Tier Preservation (%)",
      unit: "%",
      maxVal: 112,
      items: aggRows.map((r) => ({
        label: r.label,
        value: r.safety_top_tier_pct,
        dec: 1,
        color: r.safety_top_tier_pct >= 99.9 ? "#1f8a4c" : r.safety_top_tier_pct >= 50 ? "#b86e00" : "#c0352b",
      })),
    }),
    "utf8"
  );

  fs.writeFileSync(
    path.join(FIG, "fig3_ablation_flood_rank.svg"),
    barChartSvg({
      title: "Fig. 3: Ablation — Mean Rank of Coordinated Floods (Synthetic, 30 Seeds)",
      subtitle: "Average queue position out of 120 arrivals. Higher rank number means better suppression.",
      yLabel: "Mean Flood Rank (out of 120)",
      maxVal: 110,
      items: ablAggRows.map((r) => ({
        label: r.label,
        value: r.mean_flood_rank,
        dec: 1,
        color: r.ablation === "full_hdps" ? "#1f8a4c" : "#5b3fb3",
      })),
    }),
    "utf8"
  );

  const mkPanel = (param, title) => ({
    title,
    points: sweepRows
      .filter((r) => r.param === param)
      .sort((a, b) => a.value - b.value)
      .map((r) => ({ xLabel: String(r.value), y: Number(r.flood_rank_mean) })),
  });
  fs.writeFileSync(
    path.join(FIG, "fig4_sensitivity_curves.svg"),
    linePanelSvg({
      title: "Fig. 4: Hyperparameter Sensitivity — Mean Flood Rank (Synthetic, 30 Seeds)",
      subtitle: "Mean coordinated-flood queue rank across τ, k, k_c, and d_max sweeps (higher = stronger suppression).",
      panels: [
        mkPanel("tau_hours", "Time Decay τ (hours)"),
        mkPanel("prior_k", "Prior Strength k"),
        mkPanel("confidence_kc", "Confidence Parameter k_c"),
        mkPanel("d_max", "Crowd Cap d_max"),
      ],
    }),
    "utf8"
  );

  console.log("SUCCESS: All Phase 6 deliverables generated in", EXP);
}

main();
