# Methodology

SwissCareerScore ranks Swiss **occupations** and **education paths** on up to 13 dimensions. You choose
the weights. This document explains every number: where it comes from, how it is turned into a
0–100 score, and where it is weak.

> **Scores are decision support, not career advice.** They describe averages of broad occupation
> groups and sectors, not any individual's prospects.

## 1. Principles

1. **Official data first.** Quantitative inputs come from the Federal Statistical Office (BFS/FSO),
   SECO and the official career-guidance portal berufsberatung.ch (SDBB). Where no official
   statistic exists, we use a documented rubric and label it *expert judgment*.
2. **Never invent numbers.** Every datapoint carries value, source URL, reference year, confidence
   (`measured` / `estimated` / `expert-judgment`) and a *match level* that says how closely the
   statistic matches the entry (e.g. "ISCO 2-digit group"). A missing value is `null` and is
   handled explicitly; it is never filled with an average.
3. **Reproducible.** `npm run data:ingest` downloads and parses all sources (raw files and their
   SHA-256 hashes are committed in `data/raw/`), `npm run data:build` produces the dataset, and CI
   checks that the committed dataset is a fresh build.
4. **Transparent uncertainty.** Each composite score comes with a plausible range and each rank with a
   plausible rank range; rankings that flip under small weight changes are flagged *fragile*.

## 2. Entities and how statistics are attached

- **Occupations** carry an ISCO-08 / CH-ISCO-19 unit-group code (4 digits), an economic sector
  (NOGA) and a typical training path.
- **Education paths** (EBA/EFZ apprenticeships, Berufsmaturität, HF, federal professional exams,
  FH/PH, UH/ETH) carry a *pathway* — the shortest standard full-time route after compulsory school,
  stage by stage, each stage citing the berufsberatung.ch page that states its minimum duration —
  and a target occupation.
- **Inheritance.** Labour-market outcomes of an education path (wages, unemployment, AI exposure,
  night work, mobility, ubiquity) are inherited from its target occupation; training characteristics
  of an occupation (years, completion rate, entry hurdle) are inherited from its typical training
  path. Inherited values keep their source and are marked `derived`, which widens their uncertainty.
- **Separate pools.** Occupations and education paths are normalized and ranked **separately**.
  Mixing them would make an apprenticeship compete with the job it leads to on the same scale.

### How the catalogue was built

- **Sources of entries.** Every berufsberatung.ch profile of type EFZ, EBA, HF, BP and HFP, plus its
  ~110 fields of study (*Studienrichtungen*), was considered. Each page's official title (masculine
  and feminine) and its duration statement are extracted and cached in `data/raw/berufsberatung/`.
- **Classification.** Titles are matched to a CH-ISCO-19 occupation type (5 digits) via SECO's
  AVAM occupation list (~1,270 titles; exact match, otherwise fuzzy ≥ 0.9). ~110 titles missing from
  that list were assigned a code by the project (flagged *"assigned by the project — estimate"* in the
  entry notes); ~20 niche titles that could not be classified were left out. Study fields were mapped
  by hand to their most typical professional destination (flagged in notes).
- **One occupation per code.** Several job titles can share one CH-ISCO-19 occupation type (e.g.
  *Polymechaniker/in* and *Produktionsmechaniker/in*). Because all occupation-level statistics exist
  only at that level (or coarser), they are represented by **one occupation entry per code**, and
  every training path links to it.
- **Group defaults (flagged).** Entries without an individual assessment use documented
  ISCO sub-major-group defaults for the AI task profile (match level *ISCO 2-digit*), the mobility and
  ubiquity rubrics (note *"ISCO group default"*), and the economic sector used for demand, telework
  and hours (note *"assigned from the occupation group"*). Cross-sector jobs (clerks, managers) use
  the whole-economy figures.
- **Baselines and further degrees.** Three comparison paths: *direct entry without a post-compulsory
  qualification* (LSE wages for highest education = compulsory school, SECO unemployment for
  Sek I, BESTA recruitment difficulty for unskilled staff, 0 years), *Gymnasiale Matura* and
  *Fachmittelschule + Fachmaturität* scored as terminal qualifications (LSE pools Matura and BM).
  FH **master's** programmes use the graduate survey for FH masters. **Doctorates** (five field
  groups) use the graduate survey for doctorates and BFS's mean observed doctoral study duration
  (2015/16 entry cohorts; there is no standard length) and link to *university teacher/researcher*
  as target occupation (estimate).
