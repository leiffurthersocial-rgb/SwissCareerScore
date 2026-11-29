/**
 * Build the app dataset: data/entities/*.json + data/ingested/*.json + data/inputs/*.json
 *   → data/derived/dataset.json
 *
 * Rules enforced here (the build fails otherwise):
 *  - every entity file validates against the zod schema;
 *  - every ref (vetName, studyField, gradIncome, BESTA code, ISCO code …) must resolve — a
 *    missing statistic is recorded as an explicit null datapoint, but a *typo* is an error;
 *  - every pathway stage's years must be stated on the cited berufsberatung.ch page;
 *  - no value is ever imputed: derived values are copied from a named entity and flagged.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DIMENSIONS, DIMENSION_IDS, type DimensionId } from "../src/lib/dimensions";
import type { CoreDataset, CoreEntity, Dataset, DatasetDatapoint, DatasetEntity, DatasetMetric, InputId } from "../src/lib/dataset-types";
import { EntityFile, type Confidence, type MatchLevel } from "../src/lib/schema";
import { correlationMatrix } from "../src/lib/scoring/correlation";
import { percentileRanks } from "../src/lib/scoring/normalize";
import { riasecFor } from "../src/lib/interests";
import { DAM, ASSETS, BFS_ASSET_PAGE } from "./ingest/bfs-dam";
import { LSE_EDU_URL, LSE_URL, METHODOLOGY_URL, SECO_STATS_URL, SECO_STMP_URL, SOURCES } from "./sources";

const ROOT = path.resolve(__dirname, "..");
const read = <T>(rel: string): T => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8")) as T;

/* eslint-disable @typescript-eslint/no-explicit-any */
const lse = read<any>("data/ingested/bfs-lse-2024.json");
const lseEdu = read<any>("data/ingested/bfs-lse-2024-education.json");
const seco = read<any>("data/ingested/seco-unemployment.json");
const dam = read<any>("data/ingested/bfs-dam.json");
const bb = read<any>("data/ingested/berufsberatung.json");
const ai = read<any>("data/inputs/ai-task-content.json");
const manifest = read<Record<string, { sha256: string; retrieved: string }>>("data/raw/manifest.json");
/* eslint-enable @typescript-eslint/no-explicit-any */

// Expert judgment per CH-ISCO-19 code (data/inputs/expert-occupations.tsv)
const EXPERT_URL = `${METHODOLOGY_URL}#13-expert-judgment-layer`;
const expert = new Map<string, Record<string, number | null>>();
for (const line of readFileSync(path.join(ROOT, "data", "inputs", "expert-occupations.tsv"), "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#") || line.startsWith("code\t")) continue;
  const [code, pay, remote, wlb, demand, aiv, unemp, note] = line.split("\t");
  const n = (x: string) => (x === "-" || x === undefined ? null : Number(x));
  expert.set(code, { payMid: n(pay), remote: n(remote), wlb: n(wlb), demand: n(demand), ai: n(aiv), unemp: n(unemp), note: note as unknown as number });
}

// Higher-education catalogue with per-programme estimates (data/inputs/higher-ed-programmes.json)
const PROG_URL = `${METHODOLOGY_URL}#15-after-the-matura-higher-education-catalogue`;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const progIn = read<any>("data/inputs/higher-ed-programmes.json");
type ProgIn = { id: string; entity: string; name: { en: string; de: string }; institutions: string[]; estimate: Record<"payEntry" | "payMid" | "unemployment" | "nonCompletion", number>; note?: string } & Record<string, unknown>;
const progByEntity = new Map<string, ProgIn>((progIn.programmes as ProgIn[]).map((p) => [p.entity, p]));

const errors: string[] = [];
const fail = (msg: string) => errors.push(msg);

