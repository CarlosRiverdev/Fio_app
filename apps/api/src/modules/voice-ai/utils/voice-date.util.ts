/** Fecha de calendario (YYYY-MM-DD) de `now` en la zona `timeZone`. */
export function toLocalIsoDate(now: Date, timeZone: string): string {
  // en-CA formatea como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Día de la semana en español ("viernes") en la zona indicada. */
export function weekdayEs(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('es', { timeZone, weekday: 'long' }).format(now);
}

/** Suma días de calendario a una fecha YYYY-MM-DD (aritmética UTC, sin DST). */
export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
