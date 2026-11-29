"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Offer, Programme } from "@/lib/dataset-types";
import { catalogue } from "@/lib/programmes";
import { DIMENSION_IDS } from "@/lib/dimensions";
import { compareNullable, type SortDir } from "@/components/sort/sort-control";

export type Sort = string;
const DIMS = DIMENSION_IDS.filter((d) => d !== "meaning");
export const SORTS: Sort[] = [
  "field",
  "score",
  "payMid",
  "payEntry",
  "unemployment",
  "nonCompletion",
  "years",
  "institutions",
  "name",
  ...DIMS.map((d) => `dim:${d}`),
];
/** Direction meaning "best first" for each sort key. */
export const naturalDir = (s: Sort): SortDir =>
  ["unemployment", "nonCompletion", "years", "name"].includes(s) ? "asc" : "desc";
export const ADMISSIONS = ["open", "ems", "selection", "work"] as const;
export const REGIONS = [
  "zurich",
  "lemanic",
  "mittelland",
  "northwest",
  "central",
  "east",
  "ticino",
  "online",
] as const;
export const LANGUAGES = ["de", "fr", "it", "en"] as const;
export const YEARS = [3, 4, 5, 6] as const;
export const MIN_PAY = [7000, 8000, 9000, 10000] as const;
export const MAX_UNEMP = [1, 2, 3, 5] as const;
export const MAX_DROP = [10, 15, 20, 25] as const;

export interface MaturaFilters {
  q: string;
  groups: string[];
  types: string[];
  admissions: string[];
  regions: string[];
  languages: string[];
  inst: string;
  strongOnly: boolean;
  hideMaster: boolean;
  maxYears?: number;
  minPay?: number;
  maxUnemp?: number;
  maxDrop?: number;
  sort: Sort;
  dir: SortDir;
}

export const EMPTY: MaturaFilters = {
  q: "",
  groups: [],
  types: [],
  admissions: [],
  regions: [],
  languages: [],
  inst: "",
  strongOnly: false,
  hideMaster: false,
  sort: "field",
  dir: "desc",
};

/** Page-specific query keys (all start with "m" so they never clash with the app state). */
const KEYS = [
  "mq",
  "mg",
  "mt",
  "ma",
  "mr",
  "ml",
  "mi",
  "ms",
  "mh",
  "mx",
  "my",
  "mp",
  "mu",
  "md",
  "mo",
] as const;

const list = (v: string | null, allowed?: readonly string[]) =>
  (v ?? "")
    .split(".")
    .filter(Boolean)
    .filter((x) => !allowed || allowed.includes(x));
const num = (v: string | null) => {
  if (v === null || v === "") return undefined;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
};

export function decodeFilters(p: URLSearchParams): MaturaFilters {
  const sort = p.get("mo") as Sort | null;
  const inst = p.get("mi") ?? "";
  return {
    q: p.get("mq") ?? "",
    groups: list(p.get("mg"), Object.keys(catalogue.groups)),
    types: list(p.get("mt"), ["ETH", "UH", "FH", "PH"]),
    admissions: list(p.get("ma"), ADMISSIONS),
    regions: list(p.get("mr"), REGIONS),
    languages: list(p.get("ml"), LANGUAGES),
    inst: catalogue.institutions[inst] ? inst : "",
    strongOnly: p.get("ms") === "1",
    hideMaster: p.get("mh") === "1",
    maxYears: num(p.get("my")),
    minPay: num(p.get("mp")),
    maxUnemp: num(p.get("mu")),
    maxDrop: num(p.get("md")),
    sort: sort && SORTS.includes(sort) ? sort : "field",
    dir:
      p.get("mx") === "asc" || p.get("mx") === "desc"
        ? (p.get("mx") as SortDir)
        : naturalDir(sort && SORTS.includes(sort) ? sort : "field"),
  };
}

export function encodeFilters(f: MaturaFilters, into: URLSearchParams) {
  for (const k of KEYS) into.delete(k);
  const set = (k: string, v: string | undefined | false) => v && into.set(k, v);
  set("mq", f.q.trim() || undefined);
  set("mg", f.groups.join("."));
  set("mt", f.types.join("."));
  set("ma", f.admissions.join("."));
  set("mr", f.regions.join("."));
  set("ml", f.languages.join("."));
  set("mi", f.inst);
  set("ms", f.strongOnly && "1");
  set("mh", f.hideMaster && "1");
  set("my", f.maxYears?.toString());
  set("mp", f.minPay?.toString());
  set("mu", f.maxUnemp?.toString());
  set("md", f.maxDrop?.toString());
  set("mo", f.sort !== "field" && f.sort);
  set("mx", f.dir !== naturalDir(f.sort) && f.dir);
  return into;
}