- **All official occupation types.** Every CH-ISCO-19 occupation type (5 digits) that is not a
  residual "not elsewhere classified" category is included as an occupation, also when there is no
  single standard training path (e.g. many management roles). For those, *time to qualify*,
  *training ease* and *easy entry* are missing.
- **Missing, not guessed.** No completion statistic exists for HF, BP, HFP and most PH programmes →
  *training ease* is missing for those. BP/HFP durations are the preparation-course lengths stated on
  berufsberatung.ch and are marked *estimated*: the professional experience required for exam
  admission is not counted, so true time to qualify is longer. Profiles without any duration
  statement have *time to qualify* missing.

## 3. From raw values to dimension scores (0–100)

Two scales are available (switch in the weight panel). **Absolute value scales are the default.**

### 3a. Absolute value scales (default)

Each dimension has a fixed, documented value curve. The raw value is placed between a *worst* and a
*best* anchor:

`t = (f(x) − f(worst)) / (f(best) − f(worst))`, clamped to 0–1, `score = 100 · t`

with `f` = identity (linear) or natural logarithm (log). Because the anchors are fixed, **magnitude
counts**: a job paying twice as much scores clearly higher, not just "one rank higher", and
occupations and education paths share one scale.

| Dimension | Curve | Worst (0) | Best (100) | Why |
|---|---|---|---|---|
| Pay | **log** | CHF 3,500 / month | CHF 25,000 / month (= CHF 300,000 / year) | below the low-wage threshold (⅔ of the 2024 median 7,024) vs. top-executive pay. Log scale: every doubling adds the same ~35 points, so 4k→8k counts as much as 8k→16k, and 300k a year scores ~45 points above 100k a year. |
| Job stability | linear | 8 % unemployment | 1 % | worst Swiss occupation groups vs. frictional minimum |
| Demand | linear | 15 % of firms with recruiting difficulty | 85 % | observed BESTA range |
| AI resilience | linear | exposure 75 | exposure 15 | mostly routine office work vs. mostly non-routine physical/interpersonal |
| Training ease | linear | 25 % non-completion | 3 % | observed range |
| Easy entry | linear | rubric 3 | rubric 0 | |
| Fast start | linear | 11 years | 0 years | medicine incl. Matura vs. direct entry |
| Career growth | linear | age-50+/age-≤29 wage ratio 1.0 | 1.8 | flat vs. steepest groups |
| Work-life balance | linear | index 0 | index 100 | already an index |
| Remote / flexibility | linear | 5 % | 85 % | observed range 10–82 % |
| International mobility | linear | rubric 0 | rubric 9 | |
| Regional availability | linear | rubric 1 | rubric 6 | |

The anchors are judgment calls (documented in `src/lib/scoring/curves.ts`); values beyond them are
clamped. Note that the Swiss statistics used here are **group medians**: no occupation *median*
reaches CHF 25,000 a month, so even the best-paid groups score about 60 on pay — the scale leaves
room above them on purpose, and the earning-potential component (P90) rewards high-ceiling careers.

### 3b. Relative scale: percentile ranks

For each dimension, raw values of all entries in the same pool that have data are converted to
**percentile ranks**:

`score = 100 × (r − 1) / (n − 1)`, where `r` is the 1-based average rank (ties share the mean rank)
and `n` the number of entries with data. The worst value gets 0, the best 100. With a single value
the score is 50. If lower raw values are better (e.g. unemployment) the score is flipped
(`100 − score`).

Why not min–max scaling? Percentile ranks are invariant to monotone transformations, robust to
outliers (one very high wage does not compress everyone else) and comparable across dimensions with
different units. The cost: differences in *magnitude* are lost — a 0.1 pp and a 3 pp gap in
unemployment both move one rank. The raw value is always shown next to the score.

## 4. Dimensions

Each dimension below lists the **source**, the **raw formula**, the **direction**, and **known
limitations**. Confidence and match level of a dimension are the *worst* of its inputs.

### 1. Pay

