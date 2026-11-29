import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { languageAlternates, SITE_URL } from "@/lib/site";
import { Suspense } from "react";
import { EntityView } from "@/components/entity/entity-view";
import { routing } from "@/i18n/routing";
import { displayName, entities, getEntity } from "@/lib/dataset";
import { getEntityDetail } from "@/lib/dataset-server";

/** Pre-render the shipped locales (EN, DE); FR/IT pages render on first request. */
export function generateStaticParams() {
  return routing.locales.filter((l) => l === "en" || l === "de").flatMap((locale) => entities.map((e) => ({ locale, id: e.id })));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/entity/[id]">): Promise<Metadata> {
  const { locale, id } = await params;
  const e = getEntity(id);
  if (!e) return { title: id };
  const t = await getTranslations({ locale, namespace: "seo" });
  const name = displayName(e, locale);
  const unemp = e.m.stability?.[0];
  const facts = [
    e.p !== null ? t("factPay", { pay: Math.round(e.p / 100) * 100 }) : null,
    unemp !== null && unemp !== undefined ? t("factUnemp", { pct: unemp.toFixed(1) }) : null,
    e.y !== null ? t("factYears", { years: e.y }) : null,
  ].filter(Boolean);
  const description = `${t(e.kind === "occupation" ? "occDesc" : "eduDesc", { name })} ${facts.join(" · ")}`.trim();
  return {
    title: t(e.kind === "occupation" ? "occTitle" : "eduTitle", { name }),
    description,
    alternates: { ...languageAlternates(`/entity/${id}`), canonical: `${SITE_URL}/${locale}/entity/${id}` },
    openGraph: { title: name, description, type: "article" },
  };
}

/** schema.org structured data: Occupation or EducationalOccupationalProgram. */
function jsonLd(id: string, locale: string) {
  const e = getEntity(id);
  if (!e) return null;
  const url = `${SITE_URL}/${locale}/entity/${id}`;
  const name = displayName(e, locale);
  if (e.kind === "occupation")
    return {
      "@context": "https://schema.org",
      "@type": "Occupation",
      name,
      url,
      occupationLocation: { "@type": "Country", name: "Switzerland" },
      ...(e.p !== null
        ? {
            estimatedSalary: {
              "@type": "MonetaryAmountDistribution",
              name: "base",
              currency: "CHF",
              duration: "P1M",
              median: Math.round(e.p),
            },
          }
        : {}),
    };
  return {
    "@context": "https://schema.org",
    "@type": "EducationalOccupationalProgram",
    name,
    url,
    ...(e.y !== null ? { timeToComplete: `P${Math.round(e.y * 12)}M` } : {}),
    educationalProgramMode: "full-time",
    occupationalCategory: e.sector,
  };
}

export default async function EntityPage({ params }: PageProps<"/[locale]/entity/[id]">) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const detail = getEntityDetail(id);
  if (!detail) notFound();
  const ld = jsonLd(id, locale);
  return (
    <>
      {ld ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      ) : null}
      <Suspense>
        <EntityView detail={detail} />
      </Suspense>
    </>
  );
}