// ------------------------------------------------------------------ load entity files
const entityDir = path.join(ROOT, "data", "entities");
const files = readdirSync(entityDir).filter((f) => f.endsWith(".json")).sort();
const entities: EntityFile[] = [];
for (const f of files) {
  const parsed = EntityFile.safeParse(JSON.parse(readFileSync(path.join(entityDir, f), "utf8")));
  if (!parsed.success) {
    fail(`${f}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    continue;
  }
  if (`${parsed.data.id}.json` !== f) fail(`${f}: file name must equal id`);
  entities.push(parsed.data);
}
const byId = new Map(entities.map((e) => [e.id, e]));
for (const p of progIn.programmes as ProgIn[]) {
  if (!byId.has(p.entity)) fail(`programme ${p.id}: unknown entity ${p.entity}`);
  for (const u of p.institutions) if (!progIn.institutions[u]) fail(`programme ${p.id}: unknown institution ${u}`);
}
for (const e of entities)
  if (e.kind === "education" && ["UH-MSc", "ETH-MSc", "UH-MMed", "FH-BSc"].includes(e.eduType ?? "") && !progByEntity.has(e.id))
    fail(`${e.id}: higher-education path missing from data/inputs/higher-ed-programmes.json`);
for (const e of entities) {
  for (const ref of [...e.leadsTo, ...e.trainedVia]) if (!byId.has(ref)) fail(`${e.id}: unknown reference ${ref}`);
}
if (errors.length) {
  console.error(`\n✖ build-data: ${errors.length} problem(s)\n  - ${errors.join("\n  - ")}`);
  process.exit(1);
}

// ------------------------------------------------------------------ helpers
const dp = (
  value: number | null,
  unit: string,
  sourceId: string,
  sourceUrl: string,
  year: number,
  confidence: Confidence,
  matchLevel: MatchLevel,
  statisticLabel?: string,
  note?: string,
): DatasetDatapoint => ({
  value: value === null ? null : Math.round(value * 100) / 100,
  unit,
  sourceId,
  sourceUrl,
  year,
  confidence,
  matchLevel,
  ...(statisticLabel ? { statisticLabel } : {}),
  ...(note ? { note } : {}),
});
const CONF_ORDER: Confidence[] = ["measured", "estimated", "expert-judgment"];
const worstConf = (cs: Confidence[]) => cs.reduce((a, b) => (CONF_ORDER.indexOf(b) > CONF_ORDER.indexOf(a) ? b : a), "measured" as Confidence);
const MATCH_ORDER: MatchLevel[] = ["exact", "isco4", "isco3", "isco2", "field", "derived", "isco1", "sector", "education-level"];
const worstMatch = (ms: MatchLevel[]) => ms.reduce((a, b) => (MATCH_ORDER.indexOf(b) > MATCH_ORDER.indexOf(a) ? b : a), "exact" as MatchLevel);

const SECTION_KEY = (letter: string, keys: string[]): string | undefined =>
  (letter === "*" ? keys.find((k) => k === "*" || k === "A-T") : undefined) ??
  keys.find((k) => k === letter) ??
  keys.find((k) => k.split("/").includes(letter)) ??
  keys.find((k) => {
    const m = k.match(/^([A-Z])-([A-Z])$/);
    return m ? letter >= m[1] && letter <= m[2] : false;
  });

// ------------------------------------------------------------------ own (non-derived) inputs
type Inputs = Partial<Record<InputId, DatasetDatapoint>>;

function lseInputs(isco08: string): Inputs {
  const g = lse.groups[isco08.slice(0, 2)];
  if (!g) {
    const none = (what: string) =>
      dp(null, "CHF/month", "bfs-lse-2024", LSE_URL, 2024, "measured", "isco2", `LSE 2024 — ${what}`, `BFS publishes no wage figure for ISCO group ${isco08.slice(0, 2)}.`);
    return { payEntry: none("age ≤29"), payMid: none("age 30–49"), paySenior: none("age ≥50") };
  }
  const label = `LSE 2024, ISCO ${g.label}`;
  const v = (age: string, pct = "Zentralwert") => g.values[age]?.[pct] ?? null;
  const mk = (val: number | null, what: string) =>
    dp(val, "CHF/month", "bfs-lse-2024", LSE_URL, 2024, "measured", "isco2", `${label} — ${what}`, "Full-time equivalent gross monthly wage incl. 1/12 of 13th salary; private and public sector.");
  return {
    payEntry: mk(v("<=29 Jahre"), "median, age ≤29"),
    payMid: mk(v("30-49 Jahre"), "median, age 30–49"),
    paySenior: mk(v("> =50 Jahre"), "median, age ≥50"),
    payP25: mk(v("Lebensalter - Total", "P25"), "P25, all ages"),
    payP75: mk(v("Lebensalter - Total", "P75"), "P75, all ages"),
    payP90: mk(v("Lebensalter - Total", "P90"), "P90 (top 10 % earn more), all ages"),
  };
}

function unemploymentInput(isco08: string, chIsco19?: string): DatasetDatapoint {
  const rows = seco.stmp.rows as Record<string, { code: string; name: string; rate: number }>;
  const code5 = chIsco19 ?? isco08 + "0";
  // SECO lists 5-digit occupation types, or 4-digit unit groups that have no 5-digit split.
  const hit = Object.values(rows).find((r) => r.code === code5 || (r.code.length === 4 && code5.startsWith(r.code)));
  if (hit)
    return dp(hit.rate, "%", "seco-stmp-2027", SECO_STMP_URL, 2026, "measured", "isco4", `SECO Berufsart ${hit.code} ${hit.name}`, "Registered unemployed ÷ employed, Q4 2025 – Q3 2026.");
  const major = seco.majorGroups.average[isco08[0]];
  if (!major) {
    fail(`ISCO ${isco08}: no SECO major group`);
    return dp(null, "%", "seco-lage-2026", SECO_STATS_URL, 2026, "measured", "isco1");
  }
  const capped = Math.min(major.rate, 4.9);
  return dp(
    capped,
    "%",
    "seco-lage-2026",
    SECO_STATS_URL,
    2026,
    "measured",
    "isco1",
    `SECO Berufshauptgruppe ${isco08[0]} ${major.label} (avg. of ${major.months} monthly reports)`,
    capped < major.rate
      ? `Major-group rate ${major.rate}% capped at 4.9%: this occupation type is not on SECO's list of occupations ≥ 5%.`
      : "Occupation type not on SECO's list of occupations with ≥ 5 % unemployment, so its own rate is < 5 %; the major-group rate is used as the best available estimate.",
  );
}

function recruitmentInput(besta: string | undefined, level: string | undefined): DatasetDatapoint | undefined {
  if (!level) return undefined;
  const levelKey = { compulsory: "compulsory", apprenticeship: "apprenticeship", higherVet: "higherVet", higherEducation: "higherEducation" }[level]!;
  const asset = { compulsory: ASSETS.recruitCompulsory, apprenticeship: ASSETS.recruitApprentice, higherVet: ASSETS.recruitHigherVet, higherEducation: ASSETS.recruitHigherEd }[level]!;
  const levelLabel = { compulsory: "obligatorischer Schulbildung", apprenticeship: "Berufslehre", higherVet: "höhere Berufsbildung", higherEducation: "Hochschulabschluss" }[level];
  if (!besta) return dp(null, "% firms", "bfs-besta-recruitment", BFS_ASSET_PAGE(asset), 2026, "measured", "sector", undefined, "Sector not covered by BESTA (e.g. agriculture).");
  const row = dam.recruitment[levelKey][besta];
  if (!row) {
    fail(`BESTA code ${besta} not found`);
    return undefined;
  }
  return dp(row.difficultyPct, "% firms", "bfs-besta-recruitment", BFS_ASSET_PAGE(asset), 2026, "measured", "sector", `BESTA ${besta} ${row.label || ""} — staff with ${levelLabel}`.trim(), "Share of firms (weighted by employment) that found recruiting staff at this qualification level difficult or impossible, among firms that recruited; mean of the last 4 quarters.");
}

function sectionInputs(letter: string | undefined): Inputs {
  if (!letter) return {};
  const out: Inputs = {};
  const tk = SECTION_KEY(letter, Object.keys(dam.telework.bySection));
  if (!tk) fail(`NOGA ${letter}: no telework row`);
  else
    out.telework = dp(dam.telework.bySection[tk].pct, "%", "bfs-sake-telework", BFS_ASSET_PAGE(ASSETS.telework), dam.telework.year, "measured", "sector", `SAKE ${dam.telework.year}, NOGA ${tk} ${dam.telework.bySection[tk].label}`, "Employed persons doing telework from home at least occasionally.");
  const hk = SECTION_KEY(letter, Object.keys(dam.hours.bySection));
  if (!hk) fail(`NOGA ${letter}: no hours row`);
  else
    out.weeklyHours = dp(dam.hours.bySection[hk].hours, "h/week", "bfs-sake-hours", BFS_ASSET_PAGE(ASSETS.hours), dam.hours.year, "measured", "sector", `Usual weekly hours of full-time employees ${dam.hours.year}, NOGA ${hk} ${dam.hours.bySection[hk].label}`);
  return out;
}

function nightInput(isco08: string): DatasetDatapoint {
  const r = dam.nightWork.byIsco1[isco08[0]];
  return dp(r?.nightPct ?? null, "%", "bfs-sake-night-2013", BFS_ASSET_PAGE(ASSETS.nightWork), 2013, "estimated", "isco1", r ? `SAKE 2013, ISCO major group ${isco08[0]} ${r.label}` : undefined, "Employed persons usually or sometimes working nights. Latest occupation breakdown published by BFS is 2013, hence 'estimated'.");
}

function aiInput(isco08: string): DatasetDatapoint {
  const own = ai.occupations[isco08];
  const o = own ?? ai.groups[isco08.slice(0, 2)];
  const level: MatchLevel = own ? "isco4" : "isco2";
  if (!o) {
    fail(`ISCO ${isco08}: no AI task-content entry or group default`);
    return dp(null, "index 0–100", "ai-task-content", `${METHODOLOGY_URL}#4-ai--automation-resilience`, 2026, "expert-judgment", "isco4");
  }
  const s = o.shares as Record<string, number>;
  const w = ai.weights as Record<string, number>;
  const exposure = Object.keys(w).reduce((sum, k) => sum + (s[k] ?? 0) * w[k], 0);
  return dp(exposure, "index 0–100", "ai-task-content", `${METHODOLOGY_URL}#4-ai--automation-resilience`, 2026, "expert-judgment", level, `${own ? "ISCO " + isco08 : "ISCO group " + isco08.slice(0, 2) + " (default)"} ${o.label}: NRA ${s.NRA}%, NRI ${s.NRI}%, RC ${s.RC}%, RM ${s.RM}%, NRM ${s.NRM}%`, `Estimate. ${o.rationale}`);
}

function educationOwnInputs(e: EntityFile): Inputs {
  const out: Inputs = {};
  // time to qualify — sum of pathway stages, each verified against the cited page
  if (e.refs.directEntry) {
    out.yearsToQualify = dp(0, "years", "berufsberatung", "https://www.berufsberatung.ch/de/bildungssystem/d/brueckenangebote-zwischenloesungen", 2026, "measured", "exact", "Direct entry into work after compulsory school", "No post-compulsory qualification: 0 years by definition.");
  } else if (!e.pathway.length) {
    out.yearsToQualify = dp(null, "years", "berufsberatung", "https://www.berufsberatung.ch/", 2026, "measured", "exact", undefined, "No official duration published on berufsberatung.ch — missing, not estimated.");
  }
  let years = 0;
  const confs: Confidence[] = [];
  for (const s of e.pathway) {
    years += s.years;
    confs.push(s.confidence);
    const page = bb.pages[s.sourceUrl];
    if (s.sourceUrl.endsWith(`/${ASSETS.studyDuration}`)) {
      const ok = Object.values(dam.studyDuration.byField as Record<string, { doctorate: number | null }>).some((v) => v.doctorate !== null && Math.abs(v.doctorate - s.years) < 0.01);
      if (!ok) fail(`${e.id}: doctorate duration ${s.years} not in BFS study-duration table`);
    } else if (s.sourceUrl.includes("berufsberatung.ch")) {
      if (!page) fail(`${e.id}: page not ingested ${s.sourceUrl} (run npm run data:ingest)`);
      else if (!page.yearsMentioned.includes(s.years))
        fail(`${e.id}: stage "${s.label}" = ${s.years} y not stated on ${s.sourceUrl} (page says: ${page.durationSnippets.join(" / ")})`);
    }
  }
  if (e.pathway.length) out.yearsToQualify = dp(years, "years", "berufsberatung", e.pathway[e.pathway.length - 1].sourceUrl, 2026, worstConf(confs), "exact", e.pathway.map((s) => `${s.label} (${s.years} y)`).join(" + "), "Shortest standard full-time route after compulsory school. Bridging years, gap years and specialist training are not included.");
  // apprentice wage (display only)
  const last = e.pathway.length ? bb.pages[e.pathway[e.pathway.length - 1].sourceUrl] : undefined;
  if ((e.eduType === "EFZ" || e.eduType === "EBA") && last?.apprenticeWages?.length) {
    const lastYear = last.apprenticeWages[last.apprenticeWages.length - 1];
    const nums = String(lastYear.chf).match(/\d[\d’']*/g)?.map((x: string) => Number(x.replace(/[’']/g, ""))) ?? [];
    const val = nums.length ? nums.reduce((a: number, b: number) => a + b, 0) / nums.length : null;
    out.apprenticeWage = dp(val, "CHF/month", "berufsberatung", e.pathway[e.pathway.length - 1]!.sourceUrl, 2026, "measured", "exact", `Recommended apprentice wage, final year: CHF ${lastYear.chf}`, "Recommendation of the professional association; varies by region and employer. Display only, not scored.");
  }
  // training completion
  if (e.refs.vetName) {
    const r = dam.vetCertification.byOccupation[e.refs.vetName];
    if (!r) fail(`${e.id}: vetName "${e.refs.vetName}" not in BFS table`);
    else
      out.nonCompletion = dp(r.nonCompletionPct, "%", "bfs-labb-vet-certification", BFS_ASSET_PAGE(ASSETS.vetCertification), 2024, "measured", "exact", `${e.refs.vetName}: failed final exam ${r.failedPct}% + left VET system ${r.leftSystemPct}% (cohort ${dam.vetCertification.cohort}, n=${r.learners})`, `Status ${dam.vetCertification.observedUntil}; ${r.stillInTrainingPct}% were still in training and are not counted.`);
  } else if (e.refs.studyField) {
    const [type, field] = e.refs.studyField.split(":");
    const r = dam.studySuccess.byType[type]?.[field];
    if (!r) fail(`${e.id}: studyField "${e.refs.studyField}" not in BFS table`);
    else
      out.nonCompletion = dp(r.noSuccessPct, "%", "bfs-labb-study-success", BFS_ASSET_PAGE(ASSETS.studySuccess), 2025, "measured", "field", `${type} ${field}: no bachelor degree within 8 years`, "Bachelor entrants; a degree in another field or at another type of higher education institution counts as success.");
  } else {
    out.nonCompletion = dp(null, "%", "bfs-labb-study-success", BFS_ASSET_PAGE(ASSETS.studySuccess), 2025, "measured", "education-level", undefined, "No completion statistic published for this programme type.");
  }
  // graduate income (entry pay) for higher-education paths
  if (e.refs.gradIncome) {
    const [t, level, field] = e.refs.gradIncome.split(":");
    const r = dam.gradIncome[t]?.byLevel?.[level]?.[field];
    if (!r || r.median === null) fail(`${e.id}: gradIncome "${e.refs.gradIncome}" not in BFS table`);
    else {
      const label = `EHA, ${t.toUpperCase()} ${level} ${field}, graduates ${dam.gradIncome[t].year}, 1 year after degree`;
      const mk = (v: number | null, what: string) => dp(v === null ? null : v / 12, "CHF/month", "bfs-eha-grad-income", BFS_ASSET_PAGE(ASSETS.gradIncome), dam.gradIncome[t].year + 1, "measured", "field", `${label} — ${what} (annual ÷ 12)`, "Standardised gross annual income for a full-time position, divided by 12 to compare with LSE monthly wages.");
      out.payEntry = mk(r.median, "median");
      const r5 = dam.gradIncome5[t]?.byLevel?.[level]?.[field];
      if (r5?.median) {
        const y5 = dam.gradIncome5[t].graduationYear;
        out.payMid = dp(r5.median / 12, "CHF/month", "bfs-eha-grad-income-5y", BFS_ASSET_PAGE(ASSETS.gradIncome5), y5 + 5, "measured", "field", `EHA, ${t.toUpperCase()} ${level} ${field}, graduates ${y5}, 5 years after degree — median (annual ÷ 12)`, "Used as mid-career pay for this path (typically age ~30); replaces the occupation-group wage.");
      }
    }
  }
  if (e.refs.gradField) {
    const [t, field] = e.refs.gradField.split(":");
    const key = t === "uh" ? "UH Master" : "FH Bachelor";
    const r = dam.gradUnemployment[key]?.[field];
    if (!r) fail(`${e.id}: gradField "${e.refs.gradField}" not in BFS table`);
    else
      out.unemploymentRate = dp(r.rate, "%", "bfs-eha-grad-unemployment", BFS_ASSET_PAGE(ASSETS.gradUnemployment), Math.max(...r.years), "measured", "field", `ILO unemployment of ${key} graduates in ${field}, one year after degree (mean of graduation years ${r.years.join(", ")})`, "Measures this education path directly; ILO definition (incl. people not registered with the RAV), so values run higher than SECO registered rates.");
  } else if (e.refs.eduLevel) {
    const v = seco.majorGroups.byEducation?.[e.refs.eduLevel];
    out.unemploymentRate = dp(v ?? null, "%", "seco-lage-2026", SECO_STATS_URL, 2026, "measured", "education-level", `SECO registered unemployment, highest education: ${e.refs.eduLevel} (average of monthly reports 2026)`);
  }
  if (e.raw.mobility) out.mobility = { ...e.raw.mobility } as DatasetDatapoint;
  if (e.raw.regionalUbiquity) out.regionalUbiquity = { ...e.raw.regionalUbiquity } as DatasetDatapoint;
  // own rubric
  if (e.raw.entryAccess) out.entryAccess = { ...e.raw.entryAccess } as DatasetDatapoint;
  out.trainingRegions = dp(e.languageRegions.length, "language regions", "berufsberatung", "https://www.berufsberatung.ch/", 2026, "expert-judgment", "exact", `Offered in: ${e.languageRegions.join(", ")}`);
  const pr = progByEntity.get(e.id);
  if (pr) {
    const note = `Project estimate for "${pr.name.en}" (offered at ${pr.institutions.join(", ")}); blended with the official statistic.${pr.note ? ` ${pr.note}` : ""}`;
    const ex = (v: number, unit: string, label: string) => dp(v, unit, "expert-programmes", PROG_URL, 2026, "expert-judgment", "exact", label, note);
    out.payEntryExpert = ex(pr.estimate.payEntry, "CHF/month", "Pay ~1 year after the degree (expert estimate)");
    out.payMidExpert = ex(pr.estimate.payMid, "CHF/month", "Pay ~5 years after the degree (expert estimate)");
    out.unemploymentExpert = ex(pr.estimate.unemployment, "%", "Graduate unemployment 1 year after the degree (expert estimate)");
    out.nonCompletionExpert = ex(pr.estimate.nonCompletion, "%", "Leave without a bachelor's degree (expert estimate)");
  }
  return out;
}

