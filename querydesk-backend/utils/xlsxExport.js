import { flattenTraceRows } from "./validation.js";

// CRC-32 table for standard ZIP archives (method 0 / STORE)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Minimal valid ZIP writer using uncompressed STORE entries.
 * Produces real .xlsx archives readable by Excel, LibreOffice, Google Sheets, pandas/openpyxl.
 */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const dataBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const crc = crc32(dataBuf);
    const size = dataBuf.length;

    // Local file header (30 bytes + name)
    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0); // signature
    lh.writeUInt16LE(20, 4);         // version needed
    lh.writeUInt16LE(0, 6);          // flags
    lh.writeUInt16LE(0, 8);          // method 0 = STORE
    lh.writeUInt16LE(0, 10);         // mod time
    lh.writeUInt16LE(0x5421, 12);    // mod date (2022-01-01)
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(size, 18);
    lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    nameBuf.copy(lh, 30);

    localParts.push(lh, dataBuf);

    // Central directory header (46 bytes + name)
    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x5421, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(size, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centralParts.push(ch);

    offset += lh.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const xmlEscape = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");

function colLetter(idx) {
  let s = "";
  let n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildWorksheetXml(headers, rows) {
  const rowXml = [];
  // Header row (style 1 = bold)
  const hCells = headers
    .map((h, c) => `<c r="${colLetter(c)}1" t="inlineStr" s="1"><is><t>${xmlEscape(h)}</t></is></c>`)
    .join("");
  rowXml.push(`<row r="1">${hCells}</row>`);

  rows.forEach((row, rIdx) => {
    const rNum = rIdx + 2;
    const cells = headers
      .map((h, c) => {
        const ref = `${colLetter(c)}${rNum}`;
        const val = row[h];
        if (val === null || val === undefined || val === "") {
          return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
        }
        if (typeof val === "number" && Number.isFinite(val)) {
          return `<c r="${ref}" t="n"><v>${val}</v></c>`;
        }
        if (typeof val === "boolean") {
          return `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
      })
      .join("");
    rowXml.push(`<row r="${rNum}">${cells}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml.join("")}</sheetData>
</worksheet>`;
}

/**
 * Generate a multi-sheet .xlsx Buffer containing the exact research calculation trace,
 * parameters, validation results, pairwise copy scores, and propensity table.
 */
export function buildResearchXlsx(dataset, groups = []) {
  // Sheet 1: Calculations (matches CSV / dashboard matrix 1:1)
  const calcRows = flattenTraceRows(dataset);
  const calcHeaders = calcRows.length ? Object.keys(calcRows[0]) : ["complaint_id"];

  // Sheet 2: Parameters & Metadata
  const cfg = dataset.config || {};
  const paramRows = [
    { parameter: "as_of", value: dataset.as_of, note: "Fixed evaluation timestamp for SLA aging" },
    { parameter: "reproducibility_hash_sha256", value: dataset.reproducibility_hash, note: "Canonical SHA-256 hash of outputs" },
    { parameter: "total_complaints", value: dataset.count, note: "Number of complaints evaluated" },
    { parameter: "total_verified_problems", value: dataset.propensity_summary?.total_verified_problems ?? 0, note: "Staff-confirmed clusters supplying y_g" },
    { parameter: "campus_mean_y_bar", value: dataset.propensity_summary?.campus_mean_y_bar ?? 1, note: "Campus-wide mean reports per verified problem" },
    { parameter: "tau_hours", value: cfg.tau_hours, note: "Exponential time-decay timescale for copy score" },
    { parameter: "prior_k", value: cfg.prior_k, note: "Empirical-Bayes prior strength k" },
    { parameter: "confidence_kc", value: cfg.confidence_kc, note: "Evidence confidence parameter k_c" },
    { parameter: "d_max", value: cfg.d_max, note: "Log normalization cap d_max" },
    { parameter: "aging_lambda", value: cfg.aging_lambda, note: "SLA-relative aging weight lambda" },
    { parameter: "sim_link_threshold", value: cfg.sim_link_threshold, note: "Text similarity threshold for cluster linking" },
    { parameter: "review_impact_threshold", value: cfg.review_impact_threshold, note: "Crowd impact threshold for review routing" },
    { parameter: "review_confidence_threshold", value: cfg.review_confidence_threshold, note: "Low confidence threshold for review routing" },
    { parameter: "safety_score_floor", value: cfg.safety_score_floor, note: "Minimum base score for safety-flagged complaints" },
    { parameter: "safety_priority_floor", value: cfg.safety_priority_floor, note: "Minimum priority level for safety-flagged complaints" },
    { parameter: "ahp_w_severity", value: cfg.ahp_weights?.severity, note: "AHP weight for severity" },
    { parameter: "ahp_w_urgency", value: cfg.ahp_weights?.urgency, note: "AHP weight for urgency" },
    { parameter: "ahp_w_impact", value: cfg.ahp_weights?.impact, note: "AHP weight for collective impact" },
    { parameter: "sla_critical_hours", value: cfg.sla_hours?.Critical, note: "Critical SLA target" },
    { parameter: "sla_high_hours", value: cfg.sla_hours?.High, note: "High SLA target" },
    { parameter: "sla_medium_hours", value: cfg.sla_hours?.Medium, note: "Medium SLA target" },
    { parameter: "sla_low_hours", value: cfg.sla_hours?.Low, note: "Low SLA target" },
    { parameter: "validation_total_checks", value: dataset.validation_summary?.total_checks ?? 0, note: "Total automatic checks executed" },
    { parameter: "validation_passed", value: dataset.validation_summary?.passed ?? 0, note: "Passed checks" },
    { parameter: "validation_warnings", value: dataset.validation_summary?.warnings ?? 0, note: "Warning checks (missing/fallback inputs)" },
    { parameter: "validation_failed", value: dataset.validation_summary?.failed ?? 0, note: "Failed checks" },
  ];
  Object.entries(dataset.baseline_comparison || {}).forEach(([key, val]) => {
    paramRows.push({
      parameter: `kendall_tau_${key}`,
      value: val.kendall_tau === null ? "UNAVAILABLE" : val.kendall_tau,
      note: `Kendall's tau: Proposed HDPS vs ${val.label}`,
    });
    paramRows.push({
      parameter: `spearman_rho_${key}`,
      value: val.spearman_rho === null ? "UNAVAILABLE" : val.spearman_rho,
      note: `Spearman's rho: Proposed HDPS vs ${val.label}`,
    });
  });

  // Sheet 3: Validation results
  const valRows = [];
  for (const it of dataset.items) {
    for (const ch of it.validation?.checks || []) {
      valRows.push({
        complaint_id: it.id,
        complaint_ref: it.ref,
        check_id: ch.id,
        check_label: ch.label,
        status: ch.status,
        expected: ch.expected === null ? "" : String(ch.expected),
        actual: ch.actual === null ? "" : String(ch.actual),
        delta: ch.delta === null ? "" : ch.delta,
        tolerance: ch.tolerance,
        message: ch.message,
      });
    }
  }

  // Sheet 4: Pairwise copy scores (deduplicated per cluster)
  const seenPairs = new Set();
  const pairRows = [];
  for (const it of dataset.items) {
    for (const cs of it.copy_scores || []) {
      const key = `${it.cluster_id || "s"}-${Math.min(cs.a, cs.b)}-${Math.max(cs.a, cs.b)}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      pairRows.push({
        cluster_ref: it.cluster_ref || "",
        group: it.group,
        complaint_a: cs.a_ref,
        complaint_b: cs.b_ref,
        text_similarity: cs.sim,
        time_diff_hours: cs.time_diff_hours,
        tau_hours: cs.tau_hours,
        decay_factor: cs.decay,
        copy_score_s_ab: cs.score,
      });
    }
  }

  // Sheet 5: Group Propensity
  const propRows = (groups || []).map((g) => ({
    group: g.group,
    m_g_verified_problems: g.m_g,
    total_verified_reports: g.total_verified_reports,
    y_g_observed_mean: g.y_g === null ? "UNAVAILABLE" : g.y_g,
    b_g_shrunk_baseline: g.b_g,
    cold_start: g.cold_start,
  }));

  const sheets = [
    { name: "Calculations", xml: buildWorksheetXml(calcHeaders, calcRows) },
    { name: "Parameters", xml: buildWorksheetXml(["parameter", "value", "note"], paramRows) },
    { name: "Validation", xml: buildWorksheetXml(["complaint_id", "complaint_ref", "check_id", "check_label", "status", "expected", "actual", "delta", "tolerance", "message"], valRows) },
    { name: "PairwiseCopyScores", xml: buildWorksheetXml(["cluster_ref", "group", "complaint_a", "complaint_b", "text_similarity", "time_diff_hours", "tau_hours", "decay_factor", "copy_score_s_ab"], pairRows) },
    { name: "Propensity", xml: buildWorksheetXml(["group", "m_g_verified_problems", "total_verified_reports", "y_g_observed_mean", "b_g_shrunk_baseline", "cold_start"], propRows) },
  ];

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n  ")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("\n    ")}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("\n  ")}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  return buildZip([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbook },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: styles },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: s.xml })),
  ]);
}

function wrapWorkbook(sheets) {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n  ")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("\n    ")}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("\n  ")}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  return buildZip([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbook },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: styles },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: s.xml })),
  ]);
}

/**
 * Generate a multi-sheet .xlsx Buffer specifically for Baseline vs Proposed comparison
 * (per-complaint scores/ranks, rank correlation summary, and configuration metadata).
 */
export function buildBaselineComparisonXlsx(dataset) {
  const compRows = dataset.items.map((it) => ({
    complaint_id: it.id,
    complaint_ref: it.ref,
    title: it.title,
    category: it.category,
    group: it.group,
    priority: it.priority,
    status: it.status,
    safety_flagged: it.metrics.safety_flagged,
    n_raw: it.metrics.n,
    n_distinct: it.metrics.n_distinct,
    n_eff: it.metrics.n_eff,
    b_g: it.metrics.b_g,
    proposed_hdps_score: it.metrics.aged_score,
    proposed_hdps_rank: it.rank,
    raw_count_score: it.baselines.raw_count.aged_score,
    raw_count_rank: it.baseline_ranks.raw_count,
    rank_delta_vs_raw: it.rank_deltas.vs_raw_count,
    distinct_score: it.baselines.distinct_requesters.aged_score,
    distinct_rank: it.baseline_ranks.distinct_requesters,
    rank_delta_vs_distinct: it.rank_deltas.vs_distinct_requesters,
    neff_only_score: it.baselines.n_eff_only.aged_score,
    neff_only_rank: it.baseline_ranks.n_eff_only,
    rank_delta_vs_neff_only: it.rank_deltas.vs_n_eff_only,
    propensity_only_score: it.baselines.propensity_only.aged_score,
    propensity_only_rank: it.baseline_ranks.propensity_only,
    rank_delta_vs_prop_only: it.rank_deltas.vs_propensity_only,
    static_priority_rank: it.baseline_ranks.static_priority,
    fcfs_rank: it.baseline_ranks.fcfs,
    earliest_sla_rank: it.baseline_ranks.earliest_sla,
    reproducibility_hash: dataset.reproducibility_hash,
  }));
  const compHeaders = compRows.length ? Object.keys(compRows[0]) : ["complaint_id"];

  const corrRows = Object.entries(dataset.baseline_comparison || {}).map(([key, v]) => ({
    baseline_key: key,
    baseline_label: v.label,
    kendall_tau: v.kendall_tau === null ? "UNAVAILABLE" : v.kendall_tau,
    spearman_rho: v.spearman_rho === null ? "UNAVAILABLE" : v.spearman_rho,
  }));

  const metaRows = [
    { key: "as_of", value: dataset.as_of },
    { key: "reproducibility_hash_sha256", value: dataset.reproducibility_hash },
    { key: "complaint_count", value: dataset.count },
    { key: "total_verified_problems", value: dataset.propensity_summary?.total_verified_problems ?? 0 },
    { key: "campus_mean_y_bar", value: dataset.propensity_summary?.campus_mean_y_bar ?? 1 },
    { key: "tau_hours", value: dataset.config?.tau_hours },
    { key: "prior_k", value: dataset.config?.prior_k },
    { key: "confidence_kc", value: dataset.config?.confidence_kc },
    { key: "d_max", value: dataset.config?.d_max },
    { key: "aging_lambda", value: dataset.config?.aging_lambda },
  ];

  return wrapWorkbook([
    { name: "BaselineComparison", xml: buildWorksheetXml(compHeaders, compRows) },
    { name: "RankCorrelations", xml: buildWorksheetXml(["baseline_key", "baseline_label", "kendall_tau", "spearman_rho"], corrRows) },
    { name: "Metadata", xml: buildWorksheetXml(["key", "value"], metaRows) },
  ]);
}

/**
 * Generic multi-sheet XLSX builder from [{ name, rows }] objects.
 */
export function buildGenericXlsx(sheetsSpec) {
  const sheets = sheetsSpec.map(({ name, rows }) => {
    const safeRows = rows || [];
    const headers = safeRows.length ? Object.keys(safeRows[0]) : ["empty"];
    return {
      name: String(name).slice(0, 31),
      xml: buildWorksheetXml(headers, safeRows),
    };
  });
  return wrapWorkbook(sheets);
}