- **Source:** BFS, Swiss Earnings Structure Survey (LSE) 2024, PXWeb table `px-x-0304010000_205`:
  gross monthly wage (full-time equivalent, incl. 1/12 of the 13th salary and bonuses), private and
  public sector, by ISCO-08 2-digit group and age band. For FH/PH/UH paths the *entry* wage is the
  BFS graduate survey (EHA, graduates 2024, one year after degree) standardized annual income ÷ 12,
  by field. For the Berufsmaturität path: LSE 2024 by highest education (`px-x-0304010000_202`).
- **Formula:** `0.30 × entry + 0.50 × mid-career + 0.20 × earning potential`, where entry = median
  age ≤ 29, mid-career = median age 30–49 and earning potential = **P90** of the occupation group
  (the wage the top 10 % exceed). Most of a working life is spent past entry level; the P90 term
  rewards careers with a high ceiling (management, finance, medicine) over ones with a similar
  median but a flat top. If BFS publishes no figure for a component (e.g. too few managers under 30)
  that component is dropped and the others renormalized — mid-career pay is required.
  For **FH/PH/UH paths and doctorates**, entry = BFS graduate survey one year after the degree and
  mid-career = the same survey **five years** after the degree (graduates 2020, surveyed 2025),
  both by field — this replaces the occupation-group wage, so e.g. FH social-work graduates are no
  longer assigned the wages of ISCO group 26 (which includes lawyers). P25 and P75 are shown, not scored.
- **Limitations:** LSE is published only at ISCO **2-digit** level in machine-readable form (48
  groups). Occupations in the same group share wages — e.g. social workers (ISCO 2635) share group
  26 with lawyers. Match level `isco2` adds uncertainty (§6). Pay is gross and not adjusted for
  regional living costs. Self-employed are not covered by LSE.

### 2. Job stability

*Education paths at FH/UH level* use the **ILO unemployment rate of their own graduates one year
after the degree** (BFS graduate survey, mean of graduation years 2022 and 2024, by ISCED field;
UH master's and FH bachelor's). This measures the path directly. Note: ILO unemployment includes
people not registered with the RAV, so these values run higher than SECO's registered rates used
for occupations. *Baseline paths* (no qualification, Matura, Fachmaturität) use SECO registered
unemployment by highest education (Sek I 5.5 %, Sek II 2.8 %, 2026 average).

- **Source:** SECO. (a) *Meldepflichtige Berufsarten 2027*: registered unemployment rate per
  CH-ISCO-19 occupation type for every type with a rate ≥ 5 % (reference period Q4 2025 – Q3 2026).
  (b) Monthly *Die Lage auf dem Arbeitsmarkt*, Table 14: rate by ISCO major group, averaged over the
  monthly reports available in that window (Jan–Sep 2026).
- **Formula:** raw = unemployment rate. If the occupation type is on list (a) its own rate is used
  (match `isco4`). Otherwise we know its rate is **< 5 %**; we use the major-group rate, capped at
  4.9 % (match `isco1`). Lower is better.
- **Limitations:** Registered unemployment (RAV) undercounts people not registered; ISCO major groups
  are coarse; the cap is a censoring rule, not a measurement. The ILO unemployment of graduates by
  field (BFS) is not yet used.

### 3. Demand

- **Source:** BFS Employment Statistics (BESTA), quarterly business survey: *difficulties recruiting
  staff* by economic division and qualification level (apprenticeship / higher VET / higher
  education), employment-weighted.
- **Formula:** raw = share of firms that found recruiting **difficult or impossible** among firms
  that recruited: `(hard + not found) / (easy + hard + not found)`, mean of the last 4 quarters, for
  the entry's sector and qualification level. Higher is better (for the job seeker).
- **Limitations:** Sector-level, not occupation-level (match `sector`). Agriculture is not covered
  (→ null). A more specific source — SECO's *Indikatorensystem Arbeitskräftesituation* (2023, CH-ISCO-19
  2-digit) — can be added once its data tables are available in machine-readable form.

### 4. AI / automation resilience

This is an **estimate** and always labelled as such.

- **Method (task-based exposure):** Each ISCO-08 unit group gets task-content shares (% of working
  time) in five classes following the task framework of Autor, Levy & Murnane (2003) and Acemoglu
  & Autor (2011): non-routine analytic (NRA), non-routine interpersonal (NRI), routine cognitive (RC),
  routine manual (RM), non-routine manual/physical (NRM). Shares are assigned from the ISCO-08 task
  descriptions (ILO 2012) and recorded with a rationale in `data/inputs/ai-task-content.json`.