function occupationOwnInputs(e: EntityFile): Inputs {
  const isco = e.codes.isco08!;
  const out: Inputs = {
    ...lseInputs(isco),
    unemploymentRate: unemploymentInput(isco, e.codes.chIsco19),
    aiExposure: aiInput(isco),
    nightWork: nightInput(isco),
    ...sectionInputs(e.refs.nogaSection),
  };
  const rec = recruitmentInput(e.refs.besta, e.refs.qualLevel);
  if (rec) out.recruitmentDifficulty = rec;
  if (e.raw.mobility) out.mobility = { ...e.raw.mobility } as DatasetDatapoint;
  if (e.raw.regionalUbiquity) out.regionalUbiquity = { ...e.raw.regionalUbiquity } as DatasetDatapoint;
  out.trainingRegions = dp(e.languageRegions.length, "language regions", "berufsberatung", "https://www.berufsberatung.ch/", 2026, "expert-judgment", "exact", `Practised/trained in: ${e.languageRegions.join(", ")}`);
  const x = expert.get(e.codes.chIsco19 ?? "");
  if (!x) fail(`${e.id}: no expert row for ${e.codes.chIsco19}`);
  else {
    const note = `Project expert judgment for occupation type ${e.codes.chIsco19}${x.note ? ` (${x.note})` : ""}; blended with the official statistic.`;
    const ex = (k: string, unit: string, label: string) =>
      x[k] === null ? undefined : dp(x[k] as number, unit, "expert-occupations", EXPERT_URL, 2026, "expert-judgment", "exact", label, note);
    const add = (id: InputId, d: DatasetDatapoint | undefined) => d && (out[id] = d);
    add("payMidExpert", ex("payMid", "CHF/month", "Typical mid-career wage (expert estimate)"));
    add("teleworkExpert", ex("remote", "%", "Share working from home at least occasionally (expert estimate)"));
    add("wlbExpert", ex("wlb", "index 0–100", "Work-life balance (expert estimate)"));
    add("demandExpert", ex("demand", "% firms", "Recruiting difficulty / shortage (expert estimate)"));
    add("aiExpert", ex("ai", "index 0–100", "AI/automation exposure (expert estimate)"));
    add("unemploymentExpert", ex("unemp", "%", "Registered unemployment rate (expert estimate)"));
  }
  return out;
}

