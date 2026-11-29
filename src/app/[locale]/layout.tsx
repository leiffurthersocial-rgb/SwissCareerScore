import type { Metadata } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { ThemeProvider } from "@/components/layout/theme-provider";
import { routing } from "@/i18n/routing";
import "../globals.css";
import { languageAlternates, SITE_URL } from "@/lib/site";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: `${t("title")} — ${t("seoTitle")}`, template: `%s · ${t("title")}` },
    description: t("tagline"),
    alternates: { ...languageAlternates(""), canonical: `${SITE_URL}/${locale}` },
    openGraph: { type: "website", siteName: t("title"), locale, title: `${t("title")} — ${t("seoTitle")}`, description: t("tagline") },
    twitter: { card: "summary", title: t("title"), description: t("tagline") },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "app" });
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-card focus:p-2">
          {t("skip")}
        </a>
        <ThemeProvider>
          <NextIntlClientProvider>
            <Suspense fallback={<div className="h-14 border-b border-border" />}>
              <SiteHeader />
            </Suspense>
            <main id="main" className="mx-auto max-w-6xl px-4 py-6">
              {children}
            </main>
            <SiteFooter />
          </NextIntlClientProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