- **Formula:** `exposure = 1.0·RC + 0.6·NRA + 0.5·RM + 0.15·NRI + 0.1·NRM` (0–100). Lower exposure =
  higher resilience.
- **Assumptions behind the weights:** routine cognitive tasks are the most exposed to both classic
  software automation and generative AI (consistent with ILO's finding that clerical work has the
  highest generative-AI exposure — Gmyrek, Berg & Bescond 2023); generative AI makes substantial
  parts of analytic/writing/coding work automatable or augmentable (Eloundou et al. 2023), hence
  0.6; routine manual tasks are exposed to robotics at a slower pace (0.5); interpersonal and
  non-routine physical tasks are least exposed.
- **Limitations:** Exposure ≠ job loss — exposed tasks can be augmented rather than replaced. Shares
  are expert judgment (widest uncertainty, §6). Within-group variation (e.g. specialisations) is
  ignored.

### 5. Training ease (difficulty, inverted)

- **Source:** BFS Longitudinal Analyses in Education (LABB). EBA/EFZ: *certification status by
  occupation* (entry cohort 2019, status end of 2024). FH/UH: *study success rate by field* (bachelor
  entrants, success within 8 years, a degree in another field counts as success).
- **Formula:** raw = non-completion rate. VET: `failed final exam % + left the VET system %`
  (learners still in training are not counted). Higher education: `no bachelor degree after 8 years`.
  Lower is better.
- **Limitations:** Non-completion mixes difficulty with motivation and fit. HF, federal exams (BP/HFP)
  and PH have no comparable statistic here (→ null). FH/UH values are by field, not by programme.

### 6. Entry competition

Rubric, **expert judgment** based on documented admission rules (cited per entry):

| Value | Admission hurdle |
|---|---|
| 0 | No selection beyond the formal prerequisite (e.g. UH/ETH with Matura, federal exams by experience) |
| 1 | Competitive application to a training company/employer (dual apprenticeships) or entrance exam with no fixed cap |
| 2 | Formal aptitude assessment with limited places (most FH health/social programmes, HF nursing, police) |
| 3 | Numerus clausus or strongly capacity-constrained selection (medicine, physiotherapy) |

Lower is better. **Limitation:** applicant-per-place statistics are not published consistently
across programme types; the rubric captures the *mechanism*, not the actual odds.

### 7. Time to qualify (inverted)

- **Source:** berufsberatung.ch profiles (official minimum durations). The build **fails** if a
  stage's years are not stated on the cited page.
- **Formula:** raw = sum of pathway stages, in years after compulsory school. Lower is better.
- **Limitations:** Uses the shortest standard full-time route; bridging years, gap years,
  part-time variants and medical specialist training (5–6 years) are excluded. Gymnasium is counted
  as 4 years after compulsory school (berufsberatung.ch: 3–6 years depending on canton, partly
  overlapping compulsory school) — marked *estimated*. Direct costs are not scored: public tuition
  in Switzerland is low, and the dominant cost (foregone earnings) is proportional to the years
  already counted here, so adding it would double count. Apprentice wages are shown for information.

### 8. Career growth

- **Source:** LSE 2024 (as Pay).
- **Formula:** raw = `median(age ≥ 50) / median(age ≤ 29)` within the ISCO 2-digit group. Higher is better.
- **Limitations:** Cross-sectional, not a cohort: it compares today's older and younger workers.
  Coarse groups (`isco2`).

### 9. Work-life balance

- **Sources:** SAKE 2013, night work by ISCO major group (latest occupational breakdown BFS has
  published; marked *estimated*); SAKE 2025, usual weekly hours of full-time employees by NOGA section.
- **Formula:** raw index = mean of two percentile ranks across all entries: low night-work share and
  low usual weekly hours. Higher is better.
- **Limitations:** Coarse (`isco1` / `sector`), the night-work figure is dated, hours differ little
  between sectors, and stress, shift rotation and weekend work are not captured directly.

### 10. Remote / flexibility

- **Source:** SAKE 2025, telework from home (occasional, regular or usual) by NOGA section.
- **Formula:** raw = % of employed in the sector working from home at least occasionally.
- **Limitations:** Sector-level: a nurse and a hospital controller share the health-sector value.

### 11. International mobility