// ------------------------------------------------------------------ assemble inputs with inheritance
const own = new Map<string, Inputs>();
for (const e of entities) own.set(e.id, e.kind === "occupation" ? occupationOwnInputs(e) : educationOwnInputs(e));

const OUTCOME_INPUTS: InputId[] = ["payMidExpert", "unemploymentExpert", "teleworkExpert", "wlbExpert", "demandExpert", "aiExpert", "payEntry", "payMid", "paySenior", "payP25", "payP75", "payP90", "unemploymentRate", "aiExposure", "nightWork", "mobility", "regionalUbiquity"];
const TRAINING_INPUTS: InputId[] = ["yearsToQualify", "nonCompletion", "entryAccess"];

function inherit(dpIn: DatasetDatapoint, from: string): DatasetDatapoint {
  return { ...dpIn, matchLevel: "derived", inheritedFrom: from, note: [`Inherited from ${from}.`, dpIn.note].filter(Boolean).join(" ") };
}

const allInputs = new Map<string, Inputs>();
for (const e of entities) {
  const mine: Inputs = { ...own.get(e.id)! };
  if (e.kind === "education") {
    const target = e.leadsTo[0];
    if (target) {
      const t = own.get(target)!;
      for (const k of OUTCOME_INPUTS) if (!mine[k] && t[k]) mine[k] = inherit(t[k]!, target);
      // Demand/sector inputs use the path's own qualification level in the target's sector.
      const rec = recruitmentInput(e.refs.besta, e.refs.qualLevel);
      if (rec) mine.recruitmentDifficulty = rec;
      Object.assign(mine, sectionInputs(e.refs.nogaSection));
    } else if (e.refs.lseEducation) {
      const r = lseEdu.byEducation[e.refs.lseEducation];
      if (!r) fail(`${e.id}: lseEducation ${e.refs.lseEducation} not found`);
      else {
        const mk = (v: number | null, what: string) => dp(v, "CHF/month", "bfs-lse-2024-education", LSE_EDU_URL, 2024, "measured", "education-level", `LSE 2024, highest education: ${r.label} — ${what}`, "No age breakdown available: the all-ages median is used for both entry and mid-career pay.");
        mine.payEntry = mk(r.values.Zentralwert, "median, all ages");
        mine.payMid = mk(r.values.Zentralwert, "median, all ages");
        mine.payP25 = mk(r.values.P25, "P25");
        mine.payP75 = mk(r.values.P75, "P75");
      }
      const rec = recruitmentInput(e.refs.besta, e.refs.qualLevel);
      if (rec) mine.recruitmentDifficulty = rec;
      Object.assign(mine, sectionInputs(e.refs.nogaSection));
    }
  } else {
    const via = e.trainedVia[0];
    if (via) {
      const t = own.get(via)!;
      for (const k of TRAINING_INPUTS) if (!mine[k] && t[k]) mine[k] = inherit(t[k]!, via);
    } else {
      for (const k of TRAINING_INPUTS)
        mine[k] = dp(null, k === "yearsToQualify" ? "years" : k === "entryAccess" ? "rubric 0–3" : "%", "expert-rubric", METHODOLOGY_URL, 2026, "expert-judgment", "exact", undefined, "No single standard training path for this occupation (usually reached through experience or various qualifications) — missing.");
    }
  }
  allInputs.set(e.id, mine);
}

