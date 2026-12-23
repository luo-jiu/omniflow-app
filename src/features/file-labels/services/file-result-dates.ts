import { getDateTimeFormatter, getTranslator, type AppLocale } from '@/shared/i18n';

const MILLISECONDS_PER_DAY = 86_400_000;

function calendarDay(date: number, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);
  return { year, start: Date.UTC(year, month - 1, day) };
}

export function createFileResultDateFormatter(locale: AppLocale, now = Date.now(), timeZone?: string) {
  const t = getTranslator(locale);
  const calendar = getDateTimeFormatter('en-US', {
    calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: 'numeric', day: 'numeric', timeZone,
  });
  const time = getDateTimeFormatter(locale, {
    hour: '2-digit', minute: '2-digit', hourCycle: locale === 'zh-CN' ? 'h23' : undefined, timeZone,
  });
  const date = getDateTimeFormatter(locale, { month: 'short', day: 'numeric', timeZone });
  const yearDate = getDateTimeFormatter(locale, { dateStyle: 'short', timeZone });
  const fullDate = getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const today = calendarDay(now, calendar);

  return (openedAt: number) => {
    const visited = calendarDay(openedAt, calendar);
    let label: string;
    if (visited.start === today.start) label = t('recent.today', { time: time.format(openedAt) });
    else if (visited.start === today.start - MILLISECONDS_PER_DAY) {
      label = t('recent.yesterday', { time: time.format(openedAt) });
    } else label = (visited.year === today.year ? date : yearDate).format(openedAt);
    return { label, title: fullDate.format(openedAt) };
  };
}