Rubric 0–9, **expert judgment**, sum of three 0–3 criteria with written justification per entry:
(a) **recognition** of the qualification abroad — 3 for internationally standard degrees or automatic
EU recognition under Directive 2005/36 (doctors, general-care nurses, architects …), 1 for Swiss VET
certificates (EQF referencing only), 0 for nationally reserved careers; (b) **language
independence** of the work; (c) **transferability** / international demand. Higher is better.

### 12. Regional availability

Rubric 0–6, **expert judgment**: (a) spatial ubiquity 0–3 (3 = needed in every municipality, e.g.
electricians, care; 1 = concentrated in a few clusters, e.g. pharma labs) + (b) number of language
regions (de/fr/it) where the training is offered / the occupation broadly practised (1–3).
The language-region filter uses (b) directly.

### 13. Meaning / societal value

**No defensible Swiss per-occupation source was found.** Candidate proxies — the ISSP *Work
Orientations* item "my job is useful to society" (very small Swiss subsamples per occupation group)
or crisis-era "systemically relevant" occupation lists (binary, politically defined) — are too weak
to rank 70 entries. The dimension exists in the schema and UI, holds `null` for every entry, and is
weighted 0 in all presets. If a user weights it anyway, it simply has no data and its weight is
redistributed (§5).

## 5. Composite score and missing data

Over the dimensions **that have data** for the entry (missing dimensions are dropped and their
weight redistributed proportionally — never imputed), the composite is a **weighted power mean**

`composite = ( Σ wᵢ · sᵢ^p )^(1/p)` with weights `wᵢ` renormalized to sum to 1.

`p` is the **penalty for weak spots**, selectable in the weight panel:

| Setting | p | Effect |
|---|---|---|
| None | 1 | plain weighted average — strengths fully compensate weaknesses |
| **Moderate (default)** | 0.5 | a 0 in one of four equally weighted dimensions costs ~44 % of the score instead of 25 % |
| Strong | 0 (geometric mean) | weaknesses compound multiplicatively |
| Severe | −1 (harmonic mean) | the composite stays close to the weakest dimension |

A balanced profile (all dimensions equal) is never penalized; an uneven one is. This implements
"punish flaws more" without any arbitrary cut-offs: one very weak dimension pulls the total down
more than an equally strong one lifts it. Scores are floored at 1 for p ≤ 0 so a single 0 does not
zero everything. Each entry page shows the plain weighted average, the penalty in points, and the
final score.

**Coverage** = share of the total weight backed by data. Below **60 %** the entry is flagged
*insufficient data* and shown without a rank. The breakdown table on each entry page shows nominal
weight, effective weight after redistribution, score and points per dimension.

## 6. Uncertainty range

Each dimension score gets a standard deviation (in percentile points) combining data confidence and
match level:

| Confidence | σ | | Match level | σ |
|---|---|---|---|---|
| measured | 4 | | exact | 0 |
| estimated | 10 | | ISCO 4-digit | 2 |
| expert judgment | 18 | | ISCO 3-digit | 4 |
| | | | ISCO 2-digit / field | 6 |
| | | | derived | 8 |
| | | | ISCO 1-digit / sector | 10 |
| | | | education level | 12 |

`σ = √(σ_conf² + σ_match²)`. A seeded Monte-Carlo simulation (300 draws in the app) perturbs every
dimension score with Gaussian noise (clamped to 0–100); a **missing** dimension with positive weight
is drawn uniformly from 0–100 ("could be anything"). The P10–P90 of the simulated composites is the
**plausible range**; the P10–P90 of simulated ranks is the **plausible rank range**. The σ values are
judgment calls documented here; they express *relative* trust, not a statistical sampling error.

## 7. Sensitivity analysis

For every dimension with positive weight, the weight is multiplied by 0.8 and by 1.2 (others
unchanged, then renormalized) and the pool is re-ranked. The largest absolute rank change across
these 2·k scenarios is reported per entry and per dimension. An entry is **fragile** if this change is
**≥ 3 places or ≥ 5 % of its pool**, whichever is larger (23 places among ~460 occupations). Many entries share identical group statistics, so small shuffles among them are not meaningful. Fragile rankings mean "small changes in what you care about would reorder this part of
the list" — treat neighbouring entries as ties.

## 8. Correlated dimensions

Some dimensions move together. Spearman correlations between direction-adjusted dimension values in
the current dataset (all entries):

