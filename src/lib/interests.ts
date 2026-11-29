/**
 * Holland/RIASEC interest profile per CH-ISCO-19 occupation code — the model used in Swiss career
 * counselling. Project estimate from the occupation classification (documented in the
 * methodology): two letters, primary first. Longest matching code prefix wins.
 */
export const RIASEC = ["R", "I", "A", "S", "E", "C"] as const;
export type Interest = (typeof RIASEC)[number];

const MAP: Record<string, string> = {
  "1": "EC", "1342": "ES", "1343": "ES", "1344": "ES", "1345": "ES", "1341": "ES", "1223": "EI", "1330": "EI", "1222": "EA",
  "21": "IR", "2161": "AI", "2162": "AR", "2163": "AR", "2166": "AE", "2164": "IE", "2141": "IE",
  "22": "SI", "2211": "IS", "2212": "IS", "2250": "IR", "2261": "IR", "2262": "IC", "2263": "IS", "2264": "SR", "2230": "SA",
  "23": "SA", "2310": "IS", "2330": "SI", "2356": "SI", "2354": "AS", "2355": "AS",
  "24": "EC", "2411": "CE", "2412": "EC", "2413": "CI", "2431": "EA", "2432": "EA", "2422": "ES", "2423": "SE", "2424": "SE",
  "25": "IC", "25124": "EI", "2513": "AI", "2529": "IC",
  "26": "AI", "261": "EI", "2612": "IE", "2621": "IA", "2622": "CI", "263": "IS", "2634": "SI", "2635": "SE", "2636": "SA", "264": "AI", "2643": "AC", "265": "AS", "2654": "AE",
  "31": "RI", "3153": "RI", "3154": "CR", "3122": "RE", "3123": "RE", "3118": "RA",
  "32": "SR", "3213": "CS", "3212": "IR", "3211": "RS", "3252": "CS", "3256": "SC", "3240": "RS",
  "33": "CE", "3322": "ES", "3324": "EC", "3332": "ES", "3333": "ES", "3334": "EC", "3339": "EC", "3355": "RE", "3351": "CR", "3353": "SC",
  "34": "SA", "3411": "CE", "3412": "SE", "342": "RS", "343": "AR", "3434": "RA", "3435": "RA", "3413": "SA",
  "35": "RC", "3514": "AI", "3521": "RA",
  "4": "CE", "422": "SC", "4221": "EC", "4224": "SC", "4227": "SC", "4412": "RC",
  "51": "SR", "5111": "SE", "5113": "SE", "5120": "RA", "5131": "SE", "5132": "SE", "514": "AS", "515": "RC", "5153": "RC", "5163": "SR", "5164": "RS", "5165": "SR",
  "52": "ES", "5221": "EC",
  "53": "SR",
  "54": "RS", "5413": "SR", "5414": "RS",
  "6": "RI",
  "7": "RC", "7111": "RE", "7131": "RA", "73": "RA", "7317": "AR", "7318": "AR", "7313": "AR", "7316": "AR", "7512": "RA", "7531": "AR", "75310": "AR", "7533": "RC",
  "74": "RI",
  "8": "RC", "8311": "RC", "8331": "RS",
  "9": "RC", "91": "RC", "94": "RS", "9621": "RC",
};

export function riasecFor(code: string | undefined | null): string | null {
  if (!code) return null;
  for (let n = code.length; n >= 1; n--) {
    const v = MAP[code.slice(0, n)];
    if (v) return v;
  }
  return null;
}

/** Interest fit 0–100: primary letter counts 1, secondary 0.5, against the user's 0–1 interest levels. */
export function interestFit(profile: string | null | undefined, levels: Partial<Record<Interest, number>>): number | null {
  if (!profile) return null;
  const max = Math.max(0, ...Object.values(levels).map((x) => x ?? 0));
  if (max <= 0) return null;
  const lv = (c: string) => (levels[c as Interest] ?? 0) / max;
  return Math.round(((lv(profile[0]) + 0.5 * lv(profile[1] ?? "")) / 1.5) * 100);
}
