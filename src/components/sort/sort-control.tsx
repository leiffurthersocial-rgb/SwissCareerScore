"use client";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type SortDir = "asc" | "desc";
export interface SortOption {
  id: string;
  label: string;
  /** Direction that means "best first" for this key. */
  dir: SortDir;
}
export interface SortGroup {
  label: string;
  options: SortOption[];
}

/** A sort select (grouped) plus a direction toggle. `dir` undefined = the option's natural direction. */
export function SortControl({
  groups,
  value,
  dir,
  onChange,
  id = "sort",
}: {
  groups: SortGroup[];
  value: string;
  dir: SortDir;
  onChange: (value: string, dir: SortDir) => void;
  id?: string;
}) {
  const t = useTranslations("sort");
  const natural = groups.flatMap((g) => g.options).find((o) => o.id === value)?.dir ?? "desc";
  const Icon = dir === "desc" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  return (
    <div className="flex items-end gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold">
        <span className="mb-1 block">{t("label")}</span>
        <select
          id={id}
          value={value}
          onChange={(e) => {
            const o = groups.flatMap((g) => g.options).find((x) => x.id === e.target.value);
            onChange(e.target.value, o?.dir ?? "desc");
          }}
          className="border-border bg-card w-56 max-w-full rounded-md border px-2 py-1.5 text-sm font-normal"
        >
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => onChange(value, dir === "desc" ? "asc" : "desc")}
        className={cn(
          "border-border hover:bg-muted rounded-md border p-2",
          dir !== natural && "border-primary text-primary",
        )}
        aria-label={dir === "desc" ? t("descending") : t("ascending")}
        title={dir === natural ? t("bestFirst") : t("worstFirst")}
      >
        <Icon className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Sort state kept in the URL (keys must not clash with app-state keys). */
export function useUrlSort(
  key: string,
  dirKey: string,
  fallback: string,
  naturalDir: (id: string) => SortDir,
) {
  const [value, setValue] = useState(fallback);
  const [dir, setDir] = useState<SortDir>(naturalDir(fallback));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const v = p.get(key) ?? fallback;
    const d = p.get(dirKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the URL once after hydration
    setValue(v);
    setDir(d === "asc" || d === "desc" ? d : naturalDir(v));
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ready) return;
    const p = new URLSearchParams(window.location.search);
    if (value === fallback) p.delete(key);
    else p.set(key, value);
    if (dir === naturalDir(value)) p.delete(dirKey);
    else p.set(dirKey, dir);
    const qs = p.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, dir, ready]);
  const set = (v: string, d: SortDir) => {
    setValue(v);
    setDir(d);
  };
  return { value, dir, set };
}

/** Compare with nulls always last, regardless of direction. */
export function compareNullable(
  a: number | string | null,
  b: number | string | null,
  dir: SortDir,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const c = typeof a === "string" ? a.localeCompare(b as string) : a - (b as number);
  return dir === "asc" ? c : -c;
}