| Pair | ρ | Interpretation |
|---|---|---|
| Pay – Career growth | +0.90 | Higher-paid groups also have steeper age–wage profiles. |
| Pay – Time to qualify | −0.79 | Longer training pays more: a genuine trade-off, not double counting. |
| Time to qualify – Career growth | −0.77 | Same trade-off. |
| Career growth – Flexibility | +0.71 | Office-based, highly qualified jobs both grow and allow home office. |
| AI resilience – Flexibility | −0.71 | Remote-friendly tasks are the ones most exposed to AI. |

How this is handled:

1. **By construction** we avoid feeding the same statistic into two dimensions: Pay uses wage
   *levels*, Career growth the *ratio* of old to young wages, Time to qualify only durations (costs
   are excluded precisely because they are proportional to time, §4.7).
2. **Negative correlations are trade-offs** and are left as is — they are the heart of the decision.
3. **Positive correlations above |ρ| ≥ 0.6** between two dimensions you weight trigger a warning in the
   weight panel ("counts a similar signal twice"), so you can reduce one of them consciously.
4. We deliberately do **not** silently re-weight correlated dimensions (e.g. via PCA): that would
   make the weights you set no longer mean what they say.

## 9. Weights, presets and the pairwise wizard

- Weights are normalized to 100 %. Moving one slider rescales the **unlocked** others proportionally;
  locked weights never change.
- **Balanced** (default) uses **equal weights** for every dimension with data. Without validated
  importance ratings for the Swiss target population, equal weighting is the standard
  recommendation for composite indicators (OECD/JRC *Handbook on Constructing Composite Indicators*,
  2008) and performs robustly against optimized weights (Dawes 1979).
- Other presets: **Money first** (pay 40, growth 20 …), **Security first** (stability 30, demand 20,
  AI 20 …), **Future-proof** (AI 35, demand 20 …), **Low stress** (work-life 35 …), **Fast start**
  (time 35 …). Exact values: `src/lib/presets.ts`.
- **Pairwise wizard (AHP).** Dimensions are grouped into 5 clusters (money, security, low effort,
  lifestyle, place) → 10 questions on Saaty's 1–9 scale. Group weights are the principal eigenvector
  of the comparison matrix and are split equally among a group's dimensions. A consistency ratio
  CR > 0.10 triggers a warning.

## 10. Hard filters

Filters (route, type, max. years, language region, minimum median wage, search) only **hide**
entries. They never change normalization pools, so scores and ranks stay comparable whatever you
filter. Entries with unknown values are hidden when a numeric filter on that value is active.

## 11. Known limitations (summary)

- Granularity: wages are ISCO 2-digit, unemployment partly ISCO 1-digit, demand/flexibility/hours by
  sector. Entries in the same group look alike on these dimensions.
- Rubric dimensions (entry competition, mobility, regional, AI task shares) are expert judgment.
- Regional differences in wages and unemployment are not yet used for scoring (LSE regional data are
  ingested-ready via the same PXWeb table).
- The night-work statistic is from 2013.
- Gross wages ignore taxes, living costs and part-time prevalence.
- Self-employment and entrepreneurship are not modelled.

## 12. Reproducing the data

```bash
npm run data:ingest            # download + parse all sources (add -- --offline to re-parse data/raw)
npm run data:build             # validate entities, join statistics, write data/derived/dataset.json
npm run data:validate          # CI: fail if dataset.json is stale
```

Source registry with URLs, retrieval dates and SHA-256 hashes: `dataset.sources` in
`data/derived/dataset.json` (generated from `scripts/sources.ts` and `data/raw/manifest.json`).

## 13. Expert judgment layer

Official statistics are often published only at a coarse level (ISCO-2 wage groups, ISCO-1
unemployment, NOGA-section telework). Applied to a specific occupation they can be badly off — a
physician and a pharmacist share an ISCO-2 wage group. To correct this, every occupation type has a
documented expert estimate in [`data/inputs/expert-occupations.tsv`](../data/inputs/expert-occupations.tsv)
for six inputs: mid-career pay (`payMidExpert`), home-office share (`teleworkExpert`),
work-life balance 0–100 (`wlbExpert`), shortage/demand (`demandExpert`), AI exposure (`aiExpert`)
and registered unemployment (`unemploymentExpert`).
The estimates were written by the project author (an AI model, reviewed for plausibility) from
public Swiss wage calculators, collective agreements, job-ad patterns and task descriptions; each
row may carry a note.

