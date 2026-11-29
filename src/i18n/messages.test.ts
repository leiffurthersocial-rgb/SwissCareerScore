import { describe, expect, it } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import it_ from "../../messages/it.json";

type Tree = { [k: string]: string | Tree };
function flatten(t: Tree, prefix = ""): Record<string, string> {
  return Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});
}
/** ICU argument names, e.g. {name}, {count, plural, …} → ["count","name"]. */
const args = (s: string) => [...new Set([...s.matchAll(/\{\s*([a-zA-Z]+)\s*[,}]/g)].map((m) => m[1]))].sort();

const base = flatten(en as Tree);
describe.each([
  ["de", de],
  ["fr", fr],
  ["it", it_],
])("messages/%s.json", (_, m) => {
  const flat = flatten(m as Tree);
  it("has every English key and no extra keys", () => {
    expect(Object.keys(flat).filter((k) => !(k in base))).toEqual([]);
    expect(Object.keys(base).filter((k) => !(k in flat))).toEqual([]);
  });
  it("uses the same ICU arguments as English", () => {
    for (const [k, v] of Object.entries(base)) expect(args(flat[k] ?? ""), k).toEqual(args(v));
  });
});