// ------------------------------------------------------------------ dimension metrics
const fmt = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? "n/a" : Number(x).toFixed(d));

// WLB sub-indicator percentiles across the whole dataset (lower night share / hours = better)
const ids = entities.map((e) => e.id);
const nightVals = ids.map((id) => allInputs.get(id)!.nightWork?.value ?? null);
const hourVals = ids.map((id) => allInputs.get(id)!.weeklyHours?.value ?? null);
const nightPct = percentileRanks(nightVals, false);
const hourPct = percentileRanks(hourVals, false);

/**
 * Blend an official statistic with the project's expert estimate. The statistic's weight grows
 * with how precisely it matches the entity; the estimate always has weight 1 (2 when the
 * statistic is itself only a group default of expert judgment).
 */
const STAT_W: Record<MatchLevel, number> = { exact: 4, isco4: 3, isco3: 2.5, field: 1, isco2: 1.5, derived: 1.5, isco1: 1, sector: 1, "education-level": 1 };
function blendDp(stat: number | null, statDp: DatasetDatapoint | undefined, expDp: DatasetDatapoint | undefined, digits = 0) {
  const fmt0 = (x: number) => Number(x).toFixed(digits);
  const ev = expDp?.value ?? null;
  if (ev === null) return { value: stat, text: stat === null ? "n/a" : `statistic ${fmt0(stat)}`, blended: false };
  if (stat === null || !statDp) return { value: ev, text: `expert estimate ${fmt0(ev)} (no statistic)`, blended: true };
  const wsStat = statDp.confidence === "expert-judgment" ? 1 : STAT_W[statDp.matchLevel] ?? 1;
  const wsExp = statDp.confidence === "expert-judgment" && statDp.matchLevel === "isco2" ? 2 : 1;
  const val = (wsStat * stat + wsExp * ev) / (wsStat + wsExp);
  return { value: val, text: `statistic ${fmt0(stat)} (weight ${wsStat}) ⊕ expert ${fmt0(ev)} (weight ${wsExp}) = ${fmt0(val)}`, blended: true };
}