**Blending.** The statistic and the estimate are combined as a weighted mean. The statistic's
weight depends on how well it matches the occupation:

| Statistic match level | Statistic weight | Expert weight |
|---|---|---|
| exact | 4 | 1 |
| isco4 | 3 | 1 |
| isco3 | 2.5 | 1 |
| isco2, derived | 1.5 | 1 (2 if the estimate is only an ISCO-2 group default) |
| isco1, sector, education-level, field (BFS graduate figures by faculty) | 1 | 1 |

So a precise statistic dominates, while a coarse group average is pulled towards the
occupation-specific judgment. When no statistic exists the estimate is used alone. Blended
metrics are labelled `estimated`, and the breakdown shows both components and their weights
(e.g. "statistic 9707 (weight 1.5) ⊕ expert 9000 (weight 1)"). Both inputs remain clickable with
their own source. Education paths inherit blended values through their career links like any
other occupation statistic.

**Unemployment.** SECO publishes a rate per occupation only where it is at least 5 % (the
job-registration list); everything else falls back to the ISCO major-group average, which hides
big differences (physicians and journalists are both "professionals"). Every occupation type therefore
also has an estimated registered unemployment rate (`unemploymentExpert`, column `unemp`, generated by
[`scripts/authoring/unemployment.py`](../scripts/authoring/unemployment.py) from a reviewed table by
occupation code). It reflects patterns in SECO's monthly reports: seasonal construction and gardening,
high rates in hospitality, elementary and creative occupations, very low rates in regulated health,
teaching and public-safety jobs. It is blended like the other estimates: 1:1 with a major-group
average, 3:1 in favour of an occupation-specific SECO rate. Education paths inherit it from their
target occupation.

## 14. Career graph

"Where this leads" and "How to get there" come from the official profiles on berufsberatung.ch.
For each education path, the ingest step follows the links on its profile (one hop) and maps
linked occupation pages to CH-ISCO-19 codes via the SECO AVAM title crosswalk:

- `careers`: education → occupations it qualifies for (plus curated `leadsTo`).
- `nextSteps`: education → higher-level education linked from its profile (only paths at a
  higher qualification level: EBA < EFZ < BM/GYM/FMS < BP/HF < HFP/FH-BSc < masters < doctorate).
- `entryPaths`: the reverse of `careers` and `trainedVia`, i.e. occupation ← education paths.
- "Reachable with further training" = careers of the next steps that are not direct careers.

Medical and other regulated paths use an explicit `infoPage`, so links are read from the study
page, not from "similar occupations" lists. Links show what is typical, not every legal route.
Lists are sorted by the current composite score.

## 15. After the Matura: higher-education catalogue

The page *After the Matura* lists every bachelor and master path at Swiss higher-education
institutions as one row per study field. That is 128 programmes: universities, ETH/EPFL,
universities of applied sciences and arts (FH), and universities of teacher education (PH). Each
row names the institutions offering it (40 institutions), the admission route and the standard
duration. Source: [`data/inputs/higher-ed-programmes.json`](../data/inputs/higher-ed-programmes.json),
generated by `scripts/authoring/programmes.py`. The build fails if any university/FH path in the
dataset is missing from the catalogue, or if a programme names an unknown entity or institution.

**Institutions.** The lists were compiled in 2026 from the institutions' own pages and
swissuniversities' [studyprogrammes.ch](https://www.studyprogrammes.ch/). Small subjects
(e.g. regional languages and area studies) open and close frequently, so check before applying.

**Admission categories.** *Open* (Matura suffices); *numerus clausus* (medicine, dentistry,
veterinary medicine, chiropractic: EMS aptitude test in German-speaking Switzerland, selection after
year 1 in Geneva/Lausanne); *aptitude test* (arts, music, sport, some health professions:
portfolio, audition or selection procedure); *1 year work experience* (FH programmes for holders
of a gymnasial Matura).

**Own estimates.** For every programme the project estimated four outcomes:

| Estimate | Definition (aligned with the BFS graduate survey EHA) |
|---|---|
| Pay after 1 year | gross CHF/month (annual incl. 13th salary ÷ 12), full-time equivalent, ~1 year after the usual exit degree; all employed graduates, including those starting a doctorate |
| Pay after 5 years | same, ~5 years after the degree |
| Unemployment | ILO unemployment rate 1 year after the degree |
| Drop-out | share of entrants who leave higher education without a bachelor's degree |

