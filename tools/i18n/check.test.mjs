import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { catalogs } from '../../src/shared/i18n/catalogs';
import { APP_LOCALES, APP_LOCALE_NAMES, DEFAULT_LOCALE, isAppLocale } from '../../src/shared/i18n/locale';
import { checkCatalogs } from './check.mjs';

it('publishes exactly the registered locales and their complete on-disk messages', () => {
  const { locales, errors } = checkCatalogs();
  expect(errors).toEqual([]);
  expect(locales).toEqual(APP_LOCALES);
  expect(Object.keys(catalogs).sort()).toEqual([...APP_LOCALES].sort());
  expect(isAppLocale(DEFAULT_LOCALE)).toBe(true);
  for (const locale of APP_LOCALES) {
    expect(isAppLocale(locale)).toBe(true);
    expect(APP_LOCALE_NAMES[locale].trim()).not.toBe('');
    const dir = new URL(`../../src/shared/i18n/locales/${locale}/`, import.meta.url);
    const messages = readdirSync(dir).filter(file => file.endsWith('.json'))
      .map(file => JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
    expect(catalogs[locale]).toEqual(Object.assign({}, ...messages));
  }
  for (const invalid of ['constructor', '__proto__', 'toString', '', null, 1]) expect(isAppLocale(invalid)).toBe(false);
});

function checkThirdLocale(messages) {
  const root = mkdtempSync(join(tmpdir(), 'omniflow-catalog-'));
  try {
    const languages = { 'zh-CN': '中文', 'en-US': 'English', 'fr-FR': 'Français' };
    writeFileSync(join(root, 'locale-names.json'), JSON.stringify(languages));
    const imports = [];
    for (const locale of Object.keys(languages)) {
      if (!messages && locale === 'fr-FR') continue;
      const folder = join(root, 'locales', locale);
      mkdirSync(folder, { recursive: true });
      const source = locale === 'fr-FR' ? messages : { 'common.count': '{count, number}' };
      writeFileSync(join(folder, 'common.json'), JSON.stringify(source));
      imports.push(`import l${imports.length} from './locales/${locale}/common.json';`);
    }
    writeFileSync(join(root, 'catalogs.ts'), imports.join('\n'));
    return checkCatalogs(root).errors;
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

it('accepts a third language with equivalent ICU parameters and its own plural categories', () => {
  expect(checkThirdLocale({ 'common.count': '{count, plural, one {# fichier} other {# fichiers}}' })).toEqual([]);
});

it.each([
  [undefined, 'missing catalog directory'],
  [{}, 'missing common.count'],
  [{ 'common.count': '{count, number}', 'common.extra': 'OK' }, 'extra common.extra'],
  [{ 'common.count': '{total, number}' }, 'ICU arguments differ'],
  [{ 'common.count': '{count, date}' }, 'ICU arguments differ'],
])('rejects a third language with %j (%s)', (messages, reason) => {
  expect(checkThirdLocale(messages)).toEqual([expect.stringMatching(new RegExp(`fr-FR: .*?${reason}`))]);
});