function metricsFor(e: EntityFile, idx: number): Partial<Record<DimensionId, DatasetMetric>> {
  const I = allInputs.get(e.id)!;
  const m: Partial<Record<DimensionId, DatasetMetric>> = {};
  const from = (inputs: InputId[], raw: number | null, formula: string): DatasetMetric => {
    const dps = inputs.map((k) => I[k]).filter((x): x is DatasetDatapoint => !!x);
    return {
      raw: raw === null || !Number.isFinite(raw) ? null : Math.round(raw * 1000) / 1000,
      confidence: worstConf(dps.map((d) => d.confidence)),
      matchLevel: worstMatch(dps.map((d) => d.matchLevel)),
      inputs,
      formula,
    };
  };
  const v = (k: InputId) => I[k]?.value ?? null;
  const blend = (stat: number | null, statDp: DatasetDatapoint | undefined, expKey: InputId, digits = 0) => blendDp(stat, statDp, I[expKey], digits);
  const withExpert = (metric: DatasetMetric, used: boolean, expKey: InputId): DatasetMetric =>
    used && metric.raw !== null
      ? { ...metric, inputs: [...metric.inputs, expKey], confidence: "estimated", matchLevel: "exact" }
      : metric;

  const entryB = blend(v("payEntry"), I.payEntry, "payEntryExpert");
  const entry = entryB.value;
  const midB = blend(v("payMid"), I.payMid, "payMidExpert");
  const mid = midB.value;
  const p90 = v("payP90");
  // 30 % entry, 50 % mid-career, 20 % earning potential (P90). Missing components are dropped and
  // the rest renormalized (no imputation); mid-career pay is required.
  const parts = ([[0.3, entry, "entry", "payEntry"], [0.5, mid, "mid-career", "payMid"], [0.2, p90, "P90", "payP90"]] as const).filter((x) => x[1] !== null);
  const wsum = parts.reduce((a, x) => a + x[0], 0);
  const payRaw = mid !== null && wsum > 0 ? parts.reduce((a, x) => a + (x[0] / wsum) * (x[1] as number), 0) : null;
  m.pay = withExpert(
    from(parts.map((x) => x[3] as InputId), payRaw,
      parts.map((x) => `${(x[0] / wsum).toFixed(2)} × ${x[2]} ${fmt(x[1], 0)}`).join(" + ") + " CHF/month" +
        (parts.length < 3 ? " (missing components dropped, weights renormalized)" : "") +
        (entryB.blended ? ` — entry: ${entryB.text}` : "") +
        (midB.blended ? ` — mid-career: ${midB.text}` : "")),
    midB.blended || entryB.blended, midB.blended ? "payMidExpert" : "payEntryExpert");
  if (entryB.blended && midB.blended) m.pay.inputs.push("payEntryExpert");
  const unB = blend(v("unemploymentRate"), I.unemploymentRate, "unemploymentExpert", 1);
  m.stability = withExpert(from(["unemploymentRate"], unB.value, unB.blended ? `unemployment rate — ${unB.text} %` : `registered unemployment rate ${fmt(v("unemploymentRate"))} %`), unB.blended, "unemploymentExpert");
  const demB = blend(v("recruitmentDifficulty"), I.recruitmentDifficulty, "demandExpert", 1);
  if (I.recruitmentDifficulty || demB.blended)
    m.demand = withExpert(from(["recruitmentDifficulty"], demB.value, `% of employers finding recruiting hard — ${demB.text}`), demB.blended, "demandExpert");
  const aiB = blend(v("aiExposure"), I.aiExposure, "aiExpert", 1);
  m.aiResilience = withExpert(from(["aiExposure"], aiB.value, `task-based exposure index (lower = more resilient) — ${aiB.text}`), aiB.blended, "aiExpert");
  const ncB = blend(v("nonCompletion"), I.nonCompletion, "nonCompletionExpert", 1);
  m.trainingEase = withExpert(from(["nonCompletion"], ncB.value, ncB.blended ? `% who do not complete — ${ncB.text}` : `${fmt(v("nonCompletion"))} % did not complete`), ncB.blended, "nonCompletionExpert");
  m.entryAccess = from(["entryAccess"], v("entryAccess"), `admission hurdle ${fmt(v("entryAccess"), 0)} on 0–3 rubric`);
  m.timeToQualify = from(["yearsToQualify"], v("yearsToQualify"), `${fmt(v("yearsToQualify"))} years after compulsory school`);
  const senior = v("paySenior");
  const entryLse = I.payEntry?.sourceId === "bfs-lse-2024" ? entry : (e.kind === "education" ? allInputs.get(e.leadsTo[0] ?? "")?.payEntry?.value ?? null : null);
  const growthEntry = e.kind === "occupation" ? v("payEntry") : entryLse;
  m.careerGrowth = from(["paySenior", "payEntry"], senior !== null && growthEntry ? senior / growthEntry : null, `median age ≥50 ${fmt(senior, 0)} ÷ median age ≤29 ${fmt(growthEntry, 0)} (LSE, same ISCO group)`);
  const np = nightPct[idx];
  const hp = hourPct[idx];
  const wlbStat = np !== null && hp !== null ? (np + hp) / 2 : null;
  const wlbStatDp = I.nightWork && I.weeklyHours ? { ...I.nightWork, matchLevel: "isco1" as MatchLevel } : undefined;
  const wlbB = blend(wlbStat, wlbStatDp, "wlbExpert");
  m.workLifeBalance = withExpert(
    from(["nightWork", "weeklyHours"], wlbB.value, `statistical index = mean of percentile(low night work ${fmt(v("nightWork"))} %) ${fmt(np, 0)} and percentile(low weekly hours ${fmt(v("weeklyHours"), 2)} h) ${fmt(hp, 0)} — ${wlbB.text}`),
    wlbB.blended, "wlbExpert");
  const flxB = blend(v("telework"), I.telework, "teleworkExpert");
  m.flexibility = withExpert(from(["telework"], flxB.value, `% working from home at least occasionally — ${flxB.text}`), flxB.blended, "teleworkExpert");
  m.mobility = from(["mobility"], v("mobility"), `rubric ${fmt(v("mobility"), 0)} / 9`);
  const ub = v("regionalUbiquity");
  const tr = v("trainingRegions");
  m.regional = from(["regionalUbiquity", "trainingRegions"], ub !== null && tr !== null ? ub + tr : null, `spatial ubiquity ${fmt(ub, 0)}/3 + language regions ${fmt(tr, 0)}/3`);
  // meaning: no defensible per-occupation Swiss source (see methodology) → explicit null
  m.meaning = { raw: null, confidence: "expert-judgment", matchLevel: "exact", inputs: [], formula: "no defensible data source yet — dimension disabled by default" };
  return m;
}

