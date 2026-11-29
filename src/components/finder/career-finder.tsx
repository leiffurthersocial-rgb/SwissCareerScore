"use client";
import { ArrowRight, Check, Compass, GraduationCap, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScoreBadge } from "@/components/score-badge";
import { Button } from "@/components/ui/button";
import { useAppState, useScores } from "@/hooks/use-app-state";
import { Link } from "@/i18n/navigation";
import { displayName, entities, filterable, getEntity } from "@/lib/dataset";
import type { CoreEntity } from "@/lib/dataset-types";
import type { DimensionId } from "@/lib/dimensions";
import type { Filters } from "@/lib/filters";
import { passesFilters } from "@/lib/filters";
import { formatNumber } from "@/lib/format";
import { interestFit, RIASEC, type Interest } from "@/lib/interests";
import { toPercentages } from "@/lib/scoring";
import { encodeState } from "@/lib/url-state";
import { cn } from "@/lib/utils";

/** Two activities per interest type (Holland/RIASEC). */
const ACTIVITIES: { id: string; letter: Interest }[] = [
  { id: "r1", letter: "R" },
  { id: "r2", letter: "R" },
  { id: "i1", letter: "I" },
  { id: "i2", letter: "I" },
  { id: "a1", letter: "A" },
  { id: "a2", letter: "A" },
  { id: "s1", letter: "S" },
  { id: "s2", letter: "S" },
  { id: "e1", letter: "E" },
  { id: "e2", letter: "E" },
  { id: "c1", letter: "C" },
  { id: "c2", letter: "C" },
];
const PRIORITIES: DimensionId[] = [
  "pay",
  "stability",
  "aiResilience",
  "workLifeBalance",
  "flexibility",
  "careerGrowth",
  "demand",
  "timeToQualify",
  "entryAccess",
  "mobility",
];
const MAX_PRIORITIES = 3;
const STAGES: { id: string; filters: Filters }[] = [
  {
    id: "afterSchool",
    filters: { kinds: ["education"], eduTypes: ["EBA", "EFZ", "GYM", "FMS", "NONE"] },
  },
  {
    id: "afterApprenticeship",
    filters: { kinds: ["education"], eduTypes: ["BM", "HF", "BP", "HFP", "FH-BSc"] },
  },
  {
    id: "afterMatura",
    filters: { kinds: ["education"], eduTypes: ["UH-MSc", "ETH-MSc", "UH-MMed", "FH-BSc"] },
  },
  { id: "afterDegree", filters: { kinds: ["education"], eduTypes: ["FH-MSc", "DR"] } },
  { id: "changing", filters: { kinds: ["education"] } },
];
/** Overall match = 60 % interest fit + 40 % score with the chosen priorities. */
const match = (fit: number | null, score: number | null) =>
  fit === null ? null : Math.round(0.6 * fit + 0.4 * (score ?? 0));

