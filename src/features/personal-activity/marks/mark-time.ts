// Keep the original fractional boundary when only the note or the other endpoint changes.
export function markTime(value?: number): string {
  if (value === undefined) return '';
  const millis = Math.round(value * 1000);
  const seconds = Math.floor(millis / 1000);
  const hour = Math.floor(seconds / 3600);
  const two = (n: number) => String(n).padStart(2, '0');
  const fraction = String(millis % 1000).padStart(3, '0').replace(/0+$/, '');
  return (hour ? hour + ':' : '') + two(Math.floor(seconds / 60) % 60) + ':' + two(seconds % 60)
    + (fraction ? '.' + fraction : '');
}

export function parseMarkTime(text: string, previous?: number): number | undefined {
  const input = text.trim();
  if (!input || input === markTime(previous)) return input ? previous : undefined;
  const match = /^(?:(\d+):)?(\d+):([0-5]\d(?:\.\d+)?)$/.exec(input);
  if (!match || (match[1] && Number(match[2]) >= 60)) return undefined;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isSafeInteger(Math.floor(seconds)) ? seconds : undefined;
}
