import { routing } from "@/i18n/routing";

/** Public base URL: explicit env, else Vercel's production domain, else local dev. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")
).replace(/\/$/, "");

/** hreflang alternates for a path without locale prefix (e.g. "/entity/x" or ""). */
export function languageAlternates(path: string) {
  return {
    canonical: undefined as string | undefined,
    languages: Object.fromEntries([...routing.locales.map((l) => [l, `${SITE_URL}/${l}${path}`]), ["x-default", `${SITE_URL}/en${path}`]]),
  };
}
