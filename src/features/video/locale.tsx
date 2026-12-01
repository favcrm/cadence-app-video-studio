import { createContext, useContext } from "react";
import { LOCALE_CATALOG, type LocaleKey, type VideoLocale } from "./localeCatalog";

export type { LocaleKey, VideoLocale };

export interface LocaleValue {
  locale: VideoLocale;
  t: (key: LocaleKey, vars?: Record<string, string | number>) => string;
}

function formatMessage(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_full, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : `{${name}}`,
  );
}

export function translate(
  locale: VideoLocale,
  key: LocaleKey,
  vars?: Record<string, string | number>,
): string {
  const dict = LOCALE_CATALOG[locale] ?? LOCALE_CATALOG.en;
  return formatMessage(dict[key] ?? LOCALE_CATALOG.en[key], vars);
}

export const LocaleContext = createContext<LocaleValue>({
  locale: "en",
  t: (key, vars) => translate("en", key, vars),
});

export function useLocale(): LocaleValue {
  return useContext(LocaleContext);
}
