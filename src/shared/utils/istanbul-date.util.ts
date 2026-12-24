const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

/** Calendar parts of an instant in Europe/Istanbul; `weekday` 1 = Monday. */
export function istanbulParts(at: Date) {
  const parts = Object.fromEntries(
    FORMAT.formatToParts(at).map((p) => [p.type, Number(p.value)]),
  );
  const { year, month, day, hour } = parts;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
  return { year, month, day, hour, weekday };
}

/** Calendar day (YYYY-MM-DD) of an instant in Europe/Istanbul. */
export function istanbulDay(at: Date): string {
  const { year, month, day } = istanbulParts(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}
