import { defineRouting } from "next-intl/routing";

/** EN, DE, FR, IT are fully translated (messages fall back to EN per key if one is ever missing). */
export const routing = defineRouting({
  locales: ["en", "de", "fr", "it"],
  defaultLocale: "en",
});

export type AppLocale = (typeof routing.locales)[number];