const out: DatasetEntity[] = entities.map((e, idx) => ({
  id: e.id,
  kind: e.kind,
  route: e.route,
  ...(e.eduType ? { eduType: e.eduType } : {}),
  name: e.name,
  sector: e.sector,
  codes: e.codes,
  leadsTo: e.leadsTo,
  trainedVia: e.trainedVia,
  languageRegions: e.languageRegions,
  pathway: e.pathway,
  inputs: allInputs.get(e.id)!,
  metrics: metricsFor(e, idx),
  ...(e.meta.notes ? { notes: e.meta.notes } : {}),
}));

// ------------------------------------------------------------------ career graph (berufsberatung.ch links)
const avamTitles = read<{ titles: { code: string; de_m: string; de_f: string }[] }>("data/ingested/seco-avam.json").titles;
const normTitle = (t: string) =>
  t
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/\(.*?\)/g, "")
    .replace(/\b(efz|eba|hf|bp|hfp|hfp|eidg\.?|dipl\.?|mit|fachausweis|diplom|nds)\b/g, " ")
    .replace(/[^a-zäöüéèàç0-9]+/g, " ")
    .trim();
const titleToCode = new Map<string, string>();
for (const t of avamTitles) for (const x of [t.de_m, t.de_f]) if (x) titleToCode.set(normTitle(x), t.code);
const occByCode = new Map(entities.filter((e) => e.kind === "occupation").map((e) => [e.codes.chIsco19!, e.id]));
const isEduPage = (u: string) => /\/de\/studienrichtungen\//.test(u) || /-(efz|eba|hf|bp|hfp)$/.test(u);
const urlToEdu = new Map<string, string[]>();
/** The berufsberatung.ch page describing an education path: explicit infoPage, else the last pathway stage that is a profile/study page. */
const infoPage = (e: EntityFile) => e.refs.infoPage ?? [...e.pathway].reverse().map((s) => s.sourceUrl).find(isEduPage);
for (const e of entities) {
  const u = e.kind === "education" ? infoPage(e) : undefined;
  if (u) urlToEdu.set(u, [...(urlToEdu.get(u) ?? []), e.id]);
}
const LEVEL: Record<string, number> = { NONE: 0, EBA: 1, EFZ: 2, GYM: 2.5, FMS: 2.5, BM: 2.5, BP: 3, HF: 3, HFP: 4, "FH-BSc": 4, "UH-BSc": 4, "FH-MSc": 5, "UH-MSc": 5, "ETH-MSc": 5, "UH-MMed": 5, DR: 6 };
const careers = new Map<string, string[]>();
const nextSteps = new Map<string, string[]>();
for (const e of entities) {
  if (e.kind !== "education") continue;
  const ip = infoPage(e);
  const page = ip ? bb.pages[ip] : undefined;
  const c = new Set(e.leadsTo);
  const n = new Set<string>();
  for (const link of (page?.links ?? []) as string[]) {
    if (isEduPage(link)) {
      for (const id of urlToEdu.get(link) ?? []) {
        const t = byId.get(id)!;
        if (id !== e.id && (LEVEL[t.eduType ?? ""] ?? 0) > (LEVEL[e.eduType ?? ""] ?? 0)) n.add(id);
      }
    } else {
      const lp = bb.pages[link];
      const code = ((lp?.titles ?? []) as string[]).map((t) => titleToCode.get(normTitle(t))).find(Boolean);
      const occ = code ? occByCode.get(code) : undefined;
      if (occ) c.add(occ);
    }
  }
  careers.set(e.id, [...c]);
  nextSteps.set(e.id, [...n]);
}
for (const o of entities)
  if (o.kind === "occupation")
    for (const via of o.trainedVia) if (careers.has(via) && !careers.get(via)!.includes(o.id)) careers.get(via)!.push(o.id);
const entryPaths = new Map<string, string[]>();
for (const [eid, cs] of careers) for (const o of cs) entryPaths.set(o, [...(entryPaths.get(o) ?? []), eid]);
for (const e of out) {
  if (e.kind === "education") {
    e.careers = careers.get(e.id) ?? [];
    e.nextSteps = nextSteps.get(e.id) ?? [];
  } else {
    e.entryPaths = [...new Set([...e.trainedVia, ...(entryPaths.get(e.id) ?? [])])];
  }
}

// ------------------------------------------------------------------ correlations
const dirScores = {} as Record<DimensionId, (number | null)[]>;
for (const d of DIMENSION_IDS) {
  dirScores[d] = percentileRanks(out.map((e) => e.metrics[d]?.raw ?? null), DIMENSIONS[d].higherIsBetter);
}
const corr = correlationMatrix(dirScores);
for (const a of DIMENSION_IDS) for (const b of DIMENSION_IDS) {
  const r = corr[a]?.[b];
  if (r !== null && r !== undefined) corr[a]![b] = Math.round(r * 100) / 100;
}

