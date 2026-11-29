import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { entities } from "@/lib/dataset";
import { SITE_URL } from "@/lib/site";

/** All pages in all locales, with hreflang alternates. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const page = (path: string, priority: number): MetadataRoute.Sitemap =>
    routing.locales.map((l) => ({
      url: `${SITE_URL}/${l}${path}`,
      lastModified: now,
      changeFrequency: "monthly",
      priority,
      alternates: { languages: Object.fromEntries(routing.locales.map((x) => [x, `${SITE_URL}/${x}${path}`])) },
    }));
  return [
    ...page("", 1),
    ...page("/after-matura", 0.9),
    ...page("/career-finder", 0.9),
    ...page("/methodology", 0.5),
    ...entities.flatMap((e) => page(`/entity/${e.id}`, e.kind === "occupation" ? 0.7 : 0.6)),
  ];
}