/** Filter state synced to the URL with history.replaceState (shareable, survives reload). */
export function useMaturaFilters() {
  const [f, setF] = useState<MaturaFilters>(EMPTY);
  const ready = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the URL once after hydration
    setF(decodeFilters(new URLSearchParams(window.location.search)));
    ready.current = true;
  }, []);
  useEffect(() => {
    if (!ready.current) return;
    const p = encodeFilters(f, new URLSearchParams(window.location.search));
    const qs = p.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`,
    );
  }, [f]);
  const update = (patch: Partial<MaturaFilters>) => setF((s) => ({ ...s, ...patch }));
  const toggle = (key: "groups" | "types" | "admissions" | "regions" | "languages", v: string) =>
    setF((s) => ({
      ...s,
      [key]: s[key].includes(v) ? s[key].filter((x) => x !== v) : [...s[key], v],
    }));
  const reset = () => setF((s) => ({ ...EMPTY, sort: s.sort, dir: s.dir }));
  return { f, update, toggle, reset };
}

/** Does any institution-level filter apply (institution, region, language, strong only)? */
export const institutionFilterActive = (f: MaturaFilters) =>
  !!f.inst || f.regions.length > 0 || f.languages.length > 0 || f.strongOnly;

export function activeCount(f: MaturaFilters): number {
  return (
    (f.q.trim() ? 1 : 0) +
    f.groups.length +
    f.types.length +
    f.admissions.length +
    f.regions.length +
    f.languages.length +
    (f.inst ? 1 : 0) +
    (f.strongOnly ? 1 : 0) +
    (f.hideMaster ? 1 : 0) +
    [f.maxYears, f.minPay, f.maxUnemp, f.maxDrop].filter((x) => x !== undefined).length
  );
}

function normalize(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export interface Row {
  p: Programme;
  /** Offers that pass the institution-level filters (all offers if none is active). */
  match: Offer[];
  payEntry: number | null;
  payMid: number | null;
}

/** Apply all filters and the sort. Pay filters/sorts use the matching institutions when an institution-level filter is active. */
export function useFilteredProgrammes(
  f: MaturaFilters,
  score: (p: Programme) => number | null,
  dimScore: (p: Programme, dim: string) => number | null,
  lang: "en" | "de",
  deps: unknown,
) {
  return useMemo(() => {
    const { programmes, institutions, groups } = catalogue;
    const groupIds = Object.keys(groups);
    const n = normalize(f.q.trim());
    const instActive = institutionFilterActive(f);
    const rows: Row[] = [];
    for (const p of programmes) {
      if (f.groups.length && !f.groups.includes(p.group)) continue;
      if (f.types.length && !f.types.includes(p.type)) continue;
      if (f.admissions.length && !f.admissions.includes(p.admission)) continue;
      if (f.hideMaster && p.masterOnly) continue;
      if (f.maxYears !== undefined && p.years > f.maxYears) continue;
      if (f.maxUnemp !== undefined && (p.unemployment.value ?? Infinity) > f.maxUnemp) continue;
      if (f.maxDrop !== undefined && (p.nonCompletion.value ?? Infinity) > f.maxDrop) continue;
      if (n) {
        const hay = normalize(
          `${p.name.en} ${p.name.de} ${p.institutions.map((i) => `${institutions[i].name} ${institutions[i].short} ${institutions[i].city}`).join(" ")}`,
        );
        if (!n.split(/\s+/).every((w) => hay.includes(w))) continue;
      }
      const match = p.offers.filter((o) => {
        const i = institutions[o.institution];
        return (
          (!f.inst || o.institution === f.inst) &&
          (!f.regions.length || i.regions.some((r) => f.regions.includes(r))) &&
          (!f.languages.length || i.languages.some((l) => f.languages.includes(l))) &&
          (!f.strongOnly || o.strong)
        );
      });
      if (instActive && !match.length) continue;
      const best = (k: "payEntry" | "payMid") =>
        instActive ? Math.max(...match.map((o) => o[k] ?? 0)) || null : p[k].value;
      const row: Row = {
        p,
        match: instActive ? match : p.offers,
        payEntry: best("payEntry"),
        payMid: best("payMid"),
      };
      if (f.minPay !== undefined && (row.payMid ?? 0) < f.minPay) continue;
      rows.push(row);
    }
    const value = (r: Row): number | string | null => {
      switch (f.sort) {
        case "score":
        case "field":
          return score(r.p);
        case "payMid":
          return r.payMid;
        case "payEntry":
          return r.payEntry;
        case "unemployment":
          return r.p.unemployment.value;
        case "nonCompletion":
          return r.p.nonCompletion.value;
        case "years":
          return r.p.years;
        case "institutions":
          return r.match.length;
        case "name":
          return r.p.name[lang];
        default:
          return f.sort.startsWith("dim:") ? dimScore(r.p, f.sort.slice(4)) : score(r.p);
      }
    };
    const groupKey = (r: Row) => groupIds.indexOf(r.p.group) * 2 + (r.p.masterOnly ? 1 : 0);
    return rows.sort(
      (a, b) =>
        (f.sort === "field" ? groupKey(a) - groupKey(b) : 0) ||
        compareNullable(value(a), value(b), f.dir) ||
        a.p.name[lang].localeCompare(b.p.name[lang]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, deps]);
}
