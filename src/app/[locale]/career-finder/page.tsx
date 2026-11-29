import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CareerFinder } from "@/components/finder/career-finder";
import { languageAlternates, SITE_URL } from "@/lib/site";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/career-finder">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "finder" });
  return {
    title: t("title"),
    description: t("intro"),
    alternates: {
      ...languageAlternates("/career-finder"),
      canonical: `${SITE_URL}/${locale}/career-finder`,
    },
  };
}

export default async function CareerFinderPage({ params }: PageProps<"/[locale]/career-finder">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale });
  return (
    <>
      <Suspense fallback={<p className="text-muted-foreground">{t("common.loading")}</p>}>
        <CareerFinder />
      </Suspense>
      <p className="bg-warning-bg text-warning mt-10 rounded-md px-3 py-2 text-sm">
        {t("disclaimer.short")}
      </p>
    </>
  );
}