The official BFS figures are published by *faculty* (e.g. "exact and natural sciences" combines
computer science, biology and mathematics). The estimates separate programmes within a faculty
using salary surveys, collective agreements and cantonal pay scales (teachers, hospitals),
doctorate rates (a PhD lowers pay in the first years) and first-year exam results (ETH
Basisprüfung, EMS selection). The statistic and the estimate are blended 1:1 (see §13), and the
page shows both next to the blended value. The blended value feeds pay (entry and mid-career),
job stability and training ease for the linked education path, so it changes the scores
everywhere in the app.

**Differences between institutions.** Swiss statistics do not publish graduate outcomes per
university. The page therefore estimates pay per institution as programme value × regional pay
level × reputation premium:

- *Regional pay level* where graduates typically work: Zurich 1.06, Basel 1.05, Geneva 1.04,
  Lausanne 1.01, Bern 0.98, Fribourg 0.97, Neuchâtel 0.96, Graubünden 0.95, Ticino 0.86, etc.
  These are own estimates informed by the BFS LSE regional medians. HSG is set to 1.03 because
  most of its graduates work in Zurich or Geneva. The factor applies in full to FH/PH graduates,
  who mostly stay in the region, and at half strength (square root) to university/ETH graduates,
  who are more mobile.
- *Reputation premium*, only where employers clearly favour an institution in that field. For
  example: HSG +12 % for business administration and +6 % for economics, information systems and
  wider recruiting; ETH/EPFL +4–5 % for mathematics, physics and chemistry; UZH, HEC Lausanne and
  GSEM Geneva +2–4 % for finance and business; Basel +2–3 % for life sciences and pharmacy.
  Renowned schools without a pay premium are marked too: EHL (hospitality), ECAL/ZHdK (design),
  UNIL (forensics), FTI Geneva (interpreting), EPFL (microengineering).

Medicine, teaching and other regulated professions follow cantonal pay scales, so the university
barely matters there. The institution figures are shown on the page only and do not change the
scores, which are per field.

**Duration** is years after the Matura to the usual exit degree: the master for universities, the
bachelor for most FH programmes, and the master where the profession requires it (psychology,
music, conservation, osteopathy). It excludes later specialist training such as FMH or the bar
exam, which the notes mention.

## 16. Career finder

The career finder asks for activities the person enjoys (two per Holland/RIASEC interest type:
Realistic, Investigative, Artistic, Social, Enterprising, Conventional), up to three priorities and
the current stage.

- **Interest profile per occupation:** a two-letter RIASEC code (primary, secondary) per CH-ISCO-19
  occupation type, assigned by the project from the occupation classification
  ([`src/lib/interests.ts`](../src/lib/interests.ts)). It describes typical work, not every job.
- **Interest fit (0–100):** the user's level on the occupation's primary type counts fully, the
  secondary type half; levels are scaled so the user's strongest type = 1.
- **Priorities:** the chosen dimensions get three times the weight of all others, then the normal
  scoring model runs.
- **Match:** 60 % interest fit + 40 % score.
- **Training paths:** paths for the chosen stage are matched through the best-fitting occupation
  they lead to.

This is a structured starting point, not a validated psychometric test. Swiss career counselling
(berufsberatung.ch) offers full interest inventories.

## References

- Acemoglu, D. & Autor, D. (2011). Skills, tasks and technologies. *Handbook of Labor Economics* 4B.
- Autor, D., Levy, F. & Murnane, R. (2003). The skill content of recent technological change. *QJE* 118(4).
- Dawes, R. (1979). The robust beauty of improper linear models. *American Psychologist* 34(7).
- Eloundou, T., Manning, S., Mishkin, P. & Rock, D. (2023). GPTs are GPTs. arXiv:2303.10130.
- Gmyrek, P., Berg, J. & Bescond, D. (2023). Generative AI and jobs: a global analysis of potential effects on job quantity and quality. ILO Working Paper 96.
- ILO (2012). International Standard Classification of Occupations ISCO-08, Vol. 1.
- OECD/JRC (2008). Handbook on Constructing Composite Indicators.
- Saaty, T. (1980). *The Analytic Hierarchy Process*.