function useFinderUrl() {
  const [acts, setActs] = useState<string[]>([]);
  const [prios, setPrios] = useState<DimensionId[]>([]);
  const [stage, setStage] = useState("afterSchool");
  const ready = useRef(false);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the URL once after hydration
    setActs((p.get("ca") ?? "").split(".").filter((x) => ACTIVITIES.some((a) => a.id === x)));
    setPrios(
      (p.get("cp") ?? "")
        .split(".")
        .filter((x): x is DimensionId => (PRIORITIES as string[]).includes(x))
        .slice(0, MAX_PRIORITIES),
    );
    const s = p.get("cs");
    if (s && STAGES.some((x) => x.id === s)) setStage(s);
    ready.current = true;
  }, []);
  useEffect(() => {
    if (!ready.current) return;
    const p = new URLSearchParams(window.location.search);
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set("ca", acts.join("."));
    set("cp", prios.join("."));
    set("cs", stage === "afterSchool" ? "" : stage);
    const qs = p.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`,
    );
  }, [acts, prios, stage]);
  return { acts, setActs, prios, setPrios, stage, setStage };
}

export function CareerFinder() {
  const t = useTranslations("finder");
  const td = useTranslations("dims");
  const th = useTranslations("home");
  const locale = useLocale();
  const app = useAppState();
  const { acts, setActs, prios, setPrios, stage, setStage } = useFinderUrl();

  // Priorities count three times as much as everything else (a balanced baseline keeps scores sensible).
  const state = useMemo(() => {
    const w = Object.fromEntries(
      Object.keys(app.state.weights).map((d) => [
        d,
        d === "meaning" ? 0 : prios.includes(d as DimensionId) ? 3 : 1,
      ]),
    );
    return {
      ...app.state,
      preset: "custom" as const,
      weights: toPercentages(w as Record<DimensionId, number>),
      locked: new Set<DimensionId>(),
    };
  }, [app.state, prios]);
  const results = useScores(state);
  const rankingQs = encodeState(state).toString();
  const qs = rankingQs ? `?${rankingQs}` : "";

  const levels = useMemo(() => {
    const l: Partial<Record<Interest, number>> = {};
    for (const a of ACTIVITIES) if (acts.includes(a.id)) l[a.letter] = (l[a.letter] ?? 0) + 1;
    return l;
  }, [acts]);
  const top2 = RIASEC.filter((x) => levels[x])
    .sort((a, b) => (levels[b] ?? 0) - (levels[a] ?? 0))
    .slice(0, 2);

  const occupations = useMemo(() => {
    if (!acts.length) return [];
    return entities
      .filter((e) => e.kind === "occupation")
      .map((e) => {
        const r = results.get(e.id);
        const fit = interestFit(e.ri, levels);
        return {
          e,
          fit,
          score: r?.composite ?? null,
          m: match(fit, r?.insufficientData ? null : (r?.composite ?? null)),
        };
      })
      .filter((x) => x.m !== null)
      .sort((a, b) => (b.m ?? 0) - (a.m ?? 0))
      .slice(0, 12);
  }, [acts.length, levels, results]);

  const stageFilters = STAGES.find((s) => s.id === stage)!.filters;
  const paths = useMemo(() => {
    if (!acts.length) return [];
    return entities
      .filter((e) => e.kind === "education" && passesFilters(filterable(e), stageFilters))
      .map((e) => {
        const dest = (e.careers?.length ? e.careers : e.leadsTo)
          .map((id) => getEntity(id))
          .filter((x): x is CoreEntity => !!x && x.kind === "occupation");
        const fits = dest
          .map((o) => ({ o, fit: interestFit(o.ri, levels) ?? 0 }))
          .sort((a, b) => b.fit - a.fit);
        const r = results.get(e.id);
        const fit = fits[0]?.fit ?? null;
        return {
          e,
          fit,
          score: r?.composite ?? null,
          m: match(fit, r?.composite ?? null),
          via: fits.slice(0, 2).map((x) => x.o),
        };
      })
      .filter((x) => x.m !== null)
      .sort((a, b) => (b.m ?? 0) - (a.m ?? 0))
      .slice(0, 10);
  }, [acts.length, levels, results, stageFilters]);

  const toggleAct = (id: string) =>
    setActs(acts.includes(id) ? acts.filter((x) => x !== id) : [...acts, id]);
  const togglePrio = (d: DimensionId) =>
    setPrios(
      prios.includes(d)
        ? prios.filter((x) => x !== d)
        : prios.length < MAX_PRIORITIES
          ? [...prios, d]
          : prios,
    );
  const chf = (v: number | null) =>
    v === null ? "—" : `CHF ${formatNumber(Math.round(v / 100) * 100, locale)}`;
  const pill = (on: boolean) =>
    cn(
      "rounded-xl border p-3 text-left text-sm transition-colors",
      on
        ? "border-primary bg-accent text-accent-foreground"
        : "border-border bg-card hover:border-primary/50 hover:bg-muted",
    );

  return (
    <div className="space-y-10">
      <header className="border-border rounded-2xl border bg-gradient-to-br from-[var(--hero-from)] to-[var(--hero-to)] px-5 py-8 sm:px-10">
        <p className="text-primary mb-2 inline-flex items-center gap-1.5 text-sm font-medium">
          <Compass className="size-4" aria-hidden /> {t("eyebrow")}
        </p>
        <h1 className="max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl">{t("title")}</h1>
        <p className="text-muted-foreground mt-3 max-w-3xl">{t("intro")}</p>
      </header>

      <section aria-labelledby="q1" className="space-y-3">
        <h2 id="q1" className="text-xl font-semibold">
          <span className="text-primary">1.</span> {t("q1")}
        </h2>
        <p className="text-muted-foreground text-sm">{t("q1Help")}</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ACTIVITIES.map((a) => {
            const on = acts.includes(a.id);
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleAct(a.id)}
                className={cn(pill(on), "flex items-start gap-2")}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded border",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                  )}
                >
                  {on ? <Check className="size-3.5" aria-hidden /> : null}
                </span>
                {t(`act.${a.id}`)}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="q2" className="space-y-3">
        <h2 id="q2" className="text-xl font-semibold">
          <span className="text-primary">2.</span> {t("q2")}
        </h2>
        <p className="text-muted-foreground text-sm">{t("q2Help", { max: MAX_PRIORITIES })}</p>
        <div className="flex flex-wrap gap-2">
          {PRIORITIES.map((d) => {
            const on = prios.includes(d);
            const full = !on && prios.length >= MAX_PRIORITIES;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                disabled={full}
                onClick={() => togglePrio(d)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm disabled:opacity-40",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-muted",
                )}
              >
                {td(`${d}.name`)}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="q3" className="space-y-3">
        <h2 id="q3" className="text-xl font-semibold">
          <span className="text-primary">3.</span> {t("q3")}
        </h2>
        <div
          role="radiogroup"
          aria-labelledby="q3"
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5"
        >
          {STAGES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={stage === s.id}
              onClick={() => setStage(s.id)}
              className={pill(stage === s.id)}
            >
              {s.id === "changing" ? t("changing") : th(`start.${s.id}.title`)}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="res" aria-live="polite" className="space-y-6">
        <h2 id="res" className="flex items-center gap-2 text-2xl font-bold">
          <Sparkles className="text-primary size-6" aria-hidden /> {t("results")}
        </h2>
        {!acts.length ? (
          <p className="border-border text-muted-foreground rounded-xl border border-dashed p-6 text-center">
            {t("empty")}
          </p>
        ) : (
          <>
            <div className="border-border bg-card rounded-xl border p-4">
              <h3 className="font-semibold">{t("profile")}</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                {t("profileText", {
                  a: t(`type.${top2[0]}.name`),
                  b: top2[1] ? t(`type.${top2[1]}.name`) : "—",
                })}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {RIASEC.map((x) => (
                  <div key={x} className="text-center">
                    <div
                      className="bg-muted mx-auto flex h-16 w-6 items-end overflow-hidden rounded"
                      aria-hidden
                    >
                      <div
                        className="bg-primary w-full"
                        style={{ height: `${((levels[x] ?? 0) / 2) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs">{t(`type.${x}.name`)}</p>
                    <p className="sr-only">{t("level", { n: levels[x] ?? 0 })}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-lg font-semibold">{t("topJobs")}</h3>
              <p className="text-muted-foreground text-xs">{t("matchHelp")}</p>
              <ol className="grid gap-3 md:grid-cols-2">
                {occupations.map(({ e, fit, score, m }, i) => (
                  <li
                    key={e.id}
                    className="border-border bg-card flex items-start gap-3 rounded-xl border p-3"
                  >
                    <div className="flex w-14 shrink-0 flex-col items-center">
                      <span className="text-primary text-2xl font-bold tabular-nums">{m}</span>
                      <span className="text-muted-foreground text-[10px] uppercase">
                        {t("match")}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link href={`/entity/${e.id}${qs}`} className="font-semibold hover:underline">
                        <span className="text-muted-foreground mr-1 text-sm">{i + 1}.</span>
                        {displayName(e, locale)}
                      </Link>
                      <p className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 text-xs">
                        <span>{t("fit", { n: fit ?? 0 })}</span>
                        <span>
                          {th("facts.pay")}:{" "}
                          <span className="text-foreground font-medium">{chf(e.p)}</span>
                        </span>
                        {e.m.stability?.[0] != null ? (
                          <span>
                            {th("facts.unemp")}:{" "}
                            <span className="text-foreground font-medium">
                              {formatNumber(e.m.stability[0]!, locale, 1)} %
                            </span>
                          </span>
                        ) : null}
                      </p>
                      {e.ri ? (
                        <p className="mt-1 text-xs">
                          {e.ri.split("").map((x) => (
                            <span key={x} className="bg-muted mr-1 rounded px-1.5 py-0.5">
                              {t(`type.${x}.name`)}
                            </span>
                          ))}
                        </p>
                      ) : null}
                    </div>
                    <ScoreBadge
                      score={score}
                      size="sm"
                      label={score !== null ? t("scoreLabel", { n: Math.round(score) }) : undefined}
                    />
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-3">
              <h3 className="flex items-center gap-2 text-lg font-semibold">
                <GraduationCap className="text-primary size-5" aria-hidden /> {t("topPaths")}
              </h3>
              <ol className="divide-border border-border bg-card divide-y rounded-xl border">
                {paths.map(({ e, m, score, via }) => (
                  <li key={e.id} className="flex items-start gap-3 p-3">
                    <span className="text-primary w-10 shrink-0 text-center text-xl font-bold tabular-nums">
                      {m}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/entity/${e.id}${qs}`} className="font-medium hover:underline">
                        {displayName(e, locale)}
                      </Link>{" "}
                      <span className="text-muted-foreground text-xs">{e.eduType}</span>
                      {via.length ? (
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <ArrowRight className="text-muted-foreground size-3" aria-hidden />
                          {via.map((o) => (
                            <Link
                              key={o.id}
                              href={`/entity/${o.id}${qs}`}
                              className="bg-muted rounded-full px-2 py-0.5 hover:underline"
                            >
                              {displayName(o, locale)}
                            </Link>
                          ))}
                        </p>
                      ) : null}
                    </div>
                    <ScoreBadge
                      score={score}
                      size="sm"
                      label={score !== null ? t("scoreLabel", { n: Math.round(score) }) : undefined}
                    />
                  </li>
                ))}
              </ol>
              {stage === "afterMatura" ? (
                <Link
                  href={`/after-matura${qs}`}
                  className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
                >
                  {t("maturaLink")} <ArrowRight className="size-4" aria-hidden />
                </Link>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href={`/${qs}`}>{t("openRanking")}</Link>
              </Button>
              <Button variant="outline" onClick={() => (setActs([]), setPrios([]))}>
                {t("restart")}
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">{t("caveat")}</p>
          </>
        )}
      </section>
    </div>
  );
}