// ------------------------------------------------------------------ sources
const usedSources = new Set(out.flatMap((e) => Object.values(e.inputs).map((d) => d!.sourceId)));
for (const s of usedSources) if (!SOURCES.find((x) => x.id === s)) fail(`unknown sourceId ${s}`);
const sources = SOURCES.map(({ rawFiles, ...s }) => ({
  ...s,
  rawFiles: (rawFiles ?? []).map((f) => {
    const m = manifest[f];
    if (!m) fail(`raw file ${f} missing from manifest`);
    return { file: `data/raw/${f}`, sha256: m?.sha256 ?? "", retrieved: m?.retrieved ?? "" };
  }),
}));

if (errors.length) {
  console.error(`\n✖ build-data: ${errors.length} problem(s)\n  - ${errors.join("\n  - ")}`);
  process.exit(1);
}

const dataset: Dataset = {
  version: "1.0.0",
  generated: new Date().toISOString().slice(0, 10),
  entities: out,
  sources,
  correlations: corr,
};
// Higher-education catalogue joined with the statistics and the blended values used for scoring.
const progOut = {
  sourceUrl: progIn.sourceUrl,
  year: progIn.year,
  groups: progIn.groups,
  institutions: progIn.institutions,
  programmes: (progIn.programmes as ProgIn[]).map((pIn) => {
    const { estimate: _estimate, ...p } = pIn;
    void _estimate;
    const I = allInputs.get(p.entity)!;
    const r = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);
    const b = (statKey: InputId, expKey: InputId) => {
      const res = blendDp(I[statKey]?.value ?? null, I[statKey], I[expKey], 1);
      return { stat: r(I[statKey]?.value ?? null), est: r(I[expKey]?.value ?? null), value: r(res.value) };
    };
    const payEntry = b("payEntry", "payEntryExpert");
    const payMid = b("payMid", "payMidExpert");
    // Institution-level pay: programme value × regional pay level (half strength for nationally
    // mobile university/ETH graduates) × field-specific premium. Own estimates (methodology §15).
    const mobile = p.type === "UH" || p.type === "ETH";
    const offers = (p.offers as { institution: string; premium: number }[]).map((o) => {
      const factor = Math.pow(progIn.institutions[o.institution].regionPay, mobile ? 0.5 : 1) * (1 + o.premium);
      const at = (x: number | null) => (x === null ? null : Math.round((x * factor) / 10) * 10);
      return { ...o, factor: Math.round(factor * 1000) / 1000, payEntry: at(payEntry.value), payMid: at(payMid.value) };
    });
    return { ...p, offers, payEntry, payMid, unemployment: b("unemploymentRate", "unemploymentExpert"), nonCompletion: b("nonCompletion", "nonCompletionExpert") };
  }),
};
const progTarget = path.join(ROOT, "data", "derived", "programmes.json");
const progJson = JSON.stringify(progOut) + "\n";

const target = path.join(ROOT, "data", "derived", "dataset.json");
if (process.argv.includes("--check")) {
  // CI mode: the committed dataset must equal a fresh build (ignoring the build date).
  const strip = (d: Dataset) => JSON.stringify({ ...d, generated: "" });
  if (!existsSync(target) || strip(JSON.parse(readFileSync(target, "utf8"))) !== strip(dataset)) {
    console.error("✖ data/derived/dataset.json is stale — run `npm run data:build` and commit the result.");
    process.exit(1);
  }
  if (!existsSync(progTarget) || readFileSync(progTarget, "utf8") !== progJson) {
    console.error("✖ data/derived/programmes.json is stale — run `npm run data:build` and commit the result.");
    process.exit(1);
  }
  console.log(`✔ dataset.json is up to date (${out.length} entities, all references and pathway durations verified)`);
  process.exit(0);
}
mkdirSync(path.join(ROOT, "data", "derived"), { recursive: true });
writeFileSync(target, JSON.stringify(dataset) + "\n");
writeFileSync(progTarget, progJson);
// Compact client bundle: everything the ranking needs, nothing the detail pages need.
const C = { measured: "m", estimated: "e", "expert-judgment": "x" } as const;
const core: CoreDataset = {
  version: dataset.version,
  generated: dataset.generated,
  sources: dataset.sources.map((s) => ({ ...s, rawFiles: undefined })),
  correlations: dataset.correlations,
  entities: out.map((e) => ({
    id: e.id,
    kind: e.kind,
    route: e.route,
    ...(e.eduType ? { eduType: e.eduType } : {}),
    name: e.name,
    sector: e.sector,
    languageRegions: e.languageRegions,
    leadsTo: e.leadsTo,
    trainedVia: e.trainedVia,
    ...(e.careers ? { careers: e.careers, nextSteps: e.nextSteps } : { entryPaths: e.entryPaths, ri: riasecFor(e.codes.chIsco19) ?? undefined }),
    m: Object.fromEntries(
      Object.entries(e.metrics).map(([k, v]) => [k, [v!.raw, C[v!.confidence], v!.matchLevel]]),
    ) as CoreEntity["m"],
    y: e.inputs.yearsToQualify?.value ?? null,
    // typical mid-career pay as used for scoring: statistic blended with the expert estimate
    p: (() => {
      const v = blendDp(e.inputs.payMid?.value ?? null, e.inputs.payMid, e.inputs.payMidExpert).value;
      return v === null ? null : Math.round(v);
    })(),
  })),
};
writeFileSync(path.join(ROOT, "data", "derived", "core.json"), JSON.stringify(core) + "\n");

// summary
const coverage = DIMENSION_IDS.map((d) => `${d}: ${out.filter((e) => e.metrics[d]?.raw !== null && e.metrics[d]?.raw !== undefined).length}/${out.length}`);
console.log(`✔ dataset.json — ${out.length} entities (${out.filter((e) => e.kind === "occupation").length} occupations)\n  coverage ${coverage.join(", ")}`);
void DAM;
