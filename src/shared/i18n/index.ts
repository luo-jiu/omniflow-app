import IntlMessageFormat, { type PrimitiveType } from 'intl-messageformat';
import { catalogs, type MessageKey } from './catalogs';
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from './locale';

export * from './locale';
export * from './formatters';
export type { MessageKey } from './catalogs';
export type MessageValues = Readonly<Record<string, PrimitiveType>>;
export type Translate = (key: MessageKey, values?: MessageValues) => string;

const messages = new Map<string, IntlMessageFormat>();
const translators = new Map<AppLocale, Translate>();
const reported = new Set<string>();

function formatMessage(locale: AppLocale, key: MessageKey, values?: MessageValues): string | undefined {
  const entry = catalogs[locale];
  if (!Object.prototype.hasOwnProperty.call(entry, key)) return undefined;
  const cacheKey = `${locale}:${key}`;
  let formatter = messages.get(cacheKey);
  if (!formatter) {
    formatter = new IntlMessageFormat(entry[key], locale);
    messages.set(cacheKey, formatter);
  }
  return String(formatter.format(values));
}

function report(locale: AppLocale, key: MessageKey) {
  const cacheKey = `${locale}:${key}`;
  if (reported.has(cacheKey)) return;
  reported.add(cacheKey);
  console.error(`[i18n] Cannot format ${locale}/${key}`);
}

export function getTranslator(requested: AppLocale = DEFAULT_LOCALE): Translate {
  const locale = isAppLocale(requested) ? requested : DEFAULT_LOCALE;
  let translator = translators.get(locale);
  if (!translator) {
    translator = (key, values) => {
      for (const candidate of locale === DEFAULT_LOCALE ? [locale] : [locale, DEFAULT_LOCALE]) {
        try {
          const message = formatMessage(candidate, key, values);
          if (message !== undefined) return message;
        } catch {
          // Report the key only. Parameters can contain file names or other user content.
        }
        report(candidate, key);
      }
      return catalogs[locale]['common.unavailable'];
    };
    translators.set(locale, translator);
  }
  return translator;
}
